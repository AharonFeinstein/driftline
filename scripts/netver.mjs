// The co-op protocol version: a hash of everything that decides how a shared game runs (sim, AI, game rules,
// network code, the server). The game page and the game server are built separately; they can play together exactly when
// this matches. Pure UI/render/audio changes leave it alone, so they don't need a server update.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const DIRS = ['src/sim', 'src/ai', 'src/game', 'src/net', 'server'];

function files(dir) {
  return readdirSync(dir).sort().flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
}

export function netVersion(root = '.') {
  const h = createHash('sha256');
  for (const d of DIRS) for (const f of files(join(root, d))) { h.update(f.replace(/\\/g, '/')); h.update(readFileSync(f)); }
  return h.digest('hex').slice(0, 10);
}
