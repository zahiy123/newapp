// ============================================================
// sceneFilter — WHO IS IN THE PLAY (owner 2026-12-08, step 2): the person detector also finds things and people that
// are not players — a corner flag / a pole (a thin upright box), and people by the line: a photographer, a coach, a
// spectator, a ball boy, standing still at the frame's edge. They must not count as players, move the follow-cam or
// "touch" the ball.
//   • a THIN box (its real width / height < thinRatio — a flag, a post) is never a person
//   • a BYSTANDER = no crutch + standing STILL (within `move`, the camera's own motion taken out) for ≥ staticMs + at the
//     frame's EDGE (the bottom band — the near touch line side — or a side band). The goalkeeper (no crutch, often
//     still) stands by his goal, not at the bottom edge — he is kept; a player who stops for a moment has crutches.
// PURE (tested). Boxes { x, y, w, h } (the centre, 0–1) with .crutch (bool); the camera { x, y, cut } accumulated.
// ============================================================

export function createSceneFilter({ aspect = 16 / 9, thinRatio = 0.17, bottom = 0.86, side = 0.04, staticMs = 4000, move = 0.02 } = {}) {
  let spots = []; let camLast = null;
  return {
    /** → { keep: [boxes in the play], dropped: [{ box, why: 'thin' | 'bystander' }] } */
    filter(boxes, t, cam) {
      if (cam && camLast) {
        if ((cam.cut || 0) !== (camLast.cut || 0)) spots = [];
        else { const dx = cam.x - camLast.x; const dy = cam.y - camLast.y; if (Math.hypot(dx, dy) >= 0.004) spots = spots.map(s => ({ ...s, ox: s.ox + dx, oy: s.oy + dy, x: s.x + dx, y: s.y + dy })); }
      }
      camLast = cam ? { ...cam } : null;
      spots = spots.filter(s => t - s.tLast <= 3000);
      const keep = []; const dropped = [];
      for (const b of boxes) {
        if ((b.w * aspect) / Math.max(1e-4, b.h) < thinRatio) { dropped.push({ box: b, why: 'thin' }); continue; }
        const foot = { x: b.x, y: b.y + b.h / 2 };
        const atEdge = foot.y >= bottom || b.x <= side || b.x >= 1 - side;
        if (b.crutch || !atEdge) { keep.push(b); continue; }
        let s = spots.find(p => Math.hypot(p.x - foot.x, p.y - foot.y) <= move);
        if (!s) { s = { x: foot.x, y: foot.y, ox: foot.x, oy: foot.y, t0: t, tLast: t }; spots.push(s); }
        // followed; STILL = never left its origin (a slow walker drifts away from it and starts again)
        s.x = foot.x; s.y = foot.y; s.tLast = t;
        if (Math.hypot(s.ox - foot.x, s.oy - foot.y) > 2 * move) { s.t0 = t; s.ox = foot.x; s.oy = foot.y; }
        if (t - s.t0 >= staticMs) dropped.push({ box: b, why: 'bystander' }); else keep.push(b);
      }
      return { keep, dropped };
    },
    reset() { spots = []; camLast = null; },
  };
}
