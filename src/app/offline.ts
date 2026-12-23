// Housekeeping for the offline copy (public/sw.js): it keeps every file it has fetched, so each new build used to leave
// the old build's files behind for good. The build lists its own files (scripts/files.mjs -> files.json); anything else
// of ours in the cache is from an older build and goes. Files that didn't change keep their names, so they stay.

/** Cached addresses under `base` that this build doesn't use. */
export function staleFiles(urls: readonly string[], base: string, files: readonly string[]): string[] {
  const ours = new Set(['', ...files]);
  return urls.filter((u) => {
    const at = new URL(u);
    at.hash = '';
    if (!at.href.startsWith(base)) return false; // fonts and anything else that isn't ours
    return at.search !== '' || !ours.has(decodeURIComponent(at.pathname.slice(new URL(base).pathname.length)));
  });
}

export async function tidyOffline(): Promise<void> {
  if (!('caches' in window) || !navigator.serviceWorker?.controller) return;
  const base = new URL('./', location.href).href, fresh = `t=${Date.now()}`; // sw.js lets ?t= through to the network
  try {
    const r = await fetch(`./files.json?${fresh}`, { cache: 'no-store' });
    if (!r.ok) return;
    const list = (await r.json()) as { id: string; files: string[] };
    // a newer build is out: leave everything alone, this page still runs on the old files
    if (list.id !== __BUILD_ID__) return;
    const page = await fetch(`./?${fresh}`, { cache: 'no-store' });
    if (!page.ok) return;
    // the offline start page must be this build's before the older build's files go
    const own = document.querySelector<HTMLScriptElement>('script[type=module][src]')?.src.split('/').pop();
    if (!own || !(await page.clone().text()).includes(own)) return;
    for (const name of await caches.keys()) {
      if (!name.startsWith('driftline-')) continue;
      const c = await caches.open(name);
      await c.put(base, page.clone());
      for (const u of staleFiles((await c.keys()).map((q) => q.url), base, list.files)) await c.delete(u);
    }
  } catch { /* offline: next time */ }
}
