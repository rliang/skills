#!/usr/bin/env bash
# Creates (or refreshes) a data-flow graph project from the skill's template.
#   new-project.sh <dest-dir> <file-name> "<title>"      new project, then npm ci
#   new-project.sh --update <dest-dir>                    refresh the app code, keep src/data.ts
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
tpl="$here/template"

if [[ "${1:-}" == "--update" ]]; then
  dest="${2:?usage: new-project.sh --update <dest-dir>}"
  [[ -f "$dest/src/data.ts" ]] || { echo "no src/data.ts in $dest" >&2; exit 1; }
  for f in build.mjs tsconfig.json scripts/check.ts src/App.tsx src/css.d.ts src/elkPool.ts src/graph.ts src/main.tsx src/model.ts src/styles.css src/theme.ts; do
    cp "$tpl/$f" "$dest/$f"
  done
  # older projects had a separate CDN build; build.mjs is the CDN build now
  (cd "$dest" && rm -f build-cdn.mjs && npm pkg delete scripts.build:cdn >/dev/null 2>&1 || true)
  echo "refreshed app code in $dest (src/data.ts and package.json kept)"
  exit 0
fi

dest="${1:?usage: new-project.sh <dest-dir> <file-name> \"<title>\"}"
name="${2:?file name, e.g. payments-dataflow}"
title="${3:?title, e.g. \"myrepo · data flows\"}"
if [[ -e "$dest" && -n "$(ls -A "$dest" 2>/dev/null)" ]]; then
  echo "$dest exists and is not empty; use --update to refresh an existing project" >&2
  exit 1
fi
mkdir -p "$dest"
cp -R "$tpl/." "$dest/"
cd "$dest"
NAME="$name" TITLE="$title" node -e '
  const fs = require("fs");
  for (const f of ["package.json", "package-lock.json"]) {
    const j = JSON.parse(fs.readFileSync(f, "utf8"));
    j.name = process.env.NAME;
    if (f === "package.json") j.description = process.env.TITLE;
    else j.packages[""].name = process.env.NAME;
    fs.writeFileSync(f, JSON.stringify(j, null, 2) + "\n");
  }'
npm ci --no-audit --no-fund --loglevel=error
echo "created $dest: edit src/data.ts, then npm run check && npm run build"
