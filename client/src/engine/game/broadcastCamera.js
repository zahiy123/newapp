// ============================================================
// broadcastCamera — THE PITCH FOUND AUTOMATICALLY (owner 2026-12-06: "you can't tap the pitch — the camera pans,
// zooms in and out all game; the system must find it by itself")
//
// A game is filmed by ONE camera standing at a fixed spot beside the near touch line (usually near the halfway
// line), raised a few metres, that only PANS (left / right), TILTS and ZOOMS. So the whole view is 6 numbers:
//   where it stands — cx (along the touch line), d (behind the near touch line), h (height) — fixed for the game;
//   where it looks  — pan, tilt, zoom (f) — changing all the time.
// For any such camera the pitch's lines (the boundary, the halfway line, the centre circle, the goal areas) are
// projected and compared with the WHITE LINES of the frame (pitchLines.js — the line mask's distance transform):
//   • findCamera(): a coarse search over all the views → the best fit (no taps, ~0.1–0.3 s)
//   • refineCamera(): a few local steps from the last view (+ the camera's measured motion) ~4× a second
// The left / right end is known from where the camera looks (pan < 0 → the left half). A view with too few lines
// (the middle of the pitch, the crowd) keeps the last camera, moved by the measured motion.
// PURE (tested).
// ============================================================

import { homography, AMPUTEE_PITCH } from './pitch.js';

const DEG = Math.PI / 180;

/** The camera's axes for a pan / tilt (pan > 0 = turned to the right = toward the right goal; tilt > 0 = down). */
function axes(pan, tilt) {
  const f = [Math.sin(pan) * Math.cos(tilt), -Math.cos(pan) * Math.cos(tilt), -Math.sin(tilt)];   // forward
  const r = [Math.cos(pan), Math.sin(pan), 0];                                                    // right
  const u = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]];    // up = f × r
  return { f, r, u };
}

/**
 * A pitch point (metres; y = 0 the FAR touch line) → the image (0–1), or null behind the camera.
 * cam = { cx, d, h, pan, tilt, f (the focal length in image widths), aspect (width / height) }
 */
export function project(cam, P, X, Y) {
  const C = [cam.cx, P.width + cam.d, cam.h];
  const { f, r, u } = axes(cam.pan, cam.tilt);
  const v = [X - C[0], Y - C[1], -C[2]];
  const z = v[0] * f[0] + v[1] * f[1] + v[2] * f[2];
  if (z <= 0.5) return null;
  const x = v[0] * r[0] + v[1] * r[1] + v[2] * r[2];
  const y = v[0] * u[0] + v[1] * u[1] + v[2] * u[2];
  return { x: 0.5 + (cam.f * x) / z, y: 0.5 - (cam.f * cam.aspect * y) / z };
}

/** The image → pitch homography of a camera (via 4 pitch points), for the rest of the referee. */
export function cameraHomography(cam, P = AMPUTEE_PITCH) {
  const quad = [[0, 0], [P.length, 0], [P.length, P.width], [0, P.width]];
  const img = quad.map(([X, Y]) => project(cam, P, X, Y));
  if (img.some(q => !q)) return null;
  return { H: homography(img.map(q => [q.x, q.y]), quad), corners: img.map(q => [q.x, q.y]), targets: quad };
}

const sampleDt = (dt, w, h, px, py) => {
  const x = Math.min(Math.max(px, 0), w - 1.001); const y = Math.min(Math.max(py, 0), h - 1.001);
  const x0 = Math.floor(x); const y0 = Math.floor(y); const fx = x - x0; const fy = y - y0; const i = y0 * w + x0;
  return dt[i] * (1 - fx) * (1 - fy) + dt[i + 1] * fx * (1 - fy) + dt[i + w] * (1 - fx) * fy + dt[i + w + 1] * fx * fy;
};

/**
 * How well the camera's pitch lines lie on the frame's white lines: { score, n, inliers } — score = the mean distance
 * (px, capped) of the projected line points inside the frame, n = how many fell inside, inliers = within 1.5 px.
 * The view needs at least minPts line points in the frame (a single short line cannot fix a camera).
 */
