#!/bin/sh
# Build the co-op game server and install it on the droplet (CI does this on every push to main; this is for by
# hand). Needs an ssh host alias or DEPLOY_SSH (e.g. "ssh -i key root@IP").
set -eu
cd "$(dirname "$0")/.."
npx vite build -c vite.server.config.ts --logLevel warn
v=$(node -p "require('./package.json').dependencies['node-datachannel'].replace(/^[\^~]/, '')")
printf '{ "name": "driftline-server", "private": true, "type": "module", "dependencies": { "node-datachannel": "%s" } }\n' "$v" > dist-server/package.json
tar -czf - -C dist-server server.mjs package.json | ${DEPLOY_SSH:-ssh driftline} /opt/driftline/deploy.sh
