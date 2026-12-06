// ============================================================
// landmarkPose — THE PITCH FROM ITS LANDMARKS (owner 2026-12-06: "anchors like the centre circle, the goal — facing
// in, so you know if it is the left or the right one — the corner flags")
//
// The pitch-landmark model (RF-DETR, trained on the owner's labels) finds in a frame: goals, the centre circle /
// spot, pitch corners, goal-area corners, where the goal area meets the goal line, penalty marks, where the halfway
// line meets a touch line. Each class is several possible pitch points (a goal-area corner: 4 of them). This module
// picks WHICH ones (the hypothesis) and fits the image → pitch homography:
//   • the END: every landmark of one hypothesis is on ONE end (left or right) — the camera looks at one end at a time
//     (a centre landmark belongs to both); the wrong end gives a MIRRORED map (the pitch's x running against the
//     image's x) → refused, so the end comes out of the geometry itself
//   • NEAR / FAR: of two landmarks of a kind, the lower one in the frame is the nearer (larger pitch y)
//   • ≥ 4 correspondences (a goal / a circle box gives 1 point: the goal's foot centre / the circle's centre)
//   → the least-squares homography (normalized DLT) + its reprojection error; the best hypothesis wins.
// PURE (tested). Image coordinates 0–1 (y down); pitch metres (x = 0 the left goal line, y = 0 the far touch line).
// ============================================================

import { AMPUTEE_PITCH, toPitch } from './pitch.js';

export const KP_CLASSES = ['goal', 'centre_circle', 'centre_spot', 'corner', 'area_corner', 'area_goalline', 'penalty_spot', 'half_touch'];

/** The candidate pitch points of a class, per end: { left: [[x, y], …far → near], right: […], centre: […] }. */
export function candidates(cls, P = AMPUTEE_PITCH) {
  const L = P.length; const W = P.width; const c = W / 2; const a = P.goalAreaWidth / 2; const d = P.goalAreaDepth; const m = P.penaltyMark;
  switch (cls) {
    case 'goal': return { left: [[0, c]], right: [[L, c]] };
    case 'centre_circle': case 'centre_spot': return { centre: [[L / 2, c]] };
    case 'corner': return { left: [[0, 0], [0, W]], right: [[L, 0], [L, W]] };
    case 'area_corner': return { left: [[d, c - a], [d, c + a]], right: [[L - d, c - a], [L - d, c + a]] };
    case 'area_goalline': return { left: [[0, c - a], [0, c + a]], right: [[L, c - a], [L, c + a]] };
    case 'penalty_spot': return { left: [[m, c]], right: [[L - m, c]] };
    case 'half_touch': return { centre: [[L / 2, 0], [L / 2, W]] };
    default: return {};
  }
}

/** The image point a detection stands for: a goal → the foot of its box (the goal line), the rest → the box centre. */
export function anchorPoint(det) {
  return det.cls === 'goal' ? [det.x, det.y + det.h / 2] : [det.x, det.y];
}

// the least-squares homography image → pitch from n ≥ 4 pairs (normalized DLT, h33 = 1)
function solve(A, b) {
  const n = b.length; const M = A.map((r, i) => [...r, b[i]]);
  for (let col = 0; col < n; col++) {
    let p = col; for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[p][col])) p = r;
    if (Math.abs(M[p][col]) < 1e-12) return null;
    [M[col], M[p]] = [M[p], M[col]];
    for (let r = 0; r < n; r++) { if (r === col) continue; const f = M[r][col] / M[col][col]; for (let k = col; k <= n; k++) M[r][k] -= f * M[col][k]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}
export function fitHomography(img, pit) {
  if (img.length < 4) return null;
  // the normal equations (AᵀA) h = Aᵀb of the 2n × 8 system
  const AtA = Array.from({ length: 8 }, () => new Array(8).fill(0)); const Atb = new Array(8).fill(0);
  const add = (row, rhs) => { for (let i = 0; i < 8; i++) { Atb[i] += row[i] * rhs; for (let j = 0; j < 8; j++) AtA[i][j] += row[i] * row[j]; } };
  for (let k = 0; k < img.length; k++) {
    const [x, y] = img[k]; const [X, Y] = pit[k];
    add([x, y, 1, 0, 0, 0, -x * X, -y * X], X);
    add([0, 0, 0, x, y, 1, -x * Y, -y * Y], Y);
  }
  const h = solve(AtA, Atb);
  return h ? [...h, 1] : null;
}