export function cameraFit(cam, P, pts, dt, w, h, { cap = 6, minPts = 40 } = {}) {
  let sum = 0; let n = 0; let inl = 0;
  for (const p of pts) {
    const q = project(cam, P, p.x, p.y);
    if (!q || q.x < 0 || q.x > 1 || q.y < 0 || q.y > 1) continue;
    const d = Math.min(sampleDt(dt, w, h, q.x * w, q.y * h), cap);
    sum += d; n += 1; if (d < 1.5) inl += 1;
  }
  if (n < minPts) return { score: Infinity, n, inliers: inl };
  return { score: sum / n, n, inliers: inl };
}

/** The pitch's lines as straight SEGMENTS (metres) — the boundary, the halfway line, the goal areas, the circle (32). */
export function modelSegments(P = AMPUTEE_PITCH) {
  const L = P.length; const W = P.width; const a0 = W / 2 - P.goalAreaWidth / 2; const a1 = W / 2 + P.goalAreaWidth / 2; const D = P.goalAreaDepth;
  const segs = [[0, 0, L, 0], [L, 0, L, W], [L, W, 0, W], [0, W, 0, 0], [L / 2, 0, L / 2, W],
    [0, a0, D, a0], [D, a0, D, a1], [D, a1, 0, a1], [L, a0, L - D, a0], [L - D, a0, L - D, a1], [L - D, a1, L, a1]];
  const r = P.centreCircle || 6;
  for (let k = 0; k < 32; k++) {
    const t0 = (2 * Math.PI * k) / 32; const t1 = (2 * Math.PI * (k + 1)) / 32;
    segs.push([L / 2 + r * Math.cos(t0), W / 2 + r * Math.sin(t0), L / 2 + r * Math.cos(t1), W / 2 + r * Math.sin(t1)]);
  }
  return segs;
}

/** The frame's line pixels as a sample of points (px), for the reverse check. */
export function maskPoints(mask, w, h, max = 300) {
  const all = [];
  for (let i = 0; i < mask.length; i++) if (mask[i]) all.push(i);
  const step = Math.max(1, Math.floor(all.length / max));
  const out = [];
  for (let k = 0; k < all.length; k += step) out.push([all[k] % w, Math.floor(all[k] / w)]);
  return out;
}

/** The REVERSE check: how far the frame's line pixels are from the camera's pitch lines (mean px, capped). */
export function reverseFit(cam, P, segs, mpts, w, h, cap = 8) {
  if (!mpts.length) return cap;
  const proj = [];
  for (const [x0, y0, x1, y1] of segs) {
    const a = project(cam, P, x0, y0); const b = project(cam, P, x1, y1);
    if (a && b) proj.push([a.x * w, a.y * h, b.x * w, b.y * h]);
  }
  if (!proj.length) return cap;
  let sum = 0;
  for (const [px, py] of mpts) {
    let best = cap * cap;
    for (const [ax, ay, bx, by] of proj) {
      const dx = bx - ax; const dy = by - ay; const l2 = dx * dx + dy * dy || 1e-9;
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
      const ex = ax + t * dx - px; const ey = ay + t * dy - py; const d2 = ex * ex + ey * ey;
      if (d2 < best) best = d2;
    }
    sum += Math.sqrt(best);
  }
  return sum / mpts.length;
}

// the search objective: the camera's lines lie on the frame's lines (forward) AND the frame's lines are explained
// by the camera's (reverse) — a wrong camera that hides its lines in clutter leaves the real lines unexplained
const objective = (fit, rev = 0) => (Number.isFinite(fit.score) ? fit.score + rev : Infinity);

/**
 * THE AUTOMATIC CALIBRATION — no taps: a coarse search over where the camera stands and looks, then a local fit.
 * → { cam, fit } | null (no pitch lines found in this frame).
 */
