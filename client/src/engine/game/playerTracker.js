// ============================================================
// playerTracker — WHO each detected person is, over time (owner 2026-12-03): a stable track ID per person box,
// the team (A / B) and the role (field / goalkeeper / REFEREE) by VOTES across frames — never one colour sample.
//
// PURE (tested). Each frame the screen gives the person boxes with:
//   samples — several RGB samples of the shirt (a grid on the upper body), crutch — a crutch is joined to the box,
//   inArea  — the ground point is inside a goal area (a lines calibration)
//   nearGoal — the ground point is by a goal the pitch-landmark model sees (step 3: the keeper without a calibration)
// and the references (the colours tapped at the setup): { A, B, ref? }.
//   • tracking: greedy matching to the tracks' predicted boxes (centre distance relative to the box height + the
//     size); a track lives on through a short occlusion
//   • the colour is compared in CHROMATICITY (r, g share of the brightness) + a small brightness term — a shirt in
//     the shade keeps its hue (a plain RGB distance turns every shaded shirt "dark")
//   • each frame each sample votes for the nearest reference; the track's votes decay slowly → a stable team even
//     when some frames are in the shade, blurred or occluded
//   • the REFEREE: the referee colour wins the votes (and no crutches)
//   • the GOALKEEPER: mostly inside a goal area and (almost) never with a crutch
// → update(...) returns per box { id, team: 'A' | 'B' | null, role: 'field' | 'gk' | 'ref' }.
// ============================================================

const AUTO_REFEREE = false;

const DEFAULTS = {
  matchDist: 1.2,       // a box matches a track within this × the box height (centre to predicted centre)
  forgetMs: 1500,       // a track unseen this long is gone
  decay: 0.97,          // the votes' memory per frame (~30 frames)
  minVotes: 3,          // a team / a role needs this much vote weight first (2 tried 12-13: more "others" given a team in game 3 — kept 3)
  margin: 1.4,          // the winner must lead the runner-up by this factor
  lumaWeight: 0.35,     // how much the brightness counts next to the hue (chromaticity)
  clearRatio: 0.8,      // a frame's vote counts only when the nearest kit is this much nearer than the next
  // STEP 3 (owner 2026-12-08): the keeper and the referee WITHOUT a tap — the kits A / B are known (found automatically)
  thirdKit: 0.07,       // a shirt this far (chromaticity) from BOTH team kits = a third kit (a keeper / an official)
  roleFrames: 6,        // a role needs this many looks first (the averages are start-corrected — 12-08 audit)
  goalMemory: 0.98,     // "near a goal" remembered ~5 s (the goal is not seen in every look)
  gkNet: 0.8,           // the role classifier's average keeper probability that makes a keeper (≥ 3 looks)
  refVeto: 0.35,        // … unless its AVERAGE referee probability for him is this high (the yellow referee / the yellow keeper)
  refTight: 0.05,       // the REFEREE's kit, learned: the dominant consistent third kit away from the goals (a striped
  refMinShare: 0.35,    // team shirt's median wanders — it never forms one tight colour); ≥ this share of the pool,
  refMinPool: 30,       // from ≥ this many looks
};

/** RGB → [r share, g share, brightness 0–1] — the shade changes the brightness, much less the shares. */
export function chroma(c) {
  const s = c.r + c.g + c.b + 1e-6;
  return [c.r / s, c.g / s, s / 765];
}
export function colourDist(a, b, lumaWeight = DEFAULTS.lumaWeight) {
  const p = chroma(a); const q = chroma(b);
  return Math.hypot(p[0] - q[0], p[1] - q[1], lumaWeight * (p[2] - q[2]));
}

const leader = (votes, minVotes, margin) => {
  const e = Object.entries(votes).sort((x, y) => y[1] - x[1]);
  if (!e.length || e[0][1] < minVotes) return null;
  if (e.length > 1 && e[0][1] < margin * e[1][1]) return null;
  return e[0][0];
};

