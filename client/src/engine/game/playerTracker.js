// ============================================================
// playerTracker — WHO each detected person is, over time (owner 2026-12-03): a stable track ID per person box,
// the team (A / B) and the role (field / goalkeeper / REFEREE) by VOTES across frames — never one colour sample.
//
// PURE (tested). Each frame the screen gives the person boxes with:
//   samples — several RGB samples of the shirt (a grid on the upper body), crutch — a crutch is joined to the box,
//   inArea  — the ground point is inside a goal area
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

const DEFAULTS = {
  matchDist: 1.2,       // a box matches a track within this × the box height (centre to predicted centre)
  forgetMs: 1500,       // a track unseen this long is gone
  decay: 0.97,          // the votes' memory per frame (~30 frames)
  minVotes: 3,          // a team / a role needs this much vote weight first
  margin: 1.4,          // the winner must lead the runner-up by this factor
  lumaWeight: 0.35,     // how much the brightness counts next to the hue (chromaticity)
  clearRatio: 0.8,      // a frame's vote counts only when the nearest kit is this much nearer than the next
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
  const tracks = new Map();   // id → { id, box, vx, vy, t, votes:{A,B,ref}, crutch, area, n }

  // ONE robust vote per frame (owner 2026-12-06 — a small far player's samples catch the grass / the boards, and a
  // GREEN kit then wins every grass sample): the shirt's MEDIAN colour votes for the nearest kit, and only when it is
  // clearly nearer to it than to the next one (else no vote this frame)
  function classify(samples, refs) {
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
          const dt = Math.min(t - tr.t, 500);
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
      return boxes.map((b, i) => {
        let tr = boxTrack[i];
        if (!tr) { tr = { id: nextId++, box: b, vx: 0, vy: 0, t, votes: {}, crutch: 0, area: 0, n: 0 }; tracks.set(tr.id, tr); }
        else {
          const dt = Math.max(t - tr.t, 1);
          tr.vx = 0.6 * tr.vx + 0.4 * (b.x - tr.box.x) / dt; tr.vy = 0.6 * tr.vy + 0.4 * (b.y - tr.box.y) / dt;
        }
        tr.box = b; tr.t = t; tr.n += 1;
        for (const k of Object.keys(tr.votes)) tr.votes[k] *= T.decay;
        if (refs?.A && refs?.B) for (const [k, w] of Object.entries(classify(b.samples, refs))) tr.votes[k] = (tr.votes[k] || 0) + w;
        tr.crutch = 0.9 * tr.crutch + 0.1 * (b.crutch ? 1 : 0);
        tr.area = 0.9 * tr.area + 0.1 * (b.inArea ? 1 : 0);
        const colour = leader(tr.votes, T.minVotes, T.margin);
        let role = 'field';
        if (colour === 'ref' && tr.crutch < 0.15) role = 'ref';
        else if (tr.n >= 10 && tr.area > 0.7 && tr.crutch < 0.15) role = 'gk';
        const team = colour === 'A' || colour === 'B' ? colour : null;
        return { id: tr.id, team, role };
      });
    },
    reset() { tracks.clear(); },
    size: () => tracks.size,
  };
}
