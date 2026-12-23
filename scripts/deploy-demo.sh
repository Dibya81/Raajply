#!/bin/bash
# Deploy the public demo to https://raajply-demo.web.app. Never touches the live site, its function or Firestore.
# Usage: scripts/deploy-demo.sh [firebase account email]
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="$(mktemp -d)"
git ls-files -co --exclude-standard | tar -cf - -T - | tar -xf - -C "$OUT"
node -e 'const f=process.argv[1],p=require(f);p.main="functions-demo.js";require("fs").writeFileSync(f,JSON.stringify(p,null,2))' "$OUT/package.json"
ln -s "$PWD/node_modules" "$OUT/node_modules"
cd "$OUT"
firebase deploy --config firebase.demo.json --project raajply-ac7ff ${1:+--account "$1"} --only functions:demo,hosting --non-interactive
