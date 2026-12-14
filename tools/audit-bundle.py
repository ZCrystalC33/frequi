"""Audit the built bundle for English strings that should have been translated.

Looks at dist/assets/*.js and reports catalogue entries that still appear as
standalone string literals. Each survivor needs a reason: either it is a
logic value (metric:, key:) that MUST stay English, or it is a missed
translation.
"""
import json
import os
import re
import sys

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# argv[1] overrides the bundle directory (e.g. a build with --outDir dist2).
DIST = sys.argv[1] if len(sys.argv) > 1 else os.path.join(BASE, "dist", "assets")
TABLE = os.path.join(BASE, "i18n", "zh-TW.json")

table = json.load(open(TABLE, encoding="utf-8"))

blob = []
for fn in os.listdir(DIST):
    if fn.endswith(".js"):
        blob.append(open(os.path.join(DIST, fn), encoding="utf-8", errors="replace").read())
blob = "\n".join(blob)

# Strings that are legitimately identifiers, not prose.
IDENTIFIER_OK = {
    "Profit factor",  # accessorKey for the KPI table
    "Spot",           # display label, but also a market type value
    "Pair",           # also a table column accessor
    "Type",
    "Strategy",
    "Timeframe",
    "Model",
    "Identifier",
    "Price",
    "Profit",
    "Trades",
    "Trade",
    "History",
    "Offline",
    "Live",
    "Dry",
    "Balance",
    "Amount",
    "Stake",
    "Direction",
    "Entry tag",
    "Close Rate",
    "Open Rate",
    "Total Profit",
    "Realized Profit",
    # Compared against at runtime to detect the backend's dry-run note; the
    # rendered text is the translation, this literal is the comparison value.
    "Simulated balances",
}

survivors = []
for s in table:
    if len(s) < 4:
        continue
    if f'"{s}"' in blob or f"'{s}'" in blob or f':"{s}"' in blob or f":'{s}'" in blob:
        survivors.append(s)

print(f"table entries : {len(table)}")
print(f"survivors     : {len(survivors)}")
print()

unexpected = [s for s in survivors if s not in IDENTIFIER_OK]
known = [s for s in survivors if s in IDENTIFIER_OK]

print(f"=== identifiers (intentionally English) : {len(known)} ===")
for s in sorted(known):
    print(f"  {s!r}")
print()
print(f"=== possibly missed translations          : {len(unexpected)} ===")
for s in sorted(unexpected):
    print(f"  {s!r}")
