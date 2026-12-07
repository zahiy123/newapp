// ============================================================
// pitchLines — the PITCH STAYS ANCHORED when the camera moves (owner 2026-12-03)
//
// PURE (tested). A few times a second, on a small copy of the frame:
//   1. lineMask         — the white line pixels: bright, colourless, brighter than their surroundings (the grass)
//   2. distanceTransform — every pixel's distance to the nearest line pixel
//   3. refineCorners    — the 4 calibration points (where the pitch's 4 reference points are in the image) are nudged,
//      a small step at a time, until the pitch's own lines (the touch / goal lines, the halfway line, the goal areas
//      — drawn through the homography) lie on the white lines of the frame. A pan / a zoom / a slow tilt is followed;
//      the step is bounded, so it never jumps onto other markings far away.
// The screen accepts a refinement only when it fits (a small mean distance, enough of the lines in view); a bad fit
// = "the pitch is lost — calibrate again".
// ============================================================

import { AMPUTEE_PITCH, homography, toPitch } from './pitch';

/**
 * RGBA (w × h) → 1 where a pitch-line pixel: bright, colourless, brighter than its surroundings — and ON THE GRASS
 * (most of its neighbourhood is grass green): the sky's edge, the trees, the banners, the scoreboard are not lines
 * (the owner's game frames, 2026-12-03).
 */
export function lineMask(rgba, w, h, { minV = 130, maxSpread = 70, contrast = 14, r = 3, minGrass = 0.45 } = {}) {
  const n = w * h;
  const lum = new Float32Array(n); const grass = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const R = rgba[i * 4]; const G = rgba[i * 4 + 1]; const B = rgba[i * 4 + 2];
    lum[i] = (R + G + B) / 3;
    grass[i] = G > R * 1.05 && G > B * 1.05 && G > 40 ? 1 : 0;
  }
  // integral images: the local mean brightness, the local share of grass
  const W1 = w + 1; const IL = new Float64Array(W1 * (h + 1)); const IG = new Float64Array(W1 * (h + 1));
  for (let y = 0; y < h; y++) {
    let rl = 0; let rg = 0;
    for (let x = 0; x < w; x++) {
      rl += lum[y * w + x]; rg += grass[y * w + x];
      IL[(y + 1) * W1 + x + 1] = IL[y * W1 + x + 1] + rl; IG[(y + 1) * W1 + x + 1] = IG[y * W1 + x + 1] + rg;
    }
  }
  const box = (I, x0, y0, x1, y1) => I[y1 * W1 + x1] - I[y0 * W1 + x1] - I[y1 * W1 + x0] + I[y0 * W1 + x0];
  const mask = new Uint8Array(n);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r); const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const R = rgba[i * 4]; const G = rgba[i * 4 + 1]; const B = rgba[i * 4 + 2];
      const mx = Math.max(R, G, B); const mn = Math.min(R, G, B);
      if (mx < minV || mx - mn > maxSpread) continue;
      const x0 = Math.max(0, x - r); const x1 = Math.min(w, x + r + 1);
      const area = (x1 - x0) * (y1 - y0);
      if (box(IG, x0, y0, x1, y1) / area < minGrass) continue;          // not on the grass
      if (lum[i] - box(IL, x0, y0, x1, y1) / area > contrast) mask[i] = 1;
    }
  }
  return mask;
}

/**
 * THE PITCH'S OWN AREA in the frame (owner 2026-12-06 — the trees and the sky are green / bright too): per column, from
 * the bottom up, the grass runs on through short breaks (a line, a player, a crutch) and ENDS at the first long
 * non-grass band (the advertising boards, the fence, the stands). → top[x]: the first pitch row of each column
 * (h = no pitch in that column), smoothed across the columns.
 */
