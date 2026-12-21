import { describe, it, expect } from 'vitest';
import { offerOf, canDoOf, sharedFrom, myStepFor, scheduleAt, patternOf, isPassStep, newBall, reduceBall, landing, ballPos, ballHe, centerLine, FLIGHT_MS } from '../room/pair.js';
import { buildGoalWorkout } from '../coTraining/goalWorkout.js';
import { joinProblem, maxOf } from '../room/room.js';
import { DEMO_PROFILE } from '../../../harness/ui/demoData.js';

const DANI = DEMO_PROFILE;
const YOSSI = { ...DEMO_PROFILE, age: 16, sport: 'football', amputationSide: null, amputationLevel: null, mobilityAid: 'none', disability: null };
const PA = buildGoalWorkout(DANI, 'dani', 'strength', '424242');
const PB = buildGoalWorkout(YOSSI, 'yossi', 'strength', '424242');

describe('6.6 v3 PAIR — the SAME exercise for both, each in his body\'s version', () => {
  it('the host offers his patterns; the partner answers only a SUBSET of that offer (nothing else about his body)', () => {
    const offer = offerOf(PA);
    expect(new Set(offer).size).toBe(offer.length);
    const can = canDoOf(offer, PB);
    expect(can.every(p => offer.includes(p))).toBe(true);
    expect(can.length).toBeLessThan(offer.length);                    // the two bodies differ: not everything is shared
  });
  it('the shared workout: the patterns both have, in the host\'s order; each one\'s OWN version of every shared exercise', () => {
    const r = sharedFrom(PA, canDoOf(offerOf(PA), PB));
    expect(r.ok).toBe(true);
    expect(r.shared.patterns.length).toBeGreaterThanOrEqual(3);
    for (const p of r.shared.patterns) {
      const a = myStepFor(PA, p); const b = myStepFor(PB, p);
      expect(patternOf(a)).toBe(p); expect(patternOf(b)).toBe(p);      // the SAME exercise …
    }
    const pass = r.shared.patterns.find(p => p === 'shadowPass');
    expect(pass).toBe('shadowPass');                                   // a passing exercise is shared → the virtual ball
    expect(myStepFor(PA, pass).he).not.toBe(myStepFor(PB, pass).he);   // … in each body's version (Dani's leg side)
    expect(sharedFrom(PA, ['gluteBridge']).ok).toBe(false);            // too few shared → not a pair workout
    expect(sharedFrom(PA, r.shared.patterns, { stepSeconds: 10 }).shared.seconds.every(x => x === 10)).toBe(true);
  });
  it('IN SYNC: one schedule — both devices are always on the same exercise', () => {
    const sh = { patterns: ['a', 'b', 'c'], seconds: [60, 45, 30] };
    expect(scheduleAt(sh, 1000, 500).index).toBe(-1);
    expect(scheduleAt(sh, 1000, 1000)).toEqual({ index: 0, stepAt: 1000, left: 60, done: false });
    expect(scheduleAt(sh, 1000, 61000 + 10000)).toEqual({ index: 1, stepAt: 61000, left: 35, done: false });
    expect(scheduleAt(sh, 1000, 1000 + 135000).done).toBe(true);
  });
  it('a pair room is for 2', () => {
    expect(maxOf({ mode: 'pair' })).toBe(2); expect(maxOf({ mode: 'group' })).toBe(4);
    const r = { host: 'h', members: ['h', 'a'], invited: ['a', 'b'], status: 'lobby', mode: 'pair' };
    expect(joinProblem(r, 'b', () => true)).toContain('2');
  });
});

