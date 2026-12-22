import { describe, expect, it } from 'vitest';
import { MOOD, nextMood, type MoodState } from '../src/audio/mood';
import tracks from '../src/audio/music/tracks.json';
import { SCENE_SECS } from '../src/ui/intro';
import { createWorld, spawnShip } from '../src/sim/world';

describe('music', () => {
  const setup = () => {
    const w = createWorld(), p = spawnShip(w, 'fighter', 0, 0, 0, 0, 'Kestrel');
    p.ai = false;
    return { w, p, m: { mood: 'calm', until: 0 } as MoodState };
  };

  it('is calm until enemies are near, and stays up a while after the last one', () => {
    const { w, p, m } = setup(), e = spawnShip(w, 'raider', 1, MOOD.battle.near + 500, 0, 0, 'r');
    let s = nextMood(m, w, p.id, 1);
    expect(s.mood).toBe('calm');
    e.x = MOOD.battle.near - 100;
    s = nextMood(s, w, p.id, 2);
    expect(s.mood).toBe('battle');
    e.dead = true;
    expect(nextMood(s, w, p.id, 2 + MOOD.battle.hold - 0.1).mood).toBe('battle');
    expect(nextMood(s, w, p.id, 2 + MOOD.battle.hold + 0.1).mood).toBe('calm');
  });

  it('a capital ship or an ace takes over from the dogfight, then hands back to it', () => {
    const { w, p, m } = setup(), e = spawnShip(w, 'raider', 1, 500, 0, 0, 'r'), d = spawnShip(w, 'destroyer', 1, 2000, 0, 0, 'D');
    let s = nextMood(m, w, p.id, 1);
    expect(s.mood).toBe('boss');
    d.dead = true;
    s = nextMood(s, w, p.id, 5);
    expect(s.mood).toBe('boss');
    s = nextMood(s, w, p.id, 1 + MOOD.boss.hold + 0.1);
    expect(s.mood).toBe('battle');
    e.ace = true;
    expect(nextMood(s, w, p.id, 20).mood).toBe('boss');
  });

  it('practice drones and friends leave it calm', () => {
    const { w, p, m } = setup();
    spawnShip(w, 'raider', 1, 300, 0, 0, 'drone').ai = false;
    spawnShip(w, 'carrier', 0, 300, 0, 0, 'Halcyon');
    expect(nextMood(m, w, p.id, 1).mood).toBe('calm');
  });

  it("the intro's track is as long as the intro (cut to its scenes: scripts/music.py)", () => {
    expect(SCENE_SECS.reduce((a, b) => a + b, 0)).toBeCloseTo(93.9, 1);
    expect(SCENE_SECS.slice(0, 5).reduce((a, b) => a + b, 0)).toBeCloseTo(77.7, 1);
    expect(tracks.loop.calm).toBeGreaterThan(60);
  });
});
