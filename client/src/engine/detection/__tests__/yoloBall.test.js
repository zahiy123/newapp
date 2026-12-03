import { describe, it, expect } from 'vitest';
import { decodeYoloBall, ballClassFor } from '../yoloBall.js';

// a transposed YOLO output [1, 4 + C, N]: rows = x, y, w, h, then one row per class
function output(cands, numClasses, { normalised = false, size = 640 } = {}) {
  const n = cands.length; const v = 4 + numClasses;
  const data = new Float32Array(v * n);
  cands.forEach((c, i) => {
    const k = normalised ? 1 / size : 1;
    data[0 * n + i] = c.x * k; data[1 * n + i] = c.y * k; data[2 * n + i] = c.w * k; data[3 * n + i] = c.h * k;
    for (const [cls, s] of Object.entries(c.scores)) data[(4 + Number(cls)) * n + i] = s;
  });
  return { data, dims: [1, v, n] };
}

describe('the ball from a YOLO output (the two old bugs)', () => {
  it('the ball class by the head size: COCO 80 → 32, Player/Ball/Referee → 1, one class → 0', () => {
    expect(ballClassFor(80)).toBe(32);
    expect(ballClassFor(3)).toBe(1);
    expect(ballClassFor(1)).toBe(0);
    expect(ballClassFor(16)).toBeNull();
  });
  it('bug 1 — a confident PERSON is not the ball (COCO: only class 32 counts)', () => {
    const { data, dims } = output([
      { x: 100, y: 300, w: 40, h: 120, scores: { 0: 0.9 } },        // a person
      { x: 320, y: 400, w: 10, h: 10, scores: { 32: 0.6 } },        // the ball
    ], 80);
    const b = decodeYoloBall(data, dims, 640, 0.4);
    expect(b.score).toBeCloseTo(0.6, 5);
    expect(b.x).toBeCloseTo(0.5, 5);
  });
  it('no ball class above the threshold → null (a person alone is never "the ball")', () => {
    const { data, dims } = output([{ x: 100, y: 300, w: 40, h: 120, scores: { 0: 0.95 } }], 80);
    expect(decodeYoloBall(data, dims, 640, 0.4)).toBeNull();
  });
  it('bug 2 — normalised boxes are not divided again (the ball is NOT at the corner)', () => {
    const cands = [{ x: 320, y: 480, w: 12, h: 12, scores: { 32: 0.7 } }];
    const px = output(cands, 80);
    const norm = output(cands, 80, { normalised: true });
    for (const { data, dims } of [px, norm]) {
      const b = decodeYoloBall(data, dims, 640, 0.4);
      expect(b.x).toBeCloseTo(0.5, 4);
      expect(b.y).toBeCloseTo(0.75, 4);
      expect(b.w).toBeCloseTo(12 / 640, 4);
    }
  });
  it('the soccer model (3 classes): the Ball class, not the Player', () => {
    const { data, dims } = output([
      { x: 200, y: 200, w: 50, h: 150, scores: { 0: 0.95 } },
      { x: 400, y: 500, w: 14, h: 14, scores: { 1: 0.5 } },
    ], 3);
    expect(decodeYoloBall(data, dims, 640, 0.4).x).toBeCloseTo(400 / 640, 5);
  });
  it('NMS: two boxes on one ball → the best one', () => {
    const { data, dims } = output([
      { x: 320, y: 320, w: 12, h: 12, scores: { 32: 0.5 } },
      { x: 321, y: 321, w: 12, h: 12, scores: { 32: 0.8 } },
    ], 80);
    expect(decodeYoloBall(data, dims, 640, 0.4).score).toBeCloseTo(0.8, 5);
  });
});
