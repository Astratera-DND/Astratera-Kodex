#!/bin/sh
# Astratera Kodex - start without typing commands (macOS / Linux). Optional argument: a workspace folder.
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null 2>&1 || { echo "Node.js not found - install it from https://nodejs.org"; exit 1; }
[ -d node_modules/electron ] || npm install || exit 1
[ -d node_modules/path-browserify ] || npm install
# the package can be installed while its program file is missing (interrupted download): fetch it directly
[ -f node_modules/electron/path.txt ] || node node_modules/electron/install.js || exit 1
node scripts/build.js || exit 1
if [ -n "$1" ]; then exec npx electron . --workspace "$1"; else exec npx electron .; fi
