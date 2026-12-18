// Drink matching engine, ported from the Python app (drink-suggester).
// Runs entirely in the browser on the JSON files in /data.
//
//   const engine = await loadEngine('data/');
//   engine.suggest(['gin', 'cointreau', 'lemon'])
//   engine.exactMatch([...]), engine.suggestNext([...]), engine.search('like a negroni but lighter')

const AUTOCORRECT_THRESHOLD = 75; // similarity (0-100) needed to fix a typo
const MIN_SIMILARITY = 0.3;       // results below this are not shown
const MAX_RESULTS = 30;
const MAX_SEARCH_RESULTS = 20;

// ---------------------------------------------------------------------------
// Small helpers

const round = (x, digits) => Number(x.toFixed(digits));
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Same as rapidfuzz fuzz.ratio: 100 * 2 * LCS / (len(a) + len(b)).
function ratio(a, b) {
  const total = a.length + b.length;
  if (total === 0) return 100;
  let prev = new Array(b.length + 1).fill(0);
  let cur = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    }
    [prev, cur] = [cur, prev];
  }
  return (200 * prev[b.length]) / total;
}

// Best match from a list, like rapidfuzz process.extractOne (first wins ties).
function extractOne(query, choices, cutoff) {
  let best = null;
  let bestScore = -1;
  for (const c of choices) {
    const s = ratio(query, c);
    if (s > bestScore) { best = c; bestScore = s; }
  }
  return best !== null && bestScore >= cutoff ? [best, bestScore] : null;
}

// Python's round() for the 0-100 match scores (ties to even).
function roundHalfEven(x) {
  const r = Math.round(x);
  return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

// ---------------------------------------------------------------------------
// Standard ingredient names (rules exported from canonical.py)

function makeNamer(rules) {
  const drop = new RegExp(rules.drop);
  const brandPrefix = new RegExp(rules.brand_prefix);
  const compiled = rules.rules.map(([pattern, name]) => [new RegExp(pattern), name]);
  const families = Object.fromEntries(
    Object.entries(rules.families).map(([k, v]) => [k, new Set(v)]));

  function plain(text) {
    if (typeof text !== 'string') return '';
    let t = text.normalize('NFKD').replace(/\p{Mn}/gu, '').toLowerCase();
    t = t.replace(/\s*\([^)]*\)/g, '');
    t = t.replace(brandPrefix, '');
    t = t.replace(/\s+/g, ' ');
    return t.replace(/^[ .,\-'"]+|[ .,\-'"]+$/g, '');
  }

  // Kinds people rarely tell apart share one name ("aged rum" -> "rum").
  const simplify = (n) => (Object.prototype.hasOwnProperty.call(rules.simplify, n) ? rules.simplify[n] : n);

  function canonical(name) {
    const t = plain(name);
    if (!t || drop.test(t)) return null;
    if (Object.prototype.hasOwnProperty.call(rules.user_aliases, t)) return simplify(rules.user_aliases[t]);
    for (const [re, std] of compiled) if (re.test(t)) return simplify(std);
    return simplify(t);
  }

  // "rum" covers white/dark/aged rum, and "white rum" covers a recipe's plain "rum".
  function expand(names) {
    const out = new Set(names);
    for (const n of names) {
      for (const [family, members] of Object.entries(families)) {
        if (n === family) members.forEach((m) => out.add(m));
        else if (members.has(n)) out.add(family);
      }
    }
    return out;
  }

  return { plain, canonical, expand, families, userAliases: rules.user_aliases };
}

// ---------------------------------------------------------------------------
// Engine

export async function loadEngine(base = 'data/') {
  const get = (f) => fetch(base + f).then((r) => {
    if (!r.ok) throw new Error(`Could not load ${f}`);
    return r.json();
  });
  const [drinks, aliases, flavorMap, rules] = await Promise.all(
    ['drinks.json', 'aliases.json', 'flavor_map.json', 'rules.json'].map(get));
  // Portuguese names and words, so people can type "limão" or "açúcar". Optional.
  const pt = await get('i18n/pt_terms.json').catch(() => null);
  const extraAliases = pt ? { ...pt.aliases, ...invert(pt.ingredients) } : {};
  return createEngine({ drinks, aliases, flavorMap, rules, extraAliases });
}

// {"lime juice": "suco de limão"} -> {"suco de limão": "lime juice"}
function invert(obj) {
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [v, k]));
}

