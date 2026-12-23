// The generated pictures (render/sprites/*.webp): each is its own file, fetched when a mission needs it and freed when
// the next one doesn't (needs.ts says who needs what). Anything drawn that isn't here yet is fetched on the spot, and
// whoever draws it shows the painted version meanwhile, so a missing or late picture never stops the game.
declare global { interface Window { /** single-file build (scripts/inline.mjs): the pictures as data URLs, by name */ __DRIFTLINE_ART?: Record<string, string> } }

const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1, -5);
const URLS = new Map(Object.entries(import.meta.glob('./sprites/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>).map(([p, u]) => [nameOf(p), u]));
/** after a failed download, how long until drawing it asks again (ms) */
const RETRY = 20000;

const art = new Map<string, HTMLImageElement>();
const coming = new Map<string, Promise<void>>();
const failed = new Map<string, number>();
type Watcher = (name: string, freed?: HTMLImageElement) => void;
const watchers: Watcher[] = [];

/** Told when a picture arrives, or (`freed`) is dropped: for whoever keeps copies made from it. */
export function watchArt(fn: Watcher): void { watchers.push(fn); }
/** Every picture there is. */
export const allArt = (): string[] => [...URLS.keys()];
export const isArt = (name: string): boolean => URLS.has(name);

/** A picture by name, if it's loaded. If it isn't, this starts fetching it. */
export function artOf(name: string): HTMLImageElement | undefined {
  const im = art.get(name);
  if (!im && URLS.has(name) && !coming.has(name) && performance.now() - (failed.get(name) ?? -RETRY) >= RETRY) void fetchArt(name);
  return im;
}

function fetchArt(name: string): Promise<void> {
  if (typeof Image === 'undefined') return Promise.resolve(); // tests in Node
  let p = coming.get(name);
  if (!p) {
    p = new Promise<void>((done) => {
      const im = new Image();
      im.onload = () => { art.set(name, im); failed.delete(name); coming.delete(name); for (const w of watchers) w(name); done(); };
      im.onerror = () => { failed.set(name, performance.now()); coming.delete(name); done(); };
      im.src = window.__DRIFTLINE_ART?.[name] ?? URLS.get(name)!;
    });
    coming.set(name, p);
  }
  return p;
}

/** Pictures on their way: how many were asked for, how many are still to come (failed ones count as done). */
export interface ArtLoad { total: number; left: number; ready: Promise<void> }

export function loadArt(names: Iterable<string>): ArtLoad {
  const want = [...new Set(names)].filter((n) => URLS.has(n) && !art.has(n));
  const load: ArtLoad = { total: want.length, left: want.length, ready: Promise.resolve() };
  load.ready = Promise.all(want.map((n) => fetchArt(n).then(() => { load.left--; }))).then(() => undefined);
  return load;
}

/** Free every loaded picture that isn't in `names` (the files stay on the device, so coming back is quick). */
export function keepArt(names: Iterable<string>): void {
  const keep = new Set(names);
  for (const [name, im] of art) {
    if (keep.has(name)) continue;
    art.delete(name);
    for (const w of watchers) w(name, im);
  }
}

/** What's loaded, and what it takes unpacked (`?perf`). */
export function artStats(): string {
  let px = 0;
  for (const im of art.values()) px += im.width * im.height;
  return `${art.size} (${Math.round((px * 4) / 1e6)} MB)`;
}
