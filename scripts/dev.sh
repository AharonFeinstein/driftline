#!/bin/sh
# The dev server, started without npm waiting around it (~36 MB) and with Node told to keep its memory small
# (~25-30 MB less, no slower in use; numbers in docs/HISTORY.md "Dev server memory"). `npm run dev` runs this too.
#   scripts/dev.sh [vite options, e.g. --port 5180 --strictPort]
cd "$(dirname "$0")/.." || exit 1
exec node --max-semi-space-size=2 --optimize-for-size --max-old-space-size=512 node_modules/vite/bin/vite.js "$@"
