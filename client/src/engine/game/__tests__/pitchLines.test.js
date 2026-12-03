import { describe, it, expect } from 'vitest';
import { lineMask, distanceTransform, modelPoints, fitScore, refineCorners } from '../pitchLines.js';
import { homography, toPitch, calibrationTargets } from '../pitch.js';

const W = 192; const H = 108;
// a synthetic frame: green grass + the pitch's white lines drawn through the true calibration
function frame(corners, targets) {
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) { rgba[i * 4] = 40; rgba[i * 4 + 1] = 120; rgba[i * 4 + 2] = 40; rgba[i * 4 + 3] = 255; }
  const Hinv = homography(targets, corners);
  for (const p of modelPoints(undefined, 0.1)) {
    const q = toPitch(Hinv, p.x, p.y);
    const x = Math.round(q.x * W); const y = Math.round(q.y * H);
    if (x < 0 || x >= W || y < 0 || y >= H) continue;
    const i = (y * W + x) * 4; rgba[i] = 235; rgba[i + 1] = 235; rgba[i + 2] = 230;
  }
  return rgba;
}
const truth = [[0.1, 0.35], [0.9, 0.35], [1.05, 0.95], [-0.05, 0.95]];    // the half / whole pitch as a tripod sees it
const targets = calibrationTargets('full');
const err = (a, b) => Math.max(...a.map((c, k) => Math.hypot(c[0] - b[k][0], c[1] - b[k][1])));

describe('the pitch stays anchored when the camera moves', () => {
  it('the line mask finds the white lines on the grass, not the grass', () => {
    const m = lineMask(frame(truth, targets), W, H);
    const on = m.reduce((a, v) => a + v, 0);
    expect(on).toBeGreaterThan(150);
    expect(on).toBeLessThan(W * H * 0.15);
  });
  it('the true calibration fits the lines; a shifted one does not', () => {
    const dt = distanceTransform(lineMask(frame(truth, targets), W, H), W, H);
    const pts = modelPoints();
    const good = fitScore(truth, targets, pts, dt, W, H).score;
    const shifted = truth.map(([x, y]) => [x + 0.03, y + 0.02]);
    expect(good).toBeLessThan(0.8);
    expect(fitScore(shifted, targets, pts, dt, W, H).score).toBeGreaterThan(good + 1);
  });
  it('a PAN + a small zoom of the camera: the old calibration is refined back onto the lines', () => {
    // the camera moved: the true pitch is now here …
    const moved = truth.map(([x, y]) => [0.5 + (x - 0.5) * 1.04 + 0.025, 0.6 + (y - 0.6) * 1.04 - 0.015]);
    const dt = distanceTransform(lineMask(frame(moved, targets), W, H), W, H);
    // … and the screen still has the old one
    const r = refineCorners(truth, targets, modelPoints(), dt, W, H);
    expect(r.score).toBeLessThan(r.before);
    expect(r.score).toBeLessThan(1);
    expect(err(r.corners, moved)).toBeLessThan(0.012);
    expect(err(truth, moved)).toBeGreaterThan(0.03);
  });
  it('no lines in view (the camera pointed away) → a bad fit, never a confident one', () => {
    const rgba = new Uint8ClampedArray(W * H * 4).fill(90);
    const dt = distanceTransform(lineMask(rgba, W, H), W, H);
    const r = refineCorners(truth, targets, modelPoints(), dt, W, H);
    expect(r.score).toBeGreaterThan(3);
  });
  it('the step is bounded — it never jumps more than maxMove', () => {
    const far = truth.map(([x, y]) => [x + 0.2, y]);
    const dt = distanceTransform(lineMask(frame(far, targets), W, H), W, H);
    const r = refineCorners(truth, targets, modelPoints(), dt, W, H, { maxMove: 0.05 });
    expect(err(r.corners, truth)).toBeLessThanOrEqual(0.0501);
  });
});