/** The local orientation of an image → pitch map at an image point: > 0 = not mirrored. */
function orientation(H, x, y) {
  const e = 1e-3; const p = toPitch(H, x, y); const px = toPitch(H, x + e, y); const py = toPitch(H, x, y + e);
  if (!p || !px || !py) return 0;
  return (px.x - p.x) * (py.y - p.y) - (px.y - p.y) * (py.x - p.x);
}

/**
 * dets: [{ cls, x, y, w, h, score }] (image 0–1, x / y = the box centre) → { H, end, error (m), n, pairs } | null.
 * minPairs 4; the error = the RMS distance (m) between each landmark's pitch point and where H sends its image point.
 */
export function poseFromLandmarks(dets, P = AMPUTEE_PITCH, { minScore = 0.4, maxError = 1.5 } = {}) {
  const ds = dets.filter(d => d.score == null || d.score >= minScore).map(d => ({ ...d, pt: anchorPoint(d) }));
  let best = null;
  for (const end of ['left', 'right']) {
    const img = []; const pit = [];
    // per class: the detections sorted far → near (top → bottom in the frame) take the candidates far → near
    // THE CENTRE CIRCLE gives 4 points, not 1: its box's left / right / top / bottom edges ≈ the circle's west / east /
    // far / near points (a side camera near the halfway line sees it as a wide ellipse; ~0.5 m off at worst)
    const circ = ds.filter(d => d.cls === 'centre_circle').sort((p, q) => q.w * q.h - p.w * p.h)[0];
    if (circ && circ.w > 0.06) {
      const r = P.centreCircle || 6; const cx = P.length / 2; const cy = P.width / 2;
      img.push([circ.x - circ.w / 2, circ.y], [circ.x + circ.w / 2, circ.y], [circ.x, circ.y - circ.h / 2], [circ.x, circ.y + circ.h / 2]);
      pit.push([cx - r, cy], [cx + r, cy], [cx, cy - r], [cx, cy + r]);
    }
    for (const cls of KP_CLASSES) {
      if (cls === 'centre_circle' && circ && circ.w > 0.06) continue;
      const c = candidates(cls, P); const pts = c[end] || c.centre;
      if (!pts) continue;
      const mine = ds.filter(d => d.cls === cls).sort((a, b) => a.pt[1] - b.pt[1]);
      if (!mine.length) continue;
      if (mine.length >= pts.length) mine.slice(0, pts.length).forEach((d, i) => { img.push(d.pt); pit.push(pts[i]); });
      else if (pts.length === 2 && mine.length === 1) {
        // one of two (far / near): the far one sits higher in the frame than the frame's other landmarks' median
        const others = ds.filter(d => d.cls !== cls).map(d => d.pt[1]).sort((a, b) => a - b);
        const mid = others.length ? others[others.length >> 1] : 0.5;
        img.push(mine[0].pt); pit.push(mine[0].pt[1] < mid ? pts[0] : pts[1]);
      } else { img.push(mine[0].pt); pit.push(pts[0]); }
    }
    if (img.length < 4) continue;
    const H = fitHomography(img, pit);
    if (!H) continue;
    const cx = img.reduce((s, p) => s + p[0], 0) / img.length; const cy = img.reduce((s, p) => s + p[1], 0) / img.length;
    if (orientation(H, cx, cy) <= 0) continue;                       // the mirrored end
    let se = 0;
    for (let k = 0; k < img.length; k++) { const q = toPitch(H, img[k][0], img[k][1]); se += q ? (q.x - pit[k][0]) ** 2 + (q.y - pit[k][1]) ** 2 : 1e4; }
    const error = Math.sqrt(se / img.length);
    if (!best || error < best.error) best = { H, end, error, n: img.length, pairs: img.map((p, k) => ({ img: p, pitch: pit[k] })) };
  }
  return best && best.error <= maxError ? best : best ? { ...best, rejected: true } : null;
}
