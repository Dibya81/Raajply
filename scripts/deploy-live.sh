#!/bin/bash
# Deploy to the real site: the factory app's function, then the existing `api` function, then the pages.
# The two functions go up separately: with no .env beside it, `api` keeps the settings it already has.
# Usage: scripts/deploy-live.sh [firebase account email]
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"; ENVF="$ROOT/.env.factory-live"; PROJECT=raajply-ac7ff
[ -s "$ENVF" ] || { echo "Missing .env.factory-live, see docs/FACTORY.md"; exit 1; }
OUT="$(mktemp -d)"; trap 'rm -rf "$OUT"' EXIT; mkdir "$OUT/a" "$OUT/b"
for d in a b; do git ls-files -co --exclude-standard | while read -r f; do [ -e "$f" ] && printf '%s\n' "$f"; done | tar -cf - -T - | tar -xf - -C "$OUT/$d"; ln -s "$ROOT/node_modules" "$OUT/$d/node_modules"; done
node -e 'const fs=require("fs"),d=process.argv[1],p=JSON.parse(fs.readFileSync(d+"/package.json")),c=JSON.parse(fs.readFileSync(d+"/firebase.json"));p.main="functions-factory.js";c.functions[0].codebase="factory";fs.writeFileSync(d+"/package.json",JSON.stringify(p));fs.writeFileSync(d+"/firebase.json",JSON.stringify(c))' "$OUT/a"
cp "$ENVF" "$OUT/a/.env"
ACC=(); [ -n "${1:-}" ] && ACC=(--account "$1")
(cd "$OUT/a" && firebase deploy --project "$PROJECT" ${ACC[@]+"${ACC[@]}"} --only functions:factory --non-interactive)
(cd "$OUT/b" && firebase deploy --project "$PROJECT" ${ACC[@]+"${ACC[@]}"} --only functions:default,hosting --non-interactive)
