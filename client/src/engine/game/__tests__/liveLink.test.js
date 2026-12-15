import { describe, it, expect } from 'vitest';
import { encodeFrame, decodeFrame, createClockSync, createLiveFusion } from '../liveLink.js';
import { createAmputeeReferee } from '../amputeeReferee.js';
import { AMPUTEE_PITCH as P } from '../pitch.js';

const pl = (x, y, team, extra = {}) => ({ foot: { x, y }, team, role: 'field', crutchTips: [], ...extra });
const rot = (q) => ({ x: P.length - q.x, y: P.width - q.y });

describe('Live link — the message and the clock', () => {
  it('a pitch frame survives the trip (centimetres)', () => {
    const f = { ball: { x: 12.345, y: 7.891 }, players: [pl(3.21, 4.56, 'A', { lying: true, crutchTips: [{ x: 3.5, y: 4.8 }] })] };
    const d = decodeFrame(JSON.parse(JSON.stringify(encodeFrame(1234.4, f, 1))));
    expect(d.t).toBe(1234); expect(d.lock).toBe(1); expect(d.ball).toEqual({ x: 12.35, y: 7.89 });
    expect(d.players[0]).toMatchObject({ foot: { x: 3.21, y: 4.56 }, lying: true, team: 'A' });
  });
  it('the clock offset from pings — the slow round trips are ignored', () => {
    const c = createClockSync();
    const off = 50000;                                 // the secondary's clock is 50 s ahead
    const ping = (t0, up, down) => c.add(t0, t0 + up + off, t0 + up + down);
    ping(0, 20, 20); ping(100, 300, 20); ping(200, 18, 22); ping(300, 21, 19); ping(400, 25, 400);
    expect(c.ready()).toBe(true);
    expect(Math.abs(c.offset() - off)).toBeLessThanOrEqual(3);
    expect(Math.abs(c.toLocal(60000) - 10000)).toBeLessThanOrEqual(3);
  });
});

describe('Live link — the fusion on the primary', () => {
  it('both locked: the ball hidden from the primary comes from the secondary (turned 180°); the referee gets one frame', () => {
    const lf = createLiveFusion({ placement: 'far_centre', P });
    for (let i = 0; i < 5; i++) {
      const ball = { x: 30, y: 30 };
      lf.push({ lock: 1, ball: rot(ball), players: [{ ...pl(0, 0, 'A'), foot: rot({ x: 29.6, y: 30 }) }] }, i * 100 + 10, i * 100 + 60);
    }
    const r = lf.fuse({ t: 400, ball: null, players: [pl(29.5, 30, 'A')] }, 400, true);
    expect(r.fused).toBe(true);
    expect(r.frame.ball).toEqual({ x: 30, y: 30 });
    expect(r.frame.players).toHaveLength(1);           // the same player from both sides = one
    expect(lf.stats().remoteOnlyBall).toBe(1);
  });
  it('the primary NOT locked (its local metres) → its own frame only; the secondary not locked → its own frame only', () => {
    const lf = createLiveFusion({ P });
    lf.push({ lock: 1, ball: { x: 1, y: 1 }, players: [] }, 100, 110);
    expect(lf.fuse({ t: 100, ball: null, players: [] }, 100, false).fused).toBe(false);
    const lf2 = createLiveFusion({ P });
    lf2.push({ lock: 0, ball: { x: 1, y: 1 }, players: [] }, 100, 110);
    expect(lf2.fuse({ t: 100, ball: null, players: [] }, 100, true).fused).toBe(false);
  });
  it('the connection state: never heard / live / stale', () => {
    const lf = createLiveFusion({ P, staleMs: 1500 });
    expect(lf.state(0)).toBe('none');
    lf.push({ lock: 1, ball: null, players: [] }, 1000, 1000);
    expect(lf.state(2000)).toBe('live'); expect(lf.state(3000)).toBe('stale');
  });
  it('the team letters: the secondary tapped the kits the other way round → its letters are swapped after a steady disagreement', () => {
    const lf = createLiveFusion({ placement: 'near_centre', P });
    let swappedAt = null;
    for (let i = 0; i < 40; i++) {
      const t = i * 100;
      lf.push({ lock: 1, ball: null, players: [pl(10, 10, 'B'), pl(20, 20, 'A')] }, t, t);
      const r = lf.fuse({ t, ball: null, players: [pl(10.2, 10, 'A'), pl(20.1, 20, 'B')] }, t, true);
      if (lf.teams().swapped && swappedAt == null) swappedAt = i;
      if (i === 39) expect(r.frame.players.map(p => p.team).sort()).toEqual(['A', 'B']);
    }
    expect(swappedAt).not.toBeNull();
    expect(lf.teams().agree).toBeGreaterThan(90);
  });
  it('end to end: a kick-in only the secondary sees (the primary\'s view of the ball blocked) is called live', () => {
    const lf = createLiveFusion({ placement: 'far_centre', P });
    const ref = createAmputeeReferee({ sides: { A: 'left', B: 'right' } });
    const calls = [];
    for (let i = 0; i < 50; i++) {
      const t = i * 100;
      const ball = i < 10 ? { x: 30, y: 30 } : { x: 30 + (i - 10) * 0.05, y: Math.min(45, 30 + (i - 10)) };
      const players = [pl(29.6, 30, 'A'), pl(36, 20, 'B')];
      lf.push({ lock: 1, ball: rot(ball), players: players.map(p => ({ ...p, foot: rot(p.foot) })) }, t, t + 40);
      const local = { t, ball: i < 12 ? ball : null, players };
      calls.push(...ref.update(lf.fuse(local, t, true).frame));
    }
    expect(calls.find(s => s.kind === 'kick_in')).toMatchObject({ to: 'B' });
  });
});

describe('Live link — the relay (late frames)', () => {
  it('the primary\'s frame waits for the late remote frame, then they merge; the monitor shows the delay and the content', () => {
    const lf = createLiveFusion({ placement: 'far_centre', P });
    const out = [];
    for (let i = 0; i < 30; i++) {
      const t = i * 100;
      // the remote frame of moment t arrives 1 s late (the relay)
      if (i >= 10) { const tr = t - 1000; lf.push({ lock: 1, ball: rot({ x: 20, y: 20 }), players: [{ ...pl(0, 0, 'A'), foot: rot({ x: 19.6, y: 20 }) }] }, tr, t); }
      out.push(...lf.fuseDelayed({ t, ball: null, players: [pl(19.5, 20, 'A')] }, t, true, 1500));
    }
    expect(out.length).toBe(15);                       // the frames of 0 … 1.4 s are judged at 1.5 … 2.9 s
    expect(out.filter(r => r.fused).length).toBeGreaterThan(10);
    expect(out[out.length - 1].frame.ball).toEqual({ x: 20, y: 20 });
    expect(lf.stats().latencyMs).toBeGreaterThan(900);
    expect(lf.stats()).toMatchObject({ lastPlayers: 1, lastBall: true, lastLock: 1 });
    expect(lf.state(3000, 4000)).toBe('live');
  });
});
