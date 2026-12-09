// Start, pause and game-over cards (HTML over the canvas). All text here is fixed copy.
import { GUNS, MISSILES } from '../sim/tuning';
import type { GunId, Loadout, MslId } from '../sim/types';

const CONTROLS: [string, string?][] = [
  ['Keyboard and mouse'],
  ['W / S', 'Forward / back along the nose'], ['A / D', 'Strafe left / right (no mouse: turn)'], ['Mouse', 'Aim: the ship faces the cursor'],
  ['Left click / Space', 'Guns'], ['Right click / F', 'Missile (keep the cursor on the target to lock)'],
  ['Shift', 'Boost'], ['Q', 'Dodge: a quick burst the way you are moving (uses boost fuel)'], ['X', 'Flares'], ['T / wheel', 'Cycle target (includes capital ship parts)'],
  ['1 2 3', 'Power to shields, weapons, engines'], ['4', 'Balance power'],
  ['C', 'Wing: attack my target'], ['B', 'Wing: disable the capital ship (engines)'], ['G', 'Wing: destroy its turrets'], ['V', 'Wing: form on me'], ['R', 'Wing: auto (pick their own fights)'], ['P M', 'Pause, sound'],
  ['N', 'Switch controls: simple, classic (W thrust, A D turn, Q E strafe, Ctrl dodge), click to command'],
  ['Click to command (N)'],
  ['Left click a spot', 'Your ship flies there and holds the area, fighting enemies that come close'],
  ['Left click an enemy', 'Hunts it (a fighter) or makes attack runs on it (a capital ship part)'],
  ['Left click a friendly', 'Escorts it'], ['W A S D', 'Fly by hand (cancels the order)'], ['Right click', 'Cancel the order'],
  ['Space / F', 'Guns / missile (missiles, flares and dodge stay yours)'],
  ['PS5 controller'],
  ['Left stick', 'Move that way; push further for more throttle'], ['Right stick', 'Aim (ship faces your movement if released)'],
  ['R2', 'Guns'], ['L2 or Cross', 'Boost'], ['Circle', 'Dodge'], ['R1', 'Missile'], ['Square', 'Flares'], ['Triangle', 'Cycle target'],
  ['D-pad', 'Power: up shields, left weapons, right engines, down balance'],
  ['L3 / R3', 'Wing: attack / form on me'], ['L1', 'Wing: auto'], ['Create / touchpad', 'Wing: disable / turrets'], ['Options', 'Pause'],
];

const TOUCH_CONTROLS: [string, string?][] = [
  ['Touch'],
  ['Left thumb', 'Drag anywhere on the left half to move that way; drag further to go faster'],
  ['Hold Guns to strafe', 'While you hold Guns the nose stays on your target and the stick slides you any way: strafe, back off, circle'],
  ['Tap to command', 'Tap a spot: fly there and hold it. Tap an enemy: attack it. Tap a friendly: escort it. Move the stick to take back control'],
  ['Targeting', 'Automatic: the nearest enemy ahead, or whatever you tapped'],
  ['Guns', 'Hold Guns to fire; shots angle a little to meet your target'],
  ['Missile', 'Tap once: it locks on while the target is ahead and launches by itself'],
  ['Flares', 'Drop automatically when a missile is about to hit; the Flare button appears while one is coming'],
  ['Dodge', 'Flashes red when the destroyer\'s beam is aimed at you'],
  ['Boost / Wing', 'Small buttons; Wing opens the orders menu'], ['II', 'Pause (top)'],
  ['Arrows at the edge', 'Point to the convoy, the jump gate, and the carrier when you need repairs'],
];

const controlsHTML = () =>
  `<div class="keys">${(matchMedia('(pointer:coarse)').matches ? [...TOUCH_CONTROLS, ...CONTROLS] : CONTROLS).map(([k, d]) => (d ? `<div><kbd>${k}</kbd><span>${d}</span></div>` : `<h2>${k}</h2>`)).join('')}</div>`;

const FLIGHT_NOTE = `<p class="note">The dotted line ahead of your ship is where you'll be over the next few seconds if you keep doing what you're doing. Moving the way you aim is fastest. Your ship keeps its momentum, but slides settle after a turn, and letting go of the controls brakes you with the retro thrusters.</p>`;

export interface Info {
  mode: 'mission' | 'skirmish';
  wave: number;
  score: number;
  best: number;
}

export interface MenuItem { id: string; title: string; blurb: string; group: string }

/** Training debrief numbers (for tuning the controls). */
export interface TrainingReport {
  device: string;
  steps: { name: string; secs: number }[];
  accuracy: number | undefined;
  taken: number;
  total: number;
}

