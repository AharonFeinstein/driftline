/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { netVersion } from './scripts/netver.mjs';
import { version } from './scripts/version.mjs';

// a fresh id per build: a saved game only restores into the same build (rules and ships change between builds),
// and the page offers an update when the published version.json names another (src/app/update.ts)
const BUILD_ID = Date.now().toString(36), VERSION = version();

export default defineConfig({
  base: './',
  plugins: [{
    name: 'version-file',
    apply: 'build',
    generateBundle() { this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ id: BUILD_ID, version: VERSION }) }); },
  }],
  define: {
    __BUILD_ID__: JSON.stringify(BUILD_ID),
    __VERSION__: JSON.stringify(VERSION),
    // co-op: page and game server play together when this matches (scripts/netver.mjs)
    __NET_VERSION__: JSON.stringify(netVersion()),
  },
  build: { target: 'es2022', assetsInlineLimit: 0 },
  // whole-game simulations take a few seconds locally and more on GitHub's runners (the deploy runs verify first)
  test: { environment: 'node', include: ['tests/**/*.test.ts'], testTimeout: 20000 },
});