export function pitchTop(rgba, w, h, { gap = 0.045, minRun = 0.03 } = {}) {
  const maxGap = Math.max(3, Math.round(gap * h)); const need = Math.max(2, Math.round(minRun * h));
  const raw = new Int32Array(w);
  for (let x = 0; x < w; x++) {
    let top = h; let miss = 0; let run = 0; let seen = false;
    for (let y = h - 1; y >= 0; y--) {
      const i = (y * w + x) * 4; const R = rgba[i]; const G = rgba[i + 1]; const B = rgba[i + 2];
      const g = G > R * 1.05 && G > B * 1.05 && G > 40;
      if (g) { run += 1; miss = 0; if (run >= need) { seen = true; top = y; } } else if (seen) { miss += 1; run = 0; if (miss > maxGap) break; } else { run = 0; }
    }
    raw[x] = top;
  }
  // a median over ~7% of the columns (a player's body / a green-ish board splits a column; the edge is smooth)
  const out = new Int32Array(w); const half = Math.max(4, Math.round(w * 0.035));
  for (let x = 0; x < w; x++) {
    const win = []; for (let k = Math.max(0, x - half); k <= Math.min(w - 1, x + half); k++) win.push(raw[k]);
    win.sort((a, b) => a - b); out[x] = win[win.length >> 1];
  }
  return out;
}

/** Keep the line pixels inside the pitch's area only (below each column's pitch top, + a small band for its edge). */
export function maskToPitch(mask, w, h, top, band = 2) {
  for (let x = 0; x < w; x++) { const t = Math.max(0, top[x] - band); for (let y = 0; y < t; y++) mask[y * w + x] = 0; }
  return mask;
}

/**
 * THIN LINES on artificial turf (owner 2026-12-06 — the painted lines are faint, 1–2 px in a small frame): a RIDGE
 * — a pixel brighter than BOTH its neighbours k px away, across (horizontal or vertical), by `c` — that is
 * colourless (not a green / red / yellow kit) and lies on the grass. A wide white object (a shirt, a board) is no
 * ridge at its middle.
 */
export function lineRidges(rgba, w, h, { c = 9, k = 2, maxSpread = 60, minV = 95 } = {}) {
  const n = w * h; const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) lum[i] = (rgba[i * 4] + rgba[i * 4 + 1] + rgba[i * 4 + 2]) / 3;
  const mask = new Uint8Array(n);
  for (let y = k; y < h - k; y++) {
    for (let x = k; x < w - k; x++) {
      const i = y * w + x; const L = lum[i];
      const R = rgba[i * 4]; const G = rgba[i * 4 + 1]; const B = rgba[i * 4 + 2];
      if (Math.max(R, G, B) < minV || Math.max(R, G, B) - Math.min(R, G, B) > maxSpread) continue;
      const hx = L - Math.max(lum[i - k], lum[i + k]); const vy = L - Math.max(lum[i - k * w], lum[i + k * w]);
      if (hx > c || vy > c) {
        // the neighbours across the ridge must be grass (a line ON the pitch, not an edge of a board / a sock)
        const a = hx > vy ? i - k : i - k * w; const b = hx > vy ? i + k : i + k * w;
        const isGrass = (j) => rgba[j * 4 + 1] > rgba[j * 4] * 1.03 && rgba[j * 4 + 1] > rgba[j * 4 + 2] * 1.03;
        if (isGrass(a) && isGrass(b)) mask[i] = 1;
      }
    }
  }
  return mask;
}

/** Clear the mask inside boxes (the players: a white shirt / sock is not a pitch line). boxes: { x, y, w, h } centre, 0–1. */
export function clearBoxes(mask, w, h, boxes) {
  for (const b of boxes || []) {
    const x0 = Math.max(0, Math.floor((b.x - b.w * 0.6) * w)); const x1 = Math.min(w, Math.ceil((b.x + b.w * 0.6) * w));
    const y0 = Math.max(0, Math.floor((b.y - b.h * 0.55) * h)); const y1 = Math.min(h, Math.ceil((b.y + b.h * 0.55) * h));
    for (let y = y0; y < y1; y++) mask.fill(0, y * w + x0, y * w + x1);
  }
  return mask;
}

