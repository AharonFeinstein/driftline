// Lists the files of this build in dist/files.json, so an installed app can drop the ones older builds left behind
// (src/app/offline.ts). Runs after `vite build`.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const { id } = JSON.parse(readFileSync(join(dist, 'version.json'), 'utf8'));
const files = readdirSync(dist, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
  .map((f) => relative(dist, join(f.parentPath, f.name)).split(sep).join('/')).filter((f) => f !== 'files.json' && f !== 'version.json').sort();
writeFileSync(join(dist, 'files.json'), JSON.stringify({ id, files }));
console.log(`dist/files.json  ${files.length} files`);
