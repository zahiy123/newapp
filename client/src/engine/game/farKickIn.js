// ============================================================
// farKickIn — A KICK-IN ON THE FAR SIDE, from the GRASS'S EDGE (owner 2026-12-07, "option 1"): the pitch's full
// position is not known on a broadcast camera, but where the grass ends (the advertising boards) is found very
// reliably (pitchLines.pitchTop). The far touch line runs just inside that edge, so a ball CLEARLY beyond the edge
// has left the pitch over the far touch line. All in the IMAGE (0–1).
//   • out = the ball's ground point above the edge by a margin, in ≥ 3 samples over ≥ 1 s (a lofted ball that comes
//     back down in play is never out), coming from a point seen inside, near the edge, < 1 s before (no jump)
//   • never at a goal (the net is behind the goal line — a shot is not a kick-in): the goals' x-range (± a margin)
//   • never a ball held / at a person (inside a person's box): the keeper's hands, a player picking it up
//   • after a call, the ball must come back inside (≥ 0.5 s) before the next one
// PURE (tested). → update(...) returns { x, y } (where it went out) once per exit, else null.
// ============================================================

export function createFarKickIn({ margin = 0.012, holdMs = 1000, minSamples = 3, approach = 0.15, lastInMs = 1000, backInMs = 500 } = {}) {
  let lastIn = null;          // { t, x, y } — the last ground point seen on the pitch
  let outSince = null; let outN = 0; let armed = true; let inSince = null;
  return {
    /**
     * t (ms), ball: { x, y } ground point | null, top: the grass edge per column (rows of a frame `rows` high),
     * goals: [{ x0, x1 }] image x-ranges to ignore, people: [{ x, y, w, h }] boxes (centre).
     */
    update({ t, ball, top, rows = 180, goals = [], people = [] }) {
      if (!ball || !top) return null;
      const col = top[Math.max(0, Math.min(top.length - 1, Math.round(ball.x * (top.length - 1))))];
      if (col >= rows - 2) return null;                                   // no pitch in this column
      const edge = col / rows;
      const beyond = ball.y < edge - margin;
      if (!beyond) {
        if (ball.y > edge + margin) { lastIn = { t, x: ball.x, y: ball.y }; if (inSince == null) inSince = t; if (!armed && t - inSince >= backInMs) armed = true; }
        outSince = null; outN = 0;
        return null;
      }
      inSince = null;
      if (!armed) return null;
      if (goals.some(g => ball.x >= g.x0 - 0.04 && ball.x <= g.x1 + 0.04)) { outSince = null; outN = 0; return null; }
      if (people.some(p => Math.abs(ball.x - p.x) <= p.w * 0.6 && ball.y >= p.y - p.h / 2 && ball.y <= p.y + p.h / 2 + 0.01)) return null;
      if (outSince == null) {
        // where it came from: seen inside, near the edge, just before (no detection jump from the middle)
        if (!lastIn || t - lastIn.t > lastInMs || lastIn.y - edge > approach) return null;
        outSince = t; outN = 0;
      }
      outN += 1;
      if (outN >= minSamples && t - outSince >= holdMs) {
        armed = false; outSince = null; outN = 0;
        return { x: ball.x, y: edge };
      }
      return null;
    },
    reset() { lastIn = null; outSince = null; outN = 0; armed = true; inSince = null; },
  };
}