export function createPlayerTracker(opts = {}) {
  const T = { ...DEFAULTS, ...opts };
  let nextId = 1;
  const tracks = new Map();   // id → { id, box, vx, vy, t, votes:{A,B,ref}, crutch, area, third, goal, refLike, n }
  const pool = []; let autoRef = null; let poolN = 0;   // the third-kit shirts away from the goals → the referee's kit

  // ONE robust vote per frame (owner 2026-12-06 — a small far player's samples catch the grass / the boards, and a
  // GREEN kit then wins every grass sample): the shirt's MEDIAN colour votes for the nearest kit, and only when it is
  // clearly nearer to it than to the next one (else no vote this frame)
  function classify(samples, refs0) {
    // (only a TAPPED referee kit votes — the learned one made green players "team A" and referees of the wrong people
    // in the 12-08 audit; it is kept for the diagnostics only)
    const refs = refs0;
    const keys = ['A', 'B', 'ref'].filter(k => refs[k]);
    if (!samples?.length || keys.length < 2) return {};
    const med = (k) => { const a = samples.map(q => q[k]).sort((x, y) => x - y); return a[a.length >> 1]; };
    const m = { r: med('r'), g: med('g'), b: med('b') };
    const ds = keys.map(k => [k, colourDist(m, refs[k], T.lumaWeight)]).sort((x, y) => x[1] - y[1]);
    if (ds[0][1] > T.clearRatio * ds[1][1]) return {};
    return { [ds[0][0]]: 1 };
  }

  return {
    /**
     * boxes: [{ x, y, w, h, samples:[{r,g,b}], crutch: bool, inArea: bool }] (x, y = the centre, normalized),
     * refs: { A, B, ref? } ({ r, g, b } each), t: ms. → [{ id, team, role }] in the boxes' order.
     */
    update(boxes, refs, t) {
      for (const [id, tr] of tracks) if (t - tr.t > T.forgetMs) tracks.delete(id);
      // the pairs (box, track) by distance to the track's predicted centre, the nearest first
      const pairs = [];
      boxes.forEach((b, i) => {
        for (const tr of tracks.values()) {
          // predicted over the time between the two DETECTIONS (the same detection looked at again → no move; 12-08: a
          // prediction by the engine's clock moved every repeated box away from its own track → identities / votes swapped)
          const dt = Math.min(Math.max(0, b.t != null && tr.box.t != null ? b.t - tr.box.t : t - tr.t), 500);
          const px = tr.box.x + tr.vx * dt; const py = tr.box.y + tr.vy * dt;
          const d = Math.hypot(b.x - px, b.y - py) / Math.max(b.h, tr.box.h, 1e-3);
          const size = Math.abs(Math.log(Math.max(b.h, 1e-4) / Math.max(tr.box.h, 1e-4)));
          if (d < T.matchDist && size < 0.7) pairs.push({ i, tr, d });
        }
      });
      pairs.sort((p, q) => p.d - q.d);
      const boxTrack = new Array(boxes.length).fill(null); const used = new Set();
      for (const p of pairs) {
        if (boxTrack[p.i] || used.has(p.tr.id)) continue;
        boxTrack[p.i] = p.tr; used.add(p.tr.id);
      }
      const out = boxes.map((b, i) => {
        let tr = boxTrack[i];
        if (!tr) { tr = { id: nextId++, box: b, vx: 0, vy: 0, t, votes: {}, crutch: 0, area: 0, third: 0, goal: 0, n: 0 }; tracks.set(tr.id, tr); }
        else {
          // the velocity between two DIFFERENT detections, by their capture times (12-08: the engine looks 10× a second at
          // the same detection — "no motion" in between had decayed every velocity to ~0)
          const fresh = b.t != null && tr.box.t != null ? b.t > tr.box.t : true;
          if (fresh) {
            const dt = Math.max((b.t != null && tr.box.t != null ? b.t - tr.box.t : t - tr.t), 1);
            tr.vx = 0.6 * tr.vx + 0.4 * (b.x - tr.box.x) / dt; tr.vy = 0.6 * tr.vy + 0.4 * (b.y - tr.box.y) / dt;
          }
        }
        tr.box = b; tr.t = t; tr.n += 1;
        for (const k of Object.keys(tr.votes)) tr.votes[k] *= T.decay;
        if (refs?.A && refs?.B) for (const [k, w] of Object.entries(classify(b.samples, refs))) tr.votes[k] = (tr.votes[k] || 0) + w;
        tr.crutch = 0.9 * tr.crutch + 0.1 * (b.crutch ? 1 : 0);
        tr.area = 0.9 * tr.area + 0.1 * (b.inArea ? 1 : 0);
        // a THIRD KIT: the shirt's median far from both team kits (a keeper's / an official's kit)
        if (refs?.A && refs?.B && b.samples?.length) {
          const med = (k) => { const a = b.samples.map(q => q[k]).sort((x, y) => x - y); return a[a.length >> 1]; };
          const m = { r: med('r'), g: med('g'), b: med('b') };
          const far = Math.min(colourDist(m, refs.A, T.lumaWeight), colourDist(m, refs.B, T.lumaWeight)) > T.thirdKit;
          tr.third = 0.9 * tr.third + 0.1 * (far ? 1 : 0);
          // the referee's kit is LEARNED from the no-crutch third-kit shirts away from the goals
          // (only a STEADY single-colour shirt teaches it — a striped shirt / a stale box must not, 12-08 audit)
          if (far && tr.crutch < 0.15 && tr.goal < 0.15 && tr.n >= T.roleFrames && (tr.kitSteady || 0) / Math.max(0.05, 1 - 0.9 ** tr.n) > 0.6) {
            pool.push(m); if (pool.length > 200) pool.shift();
            if (++poolN % 20 === 0 && pool.length >= T.refMinPool) {
              let best = null; let bn = 0;
              for (const c of pool) { const n = pool.filter(q => colourDist(q, c, T.lumaWeight) <= T.refTight).length; if (n > bn) { bn = n; best = c; } }
              autoRef = bn >= T.refMinShare * pool.length ? best : null;
            }
          }
          // a STEADY single colour (a keeper's / a referee's kit) — a striped shirt's median wanders around its mean
          tr.kitMean = tr.kitMean ? { r: 0.85 * tr.kitMean.r + 0.15 * m.r, g: 0.85 * tr.kitMean.g + 0.15 * m.g, b: 0.85 * tr.kitMean.b + 0.15 * m.b } : { ...m };
          tr.kitSteady = 0.9 * (tr.kitSteady || 0) + 0.1 * (colourDist(m, tr.kitMean, T.lumaWeight) <= T.refTight ? 1 : 0);
          const refKit = refs.ref || autoRef;
          tr.refLike = 0.9 * (tr.refLike || 0) + 0.1 * (refKit && colourDist(m, refKit, T.lumaWeight) <= T.refTight ? 1 : 0);
        }
        tr.goal = T.goalMemory * tr.goal + (1 - T.goalMemory) * (b.nearGoal ? 1 : 0);
        const colour = leader(tr.votes, T.minVotes, T.margin);
        let role = 'field';
        // START-CORRECTED averages (an average that starts at 0 needs ~20 looks to say "yes"; a new track — a person
        // re-found after an occlusion — must not wait that long for his role)
        const corr = (v, rate) => v / Math.max(0.05, 1 - (1 - rate) ** tr.n);
        const third = corr(tr.third, 0.1); const refLike = corr(tr.refLike || 0, 0.1); const kitSteady = corr(tr.kitSteady || 0, 0.1);
        const noCrutch = tr.crutch < 0.15;
        // a keeper BY HIS GOAL first — a keeper may wear the referee's colour (game 1: the yellow keeper, the yellow referee)
        if (tr.n >= T.roleFrames && noCrutch && tr.goal > 0.15 && kitSteady > 0.6 && (third > 0.6 || colour === 'ref')) role = 'gk';
        // THE KEEPER BY HIS LOOK (owner 2026-12-10): the role classifier on his crop (gloves, one arm, the keeper's stance —
        // trained on the owner's labelled keepers; game 3, never trained on: 91 % right, 72 % found) — sure over SEVERAL
        // looks (≥ 3, the average ≥ T.gkNet) and no crutches. Evidence on the track, never one look; nothing positional.
        else if (tr.n >= T.roleFrames && noCrutch && (tr.gkNetN || 0) >= 3 && tr.gkNet >= T.gkNet && (tr.refNet || 0) < T.refVeto) role = 'gk';
        else if (colour === 'ref' && noCrutch) role = 'ref';                                // the referee's kit (tapped / learned)
        else if (tr.n >= T.roleFrames && tr.area > 0.7 && noCrutch) role = 'gk';           // in a goal area (a lines calibration)
        else if (tr.n >= T.roleFrames && noCrutch && third > 0.6) {
          // no crutches + a third kit: by a GOAL the model sees → the keeper; in the REFEREE's (learned) kit → the referee
          // (never a team's player — not for a touch, the follow-cam or the ball's priority); otherwise UNKNOWN — a
          // striped team shirt whose crutches were missed is not made a referee (game 1, 12-08)
          if (tr.goal > 0.15 && kitSteady > 0.6) role = 'gk';
          // the referee WITHOUT a tap: not decided automatically (the 12-08 audit on game 1: the referee and a keeper both in
          // yellow, coaches and dark kits — the automatic referee was right ~0–40 % of the time; a wrong referee takes a
          // real player out of the touches). A tap on the referee in the colours step still marks him.
          else if (AUTO_REFEREE && refLike > 0.6 && kitSteady > 0.6) role = 'ref';
        }
        // nor does a person with NO crutches in a third kit (12-08 audit: the referee / a coach in the open were given the
        // nearer team's letter — not a player of either team; nothing is guessed)
        // a keeper in a third kit has no team colour — none is guessed (not from proximity, not from his kit)
        const team = role === 'ref' || (role === 'gk' && third > 0.6) || (noCrutch && third > 0.6) ? null : colour === 'A' || colour === 'B' ? colour : null;
        // (a third kit that is neither the keeper nor the referee: no team — none is guessed)
        return { id: tr.id, team, role, vx: tr.vx, vy: tr.vy, gkScore: role === 'gk' ? Math.max(tr.goal * third * kitSteady, (tr.gkNetN || 0) >= 3 ? tr.gkNet : 0) : 0, x: b.x };
      });
      // THE CLASSIFIER'S VETO on every keeper (12-10, game 1: the yellow referee and players standing in a wall by the goal were
      // "keepers" by the goal rule): over ≥ 3 looks it sees a likely REFEREE, or it is SURE he is a FIELD player (keeper ≤ 0.1)
      for (const o of out) {
        if (o.role !== 'gk') continue;
        const tr = tracks.get(o.id);
        if (((tr.gkNetN || 0) >= 3 && tr.refNet >= T.refVeto) || ((tr.gkNetN || 0) >= 3 && tr.gkNet <= 0.1)) o.role = 'field';
      }
      // ONE keeper per goal (game 1, 12-08: in an attack several players by the goal, their crutches missed, became
      // "keepers"): the strongest one keeps the role, the others by the same goal (within 0.3 of the frame) are players
      const gks = out.filter(o => o.role === 'gk').sort((a, b) => b.gkScore - a.gkScore);
      const kept = [];
      for (const g of gks) { if (kept.some(k => Math.abs(k.x - g.x) < 0.3)) { g.role = 'field'; } else kept.push(g); }
      return out.map(({ gkScore, x, ...o }) => o);                                       // eslint-disable-line no-unused-vars
    },
    /** How many role-classifier looks track `id` has had (the screen asks the undecided first). */
    roleLooks(id) { return tracks.get(id)?.gkNetN || 0; },
    /** The role classifier's look at track `id`: p = its keeper probability (0–1). An average over the looks. */
    noteRole(id, p, pRef = 0) {
      const tr = tracks.get(id); if (!tr || !Number.isFinite(p)) return;
      tr.gkNetN = (tr.gkNetN || 0) + 1;
      tr.gkNet = tr.gkNetN === 1 ? p : 0.7 * tr.gkNet + 0.3 * p;
      // the referee's probability, AVERAGED like the keeper's (a VETO — game 1, 12-10: the yellow referee was called a keeper;
      // the highest single look vetoed the yellow KEEPER too — he looks like the referee now and then)
      const r = Number.isFinite(pRef) ? pRef : 0;
      tr.refNet = tr.gkNetN === 1 ? r : 0.7 * tr.refNet + 0.3 * r;
    },
    reset() { tracks.clear(); },
    /** The referee's kit learned so far (null until it is clear). */
    refereeKit: () => autoRef,
    size: () => tracks.size,
  };
}
