# biritAI (web)

Find cocktails you can make with what you have. 6,700+ recipes, and everything runs in your browser: no server, no API keys. Hosted on GitHub Pages.

This is the static version of [drink-suggester](https://github.com/xavier-joao/drink-suggester) (the Flask app). The matching engine was ported to JavaScript and gives the same results.

## Features
- **Your bar:** list what you have and see what you can make now, what you're one ingredient away from, and how to make each drink (recipe, glass, garnish).
- **Suggest next:** the ingredients that would unlock the most new drinks.
- **Describe it:** search in plain words, e.g. "something fruity and light with gin, no egg" or "like a negroni but lighter".
- **Saved:** bookmark drinks (stored in your browser).
- **Recommended for you:** the Saved tab suggests drinks like the ones you saved: same key ingredients (rarer ones count more) and a similar flavor profile, each with the saved drink it's based on. If you've entered your bar, it also shows what you're missing.
- **English / Português:** switch language in the header. Ingredients, glasses, recipes and garnishes are all translated, and you can type ingredients in Portuguese ("limão", "gim", "açúcar") or describe a drink in Portuguese ("parecido com negroni mas mais leve, sem ovo").

Brands, synonyms and typos are understood: "Cointreau" → orange liqueur, "tanqueray" → gin, "simple syrup" → sugar syrup, "vodak" → vodka. A generic name like "rum" also matches white, dark or aged rum.

## Project structure
```
├── index.html            # The page (Alpine.js + Tailwind from CDNs)
├── js/engine.js          # Matching, suggest-next and free-text search
├── js/i18n.js            # UI strings (EN/PT) and the Portuguese translator
├── js/app.js             # Page logic (Alpine component)
├── data/
│   ├── drinks.json       # [name, ingredients, recipe, garnish, glass] per drink
│   ├── aliases.json      # Brand/original names -> standard ingredient names
│   ├── flavor_map.json   # Standard ingredients per flavor
│   ├── rules.json        # Naming rules, exported from canonical.py
│   └── i18n/             # Portuguese: pt_terms (ingredients, glasses, typing aliases),
│                         #   pt_recipes (per sentence), pt_garnish (per garnish part)
└── tools/export_data.py  # Regenerates data/ from the drink-suggester repo
```

## Run locally
The page loads JSON with `fetch`, so open it through a local server rather than as a file:
```
python -m http.server 8000
```
Then go to http://localhost:8000.

## Deploy on GitHub Pages
In the repository: **Settings → Pages → Build and deployment → Source: Deploy from a branch**, pick **main** and **/ (root)**, then **Save**. The site appears at `https://xavier-joao.github.io/biritAI-web/` after a minute or two.

## Updating the data
The data and naming rules come from the [drink-suggester](https://github.com/xavier-joao/drink-suggester) repo (`drinks_clean.csv`, `ingredient_aliases.json`, `flavor_map.json`, `canonical.py`). After changing them there, regenerate the JSON here (plain Python 3, no extra packages):
```
python tools/export_data.py ../drink-suggester
```
Recipes are translated sentence by sentence and garnishes part by part, so any new English sentence without a match in `data/i18n/` is simply shown in English until it's added.

## Using the engine from JavaScript
```js
import { loadEngine } from './js/engine.js';
const engine = await loadEngine('data/');

engine.suggest(['gin', 'cointreau', 'lemon']);      // ranked drinks, missing ingredients, summary
engine.exactMatch(['tequila', 'lime', 'cointreau']); // only drinks made from these
engine.suggestNext(['gin'], 5);                     // ingredients that unlock the most drinks
engine.search('like a negroni but lighter');        // free-text search
```
The results have the same shape as the Flask app's `/suggest`, `/suggest_next` and `/search` responses.