/** A mask → each pixel's distance (px) to the nearest set pixel (a two-pass 3-4 chamfer). */
export function distanceTransform(mask, w, h) {
  const INF = 1e9; const d = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) d[i] = mask[i] ? 0 : INF;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + 3);
    if (y > 0) { v = Math.min(v, d[i - w] + 3); if (x > 0) v = Math.min(v, d[i - w - 1] + 4); if (x < w - 1) v = Math.min(v, d[i - w + 1] + 4); }
    d[i] = v;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x; let v = d[i];
    if (x < w - 1) v = Math.min(v, d[i + 1] + 3);
    if (y < h - 1) { v = Math.min(v, d[i + w] + 3); if (x < w - 1) v = Math.min(v, d[i + w + 1] + 4); if (x > 0) v = Math.min(v, d[i + w - 1] + 4); }
    d[i] = v;
  }
  for (let i = 0; i < w * h; i++) d[i] /= 3;
  return d;
}

/** The pitch's own lines as points (metres): the boundary, the halfway line, the centre circle, the two goal areas. */
export function modelPoints(P = AMPUTEE_PITCH, step = 0.5) {
  const L = P.length; const W = P.width; const gy0 = W / 2 - P.goalAreaWidth / 2; const gy1 = W / 2 + P.goalAreaWidth / 2;
  const segs = [[[0, 0], [L, 0]], [[L, 0], [L, W]], [[L, W], [0, W]], [[0, W], [0, 0]], [[L / 2, 0], [L / 2, W]],
    [[0, gy0], [P.goalAreaDepth, gy0]], [[P.goalAreaDepth, gy0], [P.goalAreaDepth, gy1]], [[P.goalAreaDepth, gy1], [0, gy1]],
    [[L, gy0], [L - P.goalAreaDepth, gy0]], [[L - P.goalAreaDepth, gy0], [L - P.goalAreaDepth, gy1]], [[L - P.goalAreaDepth, gy1], [L, gy1]]];
  const pts = [];
  // the centre circle (WAFF: a 6 m radius) — a strong anchor in a wide shot
  if (P.centreCircle) {
    const n = Math.round((2 * Math.PI * P.centreCircle) / step);
    for (let k = 0; k < n; k++) pts.push({ x: L / 2 + P.centreCircle * Math.cos((2 * Math.PI * k) / n), y: W / 2 + P.centreCircle * Math.sin((2 * Math.PI * k) / n) });
  }
  for (const [[x0, y0], [x1, y1]] of segs) {
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / step));
    for (let k = 0; k <= n; k++) pts.push({ x: x0 + (x1 - x0) * k / n, y: y0 + (y1 - y0) * k / n });
  }
  return pts;
}

const sampleDt = (dt, w, h, px, py) => {
  const x = Math.min(Math.max(px, 0), w - 1.001); const y = Math.min(Math.max(py, 0), h - 1.001);
  const x0 = Math.floor(x); const y0 = Math.floor(y); const fx = x - x0; const fy = y - y0; const i = y0 * w + x0;
  return dt[i] * (1 - fx) * (1 - fy) + dt[i + 1] * fx * (1 - fy) + dt[i + w] * (1 - fx) * fy + dt[i + w + 1] * fx * fy;
};

/**
 * How well the pitch drawn through `corners` (the 4 reference points in the image, 0–1) fits the lines:
 * → { score (the mean distance in px, capped), coverage (the share of the pitch lines inside the frame) }.
 */
