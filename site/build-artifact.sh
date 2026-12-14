#!/bin/sh
# Copies the page into OUT as the private artifact serves it: the files GitHub Pages serves, with work in progress
# switched on (<html data-window>: the last sheets searched together, see site/page.js).
#   site/build-artifact.sh OUT
set -e
out=${1:?usage: site/build-artifact.sh OUT}
root=$(cd "$(dirname "$0")/.." && pwd)
rm -rf "$out"
mkdir -p "$out"
cd "$root"
cp LICENSE SVGnest-LICENSE.txt sparrow-LICENSE.txt THIRD-PARTY.md "$out"/
cp -r site "$out"/site
rm "$out"/site/build-artifact.sh
mkdir -p "$out"/src
cp -r src/*.js src/sparrow src/vendor "$out"/src/
sed 's|^<html lang="en">$|<html lang="en" data-window>|' index.html > "$out"/index.html
grep -q '<html lang="en" data-window>' "$out"/index.html || { echo "index.html: no <html lang=\"en\"> line to switch" >&2; exit 1; }
