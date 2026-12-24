#!/bin/sh
# The copy in daily use on this Mac, at http://localhost:5055. It runs outside
# Docker because containers on a Mac cannot reach USB printers.
#   ./live.sh         start it
#   npm run live      build and hand the running copy a new version; just refresh
cd "$(dirname "$0")" || exit 1
export LABEL_DATA="${LABEL_DATA:-$HOME/Library/Application Support/label-maker/labels}"
exec node --watch-path=live/main.mjs live/main.mjs
