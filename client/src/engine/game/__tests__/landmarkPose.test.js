import { describe, it, expect } from 'vitest';
import { poseFromLandmarks } from '../landmarkPose.js';
import { homography, toPitch, AMPUTEE_PITCH } from '../pitch.js';

// a synthetic camera: a perspective view (image → pitch homography from 4 chosen pairs), and its inverse to render
const P = AMPUTEE_PITCH;
function scene(view) {
  const Hip = homography(view.img, view.pitch);            // image → pitch
  const Hpi = homography(view.pitch, view.img);            // pitch → image
  const at = (X, Y) => toPitch(Hpi, X, Y);
  return { Hip, at };
}
const box = (cls, q, w = 0.02, h = 0.02) => ({ cls, x: q.x, y: q.y, w, h, score: 0.9 });

describe('the pitch from its landmarks (no taps)', () => {
  it('the LEFT end in view: goal-area corners + the goal-line meetings + the penalty mark → the right homography and end', () => {
    // the camera looks at the left end: the left goal area spans the middle of the frame
    const s = scene({ img: [[0.2, 0.35], [0.7, 0.38], [0.85, 0.8], [0.05, 0.75]], pitch: [[0, 10], [14, 10], [14, 32], [0, 32]] });
    const dets = [
      box('area_corner', s.at(8, 15)), box('area_corner', s.at(8, 25)),
      box('area_goalline', s.at(0, 15)), box('area_goalline', s.at(0, 25)),
      box('penalty_spot', s.at(8, 20)),
    ];
    const r = poseFromLandmarks(dets, P);
    expect(r.rejected).toBeUndefined();
    expect(r.end).toBe('left');
    expect(r.error).toBeLessThan(0.05);
    const q = toPitch(r.H, ...[s.at(4, 20)].map(p => [p.x, p.y])[0]);
    expect(q.x).toBeCloseTo(4, 1); expect(q.y).toBeCloseTo(20, 1);
  });
  it('the RIGHT end in view (the same shapes, the other end) — not mixed up with the left by mirroring', () => {
    const s = scene({ img: [[0.3, 0.38], [0.8, 0.35], [0.95, 0.75], [0.15, 0.8]], pitch: [[46, 10], [60, 10], [60, 32], [46, 32]] });
    const dets = [
      box('area_corner', s.at(52, 15)), box('area_corner', s.at(52, 25)),
      box('area_goalline', s.at(60, 15)), box('area_goalline', s.at(60, 25)),
      box('goal', { x: s.at(60, 20).x, y: s.at(60, 20).y - 0.03 }, 0.08, 0.06),
    ];
    const r = poseFromLandmarks(dets, P);
    expect(r.end).toBe('right');
    expect(r.error).toBeLessThan(0.3);
  });
  it('the middle of the pitch: the centre spot + the halfway line\'s two ends + a goal-area corner', () => {
    const s = scene({ img: [[0.1, 0.3], [0.9, 0.3], [1.1, 0.95], [-0.1, 0.95]], pitch: [[15, 0], [45, 0], [45, 40], [15, 40]] });
    const dets = [box('centre_spot', s.at(30, 20)), box('half_touch', s.at(30, 0)), box('half_touch', s.at(30, 40)), box('area_corner', s.at(52, 15)), box('area_corner', s.at(52, 25))];
    const r = poseFromLandmarks(dets, P);
    expect(r.end).toBe('right');
    expect(r.error).toBeLessThan(0.1);
  });
  it('fewer than 4 landmarks → no pose', () => {
    expect(poseFromLandmarks([box('goal', { x: 0.5, y: 0.4 }), box('corner', { x: 0.2, y: 0.4 })], P)).toBeNull();
  });
});

describe('the assignment search (owner\'s game 3, 12-07)', () => {
  it('a wide central view with BOTH far corners (left and right) — each corner to its own end', () => {
    const s = scene({ img: [[0.05, 0.3], [0.95, 0.3], [1.0, 0.9], [0.0, 0.9]], pitch: [[0, 0], [60, 0], [60, 28], [0, 28]] });
    const dets = [box('corner', s.at(0, 0)), box('corner', s.at(60, 0)), box('centre_circle', { x: s.at(30, 20).x, y: s.at(30, 20).y }, 0.3, 0.12), box('half_touch', s.at(30, 0))];
    // (the circle box from the 4 projected extremes)
    const e = [s.at(24, 20), s.at(36, 20), s.at(30, 14), s.at(30, 26)];
    dets[2] = { cls: 'centre_circle', x: (e[0].x + e[1].x) / 2, y: (e[2].y + e[3].y) / 2, w: e[1].x - e[0].x, h: e[3].y - e[2].y, score: 0.9 };
    const r = poseFromLandmarks(dets, P);
    expect(r).toBeTruthy();
    const q = toPitch(r.H, s.at(30, 20).x, s.at(30, 20).y);
    expect(q.x).toBeCloseTo(30, 0);
  });
  it('a goal area\'s points always share one end (no "52 m deep goal area" fit)', () => {
    const s = scene({ img: [[0.2, 0.35], [0.7, 0.38], [0.85, 0.8], [0.05, 0.75]], pitch: [[0, 10], [14, 10], [14, 32], [0, 32]] });
    const dets = [box('area_corner', s.at(8, 15)), box('area_corner', s.at(8, 25)), box('area_goalline', s.at(0, 15)), box('area_goalline', s.at(0, 25)), box('penalty_spot', s.at(8, 20))];
    const r = poseFromLandmarks(dets, P);
    expect(r.rejected).toBeUndefined();
    expect(r.pairs.every(p => p.pitch[0] <= 8)).toBe(true);
  });
});
