// The tutorial's current hint (mission action `hint`): drawn as a pulsing key label under the player's
// ship on keyboard/controller; on phones touchPad.ts lights the matching button or the Move stick.
import type { Game } from '../game/campaign';
import type { Ship } from '../sim/types';
import { toScreen, type View } from '../render/view';
import { hintLabel, type Device } from './prompts';

export interface Hint { ctl: string; n?: number; done?: number }

/** A short flash wins over the step's own hint; `done` counts progress if the step counts something. */
export function tutorialHint(game: Game, started: boolean): Hint | undefined {
  const m = game.mission;
  if (!m || game.over || !started) return undefined;
  if (m.flash && game.world.t < m.flash.until) return { ctl: m.flash.ctl };
  if (!m.hint) return undefined;
  const { ctl, n, act } = m.hint;
  return { ctl, n, done: act ? (m.count[act] ?? 0) - (m.base[act] ?? 0) : undefined };
}

/** A pulsing key label under the player's ship: what to press for this step, and progress. */
export function drawHint(view: View, p: Ship, h: Hint | undefined, dev: Device): void {
  const lab = h && hintLabel(h.ctl, dev);
  if (!h || !lab) return;
  const ctx = view.ctx, [sx, sy] = toScreen(view, p.x, p.y);
  const pulse = 0.55 + 0.45 * Math.sin(performance.now() / 180);
  const prog = h.n ? `  ${Math.min(h.done ?? 0, h.n)} / ${h.n}` : '';
  if (lab.key === lab.what) lab.what = ''; // "Dodge  Dodge" on phones: the button name says it all
  ctx.save();
  ctx.font = '700 15px "Chakra Petch", sans-serif';
  const kw = ctx.measureText(lab.key).width + 18;
  ctx.font = '600 14px "Chakra Petch", sans-serif';
  const tw = ctx.measureText(lab.what + prog).width;
  const W = kw + tw + 18, x = sx - W / 2, y = sy + 54;
  ctx.fillStyle = 'rgba(8,14,26,.78)';
  ctx.strokeStyle = `rgba(255,190,90,${0.35 + 0.6 * pulse})`;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(x, y, W, 30, 8); ctx.fill(); ctx.stroke();
  ctx.fillStyle = `rgba(255,190,90,${0.25 + 0.35 * pulse})`;
  ctx.beginPath(); ctx.roundRect(x + 5, y + 5, kw, 20, 5); ctx.fill();
  ctx.fillStyle = '#fff6e6'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  ctx.font = '700 15px "Chakra Petch", sans-serif';
  ctx.fillText(lab.key, x + 14, y + 15.5);
  ctx.font = '600 14px "Chakra Petch", sans-serif';
  ctx.fillStyle = '#e8eef6';
  ctx.fillText(lab.what + prog, x + kw + 12, y + 15.5);
  ctx.restore();
}
