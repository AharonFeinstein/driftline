// DEV ONLY. Screenshot of the built game (dist-single/index.html) in macOS WebKit, so changes can be
// checked visually without a person. Run `npm run build` first.
//   node scripts/shot.mjs [--name N] [--seconds S] [--cmd '{"thrust":1}'] [--phone] [--start] [--place x,y,a] [--skirmish 1] [--finale 1] [--coop start|pod|scoop|tow] [--kill Name1,Name2] [--group w1,fleet] [--zoom Z] [--strafe Name,passes,noShield,bolts] [--pause]
// --start leaves the start card up. Prints the PNG path (shots/<name>.png) and a game summary.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) {
  const k = args[i].replace(/^--/, '');
  if (['phone', 'portrait', 'start', 'wing', 'unlockAll', 'pause'].includes(k)) opt[k] = true;
  else { opt[k] = args[i + 1]; i++; }
}
const name = (opt.name || 'shot').replace(/[^\w-]/g, '_');
const page = path.join(ROOT, 'dist-single', 'index.html');
if (!fs.existsSync(page)) { console.error('Run npm run build first'); process.exit(2); }

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
  fs.createReadStream(page).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

const bin = path.join(ROOT, 'scripts', '.bin', 'wkshot'), src = path.join(ROOT, 'scripts', 'wkshot.swift');
if (!fs.existsSync(bin) || fs.statSync(bin).mtimeMs < fs.statSync(src).mtimeMs) {
  fs.mkdirSync(path.dirname(bin), { recursive: true });
  if (spawnSync('swiftc', ['-O', src, '-o', bin], { stdio: 'inherit' }).status !== 0) { console.error('swiftc failed'); process.exit(2); }
}
const out = path.join(ROOT, 'shots');
fs.mkdirSync(out, { recursive: true });
const tmp = fs.mkdtempSync(path.join(out, '.tmp-'));
const openMenu = opt.wing ? 'document.getElementById("wing").classList.add("open");' : '';
const setup0 = opt.intro !== undefined ? `__driftline.intro(${Number(opt.intro)}, ${Number(opt.seconds ?? 0)});`
  : opt.brief ? `try { localStorage.setItem('driftline-done', JSON.stringify(${JSON.stringify(opt.unlockAll ? ['tut-flight', 'tut-guns', 'tut-capital', 'ore-lane'] : [])})); } catch {} __driftline.brief(${JSON.stringify(String(opt.brief))});`
  : opt.start ? '__driftline.draw(); document.fonts.ready.then(() => __driftline.draw());'
  : `${opt.mission ? `__driftline.mission(${JSON.stringify(String(opt.mission))}${opt.choice ? ', ' + JSON.stringify(String(opt.choice)) : ''});` : ''}${opt.place ? `__driftline.place(${opt.place});` : ''}${opt.zoom ? `__driftline.zoom(${Number(opt.zoom)});` : ''}${opt.skirmish ? '__driftline.skirmish();' : ''}${opt.finale ? '__driftline.finale();' : ''}${opt.group ? `__driftline.group(${JSON.stringify(String(opt.group).split(','))});` : ''}${opt.coop ? `__driftline.coop(${JSON.stringify(String(opt.coop))});` : ''}${opt.batter ? `__driftline.batter(${JSON.stringify(String(opt.batter).split(',')[0])}, ${String(opt.batter).split(',')[1] ?? 0.5}, ${String(opt.batter).split(',')[2] ?? 0}, ${String(opt.batter).split(',')[3] ?? 1});` : ''}${opt.strafe ? `__driftline.strafe(${String(opt.strafe).split(',').map((v, i) => i ? Number(v) : JSON.stringify(v)).join(', ')});` : ''}${opt.kill ? `__driftline.kill(${JSON.stringify(String(opt.kill).split(','))});` : ''}${opt.spawn ? `__driftline.spawn(${JSON.stringify(String(opt.spawn).split(','))});` : ''}${opt.sound ? 'console.log("SOUND " + __driftline.soundTest());' : ''}__driftline.run(${Number(opt.seconds ?? 3)}, ${opt.cmd || '{}'}); document.fonts.ready.then(() => __driftline.draw());`;
fs.writeFileSync(path.join(tmp, 'setup.js'), setup0 + openMenu + (opt.pause ? '__driftline.pause();' : ''));
fs.writeFileSync(path.join(tmp, 'info.js'), opt.pause ? 'JSON.stringify({ ...JSON.parse(__driftline.info()), aimHelp: !!document.getElementById("aim-snap") })' : '__driftline.info()');
if (opt.portrait) opt.phone = true;
const [w, h] = opt.portrait ? [390, 844] : opt.phone ? [844, 390] : [1280, 760];
const file = path.join(out, `${name}.png`);
const child = spawn(bin, [`http://127.0.0.1:${server.address().port}/?shot${opt.phone ? '&touch' : ''}`, file, String(w), String(h), path.join(tmp, 'setup.js'), path.join(tmp, 'info.js')]);
let text = '';
child.stdout.on('data', (d) => { text += d; });
child.stderr.on('data', (d) => { text += d; });
const status = await new Promise((r) => child.on('exit', r));
fs.rmSync(tmp, { recursive: true, force: true });
server.close();
process.stdout.write(text);
process.exit(status === 0 && !/PAGE ERROR/.test(text) ? 0 : 1);
