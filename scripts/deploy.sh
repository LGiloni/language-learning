#!/usr/bin/env sh
# Build the app and publish app/dist to the gh-pages branch (GitHub Pages serves that branch).
# Usage (from the project root): sh scripts/deploy.sh
set -e
root=$(pwd)
(cd app && npm run build)
tmp=$(mktemp -d)
cp -r app/dist/. "$tmp"
touch "$tmp/.nojekyll"
cd "$tmp"
git init -q -b gh-pages
git add -A
git commit -q -m "Deploy app $(date -u +%Y-%m-%dT%H:%MZ)"
git push -q -f "$(cd "$root" && git remote get-url origin)" gh-pages
echo "Deployed. Live in a minute at https://lgiloni.github.io/language-learning/"