export function fitScore(corners, targets, pts, dt, w, h, cap = 6) {
  const Hinv = homography(targets, corners);           // pitch → image
  if (!Hinv) return { score: Infinity, coverage: 0 };
  let sum = 0; let n = 0;
  for (const p of pts) {
    const q = toPitch(Hinv, p.x, p.y);
    if (!q || q.x < 0 || q.x > 1 || q.y < 0 || q.y > 1) continue;
    sum += Math.min(sampleDt(dt, w, h, q.x * w, q.y * h), cap); n += 1;
  }
  return n < 20 ? { score: Infinity, coverage: n / pts.length } : { score: sum / n, coverage: n / pts.length };
}

/**
 * Nudge the 4 calibration points to fit the frame's lines (coordinate descent, bounded by maxMove of the frame).
 * → { corners, score, coverage, before }.
 */
export function refineCorners(corners, targets, pts, dt, w, h, { step = 0.006, minStep = 0.0006, maxMove = 0.05, maxPasses = 40 } = {}) {
  const start = corners.map(c => [...c]);
  let cur = corners.map(c => [...c]);
  const before = fitScore(cur, targets, pts, dt, w, h);
  let best = before.score; let st = step;
  for (let pass = 0; pass < maxPasses && st >= minStep; pass++) {
    let improved = false;
    for (let k = 0; k < 4; k++) for (let a = 0; a < 2; a++) for (const s of [st, -st]) {
      const v = cur[k][a] + s;
      if (Math.abs(v - start[k][a]) > maxMove) continue;
      const cand = cur.map(c => [...c]); cand[k][a] = v;
      const sc = fitScore(cand, targets, pts, dt, w, h).score;
      if (sc < best - 1e-4) { best = sc; cur = cand; improved = true; }
    }
    if (!improved) st /= 2;
  }
  const after = fitScore(cur, targets, pts, dt, w, h);
  return { corners: cur, score: after.score, coverage: after.coverage, before: before.score };
}

/** A small grayscale copy of an RGBA frame (for the camera-motion estimate). */
export function toGray(rgba, w, h) {
  const g = new Float32Array(w * h);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2];
  return g;
}

/**
 * THE CAMERA'S MOTION between two frames (owner 2026-12-06: the camera pans all game long): the global shift
 * (dx, dy in px of these small frames) that best aligns the new frame to the previous one — a mean-absolute-difference
 * search over ±r px on the central area (the players move, the pitch / the stands / the lines move with the camera).
 * → { dx, dy, conf } — conf (0–1): how much better the best shift is than the typical one (a flat frame → ~0).
 */
export function globalShift(prev, cur, w, h, r = 8, stride = 2) {
  // (the top 15% is skipped — a broadcast's score / clock graphics stay still while the camera pans)
  const x0 = r + Math.floor(w * 0.05); const x1 = w - r - Math.floor(w * 0.05);
  const y0 = Math.max(r, Math.floor(h * 0.15)); const y1 = h - r - Math.floor(h * 0.05);
  const side = 2 * r + 1; const grid = new Float64Array(side * side);
  let best = Infinity; let bdx = 0; let bdy = 0;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      let sum = 0; let n = 0;
      for (let y = y0; y < y1; y += stride) {
        const ro = y * w; const rc = (y + dy) * w;
        for (let x = x0; x < x1; x += stride) { sum += Math.abs(prev[ro + x] - cur[rc + x + dx]); n += 1; }
      }
      const m = sum / n; grid[(dy + r) * side + (dx + r)] = m;
      if (m < best || (m === best && Math.abs(dx) + Math.abs(dy) < Math.abs(bdx) + Math.abs(bdy))) { best = m; bdx = dx; bdy = dy; }
    }
  }
  const sorted = Array.from(grid).sort((a, b) => a - b);
  const typical = sorted[Math.floor(sorted.length / 2)];
  // SUB-PIXEL: a parabola through the best cell and its two neighbours, on each axis (a slow pan is < 1 px a look)
  const at = (dx, dy) => grid[(dy + r) * side + (dx + r)];
  const sub = (m1, m0, p1) => { const d = m1 - 2 * m0 + p1; return d > 1e-9 ? Math.max(-0.5, Math.min(0.5, (m1 - p1) / (2 * d))) : 0; };
  const fx = Math.abs(bdx) < r ? sub(at(bdx - 1, bdy), best, at(bdx + 1, bdy)) : 0;
  const fy = Math.abs(bdy) < r ? sub(at(bdx, bdy - 1), best, at(bdx, bdy + 1)) : 0;
  return { dx: bdx + fx, dy: bdy + fy, conf: typical > 0 ? Math.max(0, Math.min(1, 1 - best / typical)) : 0 };
}