export function createEngine({ drinks: rawDrinks, aliases: rawAliases, flavorMap, rules, extraAliases = {} }) {
  const { plain, canonical, expand, families, userAliases } = makeNamer(rules);

  const drinks = rawDrinks.map(([name, ingredients, recipe, garnish, glass]) => ({
    name, ingredients, recipe, garnish, glass, set: new Set(ingredients),
  }));

  const index = new Map(); // ingredient -> drink indexes
  drinks.forEach((d, i) => d.set.forEach((ing) => {
    if (!index.has(ing)) index.set(ing, new Set());
    index.get(ing).add(i);
  }));
  const allIngredients = new Set(index.keys());
  const vocabList = [...allIngredients].sort();
  const n = Math.max(drinks.length, 1);
  const idf = new Map([...index].map(([ing, ids]) => [ing, Math.log(n / ids.size) + 0.1]));
  const maxIdf = Math.max(...idf.values());

  const aliases = new Map();
  for (const [k, v] of Object.entries({ ...rawAliases, ...userAliases })) {
    if (allIngredients.has(v)) aliases.set(k, v);
  }
  // Extra (Portuguese) names never override an English one.
  for (const [k, v] of Object.entries(extraAliases)) {
    const key = plain(k);
    if (key && !aliases.has(key) && !allIngredients.has(key) && (allIngredients.has(v) || families[v])) {
      aliases.set(key, v);
    }
  }
  const aliasKeys = [...aliases.keys()];

  // Rare ingredients weigh more (IDF). A family name weighs like its most common member.
  function weight(ing) {
    if (idf.has(ing)) return idf.get(ing);
    const members = [...(families[ing] || [])].filter((m) => idf.has(m)).map((m) => idf.get(m));
    return members.length ? Math.min(...members) : maxIdf;
  }
  const weighted = (items) => { let s = 0; for (const i of items) s += weight(i); return s; };

  // Map what someone typed to a known ingredient: [name, score, kind].
  // kind: exact | alias (brand or synonym) | brand (word inside brand names) | typo | unknown
  function resolve(raw) {
    const p = plain(raw);
    if (allIngredients.has(p) || families[p]) return [p, 100, 'exact'];
    if (aliases.has(p)) return [aliases.get(p), 95, 'alias'];
    const std = canonical(raw);
    if (allIngredients.has(std)) return [std, 95, 'alias'];
    if (p.length >= 4) {
      const re = new RegExp(`\\b${escapeRegExp(p)}\\b`);
      const votes = new Map();
      for (const [k, v] of aliases) if (re.test(k)) votes.set(v, (votes.get(v) || 0) + 1);
      if (votes.size) {
        let top = null; let topN = 0; let total = 0;
        for (const [v, c] of votes) { total += c; if (c > topN) { top = v; topN = c; } }
        if (topN / total >= 0.66) return [top, 95, 'brand'];
      }
    }
    let hit = extractOne(p, vocabList, AUTOCORRECT_THRESHOLD);
    if (hit) return [hit[0], roundHalfEven(hit[1]), 'typo'];
    hit = extractOne(p, aliasKeys, AUTOCORRECT_THRESHOLD + 5);
    if (hit) return [aliases.get(hit[0]), roundHalfEven(hit[1]), 'typo'];
    return [p, 0, 'unknown'];
  }

  function resolveUserIngredients(userIngredients) {
    const names = []; const typed = {}; const scores = {}; const corrections = [];
    for (const raw of userIngredients) {
      const [std, score, kind] = resolve(raw);
      if (!std || names.includes(std)) continue;
      names.push(std);
      typed[std] = raw;
      scores[std] = score;
      if (kind === 'typo') corrections.push({ original: raw, corrected: std, score });
    }
    return { names, typed, scores, corrections };
  }

  function flavorProbabilities(ingredients) {
    const counts = Object.fromEntries(Object.keys(flavorMap).map((f) => [f, 0]));
    for (const ing of ingredients) {
      for (const [flavor, members] of Object.entries(flavorMap)) {
        if (members.includes(ing)) counts[flavor] += 1;
      }
    }
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    return Object.fromEntries(Object.entries(counts).map(
      ([f, c]) => [f, total === 0 ? 0 : round(c / total, 3)]));
  }

  // Which of the user's ingredients covers a drink ingredient (directly or by family).
  function source(ing, userNames) {
    if (userNames.includes(ing)) return ing;
    for (const u of userNames) if (expand([u]).has(ing)) return u;
    return null;
  }

  function drinkResult(idx, userNames, typed = {}, scores = {}, similarity = 1) {
    const d = drinks[idx];
    const userSet = expand(userNames);
    const have = d.ingredients.filter((i) => userSet.has(i));
    const missing = d.ingredients.filter((i) => !userSet.has(i));
    const matches = have.map((ing) => {
      const src = source(ing, userNames) || ing;
      return {
        user_ingredient: typed[src] ?? src,
        matched_ingredient: ing,
        original_user_ingredient: null,
        score: scores[src] ?? 100,
      };
    });
    return {
      name: d.name,
      ingredients: d.ingredients,
      similarity: round(similarity, 4),
      ingredient_matches: matches,
      missing_ingredients: missing,
      missing_count: missing.length,
      recipe: d.recipe,
      garnish: d.garnish,
      glass: d.glass,
      flavors: flavorProbabilities(d.ingredients),
    };
  }

  function candidates(userNames) {
    const ids = new Set();
    for (const ing of expand(userNames)) (index.get(ing) || []).forEach((i) => ids.add(i));
    return [...ids].sort((a, b) => a - b);
  }

  const summarize = (results) => ({
    can_make: results.filter((r) => r.missing_count === 0).length,
    missing_one: results.filter((r) => r.missing_count === 1).length,
  });

  // Rank drinks by how much of each drink you have and how much of your bar it uses.
  function suggest(userIngredients) {
    const { names, typed, scores, corrections } = resolveUserIngredients(userIngredients);
    const userSet = expand(names);
    const userWeight = weighted(names) || 1;
    const scored = [];
    for (const idx of candidates(names)) {
      const d = drinks[idx].set;
      const have = [...d].filter((i) => userSet.has(i));
      const used = new Set(have.map((i) => source(i, names)));
      const coverage = weighted(have) / (weighted(d) || 1);
      const use = weighted(used) / userWeight;
      const similarity = 0.75 * coverage + 0.25 * use;
      if (similarity >= MIN_SIMILARITY) scored.push([similarity, d.size - have.length, idx]);
    }
    scored.sort((a, b) => round(b[0], 9) - round(a[0], 9) || a[1] - b[1] || a[2] - b[2]);
    const results = scored.slice(0, MAX_RESULTS)
      .map(([sim, , idx]) => drinkResult(idx, names, typed, scores, sim));
    return { similar_drinks: results, summary: summarize(results), best_guess: names, corrections };
  }

  // Drinks you can make with nothing but what you listed.
  function exactMatch(userIngredients) {
    const { names, typed, scores, corrections } = resolveUserIngredients(userIngredients);
    const userSet = expand(names);
    const ids = candidates(names).filter((i) => [...drinks[i].set].every((x) => userSet.has(x)));
    ids.sort((a, b) => drinks[b].set.size - drinks[a].set.size
      || weighted(drinks[b].set) - weighted(drinks[a].set) || a - b);
    const results = ids.map((idx) => drinkResult(idx, names, typed, scores,
      drinks[idx].set.size / Math.max(names.length, 1)));
    return { similar_drinks: results, summary: summarize(results), best_guess: names, corrections };
  }

  // Ingredients ranked by how many drinks they'd let you make right away;
  // drinks that would then be one or two ingredients away only break ties.
  function suggestNext(currentIngredients, topN = 5) {
    const { names, typed, scores } = resolveUserIngredients(currentIngredients);
    const userSet = expand(names);
    const unlocks = new Map(); const near = new Map(); const nearIds = new Map();
    const push = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
    for (const idx of candidates(names)) {
      const missing = [...drinks[idx].set].filter((i) => !userSet.has(i));
      if (missing.length === 1) push(unlocks, missing[0], idx);
      else if (missing.length === 2 || missing.length === 3) {
        const share = missing.length === 2 ? 0.35 : 0.1;
        for (const ing of missing) {
          near.set(ing, (near.get(ing) || 0) + share);
          push(nearIds, ing, idx);
        }
      }
    }
    const raw = new Map();
    for (const ing of new Set([...unlocks.keys(), ...near.keys()])) {
      raw.set(ing, (unlocks.get(ing) || []).length + 0.1 * (near.get(ing) || 0));
    }
    if (!raw.size) return [];
    const top = Math.max(...raw.values());
    const ranked = [...raw.keys()].sort((a, b) => raw.get(b) - raw.get(a) || (a < b ? -1 : 1)).slice(0, topN);
    return ranked.map((ing) => {
      const ids = unlocks.get(ing) || nearIds.get(ing) || [];
      const withIt = [...names, ing];
      const withSet = expand(withIt);
      const examples = ids.slice(0, 5).map((idx) => {
        const d = drinks[idx].set;
        const sim = weighted([...d].filter((i) => withSet.has(i))) / (weighted(d) || 1);
        const r = drinkResult(idx, withIt, typed, scores, sim);
        r.ingredient_matches.forEach((m) => {
          if (m.matched_ingredient === ing) m.original_user_ingredient = '(Suggested)';
        });
        return r;
      });
      return {
        ingredient: ing,
        score: round(raw.get(ing) / top, 2),
        unlocks: (unlocks.get(ing) || []).length,
        matching_drinks: examples,
      };
    });
  }

  // -------------------------------------------------------------------------
  // Free-text search ("something fruity and light with gin, no egg")

  const FLAVOR_WORDS = {
    sweet: 'sweet', dessert: 'sweet', sugary: 'sweet',
    sour: 'sour', tart: 'sour', citrusy: 'sour', zesty: 'sour', tangy: 'sour',
    bitter: 'bitter', aperitivo: 'bitter',
    spicy: 'spicy', hot: 'spicy', warming: 'spicy', gingery: 'spicy',
    herbal: 'herbal', minty: 'herbal', fresh: 'herbal', botanical: 'herbal',
    savory: 'savory', savoury: 'savory', salty: 'savory', smoky: 'savory',
    fruity: 'fruity', tropical: 'fruity', juicy: 'fruity', berry: 'fruity', summery: 'fruity',
    creamy: 'creamy', rich: 'creamy', silky: 'creamy', frothy: 'creamy',
    // Portuguese (accents are removed before matching)
    doce: 'sweet', adocicado: 'sweet', adocicada: 'sweet', sobremesa: 'sweet',
    azedo: 'sour', azeda: 'sour', citrico: 'sour', citrica: 'sour', acido: 'sour', acida: 'sour',
    amargo: 'bitter', amarga: 'bitter',
    picante: 'spicy', apimentado: 'spicy', apimentada: 'spicy',
    herbal: 'herbal', herbaceo: 'herbal', mentolado: 'herbal', mentolada: 'herbal', fresco: 'herbal', fresca: 'herbal',
    salgado: 'savory', salgada: 'savory', defumado: 'savory', defumada: 'savory',
    frutado: 'fruity', frutada: 'fruity', frutal: 'fruity', frutas: 'fruity', tropical: 'fruity', tropicais: 'fruity',
    cremoso: 'creamy', cremosa: 'creamy', encorpado: 'creamy', encorpada: 'creamy',
  };
  const STRENGTH_WORDS = {
    strong: 'strong', boozy: 'strong', stiff: 'strong', stirred: 'strong', 'spirit-forward': 'strong',
    light: 'light', refreshing: 'light', easy: 'light', low: 'light', long: 'light',
    sessionable: 'light', tall: 'light', fizzy: 'light', bubbly: 'light',
    lighter: 'light', weaker: 'light', stronger: 'strong',
    forte: 'strong', fortes: 'strong', alcoolico: 'strong', alcoolica: 'strong',
    leve: 'light', leves: 'light', suave: 'light', refrescante: 'light', fraco: 'light', fraca: 'light',
    longo: 'light', gaseificado: 'light', borbulhante: 'light',
  };
  // Words that point at ingredients without requiring them: they add a bonus.
  const HINT_WORDS = {
    tropical: ['pineapple juice', 'pineapple', 'passion fruit juice', 'passion fruit syrup', 'mango puree',
      'coconut liqueur', 'cream of coconut', 'guava juice', 'orgeat syrup', 'falernum'],
    tiki: ['pineapple juice', 'orgeat syrup', 'falernum', 'passion fruit syrup', 'rum', 'allspice dram'],
    smoky: ['mezcal'],
    minty: ['mint leaves', 'creme de menthe'],
    chocolate: ['creme de cacao'],
    berry: ['raspberries', 'strawberries', 'blackberries', 'blueberries', 'raspberry liqueur',
      'creme de cassis', 'blackberry liqueur'],
    fizzy: ['soda water', 'sparkling wine', 'tonic water', 'ginger beer'],
    bubbly: ['sparkling wine'],
    defumado: ['mezcal'],
    defumada: ['mezcal'],
    mentolado: ['mint leaves', 'creme de menthe'],
    chocolate: ['creme de cacao'],
    borbulhante: ['soda water', 'sparkling wine', 'tonic water', 'ginger beer'],
    gaseificado: ['soda water', 'tonic water'],
  };
  const NEGATED = new RegExp(
    "(?:no|without|not|except|avoid|hate|allergic to|nothing with|sem|nada de|nao|exceto|evitar|alergia a|alergico a)"
    + "\\s+([a-z0-9'& -]+?)"
    + '(?=,|\\.|;|\\band\\b|\\bbut\\b|\\bwith\\b|\\be\\b|\\bmas\\b|\\bcom\\b|$)', 'g');
  const STOPWORDS = new Set(('a an and or the with something some drink drinks cocktail cocktails i want like '
    + 'me for please make can you give that is but more less very really kind of '
    + 'made using use any have got '
    + 'um uma algo algum alguma com e ou de do da dos das o os as drinque drinques coquetel coqueteis '
    + 'quero gostaria tipo como mas mais menos muito bem pra para por favor que eu tenho tem usando '
    + 'parecido parecida igual ao na no em feito feita bebida').split(' '));
  const has = (obj, k) => Object.prototype.hasOwnProperty.call(obj, k);

  // Long, non-alcoholic fillers make a drink light; without them (and without
  // citrus or dairy) a drink is spirit-forward.
  const LONG_MIXERS = new Set(['soda water', 'tonic water', 'ginger beer', 'ginger ale', 'cola', 'lemonade',
    'sparkling wine', 'beer', 'cider', 'grapefruit soda', 'bitter lemon', 'cream soda', 'coconut water', 'tea',
    'orange juice', 'pineapple juice', 'cranberry juice', 'apple juice', 'grapefruit juice', 'tomato juice',
    'pomegranate juice', 'passion fruit juice', 'pear juice', 'mandarin juice', 'guava juice']);
  const SOFTENERS = new Set(['lemon juice', 'lime juice', 'cream', 'egg',
    'cream of coconut', 'coconut milk', 'ice cream', 'milk', 'coffee']);

  function drinkStrength(ingredients) {
    if (ingredients.some((i) => LONG_MIXERS.has(i))) return 'light';
    if (ingredients.some((i) => SOFTENERS.has(i))) return 'medium';
    return 'strong';
  }

  // Base drink names ("negroni", "moscow mule") -> ingredients, longest first.
  const drinkNames = (() => {
    const idxs = drinks.map((_, i) => i).sort((a, b) => drinks[a].name.length - drinks[b].name.length || a - b);
    const out = new Map();
    for (const i of idxs) {
      const base = drinks[i].name.replace(/\s*\([^)]*\)|\s+cocktail$|^the\s+/g, '').trim();
      if (base.length >= 4 && !out.has(base) && !allIngredients.has(base) && !STOPWORDS.has(base)
          && !has(FLAVOR_WORDS, base) && !has(STRENGTH_WORDS, base)) out.set(base, drinks[i].ingredients);
    }
    return [...out].sort((a, b) => b[0].length - a[0].length);
  })();
  const drinkNameSet = new Set(drinkNames.map(([b]) => b));

  // Several words must be a known name or alias; the looser naming rules only
  // apply to single words, so "refreshing tequila cocktail" doesn't swallow "tequila".
  function matchIngredient(phrase) {
    const p = plain(phrase);
    if (!p || STOPWORDS.has(p) || has(FLAVOR_WORDS, p) || has(STRENGTH_WORDS, p) || has(HINT_WORDS, p)) return null;
    const [std, , kind] = resolve(p);
    if (kind === 'exact' || (kind === 'alias' && (!p.includes(' ') || aliases.has(p)))) return std;
    if (kind === 'brand' && !drinkNameSet.has(p)) return std;
    return null;
  }

  function findIngredients(text) {
    const words = text.match(/[a-z0-9'&-]+/g) || [];
    const found = [];
    let i = 0;
    while (i < words.length) {
      let matched = false;
      for (const size of [4, 3, 2, 1]) {
        if (i + size > words.length) continue;
        const std = matchIngredient(words.slice(i, i + size).join(' '));
        if (std) {
          if (!found.includes(std)) found.push(std);
          i += size;
          matched = true;
          break;
        }
      }
      if (!matched) i += 1;
    }
    return found;
  }

  function findDrinkReference(text) {
    for (const [base, ingredients] of drinkNames) {
      if (text.includes(base) && new RegExp(`(?<![a-z])${escapeRegExp(base)}(?![a-z])`).test(text)) {
        return [base, ingredients];
      }
    }
    return [null, []];
  }

  function parseQuery(query) {
    let text = plain(query);
    const exclude = [];
    for (const m of text.matchAll(NEGATED)) exclude.push(...findIngredients(m[1]));
    let rest = text.replace(NEGATED, ' ');

    const words = rest.match(/[a-z-]+/g) || [];
    const flavors = [...new Set(words.filter((w) => has(FLAVOR_WORDS, w)).map((w) => FLAVOR_WORDS[w]))].sort();
    const strengths = words.filter((w) => has(STRENGTH_WORDS, w)).map((w) => STRENGTH_WORDS[w]);
    const hints = [...new Set(words.filter((w) => has(HINT_WORDS, w)).flatMap((w) => HINT_WORDS[w]))].sort();
    const [like, likeIngredients] = findDrinkReference(rest);
    if (like) rest = rest.replaceAll(like, ' ');
    const include = [];
    for (const i of [...likeIngredients, ...findIngredients(rest)]) {
      if (!exclude.includes(i) && !include.includes(i)) include.push(i);
    }
    return { include, exclude, flavors, strength: strengths[0] || 'any', hints, like };
  }

  function rank(filters) {
    const include = filters.include;
    const exclude = expand(filters.exclude);
    const includeSets = Object.fromEntries(include.map((i) => [i, expand([i])]));
    const { flavors, strength } = filters;
    const hints = expand(filters.hints || []);
    const flavorMembers = new Set(flavors.flatMap((f) => flavorMap[f] || []));

    let norm = 0;
    if (include.length) norm += 0.6;
    if (flavors.length) norm += 0.25;
    if (strength !== 'any') norm += 0.15;
    if (hints.size) norm += 0.2;
    if (!norm) return [];

    const scored = [];
    drinks.forEach((drink, idx) => {
      const d = drink.set;
      if ([...d].some((i) => exclude.has(i))) return;
      let score = 0;
      if (include.length) {
        const covered = include.filter((i) => [...d].some((x) => includeSets[i].has(x)));
        if (!covered.length) return;
        score += (0.6 * weighted(covered)) / weighted(include);
      }
      const hits = [...d].filter((i) => flavorMembers.has(i)).length;
      if (flavors.length) {
        const profile = flavorProbabilities(drink.ingredients);
        const share = Math.min(1, flavors.reduce((s, f) => s + (profile[f] || 0), 0) * 1.5);
        score += 0.25 * (0.5 * share + 0.5 * Math.min(1, hits / 3));
      }
      if (strength !== 'any') score += 0.15 * (drinkStrength(drink.ingredients) === strength ? 1 : 0);
      const hintHits = [...d].filter((i) => hints.has(i)).length;
      if (hints.size) score += 0.2 * Math.min(1, hintHits / 2);
      if (filters.like && drink.name.startsWith(filters.like)) return; // not the drink they compared to
      // Ties: more flavor/hint hits first, then simpler recipes, then by name.
      scored.push([round(score / norm, 4), hits, hintHits, d.size, drink.name, idx]);
    });
    scored.sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2] || a[3] - b[3]
      || (a[4] < b[4] ? -1 : a[4] > b[4] ? 1 : 0));

    return scored.slice(0, MAX_SEARCH_RESULTS).map(([score, , , , , idx]) => {
      const r = drinkResult(idx, include, {}, {}, score);
      r.missing_ingredients = null; // we don't know the user's bar here
      r.missing_count = null;
      r.strength = drinkStrength(r.ingredients);
      return r;
    });
  }

  function search(query) {
    const filters = parseQuery(query);
    return { filters, similar_drinks: rank(filters) };
  }

  // ---- recommendations from saved drinks --------------------------------
  const byName = new Map();
  drinks.forEach((d, i) => { if (!byName.has(d.name)) byName.set(d.name, i); });

  // Ingredient vector with rare ingredients weighing more, scaled to length 1.
  function unitVector(ingredients) {
    const v = new Map();
    let norm = 0;
    for (const i of ingredients) { const w = weight(i); v.set(i, w); norm += w * w; }
    norm = Math.sqrt(norm) || 1;
    for (const [k, w] of v) v.set(k, w / norm);
    return v;
  }
  const dot = (a, b) => { let s = 0; for (const [k, w] of a) if (b.has(k)) s += w * b.get(k); return s; };
  function flavorCosine(a, b) {
    let s = 0; let na = 0; let nb = 0;
    for (const f of Object.keys(a)) { s += a[f] * (b[f] || 0); na += a[f] ** 2; nb += (b[f] || 0) ** 2; }
    return na && nb ? s / Math.sqrt(na * nb) : 0;
  }
  const setKey = (ingredients) => [...ingredients].sort().join('|');
  const baseOf = (name) => name.replace(/\s*\([^)]*\)|\s+cocktail$|^the\s+/g, '').trim();
  const wordRe = (b) => new RegExp(`(?<![a-z])${escapeRegExp(b)}(?![a-z])`);

  // Drinks like the saved ones. Each result says which saved drink it is
  // closest to (`because`) and what they share. If the user's bar is given,
  // drinks they can (almost) make get a small boost and show what's missing.
  function recommend(savedNames, barIngredients = [], topN = 12) {
    const saved = [...new Set(savedNames)].map((n) => byName.get(n)).filter((i) => i !== undefined);
    if (!saved.length) return [];

    // Taste profile: the average of the saved drinks' ingredient vectors.
    const savedVecs = saved.map((i) => unitVector(drinks[i].ingredients));
    const profile = new Map();
    for (const v of savedVecs) for (const [k, w] of v) profile.set(k, (profile.get(k) || 0) + w / saved.length);
    let pNorm = 0;
    for (const w of profile.values()) pNorm += w * w;
    pNorm = Math.sqrt(pNorm) || 1;

    const savedFlavor = Object.fromEntries(Object.keys(flavorMap).map((f) => [f, 0]));
    for (const i of saved) {
      const fp = flavorProbabilities(drinks[i].ingredients);
      for (const f of Object.keys(savedFlavor)) savedFlavor[f] += (fp[f] || 0) / saved.length;
    }

    const { names: bar, typed, scores } = resolveUserIngredients(barIngredients);
    const barSet = expand(bar);
    const useBar = bar.length > 0;

    const ids = new Set();
    for (const ing of profile.keys()) (index.get(ing) || []).forEach((i) => ids.add(i));
    const skip = new Set(saved);

    const scored = [];
    for (const idx of ids) {
      if (skip.has(idx)) continue;
      const d = drinks[idx];
      const v = unitVector(d.ingredients);
      const ingSim = dot(v, profile) / pNorm;
      if (ingSim < 0.15) continue;
      const flavorSim = flavorCosine(savedFlavor, flavorProbabilities(d.ingredients));
      let score = 0.8 * ingSim + 0.2 * flavorSim;
      if (useBar) {
        const have = d.ingredients.filter((i) => barSet.has(i));
        score = 0.85 * score + 0.15 * (weighted(have) / (weighted(d.ingredients) || 1));
      }
      scored.push([score, d.ingredients.length, d.name, idx, v]);
    }
    scored.sort((a, b) => b[0] - a[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0));

    // Spread the picks: skip recipes with the same ingredients as one already
    // shown, share the list across the saved drinks, and allow at most two
    // renamed versions of a saved drink ("vanilla espresso martini"). Picks
    // held back by the last two rules only fill up a short list.
    const seenSets = new Set(saved.map((i) => setKey(drinks[i].ingredients)));
    const perAnchor = Math.ceil(topN / saved.length) + 1;
    const anchorCount = new Map();
    const bases = new Set();
    for (const i of saved) {
      const name = drinks[i].name;
      bases.add(baseOf(name));
      // Known drink names inside it too: "aged negroni" -> "negroni".
      for (const [b] of drinkNames) if (name.includes(b) && wordRe(b).test(name)) bases.add(b);
    }
    const savedBases = [...bases].filter((b) => b.length >= 4).map((b) => [b, wordRe(b)]);
    const variantCount = new Map();

    const out = [];
    const overflow = [];
    const take = (idx, score, anchor) => {
      const r = drinkResult(idx, bar, typed, scores, Math.min(1, score));
      if (!useBar) { r.missing_ingredients = null; r.missing_count = null; }
      r.because = drinks[anchor].name;
      r.shared = drinks[idx].ingredients.filter((i) => drinks[anchor].set.has(i));
      r.strength = drinkStrength(r.ingredients);
      out.push(r);
    };
    for (const [score, , , idx, v] of scored) {
      if (out.length >= topN) break;
      const key = setKey(drinks[idx].ingredients);
      if (seenSets.has(key)) continue;
      seenSets.add(key);
      let best = 0; let bestSim = -1;
      savedVecs.forEach((sv, j) => { const s = dot(v, sv); if (s > bestSim) { bestSim = s; best = j; } });
      const anchor = saved[best];
      const variantOf = savedBases.filter(([, re]) => re.test(drinks[idx].name)).map(([b]) => b);
      if ((anchorCount.get(anchor) || 0) >= perAnchor
          || variantOf.some((b) => (variantCount.get(b) || 0) >= 2)) {
        // Other drinks fill up before more renamed versions do.
        if (overflow.length < 3 * topN) overflow.push([idx, score, anchor, variantOf.length > 0]);
        continue;
      }
      variantOf.forEach((b) => variantCount.set(b, (variantCount.get(b) || 0) + 1));
      anchorCount.set(anchor, (anchorCount.get(anchor) || 0) + 1);
      take(idx, score, anchor);
    }
    overflow.sort((a, b) => a[3] - b[3]);
    for (const [idx, score, anchor] of overflow) { if (out.length >= topN) break; take(idx, score, anchor); }
    out.sort((a, b) => b.similarity - a.similarity);
    return out;
  }

  return {
    vocabList, drinkCount: drinks.length,
    suggest, exactMatch, suggestNext, search, recommend,
    resolve, canonical, plain, // exposed for testing
  };
}
