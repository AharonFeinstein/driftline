// Start, pause and game-over cards (HTML over the canvas). All text here is fixed copy.
import { GUNS, MISSILES } from '../sim/tuning';
import type { GunId, Loadout, MslId } from '../sim/types';

const CONTROLS: [string, string?][] = [
  ['Keyboard and mouse'],
  ['Mouse', 'Fly: the ship heads for the cursor, faster the further away it is; bring it close to brake'],
  ['W / S', 'Hold to fly forward / back along the nose while the mouse only aims'], ['A / D', 'Hold to strafe left / right (no mouse: turn)'],
  ['Left click / Space', 'Guns'], ['Right click / F', 'Missile (keep the cursor on the target to lock)'],
  ['Shift', 'Boost'], ['Q', 'Dodge: a quick burst the way you are moving (uses boost fuel)'], ['X', 'Flares'], ['T / wheel', 'Cycle target (includes capital ship parts)'],
  ['1 2 3', 'Power to shields, weapons, engines'], ['4', 'Balance power'],
  ['C', 'Wing: attack my target'], ['B', 'Wing: disable the capital ship (engines)'], ['G', 'Wing: destroy its turrets'], ['V', 'Wing: form on me'], ['R', 'Wing: auto (pick their own fights)'], ['P M', 'Pause, sound'],
  ['N', 'Switch to classic controls: W thrust, A D turn, Q E strafe, Ctrl dodge'],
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
  ['Targeting', 'Automatic: the nearest enemy ahead. Tap an enemy or the Target button to pick one yourself'],
  ['Guns', 'Hold Guns to fire; shots angle a little to meet your target'],
  ['Missile', 'Tap once: it locks on while the target is ahead and launches by itself'],
  ['Flares', 'Drop automatically when a missile is about to hit; the Flare button appears while one is coming'],
  ['Dodge', 'Flashes red when the destroyer\'s beam is aimed at you'],
  ['Boost / Wing', 'Small buttons; Wing opens the orders menu'], ['II', 'Pause (top)'],
  ['Arrows at the edge', 'Point to the convoy, the jump gate, and the carrier when you need repairs'],
];

const controlsHTML = () =>
  `<div class="keys">${(matchMedia('(pointer:coarse)').matches ? [...TOUCH_CONTROLS, ...CONTROLS] : CONTROLS).map(([k, d]) => (d ? `<div><kbd>${k}</kbd><span>${d}</span></div>` : `<h2>${k}</h2>`)).join('')}</div>`;

const FLIGHT_NOTE = `<p class="note">The dotted line ahead of your ship is where you'll be over the next few seconds if you keep doing what you're doing. Moving the way you aim is fastest. Your ship keeps its momentum, but slides settle after a turn, and letting go of the controls (or bringing the cursor back to your ship) brakes you with the retro thrusters.</p>`;

export interface Info {
  mode: 'mission' | 'skirmish' | 'coop';
  wave: number;
  score: number;
  best: number;
  /** co-op: why it ended */
  end?: string;
}

export interface MenuItem { id: string; title: string; blurb: string; group: string }

/** Phone aim help on the pause card: snap onto the target, friction on target (0 = off, 5 = strongest). */
export interface AimPick { levels: { snap: number; friction: number }; onChange: (l: { snap: number; friction: number }) => void }
const aimHTML = (l: AimPick['levels']) => `<h2 class="sub">Aim help</h2><div class="aimrow">
<span>Snap onto target<small>stick on the enemy: the nose leads it for you</small></span><button class="alt" data-aim="snap" data-d="-1">−</button><b id="aim-snap">${l.snap}</b><button class="alt" data-aim="snap" data-d="1">+</button>
<span>Friction<small>small thumb moves slow down on target</small></span><button class="alt" data-aim="friction" data-d="-1">−</button><b id="aim-friction">${l.friction}</b><button class="alt" data-aim="friction" data-d="1">+</button>
</div><p class="note">0 is off, 5 is strongest.</p>`;

