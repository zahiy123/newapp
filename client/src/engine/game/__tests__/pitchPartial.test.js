import { describe, it, expect } from 'vitest';
import { pitchLandmarks, landmarkTargets, calibrationUsable, homography, toPitch } from '../pitch.js';
import { globalShift } from '../pitchLines.js';

describe('a PARTIAL pitch (owner 2026-12-06: the whole pitch is almost never in the frame)', () => {
  it('any 4 visible landmarks calibrate — e.g. a goal area + the penalty mark, without one pitch corner', () => {
    const ids = ['gl_r_far', 'ga_r_far', 'ga_r_near', 'pen_r'];
    const tg = landmarkTargets(ids);
    expect(tg).toEqual([[60, 15], [52, 15], [52, 25], [52, 20]].map(([x, y]) => [x, y]));
    // pen_r lies ON the goal-area line here (8 m = the area depth) → 3 points on one line: refused
    expect(calibrationUsable(tg)).toBe(false);
    const ok = landmarkTargets(['gl_r_far', 'ga_r_far', 'ga_r_near', 'gl_r_near']);
    expect(calibrationUsable(ok)).toBe(true);
    // a perspective view of that area → the homography maps the image back to metres
    const img = [[0.8, 0.3], [0.45, 0.32], [0.35, 0.7], [0.85, 0.66]];
    const H = homography(img, ok);
    const p = toPitch(H, 0.8, 0.3);
    expect(p.x).toBeCloseTo(60, 3); expect(p.y).toBeCloseTo(15, 3);
  });
  it('every landmark has a Hebrew name and lies on the pitch', () => {
    for (const l of pitchLandmarks()) { expect(l.he.length).toBeGreaterThan(3); expect(l.x).toBeGreaterThanOrEqual(0); expect(l.x).toBeLessThanOrEqual(60); }
  });
  it('the camera motion: a textured frame shifted by (3, −2) px is found', () => {
    const w = 80; const h = 45;
    const tex = (x, y) => 128 + 60 * Math.sin(x * 0.7) * Math.cos(y * 0.5) + 40 * Math.sin((x + 2 * y) * 0.31);
    const prev = new Float32Array(w * h); const cur = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { prev[y * w + x] = tex(x, y); cur[y * w + x] = tex(x - 3, y + 2); }
    const s = globalShift(prev, cur, w, h, 6, 1);
    expect(s.dx).toBeCloseTo(3, 0); expect(s.dy).toBeCloseTo(-2, 0);
    expect(s.conf).toBeGreaterThan(0.5);
  });
  it('a flat frame (only grass) gives no confident motion', () => {
    const w = 80; const h = 45; const f = new Float32Array(w * h).fill(90);
    expect(globalShift(f, f, w, h, 6).conf).toBe(0);
  });
});
