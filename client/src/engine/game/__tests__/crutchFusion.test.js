import { describe, it, expect } from 'vitest';
import { createCrutchFusion, tipFromBox, ownerOf } from '../crutchFusion.js';

// a player standing at x with crutches: the wrists at hip height, the feet on the ground
const player = (x, { crutches = true } = {}) => ({
  foot: { x, y: 0.8 },
  wrists: [{ x: x - 0.02, y: 0.62 }, { x: x + 0.02, y: 0.62 }],
  poseTips: crutches ? [{ x: x - 0.03, y: 0.8 }, { x: x + 0.03, y: 0.8 }] : [{ x: x - 0.01, y: 0.8 }],
});
// a crutch box held by the left wrist of the player at x: from the wrist (0.6) to the ground (0.8)
const box = (x, t = 0) => ({ x: x - 0.03, y: 0.7, w: 0.02, h: 0.2, t });

describe('the crutch tip from a box', () => {
  it('an upright crutch → the bottom centre', () => {
    expect(tipFromBox({ x: 0.5, y: 0.5, w: 0.02, h: 0.2 }, { x: 0.5, y: 0.4 })).toEqual({ x: 0.5, y: 0.6 });
  });
  it('a slanted crutch → the lower corner away from the wrist', () => {
    const b = { x: 0.5, y: 0.5, w: 0.1, h: 0.2 };
    expect(tipFromBox(b, { x: 0.46, y: 0.4 }).x).toBeCloseTo(0.55, 5);
    expect(tipFromBox(b, { x: 0.54, y: 0.4 }).x).toBeCloseTo(0.45, 5);
  });
});

describe('which player holds a box', () => {
  it('the wrist at the box top → that player; a box far from every wrist → nobody', () => {
    const ps = [player(0.2), player(0.5)];
    expect(ownerOf(box(0.5), ps)).toBe(1);
    expect(ownerOf(box(0.2), ps)).toBe(0);
    expect(ownerOf({ x: 0.9, y: 0.3, w: 0.02, h: 0.1 }, ps)).toBe(-1);
  });
});

describe('the fusion', () => {
  it('the detector off → everyone keeps the pose estimate (the old behaviour)', () => {
    const f = createCrutchFusion();
    const r = f.update([player(0.5)], [], false, 0);
    expect(r[0].crutch).toBe('unknown');
    expect(r[0].tips).toHaveLength(2);
  });
  it('a player never seen with a crutch (the goalkeeper, the referee) → no crutch tips', () => {
    const f = createCrutchFusion();
    const r = f.update([player(0.2, { crutches: false }), player(0.5)], [box(0.5, 0)], true, 0);
    expect(r[0]).toEqual({ tips: [], crutch: 'none' });
    expect(r[1].crutch).toBe('seen');
  });
  it('a seen player: the box tip replaces the nearest pose tip, the other crutch stays', () => {
    const f = createCrutchFusion();
    const r = f.update([player(0.5)], [box(0.5, 0)], true, 0);
    expect(r[0].tips).toHaveLength(2);
    expect(r[0].tips[0].x).toBeCloseTo(0.47, 5);               // the box's tip (an upright crutch → its bottom centre)
    expect(r[0].tips[1].x).toBeCloseTo(0.53, 5);               // the other crutch — still the pose's estimate
  });
  it('between detections the confirmed player keeps the pose tips, followed as he moves; forgotten after the memory', () => {
    const f = createCrutchFusion({ memoryMs: 3000 });
    f.update([player(0.5)], [box(0.5, 0)], true, 0);
    let r = f.update([player(0.53)], [], true, 1000);             // moved a little, no box now
    expect(r[0].crutch).toBe('remembered');
    expect(r[0].tips).toHaveLength(2);
    r = f.update([player(0.56)], [], true, 2500);
    expect(r[0].crutch).toBe('remembered');
    r = f.update([player(0.58)], [], true, 3600);                 // 3.6 s since the last box
    expect(r[0].crutch).toBe('none');
  });
  it('a stale box (older than freshMs) does not count as seen', () => {
    const f = createCrutchFusion({ freshMs: 600 });
    const r = f.update([player(0.5)], [box(0.5, 0)], true, 2000);
    expect(r[0].crutch).toBe('none');
  });
  it('a confirmed player hidden for a frame is not lost', () => {
    const f = createCrutchFusion();
    f.update([player(0.5)], [box(0.5, 0)], true, 0);
    f.update([], [], true, 500);
    const r = f.update([player(0.51)], [], true, 1000);
    expect(r[0].crutch).toBe('remembered');
  });
});
