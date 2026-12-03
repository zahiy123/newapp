// ============================================================
// playerBoxes — the referee's PLAYERS from detection boxes (stage 3 of the owner's A–Z plan, 2026-12-03)
//
// The player detector (RF-DETR, COCO 'person', Apache 2.0) finds 9–16 people in a wide shot of the owner's games
// where MediaPipe pose found almost none; the crutch detector (his own model) finds the crutches. PURE (tested):
//   • a player = a person box whose ground point (the bottom centre) is valid (the pitch filter: on the calibrated
//     pitch + a margin — no bench, no crowd)
//   • down (a fallen player, a slide) = the box is wider than tall
//   • the crutches = the crutch boxes overlapping the person box (widened a little: a crutch is held to the side);
//     each crutch tip = the crutch box's lower end, on the side away from the body
//   • the shirt sample point = the upper third of the box (the team colour)
// All coordinates = the video's normalized 0–1. Boxes = { x, y, w, h } with x, y the CENTRE.
// ============================================================

const DEFAULTS = { minScore: 0.35, crutchSlack: 0.35, lyingRatio: 1.1 };

const overlap = (a, b) => {
  const iw = Math.max(0, Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2));
  const ih = Math.max(0, Math.min(a.y + a.h / 2, b.y + b.h / 2) - Math.max(a.y - a.h / 2, b.y - b.h / 2));
  return iw * ih;
};

/** The crutch tip from a crutch box held by a player at bodyX: the lower end, on the side away from the body. */
export function crutchTip(c, bodyX) {
  const bottom = c.y + c.h / 2;
  if (c.w < c.h * 0.35) return { x: c.x, y: bottom };                    // upright → the bottom centre
  return { x: c.x < bodyX ? c.x - c.w / 2 : c.x + c.w / 2, y: bottom };   // slanted → the outer lower corner
}

/**
 * persons / crutches: the detectors' boxes ({ x, y, w, h, score }); isValid(x, yGround) = the pitch filter (optional).
 * → [{ foot, crutchTips, lying, torso, box }]
 */
export function boxesToPlayers(persons, crutches, isValid, opts = {}) {
  const T = { ...DEFAULTS, ...opts };
  const players = (persons || [])
    .filter(p => (p.score ?? 1) >= T.minScore)
    .map(p => ({ box: p, foot: { x: p.x, y: p.y + p.h / 2 } }))
    .filter(p => !isValid || isValid(p.foot.x, p.foot.y));
  // each crutch → the player it overlaps most (the person box widened by crutchSlack of its width on each side)
  const tips = players.map(() => []);
  for (const c of crutches || []) {
    let best = -1; let bestO = 0;
    players.forEach((p, i) => {
      const wide = { ...p.box, w: p.box.w * (1 + 2 * T.crutchSlack) };
      const o = overlap(wide, c) / Math.max(c.w * c.h, 1e-9);
      if (o > bestO) { bestO = o; best = i; }
    });
    if (best >= 0 && bestO >= 0.3) tips[best].push(crutchTip(c, players[best].box.x));
  }
  return players.map((p, i) => ({
    foot: p.foot,
    crutchTips: tips[i].slice(0, 2),
    lying: p.box.w > p.box.h * T.lyingRatio,
    torso: { x: p.box.x, y: p.box.y - p.box.h / 6 },
    box: p.box,
  }));
}
