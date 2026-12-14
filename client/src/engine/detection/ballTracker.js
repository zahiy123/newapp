// ============================================================
// ballTracker — the SMART ball tracking for the assistant referee (owner 2026-12-03, "option 1")
//
// PURE (tested). It decides WHERE the next detection looks and turns the detections into one ball:
//   • SEARCH: the whole frame — until a ball is found
//   • TRACK : a window (a fraction of the frame) around where the ball should be NOW — its last position moved by
//             its velocity — the model sees the ball bigger and nothing far away (fewer false balls); a miss widens
//             the window; after `maxMisses` misses → back to SEARCH
//   • a candidate must pass `isValid(x, yGround)` — the referee's pitch filter (inside the calibrated pitch + a
//     margin): a "ball" in the trees, the sky or the stands is dropped before it is ever tracked
//   • in TRACK the candidate nearest the prediction wins (gated), in SEARCH the most confident one
// All coordinates are the FRAME's normalized 0–1 (x, y = the box centre). Regions: { x, y, w, h, mode }.
// ============================================================

const DEFAULTS = {
  windowFrac: 0.5,       // the tracking window = this fraction of the frame's width and height
  growPerMiss: 0.25,     // each miss widens the window by this fraction
  // OFF (12-14, the DETERMINISTIC replay, both games: 0.45 after a miss +1–2 balls but game 3 false 6 → 9): 0 = off
  missWindow: 0,          // … and after a miss it is at least this (the 640 model)
  // OFF (12-14, both games: 53 % / 80 % (11 false) and 33 % / 71 % (8) — worse than without): every Nth track look a 640 look …
  confirmEvery: 0,
  confirmMs: 0,          // … and a track with no STRONG look (opts.strong, ≥ strongScore) this long is dropped
  strongScore: 0.6,
  // OFF (12-14 replay: game 1 found 60 → 65 %, game 3 false 6 → 9, precision 81 → 74 %): the search in tiles
  searchTiles: false,    // the search: left tile, right tile, the whole frame (in turn)
  tile: 0.6, tileY: 0.3, // the tiles' size and top (the balls of both games: 0.37–0.86 of the frame's height)
  maxMisses: 5,          // then back to SEARCH (the whole frame) — 3 → 5 (12-13 ball benchmark: the whole frame finds 52 % at 84 %
                         // precision, a crop around the ball 64–68 % at 92–94 % — the ball stays in the crop's search longer)
  threshold: 0.5,        // the model's score
  gate: 0.12,            // in TRACK, a candidate farther than this (normalized) from the prediction is not "the ball"
  staleMs: 600,          // the last ball is still reported this long after it was seen
  reportMs: 400,         // … but SHOWN only this long, moved by its velocity (the 12-13 benchmark: up to 600 ms unmoved → false balls)
  maxSpeed: 2.5e-3,      // normalized frame-widths per ms (a kicked ball crosses a wide shot in ~0.4 s)
  // THE ACTIVE BALL FIRST (owner 2026-12-08, step 2): a ball near the players beats a ball standing alone; a ball still
  // for spareMs with NO player near it (a spare ball by the line, a false "ball" frozen on a sock / a logo) is set aside
  nearPlayers: 2.0,      // a candidate within this × a player's height of his feet = in the play
  activeBonus: 0.3,      // its score bonus
  spareMs: 3000,         // still this long with nobody near → set aside
  spareMove: 0.015,      // "still" = within this of its spot (after the camera's own motion is taken out)
  // THE PLAY CROP (owner 2026-12-09, step 1 toward 90 %): while searching, every other look is a crop around the
  // players (where the ball almost always is) — the model sees the ball ~2× bigger (a 3–6 px ball in a wide 640×360
  // shot is under what it finds reliably); the whole frame still alternates, so a ball away from the players is found
  // OFF (measured 12-09 on game 1: 40 frames, the 2× crops found a ball in 23, the whole frame in 22 — the misses are a
  // blurred dot inside the players, which the model does not see at any scale; the looks it cost the whole frame were a loss)
  playCrop: 0,           // the crop's fraction of the frame (0 = off)
};

