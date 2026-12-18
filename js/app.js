// Page state and actions for Alpine.js (x-data="drinkApp()").
// The matching engine (js/engine.js) loads in the background; window.engineReady
// resolves with it. Text and names go through I18N for English/Portuguese.
window.drinkApp = function () {
  const BOOKMARKS_KEY = 'drinkBookmarks_v2';
  const normalize = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  return {
    // language
    lang: window.I18N.detectLang(),
    tr: window.I18N.translator('en', null),

    // state
    tab: 'search',
    ready: false,
    loadError: false,
    vocab: [],
    bookmarks: [],
    ingredientTags: [],
    searchResults: [],
    summary: null,
    resultMode: 'bar', // 'bar' or 'describe'
    best_guess: [],
    corrections: [],
    loading: false,
    loadingNext: false,
    exactMatch: false,
    nextSuggestions: [],
    expandedSuggestion: null,
    describeOpen: false,
    nlQuery: '',
    nlFilters: null,
    nlLoading: false,
    sortOrder: 'match',
    hasSearched: false,
    acSuggestions: [],
    acIndex: -1,
    acOpen: false,
    recs: [],
    recLimit: 6,

    async init() {
      try {
        this.bookmarks = JSON.parse(localStorage.getItem(BOOKMARKS_KEY) || '[]');
      } catch (e) { this.bookmarks = []; }
      await this.setLang(this.lang, false);
      try {
        const engine = await window.engineReady;
        this.vocab = engine.vocabList;
        this.ready = true;
        this.refreshRecs();
      } catch (e) {
        console.error(e);
        this.loadError = true;
      }
    },

    // ---- language ---------------------------------------------------------
    async setLang(lang, remember = true) {
      this.lang = lang;
      if (remember) { try { localStorage.setItem('lang', lang); } catch (e) { /* ignore */ } }
      document.documentElement.lang = lang === 'pt' ? 'pt-BR' : 'en';
      const data = lang === 'pt' ? await window.I18N.loadPortuguese() : null;
      this.tr = window.I18N.translator(lang, data);
      window.dispatchEvent(new CustomEvent('langchange', { detail: lang }));
    },
    t(key, ...args) { return this.tr.t(key, ...args); },
    ing(name) { return this.tr.ingredient(name); },

    // ---- autocomplete -----------------------------------------------------
    acPool() {
      // Suggest names in the current language; selecting one adds that name.
      const names = this.vocab.map((v) => this.ing(v));
      return [...new Set(names)];
    },
    acInput(e) {
      const val = normalize(e.target.value.trim());
      if (!val) { this.acSuggestions = []; this.acOpen = false; this.acIndex = -1; return; }
      const taken = new Set(this.ingredientTags.map(normalize));
      const pool = this.acPool().filter((i) => normalize(i).includes(val) && !taken.has(normalize(i)));
      // Names that start with what was typed come first.
      pool.sort((a, b) => (normalize(b).startsWith(val) - normalize(a).startsWith(val)) || a.length - b.length);
      this.acSuggestions = pool.slice(0, 8);
      this.acIndex = -1;
      this.acOpen = this.acSuggestions.length > 0;
    },
    acKeydown(e) {
      if (!this.acOpen) { this.addIngredientTag(e); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); this.acIndex = Math.min(this.acIndex + 1, this.acSuggestions.length - 1); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); this.acIndex = Math.max(this.acIndex - 1, -1); return; }
      if (e.key === 'Escape') { this.acOpen = false; this.acIndex = -1; return; }
      if ((e.key === 'Enter' || e.key === ',') && this.acIndex >= 0) {
        e.preventDefault();
        this.acSelect(this.acSuggestions[this.acIndex]);
        return;
      }
      this.addIngredientTag(e);
    },
    acSelect(ingredient) {
      this.addTag(ingredient);
      const el = document.getElementById('ingredients');
      if (el) el.value = '';
      this.acClose();
      this.searchDrinks();
    },
    acClose() { this.acSuggestions = []; this.acOpen = false; this.acIndex = -1; },

    // ---- ingredients ------------------------------------------------------
    addTag(name) {
      const v = (name || '').trim().toLowerCase();
      if (v && !this.ingredientTags.map(normalize).includes(normalize(v))) this.ingredientTags.push(v);
      this.nextSuggestions = [];
      this.expandedSuggestion = null;
    },
    addIngredientTag(e) {
      if (e.key === 'Enter' || e.key === ',') {
        e.preventDefault();
        this.addTag(e.target.value);
        e.target.value = '';
        this.acClose();
        this.searchDrinks();
      }
    },
    removeIngredientTag(index) {
      this.ingredientTags.splice(index, 1);
      this.nextSuggestions = [];
      this.expandedSuggestion = null;
      if (this.ingredientTags.length === 0) this.clearAll();
      else this.searchDrinks();
    },
    tagLabel(tag) { return this.ing(tag); },
    clearAll() {
      this.ingredientTags = [];
      this.searchResults = [];
      this.summary = null;
      this.nlFilters = null;
      this.hasSearched = false;
      this.corrections = [];
      this.best_guess = [];
      this.nextSuggestions = [];
      this.expandedSuggestion = null;
    },
    applyCorrections() {
      this.ingredientTags = [...this.best_guess];
      this.searchDrinks();
    },

    // ---- searching --------------------------------------------------------
    async searchDrinks() {
      const el = document.getElementById('ingredients');
      if (el && el.value.trim()) { this.addTag(el.value); el.value = ''; }
      if (!this.ingredientTags.length) return;
      this.loading = true;
      this.hasSearched = true;
      try {
        const engine = await window.engineReady;
        const data = this.exactMatch ? engine.exactMatch(this.ingredientTags) : engine.suggest(this.ingredientTags);
        this.resultMode = 'bar';
        this.nlFilters = null;
        this.summary = data.summary || null;
        this.searchResults = data.similar_drinks;
        this.best_guess = data.best_guess || [];
        this.corrections = data.corrections || [];
        this.revealResults();
      } catch (err) {
        console.error(err);
      } finally {
        this.loading = false;
      }
    },
    async describeSearch() {
      const q = this.nlQuery.trim();
      if (!q) return;
      this.nlLoading = true;
      this.hasSearched = true;
      try {
        const engine = await window.engineReady;
        const data = engine.search(q);
        this.resultMode = 'describe';
        this.nlFilters = data.filters;
        this.summary = null;
        this.corrections = [];
        this.searchResults = data.similar_drinks || [];
        this.revealResults();
      } catch (err) {
        console.error(err);
      } finally {
        this.nlLoading = false;
      }
    },
    async suggestNextIngredient() {
      const el = document.getElementById('ingredients');
      if (el && el.value.trim()) { this.addTag(el.value); el.value = ''; }
      if (!this.ingredientTags.length) return;
      this.loadingNext = true;
      this.nextSuggestions = [];
      this.expandedSuggestion = null;
      try {
        const engine = await window.engineReady;
        this.nextSuggestions = engine.suggestNext(this.ingredientTags, 5);
        this.$nextTick(() => this.scrollIntoViewIfNeeded(document.getElementById('next-panel')));
      } catch (err) {
        console.error(err);
      } finally {
        this.loadingNext = false;
      }
    },
    addSuggested(suggestion) {
      this.addTag(suggestion.ingredient);
      this.searchDrinks();
    },
    toggleSuggestion(index) {
      this.expandedSuggestion = this.expandedSuggestion === index ? null : index;
    },
    // Scroll to the results only when they start below most of the screen.
    revealResults() {
      this.$nextTick(() => this.scrollIntoViewIfNeeded(document.getElementById('results')));
    },
    scrollIntoViewIfNeeded(el) {
      if (!el) return;
      const top = el.getBoundingClientRect().top;
      if (top > window.innerHeight * 0.6 || top < 0) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    },

    // ---- results ----------------------------------------------------------
    sortedResults() {
      if (this.sortOrder === 'alpha') return [...this.searchResults].sort((a, b) => a.name.localeCompare(b.name));
      if (this.sortOrder === 'alpha-desc') return [...this.searchResults].sort((a, b) => b.name.localeCompare(a.name));
      return this.searchResults;
    },
    // One chip per drink ingredient: have / missing / neutral (description search).
    chips(drink) {
      const have = new Map((drink.ingredient_matches || []).map((m) => [m.matched_ingredient, m]));
      const missing = new Set(drink.missing_ingredients || []);
      return drink.ingredients.map((name) => {
        const m = have.get(name);
        const typed = m && m.user_ingredient && normalize(m.user_ingredient) !== normalize(name)
          && normalize(m.user_ingredient) !== normalize(this.ing(name)) ? m.user_ingredient : null;
        return {
          name,
          label: this.ing(name),
          state: m ? 'have' : missing.has(name) ? 'missing' : 'neutral',
          title: typed ? `${this.t('you_typed')}: ${typed}` : '',
        };
      });
    },
    // Flavor profile as a thin stacked bar plus the top flavors.
    flavorSegments(flavors) {
      return Object.entries(flavors || {})
        .filter(([, v]) => v > 0.05)
        .sort((a, b) => b[1] - a[1])
        .map(([f, v]) => ({ f, v, label: this.tr.flavor(f), color: this.flavorColor(f) }));
    },
    flavorColor(f) {
      return {
        sweet: '#f472b6', sour: '#facc15', bitter: '#ef4444', spicy: '#fb923c',
        herbal: '#22c55e', savory: '#60a5fa', fruity: '#c084fc', creamy: '#e5d3b3',
      }[f] || '#94a3b8';
    },
    recipeText(drink) { return this.tr.recipe(drink.recipe); },
    recipeMeta(drink) {
      return [
        drink.glass ? `${this.t('glass')}: ${this.tr.glass(drink.glass)}` : '',
        drink.garnish ? `${this.t('garnish')}: ${this.tr.garnish(drink.garnish)}` : '',
      ].filter(Boolean).join(' · ');
    },

    // ---- bookmarks --------------------------------------------------------
    toggleBookmark(drink) {
      if (!drink || !drink.name) return;
      const i = this.bookmarks.findIndex((b) => b.name === drink.name);
      if (i > -1) this.bookmarks.splice(i, 1); else this.bookmarks.push(drink);
      this.saveBookmarks();
      this.refreshRecs();
    },
    isBookmarked(name) { return this.bookmarks.some((b) => b.name === name); },
    clearBookmarks() { this.bookmarks = []; this.saveBookmarks(); this.refreshRecs(); },
    openSaved() { this.tab = 'bookmarks'; this.refreshRecs(); },

    // ---- recommendations from saved drinks --------------------------------
    // Uses the ingredients in "Your bar" too, if any, to show what's missing.
    async refreshRecs() {
      if (!this.bookmarks.length) { this.recs = []; return; }
      try {
        const engine = await window.engineReady;
        this.recs = engine.recommend(this.bookmarks.map((b) => b.name), this.ingredientTags, 18);
      } catch (err) {
        console.error(err);
        this.recs = [];
      }
    },
    visibleRecs() { return this.recs.slice(0, this.recLimit); },
    // Without a bar, ingredients shared with the saved drink are highlighted.
    recChips(drink) {
      if (drink.missing_ingredients) return this.chips(drink);
      const shared = new Set(drink.shared || []);
      return drink.ingredients.map((name) => ({
        name, label: this.ing(name), state: shared.has(name) ? 'shared' : 'neutral', title: '',
      }));
    },
    saveBookmarks() {
      try { localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(this.bookmarks)); } catch (e) { /* ignore */ }
    },
  };
};
