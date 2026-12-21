// ============================================================
// COMMUNITY 6.7 — THE BODY → THE PITCH: the camera's skeleton (usePose's landmarks, AS IS) → { effort, kick, power }.
// Pure; each player is measured against HIS OWN body (the plan §7.3 — success relative to the player himself).
//
//   • the WARM-UP (mandatory before a match — the plan's safety rule) is also the calibration: it records how much the
//     player moves (his own best running / pushing) and his own hardest kick / arm stroke
//   • 'legs' (standing / crutches): running in place = the knees + ankles + wrists (the crutches) going up and down; a kick =
//     the faster ankle's peak speed. 'arms' (a wheelchair): pushing = the wrists + elbows; a 'kick' = a fast arm stroke
//   • then: effort = my movement now ÷ my own best (0–1); power = this kick ÷ my own hardest kick (0.3–1)
// ============================================================

const POINTS = { legs: [25, 26, 27, 28, 15, 16], arms: [13, 14, 15, 16] };   // MediaPipe pose indices
const KICK = { legs: [27, 28], arms: [15, 16] };
export const WINDOW_MS = 1000;            // the movement measured over the last second
export const KICK_GAP_MS = 600;           // one kick at a time
export const KICK_MIN = 2.2;              // a peak this many times the leg's usual running speed = a kick (also ≥ 35 % of my hardest)

/** 'arms' for a wheelchair player, else 'legs'. */
export const inputMode = (seated) => (seated ? 'arms' : 'legs');

/** A new adapter for one player. */
export function createBodyInput(mode = 'legs') {
  return { mode, frames: [], best: null, kickBest: null, calmPeak: null, lastKick: -Infinity, warm: { energy: [], kicks: [] } };
}

const torso = (lm) => { const a = lm?.[11]; const b = lm?.[23]; return a && b ? Math.hypot(a.x - b.x, a.y - b.y) || 0.25 : 0.25; };

/** One frame (landmarks, time ms) → the raw measures: { energy, peak } (per second, in torso lengths — the distance does not matter). */
export function measure(st, lm, t) {
  if (!lm) return { energy: 0, peak: 0 };
  const scale = torso(lm);
  st.frames.push({ t, lm }); while (st.frames.length && t - st.frames[0].t > WINDOW_MS) st.frames.shift();
  const fr = st.frames;
  if (fr.length < 2) return { energy: 0, peak: 0 };
  let energy = 0; let peak = 0;
  for (let k = 1; k < fr.length; k++) {
    const dt = (fr[k].t - fr[k - 1].t) / 1000 || 0.033;
    for (const i of POINTS[st.mode]) { const a = fr[k - 1].lm[i]; const b = fr[k].lm[i]; if (a && b) energy += Math.abs(b.y - a.y) / scale; }
    if (k === fr.length - 1) for (const i of KICK[st.mode]) { const a = fr[k - 1].lm[i]; const b = fr[k].lm[i]; if (a && b) peak = Math.max(peak, Math.hypot(b.x - a.x, b.y - a.y) / scale / dt); }
  }
  const span = (fr[fr.length - 1].t - fr[0].t) / 1000 || 1;
  return { energy: energy / span, peak };
}

/** During the WARM-UP: record. */
export function warmFrame(st, lm, t) {
  const m = measure(st, lm, t);
  st.warm.energy.push(m.energy); st.warm.kicks.push(m.peak);
  return m;
}
const pct = (arr, p) => { const a = arr.filter(Number.isFinite).slice().sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(p * a.length))] : 0; };
/** The end of the warm-up: MY own best movement / kick / calm. → ok (enough was seen) */
export function finishWarmUp(st) {
  st.best = Math.max(0.5, pct(st.warm.energy, 0.9));
  st.calmPeak = Math.max(0.5, pct(st.warm.kicks, 0.5));            // the leg's usual speed while running (the same unit as a kick)
  st.kickBest = Math.max(1.5, pct(st.warm.kicks, 0.98));
  return st.warm.energy.length >= 20 && pct(st.warm.energy, 0.9) > 0.5;
}

/** In the match: a frame → { effort, kick, power } — relative to MY own best. */
export function matchFrame(st, lm, t) {
  const m = measure(st, lm, t);
  const best = st.best || 1;
  const effort = Math.max(0, Math.min(1, m.energy / best));
  let kick = false; let power = 0.6;
  if (m.peak >= Math.max(KICK_MIN * (st.calmPeak || 1), 0.35 * (st.kickBest || 3)) && t - st.lastKick >= KICK_GAP_MS) {
    kick = true; st.lastKick = t; power = Math.max(0.3, Math.min(1, m.peak / (st.kickBest || 3)));
  }
  return { effort, kick, power };
}
