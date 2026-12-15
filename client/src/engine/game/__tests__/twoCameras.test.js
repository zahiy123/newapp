import { describe, it, expect } from 'vitest';
import { toMaster, cameraPosition, fuseFrames, teamAgreement, viewWeight } from '../cameraFusion.js';
import { createTrackRecorder, parseTrack, analyseDual, analyseSingle, trackQuality, LOCK } from '../cameraTrack.js';
import { envelope, onsets, findLag } from '../audioSync.js';
import { AMPUTEE_PITCH as P } from '../pitch.js';

const pl = (x, y, team, extra = {}) => ({ foot: { x, y }, team, role: 'field', crutchTips: [], ...extra });

describe('Two phones — the coordinates', () => {
  it('a phone on the OPPOSITE touch line sees the pitch turned 180°: its frame is rotated into camera 1\'s', () => {
    const f = { t: 0, ball: { x: 10, y: 5 }, players: [pl(20, 8, 'A', { crutchTips: [{ x: 20.5, y: 8.3 }] })] };
    const m = toMaster(f, 'far_centre');
    expect(m.ball).toEqual({ x: 50, y: 35 });
    expect(m.players[0].foot).toEqual({ x: 40, y: 32 });
    expect(m.players[0].crutchTips[0].x).toBeCloseTo(39.5); expect(m.players[0].crutchTips[0].y).toBeCloseTo(31.7);
    expect(toMaster(f, 'near_left')).toBe(f);                     // the same side: unchanged
  });
  it('where each camera stands (camera 1\'s coordinates) and how much a point is trusted', () => {
    expect(cameraPosition('near_centre')).toEqual({ x: 30, y: 46 });
    expect(cameraPosition('far_centre')).toEqual({ x: 30, y: -6 });
    expect(viewWeight({ x: 30, y: 40 }, cameraPosition('near_centre'))).toBeGreaterThan(viewWeight({ x: 30, y: 2 }, cameraPosition('near_centre')));
  });
});

describe('Two phones — one frame', () => {
  const c1 = (frame) => ({ frame, pos: cameraPosition('near_centre') });
  const c2 = (frame) => ({ frame, pos: cameraPosition('far_centre') });
  it('the ball: both agree → one ball between them (closer to the nearer camera); one camera occluded → the other\'s', () => {
    const f = fuseFrames(c1({ t: 0, ball: { x: 30, y: 30 }, players: [] }), c2({ t: 0, ball: { x: 30.6, y: 30 }, players: [] }));
    expect(f.src.ball).toBe('both'); expect(f.ball.x).toBeGreaterThan(30); expect(f.ball.x).toBeLessThan(30.6);
    const g = fuseFrames(c1({ t: 0, ball: null, players: [] }), c2({ t: 0, ball: { x: 12, y: 8 }, players: [] }));
    expect(g.ball).toEqual({ x: 12, y: 8 }); expect(g.src.ball).toBe(2);
  });
  it('the ball: they disagree → the one that continues the ball\'s path', () => {
    const f = fuseFrames(c1({ t: 100, ball: { x: 50, y: 10 }, players: [] }), c2({ t: 100, ball: { x: 21, y: 20 }, players: [] }), { prevBall: { x: 20, y: 20 }, dtMs: 100 });
    expect(f.src.ball).toBe(2);
  });
  it('the players: the same player seen by both = one (his crutch tips from both); a player hidden from one camera is kept; two teams side by side stay two', () => {
    const f = fuseFrames(
      c1({ t: 0, ball: null, players: [pl(10, 10, 'A', { crutchTips: [{ x: 10.5, y: 10.2 }] }), pl(30, 20, 'B'), pl(40, 30, 'A')] }),
      c2({ t: 0, ball: null, players: [pl(10.4, 10.3, 'A', { crutchTips: [{ x: 9.5, y: 10.2 }], lying: true }), pl(30.9, 20, 'A'), pl(50, 5, 'B')] }),
    );
    expect(f.src.players).toEqual({ both: 1, only1: 2, only2: 2 });
    const merged = f.players.find(p => p.seen === 'both');
    expect(merged.crutchTips).toHaveLength(2);
    expect(merged.lying).toBe(true);                  // camera 2 is nearer that player (y = 10) → its view decides
    expect(f.players).toHaveLength(5);
  });
  it('the team letters: mostly opposite over 20+ pairs → camera 2\'s letters are swapped', () => {
    expect(teamAgreement(Array.from({ length: 30 }, (_, i) => (i < 27 ? ['A', 'B'] : ['A', 'A']))).swap).toBe(true);
    expect(teamAgreement(Array.from({ length: 30 }, () => ['A', 'A'])).swap).toBe(false);
  });
});

