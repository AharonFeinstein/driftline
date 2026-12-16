/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { version } from './scripts/version.mjs';

export default defineConfig({
  base: './',
  // a fresh id per build: a saved game only restores into the same build (rules and ships change between builds)
  define: { __BUILD_ID__: JSON.stringify(Date.now().toString(36)), __VERSION__: JSON.stringify(version()) },
  build: { target: 'es2022', assetsInlineLimit: 0 },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
