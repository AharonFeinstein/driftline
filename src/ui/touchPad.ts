// Phone-only UI each frame: show/hide and pulse the context buttons (index.html #pad, #wing),
// put counts on them, and draw the floating Move stick.
import type { Game } from '../game/campaign';
import { player } from '../game/campaign';
import { beamThreat } from '../render/hud';
import type { View } from '../render/view';
import { DODGE, SHIPS } from '../sim/tuning';
import { STICK_R, touch } from '../input/devices';
import type { Hint } from './tutorialHint';

const el = (id: string) => document.getElementById(id) as HTMLElement;

/** Phone buttons the hints point at. Stick controls light up the Move stick instead (drawSticks). */
const HINT_BUTTONS: Record<string, string[]> = {
  fire: ['#pad .fire'], skip: ['#pad .fire'], strafe: ['#bDodge'], missile: ['#pad .mis'], boost: ['#pad [data-k="ShiftLeft"]'],
  dodge: ['#bDodge'], flare: ['#bFlare'], target: ['#pad [data-t="KeyT"]'],
  attack: ['#pad [data-menu="wing"]', '#wing [data-t="KeyC"]'], turrets: ['#pad [data-menu="wing"]', '#wing [data-t="KeyG"]'],
};
const STICK_HINTS = new Set(['move', 'aim', 'brake']);
const WING_LABEL: Record<string, string> = { auto: 'Auto', attack: 'Attack', form: 'Form', disable: 'Engines', turrets: 'Turrets' };

function setCount(id: string, name: string, n: number): void {
  const b = el(id), v = String(n);
  if (b.dataset.n !== v) { b.dataset.n = v; b.innerHTML = `${name}<br><small>${v}</small>`; }
}

/** Context buttons: hint flashing, Flare only with a missile inbound, Dodge pulse on beam threat, counts. */
export function contextButtons(game: Game, h: Hint | undefined, missileArmed: boolean): void {
  const want = new Set(h ? HINT_BUTTONS[h.ctl] ?? [] : []);
  for (const sel of Object.values(HINT_BUTTONS).flat()) for (const b of document.querySelectorAll(sel)) b.classList.toggle('hint', want.has(sel));
  const p = player(game), w = game.world;
  const inbound = !!p && w.shots.some((m) => m.k === 'm' && m.tg === game.pid);
  el('bFlare').classList.toggle('hide', !inbound && h?.ctl !== 'flare');
  el('bDodge').classList.toggle('pulse', !!p && beamThreat(game, p) > 0);
  document.querySelector('#pad .mis')?.classList.toggle('armed', missileArmed);
  // counts and readiness live on the buttons (the phone HUD has no status panel)
  if (p) {
    setCount('bMis', 'Missile', p.mis);
    setCount('bFlare', 'Flare', p.cms);
    el('bDodge').classList.toggle('cd', (p.dcd ?? 0) > 0 || p.ab < DODGE.cost);
  }
  // the Wing button names the order the wingmen are following
  const wm = w.ships.find((s) => s.ai && s.team === 0 && !s.dead && !SHIPS[s.kind].len)?.mode;
  const label = WING_LABEL[wm ?? ''] ?? '';
  const bw = el('bWing');
  if (bw.dataset.cur !== label) { bw.dataset.cur = label; bw.innerHTML = label ? `Wing<br><small>${label}</small>` : 'Wing'; }
  for (const o of document.querySelectorAll<HTMLElement>('#wing button')) o.classList.toggle('cur', o.dataset.o === wm);
}

let stickUsed = false;
/** The Move stick: where the thumb landed and how far it has pushed; a faint resting ring until first used. */
export function drawSticks(view: View, h: Hint | undefined): void {
  const ctx = view.ctx;
  const lit = !!h && STICK_HINTS.has(h.ctl);
  const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 180);
  const one = (st: typeof touch.mv, hx: number, hy: number, label: string) => {
    if (st) stickUsed = true;
    else if (stickUsed && !lit) return; // after the first touch the resting ring just clutters the view
    const ox = st ? st.ox : hx, oy = st ? st.oy : hy;
    ctx.strokeStyle = lit ? `rgba(255,190,90,${0.4 + 0.5 * pulse})` : st ? 'rgba(216,230,240,.35)' : 'rgba(216,230,240,.12)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(ox, oy, STICK_R, 0, Math.PI * 2); ctx.stroke();
    let kx = ox, ky = oy;
    if (st) {
      const dx = st.x - st.ox, dy = st.y - st.oy, d = Math.hypot(dx, dy), m = Math.min(d, STICK_R);
      if (d > 0) { kx = ox + (dx / d) * m; ky = oy + (dy / d) * m; }
    }
    ctx.fillStyle = st ? 'rgba(216,230,240,.35)' : 'rgba(216,230,240,.08)';
    ctx.beginPath(); ctx.arc(kx, ky, 22, 0, Math.PI * 2); ctx.fill();
    if (!st) { ctx.fillStyle = 'rgba(216,230,240,.3)'; ctx.font = '600 11px "Chakra Petch", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(label, ox, oy + STICK_R + 16); }
  };
  const tall = view.H > view.W;
  one(touch.mv, tall ? view.W * 0.5 : view.W * 0.15, tall ? view.H - 82 : view.H * 0.68, 'Move');
}