/** Music volume on the pause card (0 = off, 5 = loudest). */
export interface MusicPick { level: number; onChange: (level: number) => void }
const musicHTML = (level: number) => `<h2 class="sub">Music</h2><div class="aimrow">
<span>Volume<small>0 is off</small></span><button class="alt" data-music="-1" aria-label="Music quieter">−</button><b id="music">${level}</b><button class="alt" data-music="1" aria-label="Music louder">+</button>
</div>`;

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
/** Co-op lobby: the pilots in a room, the host first. */
function pilotList(pilots: string[], you: number): string {
  return `<ul class="coop-pilots">${pilots.map((p, i) => `<li>${esc(p)}${i === you ? ' <span>(you)</span>' : ''}${i === 0 ? ' <span>· host</span>' : ''}</li>`).join('')}</ul>`;
}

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
    // the caption leaves once it's been read (about 14 characters a second, as narrated), so the picture has the end
    const hold = (1.8 + text.length / 18).toFixed(1);
    this.render(`<div class="story"><div class="caption" style="--hold:${hold}s"><h2 class="sub">${esc(title)}</h2><p class="tale">${esc(text)}</p></div>
<div class="row"><div class="dots">${dots}</div><button class="alt" id="go">${i + 1 < n ? 'Next' : 'Begin'}</button><button class="alt" id="alt">Skip</button></div></div>`, { go: onNext, alt: onSkip });
    this.root.classList.add('cine'); // a caption bar over the live scene, not a card in front of it
  }

  /** Main menu: missions grouped (Training, Missions), then Skirmish. `done`: ids completed on this device. */
  start(list: MenuItem[], done: Set<string>, onPick: (id: string) => void, onSkirmish: () => void, onIntro?: () => void, onCoop?: () => void): void {
    const next = list.find((m) => !done.has(m.id))?.id ?? list[list.length - 1].id;
    const groups = [...new Set(list.map((m) => m.group))];
    const btn = (m: MenuItem) => `<button class="${m.id === next ? 'go' : 'alt'}" ${m.id === next ? 'id="go"' : ''} data-mission="${m.id}"><b>${done.has(m.id) ? '✓ ' : ''}${esc(m.title)}</b><span>${esc(m.blurb)}</span></button>`;
    this.render(`<h1>Driftline <span class="ver">${esc(__VERSION__)}</span></h1>
<p>You're Kestrel, a fighter pilot for Halcyon Control. The Ashen Reach is choking the ore lanes over Thessaly, and now they've brought a destroyer.</p>
${onIntro ? '<div class="row modes"><button class="alt" id="intro"><b>Intro story</b><span>How you ended up on the Halcyon (90 seconds)</span></button></div>' : ''}
${groups.map((g) => `<h2 class="sub">${esc(g)}</h2><div class="row modes">${list.filter((m) => m.group === g).map(btn).join('')}</div>`).join('')}
<h2 class="sub">Free play</h2><div class="row modes"><button class="alt" id="alt"><b>Skirmish</b><span>Endless waves of raiders and bombers</span></button>${onCoop ? '<button class="alt" id="coop"><b>Co-op</b><span>Up to 4 pilots online: endless waves, rescue each other</span></button>' : ''}</div>
${FLIGHT_NOTE}${controlsHTML()}
<p class="note">Prototype: placeholder ships, story and sound.</p>`, { alt: onSkirmish, ...(onIntro ? { intro: onIntro } : {}), ...(onCoop ? { coop: onCoop } : {}) });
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

  pause(info: Info, brief: Brief | undefined, onGo: () => void, onQuit: () => void, music: MusicPick, aim?: AimPick): void {
    this.render(`<h1>Paused</h1>${brief ? `<h2 class="sub">${esc(brief.title)}</h2>${objectivesHTML(brief)}` : `<p>${info.wave ? `Wave ${info.wave}, score ${info.score}` : 'Wave 1 is on its way'}.</p>`}
${musicHTML(music.level)}${FLIGHT_NOTE}${controlsHTML()}${aim ? aimHTML(aim.levels) : ''}
<div class="row"><button class="go" id="go">Resume</button><button class="alt" id="alt">Main menu</button><span class="note">Enter also resumes. <span class="ver">${esc(__VERSION__)}</span></span></div>`, { go: onGo, alt: onQuit });
    for (const b of this.body.querySelectorAll<HTMLButtonElement>('[data-music]')) b.onclick = () => {
      music.level = Math.max(0, Math.min(5, music.level + Number(b.dataset.music)));
      this.body.querySelector('#music')!.textContent = String(music.level);
      music.onChange(music.level);
    };
    if (!aim) return;
    for (const b of this.body.querySelectorAll<HTMLButtonElement>('[data-aim]')) b.onclick = () => {
      const key = b.dataset.aim as keyof AimPick['levels'];
      aim.levels[key] = Math.max(0, Math.min(5, aim.levels[key] + Number(b.dataset.d)));
      this.body.querySelector(`#aim-${key}`)!.textContent = String(aim.levels[key]);
      aim.onChange(aim.levels);
    };
  }

  over(info: Info, debrief: (Brief & { won: boolean; text: string; report?: TrainingReport; next?: string }) | undefined, onGo: () => void, onMenu: () => void, onNext?: () => void): void {
    const r = debrief?.report;
    const report = r ? `<h2 class="sub">Your run (${esc(r.device)})</h2><table class="steps">${r.steps.map((s) => `<tr><td>${esc(s.name)}</td><td>${s.secs.toFixed(1)} s</td></tr>`).join('')}
<tr class="tot"><td>Total</td><td>${r.total.toFixed(1)} s</td></tr></table>
<p class="note">Gun accuracy ${r.accuracy === undefined ? 'n/a' : Math.round(r.accuracy * 100) + '%'} · damage taken ${Math.round(r.taken)}. Saved on this device to compare runs while we tune.</p>` : '';
    const stats = r ? '' : `<div class="row stats"><div><div class="big">${info.score}</div><span class="note">Score</span></div><div><div class="big">${info.best}</div><span class="note">Best on this device</span></div></div>`;
    const head = debrief
      ? `<h1>${debrief.won ? 'Mission complete' : 'Mission failed'}</h1><p>${esc(debrief.text)}</p><h2 class="sub">Debrief: ${esc(debrief.title)}</h2>${objectivesHTML(debrief)}`
      : info.end ? `<h1>Co-op over</h1><p>${esc(info.end)}</p>`
      : `<h1>Kestrel is down</h1><p>Halcyon recovered your pod. The raiders reached wave ${info.wave}.</p>`;
    const nextBtn = onNext && debrief?.won && debrief.next ? `<button class="go" id="next">Next: ${esc(debrief.next)}</button>` : '';
    this.render(`${head}${report}${stats}<div class="row">${nextBtn}<button class="${nextBtn ? 'alt' : 'go'}" id="go">${debrief ? 'Fly it again' : 'Relaunch'}</button><button class="alt" id="alt">Main menu</button></div>`, { go: onGo, alt: onMenu, ...(nextBtn && onNext ? { next: onNext } : {}) });
    if (nextBtn) this.body.querySelector<HTMLButtonElement>('#next')?.focus();
  }

  /** Co-op: what it is, the loadout, Host or Join. */
  coop(pick: LoadoutPick, missions: { id: string; title: string; blurb: string }[], onHost: (mission?: string) => void, onJoin: () => void, onBack: () => void): void {
    const hosts = missions.map((m, i) => `<button class="alt" id="m${i}"><b>Host: ${esc(m.title)}</b><span>${esc(m.blurb)}</span></button>`).join('');
    this.render(`<h1>Co-op</h1>
<p>Fly with friends online. If one of you is shot down they eject: another pilot scoops up the pod (fly slowly over it) and lands it on Halcyon's runway, and they relaunch in a new Heron. If every pilot is in a pod, it's over.</p>
<p class="note">The host picks what to fly and gets a code; up to three more join with it. The host flies as Kestrel, then Wren, Merlin and Shrike in joining order. Games run on the Driftline game server.</p>
${loadoutHTML(pick)}
<div class="row modes"><button class="alt" id="go"><b>Host: Endless</b><span>Endless waves of Ashen fighters, with Lark and Vane on your wing</span></button>${hosts}</div>
<div class="row"><button class="go" id="join">Join a game</button><button class="alt" id="alt">Back</button></div>`,
      { go: () => onHost(), join: onJoin, alt: onBack, ...Object.fromEntries(missions.map((m, i) => [`m${i}`, () => onHost(m.id)])) });
    for (const el of this.body.querySelectorAll<HTMLButtonElement>('[data-gun],[data-msl]')) {
      el.onclick = () => pick.onChange({ gun: (el.dataset.gun as GunId) ?? pick.current.gun, msl: (el.dataset.msl as MslId) ?? pick.current.msl });
    }
  }

  /**
   * Co-op host: the code (and a QR code of the join link) and who has joined, with Launch once the game is open;
   * `status` replaces the wait line.
   */
  hosting(code: string | undefined, qr: string | undefined, link: string | undefined, status: string, onCancel: () => void, title = 'Endless', pilots: string[] = [], onLaunch?: () => void): void {
    const n = pilots.length;
    this.render(`<h1>Host co-op: ${esc(title)}</h1>
${code ? `<p>You'll fly as <b>${esc(pilots[0] ?? 'Kestrel')}</b>. Give your wingmates this code. They pick <b>Co-op → Join</b> and type it in${qr ? ', or scan the QR code with their phone camera' : ''}.</p>
<div class="coop-code">${esc(code)}</div>${qr ? `<div class="coop-qr">${qr}</div>` : ''}${link ? `<p class="note coop-link">${esc(link)}</p>` : ''}` : ''}
${n ? pilotList(pilots, 0) : ''}
<p class="coop-status">${esc(n > 1 ? 'Launch when everyone is in. More can still join after launch.' : status)}</p>
<div class="row">${onLaunch ? `<button class="go" id="go">${n > 1 ? `Launch (${n} pilots)` : 'Launch alone'}</button>` : ''}<button class="alt" id="alt">Cancel</button></div>`, { alt: onCancel, ...(onLaunch ? { go: onLaunch } : {}) });
    if (onLaunch && n > 1) this.body.querySelector<HTMLButtonElement>('#go')?.focus();
  }

  /** Co-op guest, joined but not launched: who's in, waiting for the host. */
  waitingRoom(title: string, pilots: string[], you: number, onLeave: () => void): void {
    this.render(`<h1>Co-op: ${esc(title)}</h1>
<p>You're in. You'll fly as <b>${esc(pilots[you])}</b>.</p>
${pilotList(pilots, you)}
<p class="coop-status">Waiting for ${esc(pilots[0])} to launch…</p>
<div class="row"><button class="alt" id="alt">Leave</button></div>`, { alt: onLeave });
  }

  /** Co-op guest: type the code (or scan it); `status` shows progress or what went wrong. */
  joining(code: string, status: string, busy: boolean, onJoin: (code: string) => void, onScan: (() => void) | undefined, onBack: () => void): void {
    this.render(`<h1>Join co-op</h1>
<p>Type the code shown on your wingmate's screen.${onScan ? '' : ' On a phone you can also point the camera app at their QR code.'}</p>
<input class="coop-in" id="code" maxlength="5" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="CODE" value="${esc(code)}" ${busy ? 'disabled' : ''}>
${status ? `<p class="coop-status">${esc(status)}</p>` : ''}
<div class="row"><button class="go" id="go" ${busy ? 'disabled' : ''}>Join</button>${onScan ? '<button class="alt" id="scan">Scan QR code</button>' : ''}<button class="alt" id="alt">Back</button></div>`, { alt: onBack, ...(onScan ? { scan: onScan } : {}) });
    const input = this.body.querySelector<HTMLInputElement>('#code')!;
    this.body.querySelector<HTMLButtonElement>('#go')!.onclick = () => onJoin(input.value);
    if (!busy) input.focus();
  }

  /** Co-op guest: the camera, reading the host's QR code. */
  scanning(onCancel: () => void): HTMLVideoElement {
    this.render(`<h1>Scan the host's code</h1><video class="coop-cam" muted></video>
<div class="row"><button class="alt" id="alt">Cancel</button></div>`, { alt: onCancel });
    return this.body.querySelector<HTMLVideoElement>('video')!;
  }

  /** The next flight's pictures are still arriving (slow connection): a bar, moved by the function returned. */
  loading(title: string, onBack: () => void): (share: number) => void {
    this.render(`<h1>${esc(title)}</h1><p>Getting your ships ready…</p><div class="bar" role="progressbar" aria-label="Loading"><i></i></div>
<div class="row"><button class="alt" id="alt">Back</button></div>`, { alt: onBack });
    const bar = this.body.querySelector<HTMLElement>('.bar i')!;
    return (share) => { bar.style.width = `${Math.round(share * 100)}%`; };
  }

  /** A plain message with one button (co-op: the host left, waiting for a relaunch). */
  message(title: string, text: string, button: string, onGo: () => void): void {
    this.render(`<h1>${esc(title)}</h1><p>${esc(text)}</p><div class="row"><button class="go" id="go">${esc(button)}</button></div>`, { go: onGo });
  }

  hide(): void {
    this.root.hidden = true;
  }

  confirm(): void {
    this.body.querySelector<HTMLButtonElement>('#go')?.click();
  }
}
