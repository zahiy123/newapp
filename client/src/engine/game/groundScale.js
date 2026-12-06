// ============================================================
// groundScale — METRES WITHOUT A CALIBRATION (owner 2026-12-06: "you can't tap the pitch, the camera moves")
//
// A standing player is ~1.75 m tall. Over a flat pitch, the height of a person in the image grows LINEARLY with how
// low his feet are in the frame: h(v) = b · (v − vh) (vh = the horizon row). Fitted on the frame's own standing
// players (a robust line), it gives, anywhere on the pitch, how many image units one metre is → a LOCAL metric frame:
//   across: x = (u − ½) · aspect / s(v)        depth: y = ln(v − vh) / (b · k)       (s(v) = h(v) / 1.75)
// k = the ground's foreshortening for a raised side camera (~0.45). Distances / speeds near each other (a crutch tip
// and the ball, a touch, a slide) come out right within ~20–30% — enough for the touches / crutch / foul rules;
// the LINE rules (out, corner, goal, the goal area) need the pitch's lines and stay off in this mode.
// PURE (tested). All image coordinates 0–1.
// ============================================================

const PERSON_M = 1.75;

/** A robust line h = a + c·v through the samples ([{ v (foot row), h (box height) }]) — trimmed least squares. */
export function fitHeightLine(samples) {
  let pts = samples.filter(s => s.h > 0.01 && s.v > 0 && s.v <= 1);
  if (pts.length < 6) return null;
  for (let pass = 0; pass < 3; pass++) {
    const n = pts.length; let sv = 0; let sh = 0; let svv = 0; let svh = 0;
    for (const p of pts) { sv += p.v; sh += p.h; svv += p.v * p.v; svh += p.v * p.h; }
    const den = n * svv - sv * sv;
    if (Math.abs(den) < 1e-9) return null;
    const c = (n * svh - sv * sh) / den; const a = (sh - c * sv) / n;
    if (pass === 2) return c > 0 ? { a, c, vh: -a / c, n } : null;
    const res = pts.map(p => Math.abs(p.h - (a + c * p.v)));
    const cut = [...res].sort((x, y) => x - y)[Math.floor(res.length * 0.75)];
    pts = pts.filter((p, i) => res[i] <= cut + 1e-9);
    if (pts.length < 6) return null;
  }
  return null;
}

export function createGroundScale({ aspect = 16 / 9, k = 0.45, keep = 120 } = {}) {
  const samples = [];
  let line = null;
  return {
    /** Add the standing people of a frame: boxes { x, y, w, h } (centre, 0–1); a box at the frame's edge is cut → skipped. */
    add(boxes) {
      for (const b of boxes) {
        const top = b.y - b.h / 2; const foot = b.y + b.h / 2;
        if (top < 0.01 || foot > 0.99 || b.h < 0.03 || b.h / Math.max(1e-6, b.w * aspect) < 1.4) continue;   // standing, whole
        samples.push({ v: foot, h: b.h });
      }
      while (samples.length > keep) samples.shift();
      line = fitHeightLine(samples);
      return !!line;
    },
    ready: () => !!line,
    line: () => line,
    /** The image point (u, v) → local metres { x, y }, or null above the horizon / before the fit. */
    toGround(u, v) {
      if (!line || v <= line.vh + 0.02) return null;
      const s = (line.c * (v - line.vh)) / PERSON_M;              // image heights per metre at this row
      return { x: ((u - 0.5) * aspect) / s, y: Math.log(v - line.vh) / ((line.c / PERSON_M) * k) };
    },
    reset() { samples.length = 0; line = null; },
  };
}
