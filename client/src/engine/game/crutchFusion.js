// ============================================================
// crutchFusion — the crutch DETECTOR (RF-DETR, the owner's own data, 2026-12-01) + the pose's crutch estimate
//
// PURE. The detector is precise (≈ 95 % of its boxes are real crutches) but slow in a browser (≈ 2 fps) and finds
// only part of the crutches in a frame; the pose gives a crutch tip on EVERY frame (the forearm extended to the
// ground) but also for people who have no crutches (the goalkeeper, the referee) — the cause of false crutch
// contacts. So:
//   • a detected box is assigned to the player whose wrist is at its upper end → that player is CRUTCH-CONFIRMED
//     for `memoryMs`, and the box gives the real tip (the box's lower end, on the side away from the wrist)
//   • a confirmed player (a box in the last memoryMs) between detections → the pose's tip estimate, as before
//   • a player never confirmed → NO crutch tips (no false crutch handball / strike by a goalkeeper or a referee;
//     the engine's goalkeeper vote also sees "no crutches")
//   • the detector off / not loaded → everyone keeps the pose's estimate (the old behaviour, nothing lost)
// The memory follows each confirmed player by the nearest foot point (the poses have no ids).
// All coordinates = the video's normalized 0–1 frame.
// ============================================================

const DEFAULTS = {
  memoryMs: 3000,        // a crutch seen within this → the player is still on crutches
  freshMs: 600,          // a box younger than this gives the tip itself
  followDist: 0.08,      // a confirmed player is followed to the nearest foot within this (normalized)
  wristReach: 0.6,       // the wrist must be within this × the box height of the box's upper end
};

/** The crutch tip from a box: the lower end, on the side away from the wrist (a slanted crutch is the box's diagonal). */
export function tipFromBox(box, wrist) {
  const bottom = box.y + box.h / 2;
  if (!wrist || box.w < box.h * 0.35) return { x: box.x, y: bottom };          // an upright crutch → the bottom centre
  const left = box.x - box.w / 2; const right = box.x + box.w / 2;
  return { x: wrist.x < box.x ? right : left, y: bottom };
}

/** The player a box belongs to: the nearest wrist to the box's upper end, within reach. → index | -1 */
export function ownerOf(box, players, wristReach = DEFAULTS.wristReach) {
  const top = { x: box.x, y: box.y - box.h / 2 };
  const reach = Math.max(0.02, box.h * wristReach);
  let best = -1; let bestD = Infinity;
  players.forEach((p, i) => {
    for (const w of p.wrists || []) {
      // the wrist holds the crutch near its top: inside the box horizontally (with slack) and near the top
      const dx = Math.max(0, Math.abs(w.x - box.x) - box.w / 2);
      const dy = Math.abs(w.y - top.y);
      const d = Math.hypot(dx, dy);
      if (d < reach && d < bestD) { bestD = d; best = i; }
    }
  });
  return best;
}

export function createCrutchFusion(opts = {}) {
  const T = { ...DEFAULTS, ...opts };
  let memory = [];                       // [{ foot:{x,y}, t }] — the confirmed players, followed frame to frame

  return {
    /**
     * One frame. players = [{ foot, wrists:[{x,y}], poseTips:[{x,y}] }], boxes = [{ x, y, w, h, t }] (the detector's
     * latest, the box centre + size), detectorOn = the model is loaded and running, now = ms.
     * → per player { tips:[{x,y}], crutch: 'seen' | 'remembered' | 'none' | 'unknown' }
     */
    update(players, boxes, detectorOn, now) {
      if (!detectorOn) return players.map(p => ({ tips: p.poseTips || [], crutch: 'unknown' }));
      memory = memory.filter(m => now - m.t <= T.memoryMs);
      const fresh = (boxes || []).filter(b => now - b.t <= T.freshMs);
      const out = players.map(() => ({ tips: [], crutch: 'none', boxTips: [] }));
      // 1 — the boxes → their players (the box's own tip; the player confirmed now)
      for (const b of fresh) {
        const i = ownerOf(b, players, T.wristReach);
        if (i < 0) continue;
        const w = (players[i].wrists || []).reduce((a, c) => (!a || Math.abs(c.y - (b.y - b.h / 2)) < Math.abs(a.y - (b.y - b.h / 2)) ? c : a), null);
        out[i].boxTips.push(tipFromBox(b, w));
        out[i].crutch = 'seen';
      }
      // 2 — the memory follows the players (the nearest foot); a seen player refreshes / joins it
      const next = [];
      const used = new Set();
      for (const m of memory) {
        let best = -1; let bestD = T.followDist;
        players.forEach((p, i) => {
          if (used.has(i) || !p.foot) return;
          const d = Math.hypot(p.foot.x - m.foot.x, p.foot.y - m.foot.y);
          if (d < bestD) { bestD = d; best = i; }
        });
        if (best >= 0) {
          used.add(best);
          if (out[best].crutch === 'none') out[best].crutch = 'remembered';
          next.push({ foot: players[best].foot, t: out[best].crutch === 'seen' ? now : m.t });
        } else {
          next.push(m);                                  // not in this frame (occluded) — kept until it expires
        }
      }
      players.forEach((p, i) => { if (out[i].crutch === 'seen' && !used.has(i) && p.foot) next.push({ foot: p.foot, t: now }); });
      memory = next;
      // 3 — the tips: a box's own tip where there is one, else the pose's estimate for a confirmed player
      return out.map((o, i) => {
        if (o.crutch === 'none') return { tips: [], crutch: 'none' };
        const pose = players[i].poseTips || [];
        // a box tip replaces the pose tip nearest to it; the other pose tip (the other crutch) stays
        const tips = [...o.boxTips];
        const rest = [...pose];
        for (const bt of o.boxTips) {
          let k = -1; let kd = 0.15;
          rest.forEach((pt, j) => { const d = Math.hypot(bt.x - pt.x, bt.y - pt.y); if (d < kd) { kd = d; k = j; } });
          if (k >= 0) rest.splice(k, 1);
        }
        tips.push(...rest);
        return { tips: tips.slice(0, 2), crutch: o.crutch };
      });
    },
    reset() { memory = []; },
  };
}
