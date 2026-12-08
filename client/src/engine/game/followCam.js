// ============================================================
// followCam — A BROADCAST-STYLE VIEW that follows the play (owner 2026-12-08: "like Veo Cam 3 — the camera follows the
// centre of the play and the ball, clear and steady"), DIGITALLY: a crop of the full video frame (local, no server).
//   • the target = the ball (when seen recently) pulled toward the players around it; no ball → the players' middle
//   • the zoom = how spread the action is (the players near the target): a tight duel → closer, a wide attack → wider
//   • STEADY like a cameraman: a dead zone (small moves are ignored), a smooth ease toward the target (critically
//     damped), a slower zoom, and the crop never leaves the frame
// PURE (tested). All in the frame's 0–1 coordinates. → { x0, y0, w, h } the crop (w = h-ratio-kept), + the centre.
// ============================================================

// (step 2, owner 2026-12-08 — game 1: 40 % of the half-seconds moved > 6 % of the frame; ball-only it is ~10 %: the target
// jumped between "the ball" and "the players' middle" each time the ball flickered (seen ~half the time) → the ball is
// HELD 3 s, the players-only target needs a bigger move, calmer ease / dead zone — the ball stays in the crop 98.8 %)
export function createFollowCam({ minZoom = 1, maxZoom = 2.2, ease = 1.0, zoomEase = 0.7, deadZone = 0.12, playersDeadZone = 0.2, ballHoldMs = 3000, aspect = 16 / 9 } = {}) {
  let cx = 0.5; let cy = 0.55; let zoom = 1; let lastBall = null; let lastT = null;
  let tx = 0.5; let ty = 0.55; let tz = 1;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const median = (a) => { const b = [...a].sort((p, q) => p - q); return b.length ? b[b.length >> 1] : null; };
  return {
    /** t (ms), ball: { x, y } | null, players: [{ x, y }] (the feet / the box centres). → the crop. */
    update({ t, ball, players = [] }) {
      const dt = lastT == null ? 0 : Math.min(0.2, Math.max(0, (t - lastT) / 1000));
      lastT = t;
      if (ball) lastBall = { ...ball, t };
      const b = lastBall && t - lastBall.t <= ballHoldMs ? lastBall : null;
      // the target
      let nx; let ny; let dz = deadZone;
      if (b) {
        const near = players.filter(p => Math.hypot((p.x - b.x) * aspect, p.y - b.y) < 0.45);
        const mx = near.length ? near.reduce((s, p) => s + p.x, 0) / near.length : b.x;
        const my = near.length ? near.reduce((s, p) => s + p.y, 0) / near.length : b.y;
        nx = 0.7 * b.x + 0.3 * mx; ny = 0.7 * b.y + 0.3 * my;
      } else if (players.length) {
        nx = median(players.map(p => p.x)); ny = median(players.map(p => p.y)); dz = playersDeadZone;
      } else { nx = tx; ny = ty; }
      // a dead zone: the target moves only when the play has really moved
      if (Math.hypot((nx - tx) * aspect, ny - ty) > dz) { tx = nx; ty = ny; }
      // the zoom from the spread of the action
      // (the spread over the players in a wider ring than the target's — a wide attack must widen the view)
      const ring = players.filter(p => Math.hypot((p.x - tx) * aspect, p.y - ty) < 1.1);
      if (ring.length >= 2) {
        const xs = ring.map(p => p.x); const ys = ring.map(p => p.y);
        const span = Math.max(Math.max(...xs) - Math.min(...xs), (Math.max(...ys) - Math.min(...ys)) * 1.4);
        tz = clamp(0.9 / (span + 0.3), minZoom, maxZoom);
      } else if (b) tz = clamp(1.6, minZoom, maxZoom);
      else tz = minZoom;
      // ease toward the target (time-based, so the frame rate does not change the feel)
      const k = 1 - Math.exp(-ease * dt); const kz = 1 - Math.exp(-zoomEase * dt);
      cx += (tx - cx) * k; cy += (ty - cy) * k; zoom += (tz - zoom) * kz;
      const w = 1 / zoom; const h = 1 / zoom;
      const x0 = clamp(cx - w / 2, 0, 1 - w); const y0 = clamp(cy - h / 2, 0, 1 - h);
      return { x0, y0, w, h, cx, cy, zoom };
    },
    reset() { cx = 0.5; cy = 0.55; zoom = 1; tx = 0.5; ty = 0.55; tz = 1; lastBall = null; lastT = null; },
  };
}
