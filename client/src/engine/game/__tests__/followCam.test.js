import { describe, it, expect } from 'vitest';
import { createFollowCam } from '../followCam.js';

const run = (cam, n, f) => { let r; for (let i = 0; i < n; i++) r = cam.update({ t: i * 100, ...f(i) }); return r; };

describe('the follow-cam (a broadcast-style crop of the frame)', () => {
  it('moves to the ball and its players, zooms on a tight duel, stays inside the frame', () => {
    const cam = createFollowCam();
    const r = run(cam, 80, () => ({ ball: { x: 0.8, y: 0.6 }, players: [{ x: 0.78, y: 0.6 }, { x: 0.83, y: 0.62 }] }));
    expect(r.cx).toBeGreaterThan(0.7);
    expect(r.zoom).toBeGreaterThan(1.5);
    expect(r.x0 + r.w).toBeLessThanOrEqual(1.000001);
    expect(r.x0).toBeGreaterThanOrEqual(0);
  });
  it('STEADY: a small wobble of the ball does not move the view (the dead zone)', () => {
    const cam = createFollowCam();
    run(cam, 80, () => ({ ball: { x: 0.5, y: 0.6 }, players: [{ x: 0.45, y: 0.6 }, { x: 0.55, y: 0.6 }] }));
    const a = cam.update({ t: 8100, ball: { x: 0.5, y: 0.6 }, players: [{ x: 0.45, y: 0.6 }, { x: 0.55, y: 0.6 }] });
    const b = run(cam, 20, (i) => ({ ball: { x: 0.5 + (i % 2 ? 0.02 : -0.02), y: 0.6 }, players: [{ x: 0.45, y: 0.6 }, { x: 0.55, y: 0.6 }] }));
    expect(Math.abs(b.cx - a.cx)).toBeLessThan(0.02);
  });
  it('a wide spread of players → a wider view; no ball and no players → the whole frame', () => {
    const cam = createFollowCam();
    const wide = run(cam, 80, () => ({ ball: { x: 0.5, y: 0.6 }, players: [{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.7 }, { x: 0.5, y: 0.6 }] }));
    expect(wide.zoom).toBeLessThan(1.4);
    const cam2 = createFollowCam();
    const none = run(cam2, 80, () => ({ ball: null, players: [] }));
    expect(none.zoom).toBeCloseTo(1, 1);
  });
  it('the ball lost for a moment: the view holds, then follows the players', () => {
    const cam = createFollowCam();
    run(cam, 60, () => ({ ball: { x: 0.3, y: 0.6 }, players: [{ x: 0.3, y: 0.6 }, { x: 0.35, y: 0.62 }] }));
    const held = cam.update({ t: 6100, ball: null, players: [{ x: 0.3, y: 0.6 }] });
    expect(held.cx).toBeLessThan(0.45);
  });
});
