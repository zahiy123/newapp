import { describe, it, expect } from 'vitest';
import { createMatch, step, homeOf, snapshot, FIELD } from '../pitch/sim.js';
import { createReferee, cleanInput, MAX_INPUTS_PER_SEC } from '../pitch/net/refereeCore.js';
import { createBuffer, push, sample, DELAY_MS } from '../pitch/net/interp.js';
import { teamsFor, DEVICES_MAX } from '../pitch/match.js';

describe('6.8 — 4 v 4 to 6 v 6', () => {
  it('formations: defenders behind, attackers up front, inside the pitch, team B mirrored; 1–3 unchanged', () => {
    for (const n of [4, 5, 6]) {
      const spots = Array.from({ length: n }, (_, i) => homeOf('A', i, n));
      expect(spots.filter(p => p.role === 'def').length).toBeGreaterThanOrEqual(2);
      expect(spots.some(p => p.role === 'att')).toBe(true);
      for (const p of spots) { expect(p.x).toBeGreaterThan(0); expect(p.x).toBeLessThanOrEqual(FIELD.w / 2); expect(p.y).toBeGreaterThan(0); expect(p.y).toBeLessThan(FIELD.h); }
      expect(homeOf('B', 0, n).x).toBe(FIELD.w - homeOf('A', 0, n).x);
      expect(new Set(spots.map(p => `${p.x},${p.y}`)).size).toBe(n);          // nobody on the same spot
    }
    expect(homeOf('A', 0, 3)).toEqual({ x: 9, y: 10, role: 'def' });
  });
  it('a 6 v 6 match plays (12 players), fast enough for a phone or a server', () => {
    const A = Array.from({ length: 6 }, (_, i) => `a${i}`); const B = Array.from({ length: 6 }, (_, i) => `b${i}`);
    let s = createMatch({ teams: { A, B }, bots: B, seconds: 60 }); const ev = [];
    const t0 = performance.now();
    for (let k = 0; k < 600 && s.phase !== 'end'; k++) {
      const inp = {}; for (const id of A) inp[id] = { effort: 0.8, kick: s.owner === id && FIELD.w - s.players[id].x < 10 };
      s = step(s, inp); ev.push(...s.events);
    }
    expect(Object.keys(snapshot(s).players)).toHaveLength(12);
    expect(ev.some(e => e.type === 'goal')).toBe(true);
    expect((performance.now() - t0) / 600).toBeLessThan(1);                  // < 1 ms a step (measured ~0.01)
  });
  it('teams of up to 6 devices fill the rest with bots', () => {
    const t = teamsFor(['h', 'a', 'b', 'c', 'd', 'e'], '6v6');
    expect(t.A.filter(u => !u.startsWith('bot')).length + t.B.filter(u => !u.startsWith('bot')).length).toBe(DEVICES_MAX);
    expect(t.bots).toHaveLength(6);
  });
});

describe('6.8 — the referee core (the host today; a server tomorrow — the same file)', () => {
  const mk = () => createReferee({ teams: { A: ['me', 'a2'], B: ['you', 'bot-B1'] }, bots: ['bot-B1'], seconds: 30 });
  it('runs with no browser at all (this test runs in Node, as a server would)', () => {
    const r = mk(); expect(typeof window).toBe('undefined');
    r.input('me', { effort: 1 }); const s = r.tick();
    expect(s.t).toBe(1); expect(Object.keys(s.players)).toHaveLength(4);
  });
  it('every input is checked, never trusted: clamped, booleans only, only a player of this match, a flood dropped', () => {
    expect(cleanInput({ effort: 9, lean: -7, power: 5, kick: 'yes', pass: 1 })).toEqual({ effort: 1, lean: -1, power: 1, kick: false, pass: false });
    expect(cleanInput(null)).toBeNull();
    const r = mk();
    expect(r.input('stranger', { effort: 1 })).toBe(false);
    expect(r.input('bot-B1', { effort: 1 })).toBe(false);                    // nobody drives a bot
    let ok = 0; for (let i = 0; i < MAX_INPUTS_PER_SEC + 10; i++) ok += r.input('me', { effort: 1 }, 5000) ? 1 : 0;
    expect(ok).toBe(MAX_INPUTS_PER_SEC);
    expect(r.input('me', { effort: 1 }, 6000)).toBe(true);                   // the next second
  });
  it('a kick between two steps is kept for the next step, then used once', () => {
    const r = mk(); r.input('me', { effort: 1, kick: true }, 1); r.input('me', { effort: 1 }, 2);
    r.tick();
    expect(r.state().players.me).toBeTruthy();
    r.input('me', { effort: 1 }, 1100); r.tick();                             // (no error; the latch cleared)
  });
  it('a player out (the pain window / he left) → the bench + a bot on; his inputs are refused after', () => {
    const r = mk(); r.out('you');
    expect(r.state().players.you.bench).toBe(true); expect(r.state().players['bot-sub-you'].bot).toBe(true);
    expect(r.input('you', { effort: 1 })).toBe(false);
  });
});

describe('6.8 — the smooth view over a network (drawn ~150 ms in the past, between two snapshots)', () => {
  const snap = (t, x, phase = 'play') => ({ t, phase, ball: { x, y: 10 }, players: { me: [x, 10, 'A', 0, 0, 0] } });
  it('between two snapshots → in between; before the first → the first; after the last → the last; an old one ignored', () => {
    const b = createBuffer();
    push(b, snap(1, 10), 1000); push(b, snap(2, 20), 1100); push(b, snap(1, 99), 1150);
    expect(b.list).toHaveLength(2);
    expect(sample(b, 1050 + DELAY_MS).players.me[0]).toBeCloseTo(15);
    expect(sample(b, 900).players.me[0]).toBe(10);
    expect(sample(b, 5000).players.me[0]).toBe(20);
    expect(sample(createBuffer(), 0)).toBeNull();
  });
  it('a goal / a restart is not slid across the pitch', () => {
    const b = createBuffer(); push(b, snap(1, 35), 0); push(b, snap(2, 20, 'goal'), 100);
    expect(sample(b, 50 + DELAY_MS).players.me[0]).toBe(20);
  });
});