// a synthetic match moment: the ball rolls over the NEAR touch line (y = 40) after an A player kicked it; camera 1
// (near side) loses the ball behind a player for most of it; camera 2 (far side, rotated) sees all of it
function makeTracks({ lagMs = 3000, occlude = true, lock1 = () => LOCK.auto, lock2 = () => LOCK.auto } = {}) {
  const r1 = createTrackRecorder({ mode: 'dual', phone: 1, placement: 'near_centre', sides: { A: 'left', B: 'right' } });
  const r2 = createTrackRecorder({ mode: 'dual', phone: 2, placement: 'far_centre', sides: { A: 'right', B: 'left' } });
  for (let i = 0; i < 60; i++) {
    const t = i * 100;
    // the ball: still at the A player's foot for 1 s, then it rolls toward the near touch line and over it
    const ball = i < 10 ? { x: 30, y: 30 } : { x: 30 + (i - 10) * 0.05, y: Math.min(45, 30 + (i - 10) * 1.0) };
    const players = [pl(29.6, 30, 'A'), pl(36, 20, 'B')];
    const seen1 = !occlude || i < 12 || i > 40;
    r1.push(t, { ball: seen1 ? ball : null, players }, lock1(i));
    const rot = (q) => ({ x: P.length - q.x, y: P.width - q.y });
    r2.push(t + lagMs, { ball: rot(ball), players: players.map(p => ({ ...p, foot: rot(p.foot) })) }, lock2(i));
  }
  return [parseTrack(JSON.parse(JSON.stringify(r1.toJSON()))), parseTrack(JSON.parse(JSON.stringify(r2.toJSON())))];
}

describe('Two phones — the analysis of the two tracks', () => {
  it('the track file round-trips; a wrong file is refused', () => {
    const [t1] = makeTracks();
    expect(t1.meta.placement).toBe('near_centre'); expect(t1.frames).toHaveLength(60);
    expect(trackQuality(t1).ballPct).toBeLessThan(60);
    expect(() => parseTrack({ kind: 'x' })).toThrow();
  });
  it('fused + synced: the ball hidden from camera 1 is covered by camera 2 → the kick-in is called', () => {
    const [t1, t2] = makeTracks();
    const r = analyseDual(t1, t2, { lagMs: 3000 });
    expect(r.error).toBeUndefined();
    expect(r.coverage.ball.cam1).toBeLessThan(60);
    expect(r.coverage.ball.fused).toBeGreaterThanOrEqual(95);
    expect(r.coverage.ball.recoveredFrom2).toBeGreaterThan(40);
    const k = r.suggestions.find(s => s.kind === 'kick_in');
    expect(k).toBeTruthy(); expect(k.to).toBe('B');
    expect(k.byCam1).toBe(false);                     // camera 1 alone missed it
    expect(analyseSingle(t1).suggestions.find(s => s.kind === 'kick_in')).toBeUndefined();
  });
  it('a wrong sync = no overlap / no calibration → a clear error, never a guess', () => {
    const [t1, t2] = makeTracks();
    expect(analyseDual(t1, t2, { lagMs: 60000 }).error).toBeTruthy();
    const [, never] = makeTracks({ lock2: () => LOCK.none });
    expect(analyseDual(t1, never, { lagMs: 3000 }).error).toContain('ננעל');
  });
});

describe('Two phones — the sound sync', () => {
  it('the same whistle / claps in two recordings started 2.37 s apart → the lag is found', () => {
    const rate = 4000; const len = rate * 40;
    let seed = 3; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
    const events = [3.1, 7.4, 8.0, 15.2, 21.7, 22.1, 30.5];          // whistles / kicks (seconds, in the "real" time)
    const rec = (startS) => {
      const x = new Float32Array(len);
      for (let i = 0; i < len; i++) x[i] = rnd() * 0.02;
      for (const e of events) { const at = Math.round((e - startS) * rate); for (let k = 0; k < rate * 0.25; k++) if (at + k >= 0 && at + k < len) x[at + k] += Math.sin(k * 0.9) * 0.8; }
      return x;
    };
    const a = onsets(envelope(rec(0), rate)); const b = onsets(envelope(rec(-2.37), rate));   // camera 2 started 2.37 s earlier
    const r = findLag(a, b, 100, { maxLagS: 10 });
    expect(Math.abs(r.lagMs - 2370)).toBeLessThanOrEqual(20);
    expect(r.confidence).toBeGreaterThan(1.2);
  });
});

describe('The automatic lock — locked / unlocked moments', () => {
  it('each moment carries its lock; the lock share is reported; an old v1 file counts as a manual lock', () => {
    const [t1] = makeTracks({ lock1: (i) => (i < 30 ? LOCK.auto : LOCK.none) });
    expect(t1.meta.lockPct).toBe(50); expect(trackQuality(t1).lockPct).toBe(50);
    const old = parseTrack({ kind: 'amputee-camera-track', v: 1, metric: true, frames: [{ t: 0, b: [1, 2], p: [] }] });
    expect(old.frames[0].lock).toBe(LOCK.manual);
  });
  it('one phone: the line rules run only on the LOCKED run — the same kick-in with the lock lost before it is not called', () => {
    const [ok] = makeTracks({ occlude: false });
    expect(analyseSingle(ok).suggestions.find(s => s.kind === 'kick_in')).toBeTruthy();
    const [lost] = makeTracks({ occlude: false, lock1: (i) => (i < 15 ? LOCK.auto : LOCK.none) });
    expect(analyseSingle(lost).suggestions.find(s => s.kind === 'kick_in')).toBeUndefined();
  });
  it('two phones: phone 1 unlocked during the play → the locked view of phone 2 alone still calls the kick-in', () => {
    const [t1, t2] = makeTracks({ occlude: false, lock1: (i) => (i < 12 ? LOCK.auto : LOCK.none) });
    const r = analyseDual(t1, t2, { lagMs: 3000 });
    expect(r.lockPct).toEqual({ cam1: 20, cam2: 100 });
    expect(r.suggestions.find(s => s.kind === 'kick_in')).toMatchObject({ to: 'B' });
  });
});
