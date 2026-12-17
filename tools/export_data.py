"""Export the data and naming rules from the drink-suggester repo as JSON.

The Python repo stays the single source of truth: canonical.py's rules and
drinks_clean.csv are converted here, and the browser uses the JSON.

Usage: python tools/export_data.py ../drink-suggester
"""
import csv
import json
import os
import sys

src_repo = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else "../drink-suggester")
sys.path.insert(0, src_repo)
from src.utils import canonical  # noqa: E402

db = os.path.join(src_repo, "src", "database")
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")


def dump(name, obj):
    with open(os.path.join(out, name), "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))


with open(os.path.join(db, "drinks_clean.csv"), encoding="utf-8") as f:
    drinks = [[r["name"], r["ingredients"].split(", "), r["recipe"], r["garnish"], r["glass"]]
              for r in csv.DictReader(f)]
dump("drinks.json", drinks)

with open(os.path.join(db, "ingredient_aliases.json"), encoding="utf-8") as f:
    dump("aliases.json", json.load(f))
with open(os.path.join(db, "flavor_map.json"), encoding="utf-8") as f:
    dump("flavor_map.json", json.load(f))

dump("rules.json", {
    "drop": canonical.DROP.pattern,
    "brand_prefix": canonical.BRAND_PREFIX.pattern,
    "rules": canonical.RULES,
    "user_aliases": canonical.USER_ALIASES,
    "simplify": canonical.SIMPLIFY,
    "families": {k: sorted(v) for k, v in canonical.FAMILIES.items()},
})
print(f"{len(drinks)} drinks exported to {os.path.normpath(out)}")