// ============================================================
// THE BOUNDARY LINES IN THE FRAME (owner 2026-12-07, option 1 — out of play WITHOUT the pitch's full position):
// the touch lines and the goal line are found as straight lines in the image itself (a line = { nx, ny, c } with
// nx·x + ny·y + c = 0 in PIXELS of the small frame, the normal pointing INTO the pitch, so side(p) > 0 = on the pitch).
// ============================================================

/** A robust straight line through points [[x, y]] (RANSAC + a least-squares polish). → { nx, ny, c, inliers, spanX } | null */
export function fitLineRansac(pts, { iters = 160, tol = 1.5, minIn = 20, seed = 7 } = {}) {
  if (pts.length < minIn) return null;
  let s = seed; const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  let best = null;
  for (let it = 0; it < iters; it++) {
    const a = pts[Math.floor(rnd() * pts.length)]; const b = pts[Math.floor(rnd() * pts.length)];
    const dx = b[0] - a[0]; const dy = b[1] - a[1]; const L = Math.hypot(dx, dy); if (L < 8) continue;
    const nx = -dy / L; const ny = dx / L; const c = -(nx * a[0] + ny * a[1]);
    let n = 0; for (const p of pts) if (Math.abs(nx * p[0] + ny * p[1] + c) <= tol) n += 1;
    if (!best || n > best.n) best = { nx, ny, c, n };
  }
  if (!best || best.n < minIn) return null;
  // polish: the principal direction of the inliers
  const ins = pts.filter(p => Math.abs(best.nx * p[0] + best.ny * p[1] + best.c) <= tol);
  const mx = ins.reduce((t, p) => t + p[0], 0) / ins.length; const my = ins.reduce((t, p) => t + p[1], 0) / ins.length;
  let sxx = 0; let sxy = 0; let syy = 0;
  for (const p of ins) { const dx = p[0] - mx; const dy = p[1] - my; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);                    // the direction
  const nx = -Math.sin(ang); const ny = Math.cos(ang);
  const xs = ins.map(p => p[0]);
  return { nx, ny, c: -(nx * mx + ny * my), inliers: ins.length, spanX: Math.max(...xs) - Math.min(...xs), spanY: Math.max(...ins.map(p => p[1])) - Math.min(...ins.map(p => p[1])) };
}

/** Orient a line so that the point (px, py) is on its positive side. */
export function orientLine(l, px, py) {
  if (!l) return null;
  return l.nx * px + l.ny * py + l.c >= 0 ? l : { ...l, nx: -l.nx, ny: -l.ny, c: -l.c };
}
export const lineSide = (l, x, y) => l.nx * x + l.ny * y + l.c;

/**
 * The TOUCH LINES: far = the white line just inside the grass's upper edge (the run-off strip before the boards), or
 * the grass edge itself when no line is seen (the outer bound); near = a long, flat white line in the lower part.
 * mask = line pixels (lineRidges, players cleared), top = pitchTop. → { far: {…, kind: 'line' | 'edge'}, near } (px)
 */
