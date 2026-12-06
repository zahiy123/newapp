// ============================================================
// teamColors — THE TWO TEAMS FOUND AUTOMATICALLY (owner 2026-12-06: no tapping on shirts while the camera moves)
//
// The FIELD players are the ones carrying crutches (an amputee team: the goalkeeper and the referee carry none) —
// their shirt colours (a few samples on the upper body) form TWO groups: k-means (k = 2) in chromaticity (the hue
// shares, so the shade does not split a team), from several starts. → { A, B } (RGB), the two groups' sizes, and
// how well they are separated (a weak split = not sure yet — keep collecting).
// PURE (tested).
// ============================================================

import { chroma } from './playerTracker.js';

const dist2 = (p, q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (0.35 * (p[2] - q[2])) ** 2;

/** The median colour of a box's samples (the shirt; a stray background / skin sample does not move it). */
export function medianColour(samples) {
  if (!samples?.length) return null;
  const med = (k) => { const a = samples.map(s => s[k]).sort((x, y) => x - y); return a[a.length >> 1]; };
  return { r: med('r'), g: med('g'), b: med('b') };
}

/**
 * colours: [{ r, g, b }] (one per field player per frame) → { A, B, nA, nB, separation } | null.
 * separation = the distance between the two groups / their spread; distinct = two clearly different kits.
 */
export function splitTeams(colours, { iters = 12 } = {}) {
  const pts = colours.filter(Boolean).map(c => ({ c, p: chroma(c) }));
  if (pts.length < 8) return null;
  let best = null;
  // starts: the two most different points, and a few spread pairs
  const starts = [];
  let far = [0, 1]; let fd = -1;
  for (let i = 0; i < pts.length; i += Math.max(1, Math.floor(pts.length / 40))) for (let j = i + 1; j < pts.length; j += Math.max(1, Math.floor(pts.length / 40))) {
    const d = dist2(pts[i].p, pts[j].p); if (d > fd) { fd = d; far = [i, j]; }
  }
  starts.push(far);
  for (let s = 1; s < 4; s++) starts.push([Math.floor((s * pts.length) / 7), Math.floor(((s + 3) * pts.length) / 7) % pts.length]);
  for (const [i0, j0] of starts) {
    let cA = pts[i0].p; let cB = pts[j0].p; let lab = [];
    for (let it = 0; it < iters; it++) {
      lab = pts.map(q => (dist2(q.p, cA) <= dist2(q.p, cB) ? 0 : 1));
      const mean = (k) => { const g = pts.filter((_, i) => lab[i] === k); return g.length ? [0, 1, 2].map(d => g.reduce((s, q) => s + q.p[d], 0) / g.length) : null; };
      const nA = mean(0); const nB = mean(1);
      if (!nA || !nB) break;
      cA = nA; cB = nB;
    }
    const within = pts.reduce((s, q, i) => s + dist2(q.p, lab[i] === 0 ? cA : cB), 0) / pts.length;
    if (!best || within < best.within) best = { cA, cB, lab, within };
  }
  if (!best) return null;
  const rgb = (k) => { const g = pts.filter((_, i) => best.lab[i] === k).map(q => q.c); return medianColour(g); };
  const nA = best.lab.filter(l => l === 0).length; const nB = pts.length - nA;
  if (nA < 3 || nB < 3) return null;
  const gap = Math.sqrt(dist2(best.cA, best.cB));
  const separation = gap / Math.max(1e-4, Math.sqrt(best.within));
  // two DIFFERENT kits: well separated relative to the spread AND really different hues (a single kit's noise
  // splits "cleanly" too, by a hair)
  return { A: rgb(0), B: rgb(1), nA, nB, separation, distinct: separation >= 2.5 && gap >= 0.05 };
}