describe('6.6 v3 PAIR — the virtual ball (send → receive → his turn); separate counts', () => {
  it('only the holder passes; the ball flies, then the other receives it and it is his turn; each one\'s own counts', () => {
    let b = newBall(3, 'dani');
    expect(isPassStep({ catalogId: 'shadowPass|standard|full|right|k10' })).toBe(true);
    expect(reduceBall(b, { type: 'pass', from: 'yossi', to: 'dani', at: 0, n: 1 })).toBe(b);         // not his ball
    b = reduceBall(b, { type: 'pass', from: 'dani', to: 'yossi', at: 1000, n: 1 });
    expect(b.flight).toEqual({ from: 'dani', to: 'yossi', at: 1000 }); expect(b.holder).toBeNull();
    expect(reduceBall(b, { type: 'pass', from: 'dani', to: 'yossi', at: 1100, n: 2 })).toBe(b);       // one ball at a time
    expect(landing(b, 1000 + FLIGHT_MS - 1)).toBeNull();
    b = reduceBall(b, landing(b, 1000 + FLIGHT_MS));
    expect(b.holder).toBe('yossi');
    expect(ballHe(b, 'yossi', 'דני')).toContain('אצלך');
    b = reduceBall(b, { type: 'pass', from: 'yossi', to: 'dani', at: 5000, n: 2 });
    b = reduceBall(b, landing(b, 5000 + FLIGHT_MS));
    expect(b.passes).toEqual({ dani: 1, yossi: 1 }); expect(b.received).toEqual({ yossi: 1, dani: 1 });
    expect(b.holder).toBe('dani');
  });
  it('the same events on both devices → the same ball (the reducer is deterministic); a duplicate / out-of-order pass is ignored', () => {
    const evs = [{ type: 'pass', from: 'dani', to: 'yossi', at: 0, n: 1 }, { type: 'land', n: 1 }, { type: 'pass', from: 'yossi', to: 'dani', at: 2000, n: 2 }, { type: 'land', n: 2 }];
    const a = evs.reduce(reduceBall, newBall(1, 'dani')); const c = evs.reduce(reduceBall, newBall(1, 'dani'));
    expect(a).toEqual(c);
    expect(reduceBall(a, evs[0])).toBe(a);
  });
  it('where the ball is drawn: on the holder\'s window, or on the way between the two', () => {
    const b = reduceBall(newBall(1, 'dani'), { type: 'pass', from: 'dani', to: 'yossi', at: 0, n: 1 });
    expect(ballPos(newBall(1, 'dani'), ['dani', 'yossi'], 0)).toBe(0);
    expect(ballPos(b, ['dani', 'yossi'], FLIGHT_MS / 2)).toBeCloseTo(0.5);
  });
});

describe('6.6 v3 — the centre line follows the room\'s KIND (a pair never says "each one his own workout")', () => {
  const base = { pair: true, goalHe: 'טכניקה וענף' };
  it('a PAIR, every moment: before the friend joins, while building, ready, the countdown, an exercise, the ball, the end', () => {
    expect(centerLine({ ...base, status: 'lobby', hasPartner: false })).toBe('טכניקה וענף · אימון זוגי — ממתין לחבר');
    expect(centerLine({ ...base, status: 'lobby', hasPartner: true, shared: false })).toBe('טכניקה וענף · בונים אימון משותף לשניכם…');
    expect(centerLine({ ...base, status: 'lobby', hasPartner: true, shared: true, firstHe: 'גשר ישבן' })).toBe('טכניקה וענף · אותו תרגיל לשניכם — מתחילים בגשר ישבן');
    expect(centerLine({ ...base, status: 'live', firstHe: 'גשר ישבן' })).toBe('מתחילים יחד: גשר ישבן');
    expect(centerLine({ ...base, status: 'live', stepHe: 'שכיבות סמיכה', reps: 3, target: 20 })).toBe('שכיבות סמיכה · 3/20 · אותו תרגיל לשניכם');
    expect(centerLine({ ...base, status: 'live', stepHe: 'מסירה בכדור לקיר', ballLine: '⚽ הכדור אצלך — מסור!' })).toBe('מסירה בכדור לקיר · ⚽ הכדור אצלך — מסור!');
    expect(centerLine({ ...base, status: 'live', done: true })).toContain('הזוגי');
    for (const st of ['lobby', 'live']) for (const x of [{ hasPartner: false }, { hasPartner: true }, { hasPartner: true, shared: true }, { stepHe: 'x' }]) {
      expect(centerLine({ ...base, status: st, ...x })).not.toContain('כל אחד באימון שלו');
    }
  });
  it('a GROUP room keeps "each one his own workout"; a pain stop wins everywhere', () => {
    expect(centerLine({ pair: false, status: 'lobby', goalHe: 'כוח' })).toBe('כוח · כל אחד באימון שלו');
    expect(centerLine({ pair: true, status: 'live', stepHe: 'x', stopped: true })).toBe('האימון נעצר בשבילך');
  });
});
