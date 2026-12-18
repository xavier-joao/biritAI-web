// Interface text in English and Portuguese, plus helpers that translate
// ingredient names, glasses, garnishes and recipes when Portuguese is on.
// Loaded as a classic script before Alpine; exposes window.I18N.
(function () {
  const plural = (n, one, many) => (n === 1 ? one : many);

  const STRINGS = {
    en: {
      tagline: 'Cocktails from what you have',
      tab_search: 'Search',
      tab_saved: 'Saved',
      bar_title: 'Your bar',
      bar_hint: 'Add what you have, one at a time. Press Enter to add.',
      loading: 'Loading 6,700+ recipes…',
      load_error: "Couldn't load the recipes. Please refresh the page.",
      placeholder: 'type an ingredient, e.g. gin, lime, sugar',
      did_you_mean: 'Did you mean:',
      apply_all: 'Apply all',
      exact_only: 'Only drinks I can make with exactly these',
      search_btn: 'Search drinks',
      searching: 'Searching…',
      next_btn: 'What should I buy next?',
      thinking: 'Thinking…',
      clear: 'Clear ingredients',
      describe_open: 'Or describe what you want',
      describe_close: 'Hide description search',
      describe_ph: 'e.g. something fruity and light with gin, no egg',
      find: 'Find drinks',
      next_title: 'Add one of these to unlock more drinks',
      add: 'Add',
      unlocks: (n) => `unlocks ${n} new ${plural(n, 'drink', 'drinks')}`,
      closer: 'gets you closer to more drinks',
      see_drinks: 'See drinks',
      hide_drinks: 'Hide drinks',
      needs: 'needs',
      ready_with_it: 'ready with it',
      matches: 'Matches',
      found: (n) => `${n} ${plural(n, 'drink', 'drinks')} found`,
      none_found: 'No matches yet. Try staples like lime, sugar, vodka or gin.',
      start: 'Add ingredients above and tap Search drinks.',
      can_make: (n) => `${n} you can make now`,
      missing_one: (n) => `${n} missing just one ingredient`,
      understood: 'Understood as:',
      like_a: 'like a',
      with: 'with',
      without: 'no',
      exact_banner: 'Exact match: only drinks made entirely from your ingredients',
      match: 'match',
      ready: 'Ready to make',
      missing_n: (n) => `Missing ${n}`,
      light: 'Light', medium: 'Medium', strong: 'Strong',
      how_to: 'How to make it',
      glass: 'Glass',
      garnish: 'Garnish',
      you_typed: 'you typed',
      save: 'Save drink',
      remove: 'Remove',
      saved_title: 'Saved drinks',
      saved_count: (n) => `${n} saved`,
      clear_all: 'Clear all',
      saved_empty: 'Tap the bookmark on any drink to save it here.',
      recs_title: 'Recommended for you',
      recs_sub: (n) => `Based on your ${n} saved ${n === 1 ? 'drink' : 'drinks'}. Save more to sharpen it.`,
      recs_sub_bar: (n) => `Based on your ${n} saved ${n === 1 ? 'drink' : 'drinks'}, checked against your bar.`,
      because: 'Because you saved',
      show_more: 'Show more',
      recs_none: 'No close matches yet — try saving a few more drinks.',
      sort_match: '% Match',
      footer: 'Sip thoughtfully · biritAI',
      age_confirm: 'Please confirm your age to continue.',
      age_q: 'Are you 18 or older?',
      age_note: 'You must be of legal drinking age to use this app.',
      age_yes: 'Yes, I am',
      age_no: "No, I'm not",
    },
    pt: {
      tagline: 'Drinks com o que você tem',
      tab_search: 'Buscar',
      tab_saved: 'Salvos',
      bar_title: 'Seu bar',
      bar_hint: 'Adicione o que você tem, um por vez. Aperte Enter para adicionar.',
      loading: 'Carregando mais de 6.700 receitas…',
      load_error: 'Não foi possível carregar as receitas. Recarregue a página.',
      placeholder: 'digite um ingrediente, ex.: cachaça, limão, açúcar',
      did_you_mean: 'Você quis dizer:',
      apply_all: 'Aplicar todos',
      exact_only: 'Só drinks que dá para fazer apenas com estes',
      search_btn: 'Buscar drinks',
      searching: 'Buscando…',
      next_btn: 'O que comprar a seguir?',
      thinking: 'Pensando…',
      clear: 'Limpar ingredientes',
      describe_open: 'Ou descreva o que você quer',
      describe_close: 'Fechar busca por descrição',
      describe_ph: 'ex.: algo frutado e leve com gin, sem ovo',
      find: 'Encontrar drinks',
      next_title: 'Adicione um destes para liberar mais drinks',
      add: 'Adicionar',
      unlocks: (n) => `libera ${n} ${plural(n, 'drink novo', 'drinks novos')}`,
      closer: 'deixa você mais perto de outros drinks',
      see_drinks: 'Ver drinks',
      hide_drinks: 'Ocultar drinks',
      needs: 'falta',
      ready_with_it: 'pronto com ele',
      matches: 'Resultados',
      found: (n) => `${n} ${plural(n, 'drink encontrado', 'drinks encontrados')}`,
      none_found: 'Nenhum resultado ainda. Tente básicos como limão, açúcar, vodca ou cachaça.',
      start: 'Adicione ingredientes acima e toque em Buscar drinks.',
      can_make: (n) => `${n} dá para fazer agora`,
      missing_one: (n) => `${n} ${plural(n, 'falta', 'faltam')} só um ingrediente`,
      understood: 'Entendi:',
      like_a: 'parecido com',
      with: 'com',
      without: 'sem',
      exact_banner: 'Combinação exata: só drinks feitos inteiramente com seus ingredientes',
      match: 'compatível',
      ready: 'Dá para fazer',
      missing_n: (n) => `${plural(n, 'Falta', 'Faltam')} ${n}`,
      light: 'Leve', medium: 'Médio', strong: 'Forte',
      how_to: 'Como fazer',
      glass: 'Copo',
      garnish: 'Decoração',
      you_typed: 'você digitou',
      save: 'Salvar drink',
      remove: 'Remover',
      saved_title: 'Drinks salvos',
      saved_count: (n) => `${n} ${plural(n, 'salvo', 'salvos')}`,
      clear_all: 'Limpar tudo',
      saved_empty: 'Toque no marcador de qualquer drink para salvá-lo aqui.',
      recs_title: 'Recomendados para você',
      recs_sub: (n) => `Com base em ${n} ${plural(n, 'drink salvo', 'drinks salvos')}. Salve mais para refinar.`,
      recs_sub_bar: (n) => `Com base em ${n} ${plural(n, 'drink salvo', 'drinks salvos')}, comparando com o seu bar.`,
      because: 'Porque você salvou',
      show_more: 'Ver mais',
      recs_none: 'Ainda sem sugestões próximas — salve mais alguns drinks.',
      sort_match: '% Compatível',
      footer: 'Beba com moderação · biritAI',
      age_confirm: 'Confirme sua idade para continuar.',
      age_q: 'Você tem 18 anos ou mais?',
      age_note: 'É preciso ter a idade mínima legal para beber para usar este app.',
      age_yes: 'Sim, tenho',
      age_no: 'Não tenho',
    },
  };

  const SENTENCE_SPLIT = /(?<=[.!?])\s+/;
  // Keeps the separators so a translated garnish can be put back together.
  const GARNISH_SPLIT = /(\s*&\s*|\s*\+\s*|;\s*|,\s+(?=[A-Z]))/;
  const capFirst = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
  const lowFirst = (s) => (s ? s[0].toLowerCase() + s.slice(1) : s);

  function detectLang() {
    try {
      const saved = localStorage.getItem('lang');
      if (saved === 'en' || saved === 'pt') return saved;
    } catch (e) { /* storage unavailable */ }
    return (navigator.language || '').toLowerCase().startsWith('pt') ? 'pt' : 'en';
  }

  // Portuguese data, loaded once on first use. Missing files fall back to English.
  let ptData = null;
  async function loadPortuguese(base = 'data/i18n/') {
    if (ptData) return ptData;
    const get = (f) => fetch(base + f).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    const [terms, recipes, garnish] = await Promise.all(
      ['pt_terms.json', 'pt_recipes.json', 'pt_garnish.json'].map(get));
    ptData = {
      ingredients: terms.ingredients || {},
      glasses: terms.glasses || {},
      flavors: terms.flavors || {},
      recipes: recipes || {},
      garnish: garnish || {},
    };
    return ptData;
  }

  function translator(lang, data) {
    const pt = lang === 'pt' && data;
    const S = STRINGS[lang] || STRINGS.en;
    return {
      t(key, ...args) {
        const v = S[key] ?? STRINGS.en[key] ?? key;
        return typeof v === 'function' ? v(...args) : v;
      },
      ingredient: (name) => (pt && pt.ingredients[name]) || name,
      glass: (g) => (pt && pt.glasses[g]) || g,
      flavor: (f) => (pt && pt.flavors[f]) || capFirst(f),
      recipe(text) {
        if (!pt || !text) return text;
        return text.split(SENTENCE_SPLIT).map((s) => pt.recipes[s.trim()] || s).join(' ');
      },
      garnish(text) {
        if (!pt || !text) return text;
        const parts = text.split(GARNISH_SPLIT);
        let out = '';
        parts.forEach((part, i) => {
          if (i % 2 === 1) { // separator
            out += part.includes('&') || part.includes('+') ? ' e ' : part.includes(';') ? '; ' : ', ';
            return;
          }
          const key = capFirst(part.trim());
          const tr = pt.garnish[key] || part.trim();
          out += i === 0 ? tr : lowFirst(tr);
        });
        return out;
      },
    };
  }

  window.I18N = { STRINGS, detectLang, loadPortuguese, translator };
})();