export function findCamera(P, pts, dt, w, h, { aspect = 16 / 9, cx = null, accept = 4.5, mpts = null } = {}) {
  let best = null; let bestJ = Infinity;
  const segs = modelSegments(P);
  const rev = (cam) => (mpts ? reverseFit(cam, P, segs, mpts, w, h) : 0);
  const cxs = cx != null ? [cx] : [P.length / 2];
  for (const cx0 of cxs) for (const d of [4, 10, 18]) for (const hh of [4, 9]) {
    for (let pan = -66; pan <= 66; pan += 6) for (let tilt = 6; tilt <= 36; tilt += 4) {
      for (const f of [0.55, 0.8, 1.15, 1.65, 2.4, 3.4]) {
        const cam = { cx: cx0, d, h: hh, pan: pan * DEG, tilt: tilt * DEG, f, aspect };
        const fit = cameraFit(cam, P, pts, dt, w, h, { minPts: 60 });
        if (!Number.isFinite(fit.score) || fit.score > bestJ) continue;
        const J = objective(fit, rev(cam));
        if (J < bestJ) { bestJ = J; best = cam; }
      }
    }
  }
  if (!best) return null;
  const r = refineCamera(best, P, pts, dt, w, h, { all: true, passes: 60, mpts });
  return r.J < accept ? r : null;
}

/**
 * The local fit from a known camera (the tracking, ~4× a second): coordinate descent on pan / tilt / zoom (+ the
 * camera's place when `all`). → { cam, fit }.
 */
export function refineCamera(cam0, P, pts, dt, w, h, { all = false, passes = 25, mpts = null } = {}) {
  const segs = modelSegments(P);
  const rev = (cam) => (mpts ? reverseFit(cam, P, segs, mpts, w, h) : 0);
  const keys = all ? ['pan', 'tilt', 'f', 'd', 'h', 'cx'] : ['pan', 'tilt', 'f'];
  const step0 = { pan: 2 * DEG, tilt: 1.5 * DEG, f: 0.08, d: 1.5, h: 1, cx: 2 };
  const rel = { f: true };
  let cam = { ...cam0 };
  let J = objective(cameraFit(cam, P, pts, dt, w, h), rev(cam));
  const st = Object.fromEntries(keys.map(k => [k, step0[k]]));
  for (let p = 0; p < passes; p++) {
    let improved = false;
    for (const k of keys) for (const s of [1, -1]) {
      const c = { ...cam, [k]: rel[k] ? cam[k] * (1 + s * st[k]) : cam[k] + s * st[k] };
      if (c.f < 0.3 || c.f > 8 || c.h < 1.5 || c.h > 25 || c.d < 1 || c.d > 40 || c.tilt < 1 * DEG || c.tilt > 60 * DEG) continue;
      const Jc = objective(cameraFit(c, P, pts, dt, w, h), rev(c));
      if (Jc < J - 1e-4) { J = Jc; cam = c; improved = true; }
    }
    if (!improved) { for (const k of keys) st[k] /= 2; if (st.pan < 0.02 * DEG) break; }
  }
  return { cam, fit: cameraFit(cam, P, pts, dt, w, h), J, reverse: rev(cam) };
}

/** The camera after the frame moved by (dx, dy) image fractions (the measured motion): a pan / a tilt. */
export function moveCamera(cam, dxFrac, dyFrac) {
  return { ...cam, pan: cam.pan - Math.atan(dxFrac / cam.f), tilt: cam.tilt - Math.atan(dyFrac / (cam.f * cam.aspect)) };
}

/** Which end the camera looks at now (for the screen): 'left' | 'centre' | 'right'. */
export function lookingAt(cam, P = AMPUTEE_PITCH) {
  const c = project(cam, P, P.length / 2, P.width / 2);
  const target = cam.cx + Math.tan(cam.pan) * (P.width / 2 + cam.d);
  if (target < P.length / 3) return 'left';
  if (target > (2 * P.length) / 3) return 'right';
  return c ? 'centre' : 'centre';
}
