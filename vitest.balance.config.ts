// `npm run balance`: the slow headless balance runs (tests/balance.run.ts), kept out of `npm run verify`.
import { defineConfig } from 'vitest/config';

export default defineConfig({ test: { environment: 'node', include: ['tests/**/*.run.ts'] } });
