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


const AREA_FAMILY = new Set(['goal', 'area_corner', 'area_goalline', 'penalty_spot']);

/** All the pitch points a class can be (both ends, far and near). */
function allCandidates(cls, P) {
  const c = candidates(cls, P);
  return [...(c.left || []), ...(c.right || []), ...(c.centre || [])];
}

/** The map's two directions at an image point: right in the frame → +x on the pitch, up in the frame → far (−y). */
function upright(H, x, y) {
  const e = 1e-3; const p = toPitch(H, x, y); const px = toPitch(H, x + e, y); const py = toPitch(H, x, y - e);
  if (!p || !px || !py) return false;
  return px.x - p.x > 0 && py.y - p.y < 0;
}

/**
 * dets: [{ cls, x, y, w, h, score }] (image 0–1, x / y = the box centre) → { H, end, error (m), n, pairs } | null.
 * EVERY assignment of the detections to their class's pitch points is tried (owner's game 3, 12-07: a wide central
 * view shows BOTH far corners — a rule "all on one end" assigned them wrongly); an assignment must map the frame
 * UPRIGHT (right → +x, up → far) and use each pitch point once; the least error wins (more points on a tie).
 * The circle's box gives 4 points (its edges); the end = the side of the pitch the assigned points lie on.
 */
export function poseFromLandmarks(dets, P = AMPUTEE_PITCH, { minScore = 0.4, maxError = 1.5, maxDets = 7 } = {}) {
  const ds = dets.filter(d => d.score == null || d.score >= minScore).sort((a, b) => (b.score ?? 1) - (a.score ?? 1));
  const img0 = []; const pit0 = [];
  // the centre circle: 4 fixed points (the biggest circle box)
  const circ = ds.filter(d => d.cls === 'centre_circle').sort((p, q) => q.w * q.h - p.w * p.h)[0];
  if (circ && circ.w > 0.06) {
    const r = P.centreCircle || 6; const cx = P.length / 2; const cy = P.width / 2;
    img0.push([circ.x - circ.w / 2, circ.y], [circ.x + circ.w / 2, circ.y], [circ.x, circ.y - circ.h / 2], [circ.x, circ.y + circ.h / 2]);
    pit0.push([cx - r, cy], [cx + r, cy], [cx, cy - r], [cx, cy + r]);
  }
  const rest = ds.filter(d => d.cls !== 'centre_circle' || !(circ && circ.w > 0.06)).filter(d => d.cls !== 'centre_circle').slice(0, maxDets)
    .map(d => ({ pt: anchorPoint(d), cands: allCandidates(d.cls, P), area: AREA_FAMILY.has(d.cls) })).filter(d => d.cands.length);
  const found = []; let tried = 0; const areaEnd = { v: null };
  const key = (q) => `${q[0]},${q[1]}`;
  const evaluate = (img, pit) => {
    if (img.length < 4) return;
    const H = fitHomography(img, pit); if (!H) return;
    // upright at EVERY point, and all on the same side of the map's horizon (a map that wraps through infinity
    // between the points fits a twisted assignment exactly — refused)
    const w = (p) => H[6] * p[0] + H[7] * p[1] + H[8];
    const sgn = Math.sign(w(img[0]));
    if (img.some(p => Math.sign(w(p)) !== sgn) || img.some(p => !upright(H, p[0], p[1]))) return;
    let se = 0;
    for (let k = 0; k < img.length; k++) { const q = toPitch(H, img[k][0], img[k][1]); se += q ? (q.x - pit[k][0]) ** 2 + (q.y - pit[k][1]) ** 2 : 1e4; }
    const error = Math.sqrt(se / img.length);
    if (error > maxError) return;
    const mx = pit.reduce((s, p) => s + p[0], 0) / pit.length;
    found.push({ H, end: mx < P.length / 2 ? 'left' : 'right', error, n: img.length, pairs: img.map((p, k) => ({ img: p, pitch: pit[k] })) });
  };
  // depth-first over the assignments (a detection may also be LEFT OUT — a false detection must not poison the fit)
  const dfs = (i, img, pit, used) => {
    if (++tried > 20000) return;
    if (i === rest.length) { evaluate(img, pit); return; }
    const d = rest[i];
    for (const c of d.cands) {
      const k = key(c); if (used.has(k)) continue;
      // ONE goal area at a time: a goal / its area's corners / its goal-line meetings / its penalty mark share an end
      if (d.area) { const end = c[0] < P.length / 2 ? 'L' : 'R'; if (areaEnd.v && areaEnd.v !== end) continue; }
      const prevEnd = areaEnd.v; if (d.area) areaEnd.v = c[0] < P.length / 2 ? 'L' : 'R';
      used.add(k); img.push(d.pt); pit.push(c);
      dfs(i + 1, img, pit, used);
      img.pop(); pit.pop(); used.delete(k); areaEnd.v = prevEnd;
    }
    if (img.length + (rest.length - i - 1) >= 4) dfs(i + 1, img, pit, used);     // leave this one out
  };
  dfs(0, [...img0], [...pit0], new Set(pit0.map(key)));
  if (!found.length) return null;
  // the MOST points explained (4 points always fit exactly — dropping points must never win), then the least error
  found.sort((a, b) => b.n - a.n || a.error - b.error);
  const best = found[0];
  // an AMBIGUOUS view: another valid assignment with as many points that puts the frame's centre ≥ 3 m elsewhere
  const at = (H) => toPitch(H, 0.5, 0.75);
  const b0 = at(best.H);
  const rival = found.slice(1).find(f => f.n === best.n && f.error < best.error + 0.3 && (() => { const q = at(f.H); return !q || !b0 || Math.hypot(q.x - b0.x, q.y - b0.y) > 3; })());
  // (the rivals are returned: a STILL camera can tell them apart by the pitch's lines in the frame — the referee screen)
  return rival ? { ...best, rejected: true, ambiguous: true, rivals: found.filter(f => f.n === best.n && f.error < best.error + 0.3).slice(0, 4) } : best;
}

