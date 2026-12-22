// Radio chatter that can happen in any mission or skirmish. Every line here except the skirmish wave
// lines is voiced: tests/voice.test.ts lists them for recording (see CLAUDE.md "Voice lines").
import type { World } from '../sim/types';

export const CONTROL = 'Halcyon Control';
export const WINGMEN = ['Lark', 'Vane'] as const;
/**
 * `{you}` in a line is the pilot it's said to: Kestrel in single-player; in co-op the pilot who did it (or the
 * nearest one), or for wave calls every pilot ("Kestrel and Wren"). Fill it in with `named()` before saying it.
 * Voiced lines are recorded once per co-op callsign (tests/voice.test.ts).
 */
export const named = (text: string, you: string): string => text.replaceAll('{you}', you);
/** "Kestrel", "Kestrel and Wren", "Kestrel, Wren and Merlin" */
export const together = (names: string[]): string => names.length < 2 ? names[0] ?? '' : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
/** Skirmish/co-op launch call, before wave 1 (text only, not voiced). */
export const OPENING_LINE = 'You are clear of the deck, {you}. Get your bearings: raiders inbound.';
/** Skirmish wave announcements (text only, not voiced). */
export const WAVE_LINES = [
  '{you}, Ashen Reach raiders are hitting the ore lanes over Thessaly. Clear them out.',
  'More raiders dropping in from the outer belt. Vectoring them to you.',
  'Heavy signature. That is a bomber, {you}. Lock it up and use your missiles.',
  'They are committing everything they have left. Hold the lane.',
  'Ace on the board: that is Vesk. Everything they have, {you}. Hold on.',
];
export const ACE_NAME = 'Vesk';
export const ACE_FLEE = 'Not today. This is not over, {you}.';
export const ACE_DOWN = 'Vesk is down! That was their ace, {you}. Outstanding.';
export const aceEscaped = (name: string) => `${name} broke off and jumped out. We will see that one again.`;
export const KILL_LINES = ['Good kill, {you}.', 'Confirmed kill. Keep it up.', 'Splash one for {you}.'];
/** The wingmen's own lines: Lark is excitable and talks too much, Vane is dry and hates fuss. */
type Wingman = (typeof WINGMEN)[number];
export const WING_KILL_LINES: Record<Wingman, string[]> = {
  Lark: ['Yes! I got him! I got him!', 'Woo! Scratch one raider!', 'That one was mine, {you}!', 'Boom! Did you see that?'],
  Vane: ["Got him. Who's next?", 'One less to worry about.', "You're welcome, {you}.", 'Should have stayed home.'],
};
export const wingDownLine = (name: string) => `${name} is down. Ejection confirmed, SAR is on the way.`;
/** Missions that relaunch fighters (Breakwater): this one won't be back. Lark and Vane live on in the story, so they're only hurt. */
export const wingGoneLine = (name: string) => ((WINGMEN as readonly string[]).includes(name) ? `${name} is down. Ejected, but hurt. They will not fly again today.` : `${name} is gone. No ejection.`);
export const HAULER_BREACH = 'Hull breach! We are breaking up!';
export const MISSILE_WARNING = 'Missile launch detected. Drop flares.';
export const beamWarning = (name: string) => `${name} is charging its beam. Watch for the red line.`;
export const BAY_LINE = 'You are down on the deck. Hold still, patching you up.';
export const ORDER_REPLIES: Record<Wingman, Record<string, string[]>> = {
  Lark: {
    auto: ['Finally! Weapons free!', "Let's go hunting!", "We've got your back, {you}!"],
    attack: ['On it! Going in hot!', 'I see it! Moving in!', "Right with you! Let's finish this!"],
    form: ['Coming back to you!', 'Miss me already?', 'On your wing, {you}!'],
    disable: ['Going for her engines!', "Let's see her run without engines!", 'Engines! On my way!'],
    turrets: ["I'll take her guns! Cover me!", "Let's pull her teeth!", 'Going for the turrets! Wish me luck!'],
  },
  Vane: {
    auto: ['My kind of order.', 'Weapons free. About time.', "Go. I've got your back, {you}."],
    attack: ['I see it. Going in.', 'Consider it dead.', 'With pleasure.'],
    form: ['Falling in. Try to keep up.', 'Fine. Coming back.', 'On your wing, {you}. Fly straight for once.'],
    disable: ["Going for her engines. She's not leaving.", "She won't get far.", 'Engines first. Smart.'],
    turrets: ['Taking her guns apart.', 'I hate those turrets.', 'Turrets. Fine. Keep them looking at you.'],
  },
};

/**
 * Deterministic "random" for chatter: a hash of the sim time and an id, so the same game replays the same
 * lines (Game state must not depend on Math.random) without drawing from the world's RNG (which would shift
 * every later sim roll and with it the balance numbers).
 */
function roll(w: World, salt: number): number {
  let h = (Math.round(w.t * 60) * 374761393 + salt * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export const chance = (w: World, salt: number, p: number): boolean => roll(w, salt) < p;
export const pick = <T>(w: World, salt: number, a: readonly T[]): T => a[Math.floor(roll(w, salt + 7919) * a.length)];
