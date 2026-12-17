/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite';
import { version } from './scripts/version.mjs';

export default defineConfig(({ mode }) => {
  // co-op relay login (Metered TURN): from the environment (CI: repo secrets) or .env.local (gitignored), never
  // from the repo. Without it, co-op still works wherever the two devices can connect directly.
  const env = { ...loadEnv(mode, '.', 'DRIFTLINE_'), ...process.env };
  const relay = env.DRIFTLINE_RELAY_USER && env.DRIFTLINE_RELAY_PASS ? { user: env.DRIFTLINE_RELAY_USER, pass: env.DRIFTLINE_RELAY_PASS } : null;
  return {
  base: './',
  // a fresh id per build: a saved game only restores into the same build (rules and ships change between builds)
  define: { __BUILD_ID__: JSON.stringify(Date.now().toString(36)), __VERSION__: JSON.stringify(version()), __RELAY__: JSON.stringify(relay) },
  build: { target: 'es2022', assetsInlineLimit: 0 },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
  };
});
