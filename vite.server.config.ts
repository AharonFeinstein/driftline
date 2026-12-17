// The co-op game server (server/main.ts) as one Node file, dist-server/server.mjs. It runs the same game code
// as the page; node-datachannel (native) stays outside the bundle and is installed next to it.
import { defineConfig } from 'vite';
import { netVersion } from './scripts/netver.mjs';

// Only the protocol version goes in (no build number): a commit that doesn't touch the game logic or the server
// gives the same bundle byte for byte, and the deploy leaves running games alone.
export default defineConfig({
  define: { __NET_VERSION__: JSON.stringify(netVersion()) },
  ssr: { external: ['node-datachannel'] },
  build: {
    ssr: 'server/main.ts',
    outDir: 'dist-server',
    target: 'node22',
    emptyOutDir: true,
    rollupOptions: { external: ['node-datachannel'], output: { entryFileNames: 'server.mjs' } },
  },
});
