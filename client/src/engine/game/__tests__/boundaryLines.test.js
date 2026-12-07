import { describe, it, expect } from 'vitest';
import { fitLineRansac, orientLine, lineSide, findTouchLines } from '../pitchLines.js';

describe('the boundary lines in the frame (groundwork — not wired: half right on game 1, 12-07)', () => {
  it('RANSAC finds a line among outliers', () => {
    const pts = []; for (let x = 0; x < 200; x += 2) pts.push([x, 50 + 0.2 * x]);
    for (let k = 0; k < 40; k++) pts.push([(k * 37) % 200, (k * 53) % 150]);
    const l = fitLineRansac(pts, { minIn: 30 });
    expect(Math.abs(lineSide(l, 100, 70))).toBeLessThan(1);
    expect(l.inliers).toBeGreaterThanOrEqual(95);
  });
  it('orienting a line puts a chosen point on its positive side', () => {
    const l = orientLine({ nx: 0, ny: 1, c: -50 }, 10, 20);
    expect(lineSide(l, 10, 20)).toBeGreaterThan(0);
  });
  it('the far touch line = the first line under the grass edge, not an inner line further down', () => {
    const w = 160, h = 90; const mask = new Uint8Array(w * h); const top = new Int32Array(w).fill(30);
    for (let x = 0; x < w; x++) { mask[33 * w + x] = 1; mask[40 * w + x] = 1; }   // the touch line (33) + an inner line (40)
    const { far } = findTouchLines(mask, top, w, h);
    expect(far.kind).toBe('line');
    expect(Math.abs(lineSide(far, 80, 33))).toBeLessThan(1.5);
  });
});