export interface Brief {
  title: string;
  training?: boolean;
  paragraphs: string[];
  objectives: { text: string; kind: string; state?: string }[];
}

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const MARK: Record<string, string> = { open: '○', done: '✓', failed: '✕' };
const objectivesHTML = (b: Brief) =>
  `<ul class="obj">${b.objectives.map((o) => `<li class="${o.state ?? 'open'}"><b>${MARK[o.state ?? 'open']}</b><span class="k">${o.kind}</span>${esc(o.text)}</li>`).join('')}</ul>`;

/** Loadout chooser on the briefing card: what's unlocked, what's picked, and who to tell. */
/** A decision on the briefing card (MissionDef.choice). */
export interface ChoicePick { title: string; options: { id: string; label: string; blurb: string }[]; current: string; onChange: (id: string) => void }
export interface LoadoutPick { current: Loadout; unlocked: Set<string>; unlockedBy: Record<string, string>; onChange: (l: Loadout) => void }
function loadoutHTML(p: LoadoutPick): string {
  const opt = (attr: string, id: string, name: string, blurb: string, on: boolean) => {
    const open = p.unlocked.has(id);
    return `<button class="lo${on ? ' on' : ''}" ${open ? `data-${attr}="${id}"` : 'disabled'}><b>${esc(name)}</b><span>${esc(open ? blurb : `Unlocks after ${p.unlockedBy[id] ?? 'a later mission'}`)}</span></button>`;
  };
  const guns = (Object.keys(GUNS) as GunId[]).map((id) => opt('gun', id, GUNS[id].name, GUNS[id].blurb, p.current.gun === id)).join('');
  const msls = (Object.keys(MISSILES) as MslId[]).map((id) => opt('msl', id, `${MISSILES[id].name} ×${MISSILES[id].count}`, MISSILES[id].blurb, p.current.msl === id)).join('');
  return `<h2 class="sub">Loadout</h2><div class="lorow">${guns}</div><div class="lorow">${msls}</div>`;
}

/** HTML cards over the canvas. Enter/Cross clicks the #go button; Escape-free. */
export class Overlay {
  constructor(private root: HTMLElement, private body: HTMLElement) {}

  get open(): boolean {
    return !this.root.hidden;
  }

  private render(html: string, buttons: Record<string, () => void>): void {
    this.root.classList.remove('cine');
    this.body.innerHTML = html;
    this.root.hidden = false;
    for (const [id, fn] of Object.entries(buttons)) {
      const b = this.body.querySelector<HTMLButtonElement>('#' + id);
      if (b) b.onclick = fn;
    }
    this.body.querySelector<HTMLButtonElement>('#go')?.focus();
  }

  /** First visit: a title card (its button is the user gesture that lets the intro speak). */
  title(onGo: () => void, onSkip: () => void): void {
    this.render(`<div class="story"><h1 class="big">Driftline</h1><p>A story of the Thessaly frontier.</p>
<div class="row"><button class="go" id="go">Begin</button><button class="alt" id="alt">Skip the intro</button></div></div>`, { go: onGo, alt: onSkip });
  }