export function createBallTracker(opts = {}) {
  const T = { ...DEFAULTS, ...opts };
  let mode = 'search';
  let last = null;            // { x, y, w, h, score, t }
  let vel = { x: 0, y: 0 };   // per ms
  let misses = 0;
  let ctx = { players: [], cam: null }; let camLast = null;
  let spots = [];             // { x, y, t0 (since nobody near), tLast } — where candidates stand still
  let searches = 0;           // the search looks so far (whole frame / the play crop alternate)
  let lastWhy = null;
  let trackLooks = 0; let lastStrong = -1e9;   // the track's looks; the last STRONG confirmation (12-14)         // the last update's candidates and why each was kept / dropped (diagnostics)

  const predict = (t) => {
    if (!last) return null;
    const dt = Math.min(Math.max(0, t - last.t), 1000);
    return { x: last.x + vel.x * dt, y: last.y + vel.y * dt };
  };
  const clampRegion = (cx, cy, w, h) => {
    w = Math.min(1, w); h = Math.min(1, h);
    return { x: Math.min(Math.max(0, cx - w / 2), 1 - w), y: Math.min(Math.max(0, cy - h / 2), 1 - h), w, h };
  };

  return {
    /** Where the next detection should look (at time t, ms). */
    nextRegion(t) {
      if (mode === 'track' && last) {
        const p = predict(t);
        // after a miss the WINDOW (only — the gate keeps its slow growth) is at least missWindow (12-14: from the fast 0.3 window
        // → 0.45 = the 640 model, which on the frames where the tracker lost the ball finds 38 / 44 vs the fast model's 32)
        // … and every confirmEvery-th track look too (the 640 model re-confirms the track — 12-14: a track kept only by the fast
        // model's low threshold had followed a sock / a boot in game 3)
        trackLooks += 1;
        const confirm = T.confirmEvery > 0 && trackLooks % T.confirmEvery === 0;
        const f = Math.min(1, Math.max(misses > 0 || confirm ? T.missWindow : 0, T.windowFrac * (1 + T.growPerMiss * misses)));
        if (f < 1) return { ...clampRegion(p.x, p.y, f, f), mode: 'track' };
      }
      searches += 1;
      const ps = ctx.players || [];
      if (T.playCrop > 0 && T.playCrop < 1 && ps.length >= 2 && searches % 2 === 0) {
        // the middle of the play: the median of the players' feet (a far bystander / a keeper does not pull it)
        const med = (a) => { const b = [...a].sort((p, q) => p - q); return b[b.length >> 1]; };
        return { ...clampRegion(med(ps.map(p => p.x)), med(ps.map(p => p.y)), T.playCrop, T.playCrop), mode: 'search' };
      }
      // THE SEARCH IN TILES (owner 2026-12-14, the 145-ball benchmark offline): two 0.6 tiles find 61 % at 92 % precision (8 false)
      // vs the whole frame 52 % at 84 % (14 false) — ONE tile per look (the same cost as the whole frame: phones too), the
      // whole frame every third look (a ball outside the tiles is still found)
      if (T.searchTiles) {
        const k = (searches - 1) % 3;
        if (k === 0) return { x: 0, y: T.tileY, w: T.tile, h: T.tile, mode: 'search', tile: true };
        if (k === 1) return { x: 1 - T.tile, y: T.tileY, w: T.tile, h: T.tile, mode: 'search', tile: true };
      }
      return { x: 0, y: 0, w: 1, h: 1, mode: 'search' };
    },

    /**
     * The scene for the next update: players [{ x, y (the feet), h (the box height) }] (frame 0–1) and the camera's
     * accumulated motion { x, y, cut } (the spots move with it; a cut clears them).
     */
    setContext(c) { if (c) ctx = c; },

    /**
     * The detections of one run on `region` (each { x, y, w, h, score } in the REGION's 0–1 coordinates) →
     * the ball (frame coordinates) or null. isValid(x, yGround) = the pitch filter (optional).
     */
    update(region, dets, t, isValid, opts = {}) {
      const th = opts.threshold ?? T.threshold;   // (the fast 384 track model's own threshold — 12-13)
      // the camera moved → the still spots move with the picture; a cut (unknown motion) → forget them
      const cam = ctx.cam;
      if (cam && camLast) {
        if ((cam.cut || 0) !== (camLast.cut || 0)) spots = [];
        else {
          // only a REAL pan moves the spots' origins (the motion estimate's small noise must not drift them off)
          const dx = cam.x - camLast.x; const dy = cam.y - camLast.y;
          if (Math.hypot(dx, dy) >= 0.004) spots = spots.map(s => ({ ...s, ox: s.ox + dx, oy: s.oy + dy, x: s.x + dx, y: s.y + dy }));
        }
      }
      camLast = cam ? { ...cam } : null;
      spots = spots.filter(s => t - s.tLast <= 4000);
      const players = ctx.players || [];
      // THE WHY of every candidate (owner 2026-12-13: "how many real balls does each filter drop") — kept for the diagnostics
      const why = [];
      const all = (dets || []).map(d => ({ x: region.x + d.x * region.w, y: region.y + d.y * region.h, w: d.w * region.w, h: d.h * region.h, score: d.score }));
      for (const c of all) {
        if (c.score < th) why.push({ x: c.x, y: c.y, s: c.score, r: 'low' });
        else if (isValid && !isValid(c.x, c.y + c.h / 2)) why.push({ x: c.x, y: c.y, s: c.score, r: 'pitch' });
      }
      const cands = all
        .filter(d => d.score >= th)
        .filter(c => !isValid || isValid(c.x, c.y + c.h / 2))
        .map(c => {
          const gy = c.y + c.h / 2;
          // NEAR A PLAYER'S FEET (owner's game 1, 12-08: spectators close to the camera look huge — "2 × their height"
          // covered half the frame and a ball lying alone in a time-out counted as in play): across ≤ 1.5 × his height,
          // up / down ≤ 0.6 × it (the ball is at foot level), his height capped at 0.15 of the frame
          const active = players.some(p => { const hc = Math.min(Math.max(0.02, p.h), 0.15); return Math.abs(p.x - c.x) * 1.7778 <= 0.75 * T.nearPlayers * hc && Math.abs(p.y - gy) <= 0.6 * hc; });
          let spot = spots.find(s => Math.hypot(s.x - c.x, s.y - c.y) <= T.spareMove);
          if (!spot) { spot = { x: c.x, y: c.y, ox: c.x, oy: c.y, t0: t, tLast: t }; spots.push(spot); }
          // followed to where the candidate is now; STILL = it never left its origin (a slowly rolling ball drifts away
          // from it and starts again — never set aside)
          spot.x = c.x; spot.y = c.y; spot.tLast = t;
          if (active || Math.hypot(spot.ox - c.x, spot.oy - c.y) > 2 * T.spareMove) { spot.t0 = t; spot.ox = c.x; spot.oy = c.y; }
          const spare = !active && t - spot.t0 >= T.spareMs;
          return { ...c, active, spare, still: t - spot.t0, prio: c.score + (active ? T.activeBonus : 0) };
        });
      const live = cands.filter(c => !c.spare);
      for (const c of cands) if (c.spare) why.push({ x: c.x, y: c.y, s: c.score, r: 'spare' });
      let pick = null;
      const p = mode === 'track' ? predict(t) : null;
      if (p) {
        const gate = T.gate * (1 + T.growPerMiss * misses);
        let best = Infinity;
        for (const c of live) {
          const d = Math.hypot(c.x - p.x, c.y - p.y);
          if (d <= gate && d < best) { best = d; pick = c; }
        }
        // the ABSOLUTE priority of the active ball: nothing in the gate — or the tracked one STANDING alone ≥ 1.5 s (a
        // ball in flight on a long pass is away from the players for a moment and is kept) — while a ball near the
        // players is elsewhere → that one
        const alone = pick && !pick.active && pick.still >= 1500;
        if ((!pick || alone) && live.some(c => c.active)) pick = live.filter(c => c.active).sort((a, b) => b.prio - a.prio)[0];
      } else {
        for (const c of live) if (!pick || c.prio > pick.prio) pick = c;
      }
      for (const c of live) why.push({ x: c.x, y: c.y, s: c.score, r: c === pick ? 'pick' : p ? 'gate' : 'other' });
      lastWhy = { t, mode, region, why };
      if (pick) {
        if (last && t > last.t) {
          const dt = t - last.t;
          let vx = (pick.x - last.x) / dt; let vy = (pick.y - last.y) / dt;
          const sp = Math.hypot(vx, vy);
          if (sp > T.maxSpeed) { vx *= T.maxSpeed / sp; vy *= T.maxSpeed / sp; }
          vel = { x: 0.5 * vel.x + 0.5 * vx, y: 0.5 * vel.y + 0.5 * vy };
        } else {
          vel = { x: 0, y: 0 };
        }
        // a STRONG look (the 640 model, ≥ strongScore) confirms the track; none for confirmMs → the track is dropped (a search)
        if (opts.strong && pick.score >= T.strongScore) lastStrong = t;
        if (mode !== 'track') lastStrong = t;                     // (a new track: found by the search's own threshold)
        if (T.confirmMs > 0 && t - lastStrong > T.confirmMs) { why.forEach(w => { if (w.r === 'pick') w.r = 'unconfirmed'; }); mode = 'search'; misses = 0; vel = { x: 0, y: 0 }; last = null; return null; }
        last = { ...pick, t };
        mode = 'track'; misses = 0;
        return { ...pick };
      }
      if (mode === 'track') {
        misses += 1;
        if (misses > T.maxMisses) { mode = 'search'; misses = 0; vel = { x: 0, y: 0 }; }
      }
      return null;
    },

    /** The ball to report now: the last one seen within staleMs → { x, y, w, h, score, age } | null. */
    current(t) {
      if (!last || t - last.t > T.staleMs) return null;
      // NOW, not where it was (owner 2026-12-13): a detection is 200–600 ms old when used (the ball model's run + its turn in
      // the GPU queue) — the ball is moved by its MEASURED velocity; older than reportMs → not reported (nothing is known).
      // The raw position stays in rawX / rawY (the engine's evidence keeps the detection itself).
      const age = t - last.t;
      if (age > T.reportMs) return null;
      return { x: last.x + vel.x * age, y: last.y + vel.y * age, rawX: last.x, rawY: last.y, w: last.w, h: last.h, score: last.score, age, vx: vel.x, vy: vel.y };
    },

    mode: () => mode,
    /** The last update's candidates: { t, mode, region, why: [{ x, y, s (score), r: low|pitch|spare|gate|other|pick }] }. */
    lastWhy: () => lastWhy,
    /** The spots where candidates stand still (for the screen's diagnostics). */
    spareSpots: (t) => spots.filter(s => t - s.t0 >= T.spareMs).map(s => ({ x: s.x, y: s.y })),
    reset() { mode = 'search'; last = null; vel = { x: 0, y: 0 }; misses = 0; spots = []; camLast = null; searches = 0; trackLooks = 0; lastStrong = -1e9; },
  };
}
