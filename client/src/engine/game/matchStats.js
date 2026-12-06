// ============================================================
// matchStats — the ANALYTICS of a refereed game (owner 2026-12-03: "a full game, with an analytic report")
//
// PURE (tested). Fed by the referee screen ~10× a second (only while the game clock runs) with what the system
// already knows — the ball on the pitch (metres), the last touch (team), the players it sees:
//   • possession: the time since each team's last touch while the ball is on the pitch (the standard proxy)
//   • the ball's territory: the time in each third, seen from team A (its defensive / middle / attacking third)
//   • touches per team (each new last touch), the ball's speed peaks (km/h) on long kicks
//   • per half: the same possession split
//   • the coverage: the share of the time the ball / ≥ 2 players were seen — how much the analysis can be trusted
// ============================================================

export function createMatchStats({ pitchLength = 60, sides = { A: 'left', B: 'right' } } = {}) {
  const s = {
    ms: 0, ballSeenMs: 0, playersSeenMs: 0,
    possession: { A: 0, B: 0 },
    thirds: { defensive: 0, middle: 0, attacking: 0 },          // from team A's point of view
    touches: { A: 0, B: 0 },
    halves: {},                                                 // period → { A, B } possession ms
    topSpeedKmh: 0,
  };
  let lastT = null; let lastTouchT = null; let prevBall = null; let side = { ...sides };

  return {
    /** The ends swap at half time. */
    swapSides() { side = { A: side.B, B: side.A }; },
    /**
     * One sample: { t (ms), ball: {x,y} | null (metres), lastTouch: { t, team } | null, players: n, period }.
     */
    update({ t, ball, lastTouch, players = 0, period = 1, metric = true }) {
      const dt = lastT == null ? 0 : Math.min(500, Math.max(0, t - lastT));
      lastT = t;
      s.ms += dt;
      if (players >= 2) s.playersSeenMs += dt;
      if (lastTouch && lastTouch.team && lastTouch.t !== lastTouchT) { s.touches[lastTouch.team] += 1; lastTouchT = lastTouch.t; }
      if (!ball) { prevBall = null; return; }
      s.ballSeenMs += dt;
      if (lastTouch?.team) {
        s.possession[lastTouch.team] += dt;
        const h = s.halves[period] || (s.halves[period] = { A: 0, B: 0 });
        h[lastTouch.team] += dt;
      }
      if (!metric) { prevBall = null; return; }     // no pitch lines (the local metres) — no thirds / no speed
      // the third, from A's point of view (A attacks toward the end it does NOT defend)
      const xA = side.A === 'left' ? ball.x : pitchLength - ball.x;
      s.thirds[xA < pitchLength / 3 ? 'defensive' : xA < (2 * pitchLength) / 3 ? 'middle' : 'attacking'] += dt;
      if (prevBall && dt > 0) {
        const kmh = (Math.hypot(ball.x - prevBall.x, ball.y - prevBall.y) / (dt / 1000)) * 3.6;
        if (kmh < 130) s.topSpeedKmh = Math.max(s.topSpeedKmh, kmh);   // (a detection jump is not a kick)
      }
      prevBall = { ...ball };
    },
    /** The report: percentages (0–100), counts, the coverage. */
    summary() {
      const pos = s.possession.A + s.possession.B;
      const th = s.thirds.defensive + s.thirds.middle + s.thirds.attacking;
      const pct = (a, b) => (b > 0 ? Math.round((100 * a) / b) : null);
      return {
        minutes: Math.round(s.ms / 6000) / 10,
        possession: { A: pct(s.possession.A, pos), B: pct(s.possession.B, pos) },
        thirdsForA: { defensive: pct(s.thirds.defensive, th), middle: pct(s.thirds.middle, th), attacking: pct(s.thirds.attacking, th) },
        touches: { ...s.touches },
        halves: Object.fromEntries(Object.entries(s.halves).map(([k, v]) => [k, { A: pct(v.A, v.A + v.B), B: pct(v.B, v.A + v.B) }])),
        topSpeedKmh: Math.round(s.topSpeedKmh),
        coverage: { ball: pct(s.ballSeenMs, s.ms), players: pct(s.playersSeenMs, s.ms) },
      };
    },
  };
}