  /** One panel of the intro; Next (Enter) goes on, Skip ends it. */
  story(title: string, text: string, i: number, n: number, onNext: () => void, onSkip: () => void): void {
    const dots = Array.from({ length: n }, (_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('');
    this.render(`<div class="story"><h2 class="sub">${esc(title)}</h2><p class="tale">${esc(text)}</p><div class="dots">${dots}</div>
<div class="row"><button class="go" id="go">${i + 1 < n ? 'Next' : 'Begin'}</button><button class="alt" id="alt">Skip</button></div></div>`, { go: onNext, alt: onSkip });
    this.root.classList.add('cine'); // a caption bar over the live scene, not a card in front of it
  }

  /** Main menu: missions grouped (Training, Missions), then Skirmish. `done`: ids completed on this device. */
  start(list: MenuItem[], done: Set<string>, onPick: (id: string) => void, onSkirmish: () => void, onIntro?: () => void): void {
    const next = list.find((m) => !done.has(m.id))?.id ?? list[list.length - 1].id;
    const groups = [...new Set(list.map((m) => m.group))];
    const btn = (m: MenuItem) => `<button class="${m.id === next ? 'go' : 'alt'}" ${m.id === next ? 'id="go"' : ''} data-mission="${m.id}"><b>${done.has(m.id) ? '✓ ' : ''}${esc(m.title)}</b><span>${esc(m.blurb)}</span></button>`;
    this.render(`<h1>Driftline</h1>
<p>You're Kestrel, a fighter pilot for Halcyon Control. The Ashen Reach is choking the ore lanes over Thessaly, and now they've brought a destroyer.</p>
${groups.map((g) => `<h2 class="sub">${esc(g)}</h2><div class="row modes">${list.filter((m) => m.group === g).map(btn).join('')}</div>`).join('')}
<h2 class="sub">Free play</h2><div class="row modes"><button class="alt" id="alt"><b>Skirmish</b><span>Endless waves of raiders and bombers</span></button>${onIntro ? '<button class="alt" id="intro"><b>The story so far</b><span>Replay the intro</span></button>' : ''}</div>
${FLIGHT_NOTE}${controlsHTML()}
<p class="note">Prototype: placeholder ships, story and sound.</p>`, { alt: onSkirmish, ...(onIntro ? { intro: onIntro } : {}) });
    for (const b of this.body.querySelectorAll<HTMLButtonElement>('[data-mission]')) b.onclick = () => onPick(b.dataset.mission!);
  }

  briefing(b: Brief, onGo: () => void, onBack: () => void, pick?: LoadoutPick, choice?: ChoicePick): void {
    this.render(`<h1>${b.objectives.length ? 'Briefing: ' : ''}${esc(b.title)}</h1>${b.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('')}
${b.objectives.length ? `<h2 class="sub">Objectives</h2>${objectivesHTML(b)}` : ''}
${choice ? `<h2 class="sub">${esc(choice.title)}</h2><div class="lorow">${choice.options.map((o) => `<button class="lo${o.id === choice.current ? ' on' : ''}" data-choice="${o.id}"><b>${esc(o.label)}</b><span>${esc(o.blurb)}</span></button>`).join('')}</div>` : ''}
${pick ? loadoutHTML(pick) : ''}
<div class="row"><button class="go" id="go">Launch</button><button class="alt" id="alt">Back</button></div>`, { go: onGo, alt: onBack });
    for (const el of this.body.querySelectorAll<HTMLButtonElement>('[data-choice]')) el.onclick = () => choice!.onChange(el.dataset.choice!);
    if (!pick) return;
    for (const el of this.body.querySelectorAll<HTMLButtonElement>('[data-gun],[data-msl]')) {
      el.onclick = () => pick.onChange({ gun: (el.dataset.gun as GunId) ?? pick.current.gun, msl: (el.dataset.msl as MslId) ?? pick.current.msl });
    }
  }

  pause(info: Info, brief: Brief | undefined, onGo: () => void, onQuit: () => void): void {
    this.render(`<h1>Paused</h1>${brief ? `<h2 class="sub">${esc(brief.title)}</h2>${objectivesHTML(brief)}` : `<p>Wave ${info.wave}, score ${info.score}.</p>`}
${FLIGHT_NOTE}${controlsHTML()}
<div class="row"><button class="go" id="go">Resume</button><button class="alt" id="alt">Main menu</button><span class="note">Enter also resumes.</span></div>`, { go: onGo, alt: onQuit });
  }

  over(info: Info, debrief: (Brief & { won: boolean; text: string; report?: TrainingReport; next?: string }) | undefined, onGo: () => void, onMenu: () => void, onNext?: () => void): void {
    const r = debrief?.report;
    const report = r ? `<h2 class="sub">Your run (${esc(r.device)})</h2><table class="steps">${r.steps.map((s) => `<tr><td>${esc(s.name)}</td><td>${s.secs.toFixed(1)} s</td></tr>`).join('')}
<tr class="tot"><td>Total</td><td>${r.total.toFixed(1)} s</td></tr></table>
<p class="note">Gun accuracy ${r.accuracy === undefined ? 'n/a' : Math.round(r.accuracy * 100) + '%'} · damage taken ${Math.round(r.taken)}. Saved on this device to compare runs while we tune.</p>` : '';
    const stats = r ? '' : `<div class="row stats"><div><div class="big">${info.score}</div><span class="note">Score</span></div><div><div class="big">${info.best}</div><span class="note">Best on this device</span></div></div>`;
    const head = debrief
      ? `<h1>${debrief.won ? 'Mission complete' : 'Mission failed'}</h1><p>${esc(debrief.text)}</p><h2 class="sub">Debrief: ${esc(debrief.title)}</h2>${objectivesHTML(debrief)}`
      : `<h1>Kestrel is down</h1><p>Halcyon recovered your pod. The raiders reached wave ${info.wave}.</p>`;
    const nextBtn = onNext && debrief?.won && debrief.next ? `<button class="go" id="next">Next: ${esc(debrief.next)}</button>` : '';
    this.render(`${head}${report}${stats}<div class="row">${nextBtn}<button class="${nextBtn ? 'alt' : 'go'}" id="go">${debrief ? 'Fly it again' : 'Relaunch'}</button><button class="alt" id="alt">Main menu</button></div>`, { go: onGo, alt: onMenu, ...(nextBtn && onNext ? { next: onNext } : {}) });
    if (nextBtn) this.body.querySelector<HTMLButtonElement>('#next')?.focus();
  }

  hide(): void {
    this.root.hidden = true;
  }

  confirm(): void {
    this.body.querySelector<HTMLButtonElement>('#go')?.click();
  }
}
