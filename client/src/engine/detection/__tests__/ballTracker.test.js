import { describe, it, expect } from 'vitest';
import { createBallTracker } from '../ballTracker.js';

// a detection given in FRAME coordinates, converted into the region's own coordinates (what the model returns)
const inRegion = (r, x, y, score = 0.8, s = 0.02) => ({ x: (x - r.x) / r.w, y: (y - r.y) / r.h, w: s / r.w, h: s / r.h, score });

describe('the smart ball tracker', () => {
  it('searches the whole frame until a ball is found, then tracks a window around it', () => {
    const tr = createBallTracker({ windowFrac: 0.5 });
    let r = tr.nextRegion(0);
    expect(r).toMatchObject({ x: 0, y: 0, w: 1, h: 1, mode: 'search' });
    const b = tr.update(r, [inRegion(r, 0.6, 0.7)], 0);
    expect(b.x).toBeCloseTo(0.6, 5);
    r = tr.nextRegion(50);
    expect(r.mode).toBe('track');
    expect(r.w).toBeCloseTo(0.5, 5);
    expect(r.x + r.w / 2).toBeCloseTo(0.6, 5);                      // centred on the ball
  });
  it('a window detection is mapped back to the frame', () => {
    const tr = createBallTracker({ windowFrac: 0.5 });
    tr.update(tr.nextRegion(0), [inRegion({ x: 0, y: 0, w: 1, h: 1 }, 0.5, 0.5)], 0);
    const r = tr.nextRegion(40);
    const b = tr.update(r, [{ x: 0.6, y: 0.5, w: 0.05, h: 0.05, score: 0.9 }], 40);
    expect(b.x).toBeCloseTo(r.x + 0.6 * r.w, 6);
    expect(b.w).toBeCloseTo(0.05 * r.w, 6);
  });
  it('the window follows the ball by its velocity', () => {
    const tr = createBallTracker({ windowFrac: 0.4 });
    tr.update(tr.nextRegion(0), [inRegion({ x: 0, y: 0, w: 1, h: 1 }, 0.30, 0.6)], 0);
    let r = tr.nextRegion(100);
    tr.update(r, [inRegion(r, 0.35, 0.6)], 100);                     // moving right 0.05 / 100 ms
    r = tr.nextRegion(200);
    expect(r.x + r.w / 2).toBeGreaterThan(0.36);                     // the window leads the ball
  });
  it('the pitch filter: a "ball" in the sky is never picked', () => {
    const tr = createBallTracker();
    const onPitch = (x, y) => y > 0.35;                              // the pitch starts at 35 % of the height
    const r = tr.nextRegion(0);
    const b = tr.update(r, [inRegion(r, 0.5, 0.1, 0.95), inRegion(r, 0.2, 0.8, 0.6)], 0, onPitch);
    expect(b.y).toBeCloseTo(0.8, 5);
  });
  it('in TRACK a confident far-away candidate is not "the ball" (gated); in SEARCH the most confident wins', () => {
    const tr = createBallTracker({ windowFrac: 1, gate: 0.1 });       // a full-frame "window" to test the gate alone
    tr.update(tr.nextRegion(0), [inRegion({ x: 0, y: 0, w: 1, h: 1 }, 0.5, 0.5)], 0);
    const r = { x: 0, y: 0, w: 1, h: 1 };
    const b = tr.update(r, [inRegion(r, 0.9, 0.9, 0.99), inRegion(r, 0.52, 0.5, 0.6)], 30);
    expect(b.x).toBeCloseTo(0.52, 5);
  });
  it('misses widen the window, then the tracker goes back to searching the whole frame', () => {
    const tr = createBallTracker({ windowFrac: 0.4, growPerMiss: 0.25, maxMisses: 2 });
    tr.update(tr.nextRegion(0), [inRegion({ x: 0, y: 0, w: 1, h: 1 }, 0.5, 0.5)], 0);
    let r = tr.nextRegion(10); tr.update(r, [], 10);
    r = tr.nextRegion(20);
    expect(r.w).toBeCloseTo(0.5, 5);                                 // 0.4 × 1.25
    tr.update(r, [], 20);
    r = tr.nextRegion(30); tr.update(r, [], 30);
    expect(tr.nextRegion(40).mode).toBe('search');
  });
  it('the reported ball expires after staleMs', () => {
    const tr = createBallTracker({ staleMs: 500 });
    tr.update(tr.nextRegion(0), [inRegion({ x: 0, y: 0, w: 1, h: 1 }, 0.5, 0.5)], 0);
    expect(tr.current(400)).not.toBeNull();
    expect(tr.current(700)).toBeNull();
  });
  it('a low score is ignored', () => {
    const tr = createBallTracker({ threshold: 0.5 });
    const r = tr.nextRegion(0);
    expect(tr.update(r, [inRegion(r, 0.5, 0.5, 0.3)], 0)).toBeNull();
  });
});
