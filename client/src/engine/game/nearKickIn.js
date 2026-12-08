// ============================================================
// nearKickIn — A KICK-IN ON THE NEAR SIDE (owner 2026-12-07, game 1's first half: most of his kick-ins went out over
// the touch line NEAREST the camera, which the far-side rule (farKickIn — the grass edge) never sees).
// The near touch line is the LOWEST long white line in the frame (pitchLines.findTouchLines → near; found in ~86 % of
// game 1's frames). A false "near line" happens (a goal-area line, the TV graphics band), so the line is used only
// when it is LOW in the frame, LONG, and STABLE over the last looks (createNearLine).
//   • out = the ball's ground point clearly BELOW that line (the far side of it from the pitch), in ≥ 3 samples over
//     ≥ 1 s, coming from a point seen inside, near the line, < 1 s before (no detection jump)
//   • never a ball held by / at a person (inside a person's box) — a player picking the ball up for the throw
//   • after a call, the ball must come back inside (≥ 0.5 s) before the next one
// All in the frame's pixels of the small 320×180 copy (the line's units); the ball comes in 0–1 and is scaled.
// PURE (tested).
// ============================================================

const W = 320; const H = 180;
const yAt = (l, x) => (Math.abs(l.ny) < 1e-6 ? null : -(l.c + l.nx * x) / l.ny);

/**
 * The near line, STABLE: a found line is accepted only when long (spanX), low at the frame's centre (≥ minY of the
 * height), not steep, and when ≥ `agree` of the last `keep` looks put it within `tol` px of each other at the centre.
 * update({ t, line }) → the latest agreeing line | null; a line older than maxAgeMs is dropped.
 */
export function createNearLine({ minSpan = 0.35, minY = 0.55, maxNx = 0.7, keep = 3, agree = 2, tol = 6, maxAgeMs = 1500 } = {}) {
  let looks = [];
  return {
    update({ t, line }) {
      looks = looks.filter(k => t - k.t <= maxAgeMs);
      const y = line ? yAt(line, W / 2) : null;
      const ok = line && line.spanX >= minSpan * W && Math.abs(line.nx) <= maxNx && y != null && y >= minY * H && y <= H + 0.25 * H;
      looks.push({ t, line: ok ? line : null, y: ok ? y : null });
      if (looks.length > keep) looks = looks.slice(-keep);
      const last = looks[looks.length - 1];
      if (!last.line) return null;
      const n = looks.filter(k => k.y != null && Math.abs(k.y - last.y) <= tol).length;
      return n >= agree ? last.line : null;
    },
    reset() { looks = []; },
  };
}

export function createNearKickIn({ margin = 3, holdMs = 1000, minSamples = 3, approach = 25, lastInMs = 1000, backInMs = 500 } = {}) {
  let lastIn = null; let outSince = null; let outN = 0; let armed = true; let inSince = null;
  return {
    /**
     * t (ms), ball: { x, y } ground point 0–1 | null, line: the stable near line ({ nx, ny, c } in 320×180 px, the
     * pitch on its + side) | null, people: [{ x, y, w, h }] boxes 0–1 (centre).
     * → { x, y } (where it went out, 0–1) once per exit, else null.
     */
    update({ t, ball, line, people = [] }) {
      if (!ball || !line) return null;
      const px = ball.x * W; const py = ball.y * H;
      const side = line.nx * px + line.ny * py + line.c;                    // + = the pitch, − = beyond the line
      if (side > -margin) {
        if (side > margin) { lastIn = { t, side }; if (inSince == null) inSince = t; if (!armed && t - inSince >= backInMs) armed = true; }
        outSince = null; outN = 0;
        return null;
      }
      inSince = null;
      if (!armed) return null;
      if (people.some(p => Math.abs(ball.x - p.x) <= p.w * 0.6 && ball.y >= p.y - p.h / 2 && ball.y <= p.y + p.h / 2 + 0.01)) return null;
      if (outSince == null) {
        // where it came from: seen inside, near the line, just before (no detection jump from the middle)
        if (!lastIn || t - lastIn.t > lastInMs || lastIn.side > approach) return null;
        outSince = t; outN = 0;
      }
      outN += 1;
      if (outN >= minSamples && t - outSince >= holdMs) {
        armed = false; outSince = null; outN = 0;
        const ly = yAt(line, px);
        return { x: ball.x, y: ly != null ? ly / H : ball.y };
      }
      return null;
    },
    reset() { lastIn = null; outSince = null; outN = 0; armed = true; inSince = null; },
  };
}
