#!/bin/sh
# Installs a new game server from a tar.gz on stdin (server.mjs + package.json), run as the forced command of the
# deploy key (CI) or by hand. Restarts the server only if something changed, so running games survive other
# deploys. Installed as /opt/driftline/deploy.sh by setup.sh.
set -eu
base=/opt/driftline
new=$base/app.new cur=$base/app
rm -rf "$new"
mkdir -p "$new"
tar -xzf - -C "$new"
[ -f "$new/server.mjs" ] && [ -f "$new/package.json" ] || { echo "bad bundle"; exit 1; }
if [ -d "$cur/node_modules" ] && cmp -s "$new/package.json" "$cur/package.json"; then
  cp -a "$cur/node_modules" "$new/"
else
  (cd "$new" && HOME=/tmp npm install --omit=dev --no-audit --no-fund --loglevel=error)
fi
changed=1
if [ -f "$cur/server.mjs" ] && cmp -s "$new/server.mjs" "$cur/server.mjs" && cmp -s "$new/package.json" "$cur/package.json"; then changed=0; fi
if [ $changed = 0 ]; then rm -rf "$new"; echo "unchanged: running games left alone"; exit 0; fi
rm -rf "$base/app.old"
[ -d "$cur" ] && mv "$cur" "$base/app.old"
mv "$new" "$cur"
systemctl restart driftline
sleep 2
curl -fsSk https://127.0.0.1/health && echo