export function findTouchLines(mask, top, w, h) {
  // per column: the FIRST line pixel under the grass's edge (the touch line is the outermost line — the goal-area /
  // circle lines lie further in) and the LOWEST line pixel of the lower part (the near touch line is the last one)
  const farPts = []; const nearPts = [];
  for (let x = 0; x < w; x++) {
    const t = Math.max(0, top[x] - 1);
    for (let y = t; y <= Math.min(h - 1, top[x] + 0.14 * h); y++) if (mask[y * w + x]) { farPts.push([x, y]); break; }
    for (let y = h - 1; y > 0.55 * h; y--) if (mask[y * w + x]) { nearPts.push([x, y]); break; }
  }
  const inside = [w / 2, h * 0.75];
  let far = fitLineRansac(farPts, { minIn: Math.round(0.15 * w), tol: 2 });
  if (far && (far.spanX < 0.35 * w || Math.abs(far.nx) > 0.6)) far = null;                // long, not steep
  if (far) far = { ...orientLine(far, ...inside), kind: 'line' };
  else {
    // the grass's edge (median top, a straight fit over the columns that have pitch)
    const edge = []; for (let x = 0; x < w; x += 2) if (top[x] < h - 2) edge.push([x, top[x]]);
    const e = fitLineRansac(edge, { tol: 3, minIn: Math.round(0.2 * w) });
    far = e && e.spanX > 0.4 * w ? { ...orientLine(e, ...inside), kind: 'edge' } : null;
  }
  let near = fitLineRansac(nearPts, { minIn: Math.round(0.15 * w), tol: 2 });
  if (near && (near.spanX < 0.3 * w || Math.abs(near.nx) > 0.7)) near = null;
  if (near) near = { ...orientLine(near, w / 2, h * 0.3), kind: 'line' };
  return { far, near };
}

/**
 * The GOAL LINE through a goal's foot (the model's goal box, px): the line through its foot point with the most line
 * pixels along it (a sweep of directions, not the near-horizontal ones of a touch line). → the line (pitch side +) |
 * null; mouth = the box's x-range (the posts).
 */
export function findGoalLine(mask, w, h, goal, { tol = 1.5, minSupport = 10, meet = null } = {}) {
  const fx = goal.x * w; const fy = (goal.y + goal.h / 2) * h;
  // a point where the goal area meets the goal line (the landmark model's area_goalline) → the goal line goes through
  // it and the goal's foot (the most reliable: two points ON the line)
  if (meet && Math.hypot(meet[0] - fx, meet[1] - fy) > 6) {
    const dx = meet[0] - fx; const dy = meet[1] - fy; const L = Math.hypot(dx, dy); const nx = -dy / L; const ny = dx / L;
    const l = { nx, ny, c: -(nx * fx + ny * fy), support: 99, via: 'meet' };
    return { ...orientLine(l, w / 2, h * 0.7), foot: [fx, fy], mouth: [(goal.x - goal.w / 2) * w, (goal.x + goal.w / 2) * w], box: goal };
  }
  let best = null;
  for (let a = 20; a <= 160; a += 2) {
    const ang = (a * Math.PI) / 180; const dx = Math.cos(ang); const dy = Math.sin(ang);
    let n = 0;
    for (let s = -0.35 * w; s <= 0.35 * w; s += 1) {
      const x = Math.round(fx + s * dx); const y = Math.round(fy + s * dy);
      if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
      let hit = false;
      for (let k = -tol; k <= tol && !hit; k += 1) { const xx = Math.round(x - k * dy); const yy = Math.round(y + k * dx); if (mask[yy * w + xx]) hit = true; }
      if (hit) n += 1;
    }
    if (!best || n > best.n) best = { ang, n };
  }
  if (!best || best.n < minSupport) return null;
  const nx = -Math.sin(best.ang); const ny = Math.cos(best.ang);
  const l = { nx, ny, c: -(nx * fx + ny * fy), support: best.n };
  // the pitch side: the frame's centre (the camera looks into the pitch from the side)
  return { ...orientLine(l, w / 2, h * 0.7), foot: [fx, fy], mouth: [(goal.x - goal.w / 2) * w, (goal.x + goal.w / 2) * w], box: goal };
}
