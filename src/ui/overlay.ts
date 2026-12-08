// Start, pause and game-over cards (HTML over the canvas). All text here is fixed copy.

const CONTROLS: [string, string?][] = [
  ['Keyboard and mouse'],
  ['W A S D', 'Move up, left, down, right on screen'], ['Mouse', 'Aim: the ship faces the cursor'],
  ['Left click / Space', 'Guns'], ['Right click / F', 'Missile (keep the cursor on the target to lock)'],
  ['Shift', 'Boost'], ['Q', 'Dodge: a quick burst the way you are moving (uses boost fuel)'], ['X', 'Flares'], ['T / wheel', 'Cycle target'],
  ['Z', 'Flight assist on/off'], ['1 2 3', 'Power to shields, weapons, engines'], ['4', 'Balance power'],
  ['C', 'Wing: attack my target'], ['V', 'Wing: form on me'], ['P M', 'Pause, sound'],
  ['N', 'Switch to classic controls: W thrust, A D turn, Q E strafe, Ctrl dodge'],
  ['PS5 controller'],
  ['Left stick', 'Move that way; push further for more throttle'], ['Right stick', 'Aim (ship faces your movement if released)'],
  ['R2', 'Guns'], ['L2 or Cross', 'Boost'], ['Circle', 'Dodge'], ['R1', 'Missile'], ['Square', 'Flares'], ['Triangle', 'Cycle target'],
  ['L1', 'Flight assist'], ['D-pad', 'Power: up shields, left weapons, right engines, down balance'],
  ['L3 / R3', 'Wing: attack / form on me'], ['Options', 'Pause'],
];

const controlsHTML = () =>
  `<div class="keys">${CONTROLS.map(([k, d]) => (d ? `<div><kbd>${k}</kbd><span>${d}</span></div>` : `<h2>${k}</h2>`)).join('')}</div>`;

const FLIGHT_NOTE = `<p class="note">The dotted line ahead of your ship is where you'll be over the next few seconds if you keep doing what you're doing. Moving the way you aim is fastest. With assist on, the ship holds the speed you ask for and brakes when you let go. In Newtonian mode (Z) it only does what the thrusters do.</p>`;

export type OverlayKind = 'start' | 'pause' | 'over';

export class Overlay {
  constructor(private root: HTMLElement, private body: HTMLElement) {}

  get open(): boolean {
    return !this.root.hidden;
  }

  show(kind: OverlayKind, info: { wave: number; score: number; best: number }, onGo: () => void): void {
    const { wave, score, best } = info;
    if (kind === 'start') {
      this.body.innerHTML = `<h1>Driftline</h1>
<p>You're Kestrel, a fighter pilot for Halcyon Control. Ashen Reach raiders are hitting the ore lanes over Thessaly. Fly with real inertia, route power where it's needed, and keep your wing alive.</p>
${FLIGHT_NOTE}${controlsHTML()}
<div class="row"><button class="go" id="go">Launch</button><span class="note">Prototype: placeholder ships, story and sound.</span></div>`;
    } else if (kind === 'pause') {
      this.body.innerHTML = `<h1>Paused</h1><p>Wave ${wave}, score ${score}.</p>${FLIGHT_NOTE}${controlsHTML()}
<div class="row"><button class="go" id="go">Resume</button><span class="note">Enter also resumes.</span></div>`;
    } else {
      this.body.innerHTML = `<h1>Kestrel is down</h1><p>Halcyon recovered your pod. The raiders reached wave ${wave}.</p>
<div class="row stats"><div><div class="big">${score}</div><span class="note">Score</span></div><div><div class="big">${best}</div><span class="note">Best on this device</span></div></div>
<div class="row"><button class="go" id="go">Relaunch</button></div>`;
    }
    this.root.hidden = false;
    const go = this.body.querySelector<HTMLButtonElement>('#go')!;
    go.onclick = onGo;
    go.focus();
  }

  hide(): void {
    this.root.hidden = true;
  }

  confirm(): void {
    this.body.querySelector<HTMLButtonElement>('#go')?.click();
  }
}
