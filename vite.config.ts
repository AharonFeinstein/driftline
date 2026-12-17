/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { netVersion } from './scripts/netver.mjs';
import { version } from './scripts/version.mjs';

export default defineConfig({
  base: './',
  define: {
    // a fresh id per build: a saved game only restores into the same build (rules and ships change between builds)
    __BUILD_ID__: JSON.stringify(Date.now().toString(36)),
    __VERSION__: JSON.stringify(version()),
    // co-op: page and game server play together when this matches (scripts/netver.mjs)
    __NET_VERSION__: JSON.stringify(netVersion()),
  },
  build: { target: 'es2022', assetsInlineLimit: 0 },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
