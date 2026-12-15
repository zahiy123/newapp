// ============================================================
// audioSync — the two phones' videos lined up by their SOUND (owner 2026-12-15: two phones film at once)
//
// PURE. Both phones hear the same whistle / clap / ball strikes; their recordings start at different moments. The
// loudness ENVELOPE of each soundtrack (100 values a second) → its ONSETS (the sudden rises: a whistle, a clap, a kick)
// → the cross-correlation of the two onset series → the lag (ms) where they line up best: a coarse pass at 10 Hz over
// ±maxLag, then a fine pass at 100 Hz around it. The confidence = the best peak against the next-best peak elsewhere
// (a lone clear peak ≈ ≥ 1.5). Decoding the audio from a file is in utils/audioEnvelope.js (the browser part).
// ============================================================

/** A mono signal → its RMS loudness, `hz` values a second. */
export function envelope(samples, rate, hz = 100) {
  const step = Math.max(1, Math.round(rate / hz));
  const n = Math.floor(samples.length / step);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = i * step; k < (i + 1) * step; k++) s += samples[k] * samples[k];
    out[i] = Math.sqrt(s / step);
  }
  return out;
}

/** The onsets: the positive jumps of the log loudness (a whistle / a clap = a big jump), normalised. */
export function onsets(env) {
  const n = env.length;
  const out = new Float32Array(n);
  let prev = Math.log(1e-4 + (env[0] || 0));
  for (let i = 1; i < n; i++) { const cur = Math.log(1e-4 + env[i]); out[i] = Math.max(0, cur - prev); prev = cur; }
  let mean = 0; for (let i = 0; i < n; i++) mean += out[i]; mean /= n || 1;
  let sd = 0; for (let i = 0; i < n; i++) sd += (out[i] - mean) ** 2; sd = Math.sqrt(sd / (n || 1)) || 1;
  for (let i = 0; i < n; i++) out[i] = (out[i] - mean) / sd;
  return out;
}

const downsample = (x, f) => { const n = Math.floor(x.length / f); const o = new Float32Array(n); for (let i = 0; i < n; i++) { let m = -Infinity; for (let k = 0; k < f; k++) m = Math.max(m, x[i * f + k]); o[i] = m; } return o; };

// the correlation of a and b with b shifted by `lag` samples (b[i + lag] against a[i]), normalised by the overlap
function corrAt(a, b, lag) {
  let s = 0; let n = 0;
  const i0 = Math.max(0, -lag); const i1 = Math.min(a.length, b.length - lag);
  for (let i = i0; i < i1; i++) { s += a[i] * b[i + lag]; n += 1; }
  return n > 50 ? s / n : -Infinity;
}

/**
 * The lag between two onset series at `hz` (both from envelope → onsets): lagMs > 0 = the same sound comes LATER in
 * the second recording (camera 2's time = camera 1's time + lagMs). Returns { lagMs, confidence, peak }.
 */
export function findLag(on1, on2, hz = 100, { maxLagS = 120 } = {}) {
  const f = Math.max(1, Math.round(hz / 10));
  const c1 = downsample(on1, f); const c2 = downsample(on2, f);
  const maxC = Math.round((maxLagS * hz) / f);
  const scores = [];
  let best = -Infinity; let bestLag = 0;
  for (let lag = -maxC; lag <= maxC; lag++) { const v = corrAt(c1, c2, lag); scores.push([lag, v]); if (v > best) { best = v; bestLag = lag; } }
  // the next-best peak at least 1 s away from the best one
  const away = Math.round(hz / f);
  let second = -Infinity; for (const [lag, v] of scores) if (Math.abs(lag - bestLag) > away && v > second) second = v;
  // the fine pass, at full resolution around the coarse lag
  let fineBest = -Infinity; let fineLag = bestLag * f;
  for (let lag = bestLag * f - 2 * f; lag <= bestLag * f + 2 * f; lag++) { const v = corrAt(on1, on2, lag); if (v > fineBest) { fineBest = v; fineLag = lag; } }
  const confidence = second > 0 ? best / second : best > 0 ? 9 : 0;
  return { lagMs: Math.round((fineLag * 1000) / hz), confidence: Math.round(confidence * 100) / 100, peak: Math.round(best * 1000) / 1000 };
}
