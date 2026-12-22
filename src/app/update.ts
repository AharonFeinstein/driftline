// "A new build is out": the installed app often resumes from the background without reloading, so it can keep
// running an old build for days. The build writes version.json (vite.config.ts); this checks it when the page
// opens, when it comes back to the front and every few minutes, and shows an Update button on any card (menu,
// pause, debrief; never mid-flight, where reloading would drop the game). One tap reloads into the new build.
const EVERY_MS = 5 * 60 * 1000;

export function watchForUpdate(): void {
  if (import.meta.env.DEV || location.protocol === 'file:' || window.top !== window) return;
  let shown = false;
  const check = async (): Promise<void> => {
    if (shown) return;
    try {
      const r = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) return;
      const v = (await r.json()) as { id?: string; version?: string };
      if (!v.id || v.id === __BUILD_ID__) return;
      shown = true;
      const b = document.createElement('button');
      b.id = 'upd';
      b.textContent = `Update to ${v.version ?? 'the new build'}`;
      b.onclick = () => { b.disabled = true; b.textContent = 'Updating…'; location.reload(); };
      document.getElementById('ov')!.after(b);
    } catch { /* offline: try again later */ }
  };
  setTimeout(check, 3000);
  setInterval(check, EVERY_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void check(); });
}
