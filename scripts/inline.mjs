// Packs dist/ into one self-contained HTML file (dist-single/index.html) for publishing as an artifact.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
let html = readFileSync(join(dist, 'index.html'), 'utf8');

html = html.replace(/<script type="module" crossorigin src="\.\/([^"]+)"><\/script>/g, (_, src) => {
  const js = readFileSync(join(dist, src), 'utf8').replace(/<\/script/gi, '<\\/script');
  return `<script type="module">${js}</script>`;
});
html = html.replace(/<link rel="stylesheet" crossorigin href="\.\/([^"]+)">/g, (_, href) => `<style>${readFileSync(join(dist, href), 'utf8')}</style>`);

// voice-over recordings: embedded as base64 (the single file has no folder to fetch them from)
const vdir = join(dist, 'voice');
if (existsSync(vdir)) {
  const voice = Object.fromEntries(readdirSync(vdir).filter((f) => f.endsWith('.m4a')).map((f) => [f.slice(0, -4), readFileSync(join(vdir, f)).toString('base64')]));
  html = html.replace('<script type="module">', `<script>window.__DRIFTLINE_VOICE=${JSON.stringify(voice)}</script><script type="module">`);
}

// pictures: embedded as data URLs by name (src/render/art.ts)
const sdir = join(root, 'src', 'render', 'sprites');
const art = Object.fromEntries(readdirSync(sdir).filter((f) => f.endsWith('.webp')).map((f) => [f.slice(0, -5), 'data:image/webp;base64,' + readFileSync(join(sdir, f)).toString('base64')]));
html = html.replace('<script type="module">', `<script>window.__DRIFTLINE_ART=${JSON.stringify(art)}</script><script type="module">`);

if (/src="\.\/assets|href="\.\/assets/.test(html)) throw new Error('inline.mjs: an asset reference was left un-inlined');
mkdirSync(join(root, 'dist-single'), { recursive: true });
writeFileSync(join(root, 'dist-single', 'index.html'), html);
console.log(`dist-single/index.html  ${(html.length / 1024).toFixed(1)} KB`);
