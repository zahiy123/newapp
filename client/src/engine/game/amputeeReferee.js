// ============================================================
// amputeeReferee — the assistant referee of an amputee-football game (Stage 5, owner 2026-11-04)
//
// PURE + model-agnostic: it reads, per frame, positions ON THE PITCH (metres — pitch.js maps the camera to the
// pitch): the ball, and each player's foot point, crutch tips, whether they are down, their team / role votes.
// It SUGGESTS (never decides — the referee confirms) the owner's 8 points:
//   1 fouls: a slide tackle, a crutch strike on an opponent, a fallen player playing the ball
//   2 penalties: a defender's direct-free-kick offence inside their own goal area → a PENALTY alert
//   3 goals: the ball crossing a goal line BETWEEN THE POSTS (the height under the 2.2 m bar cannot be seen from one
//     camera — the suggestion says so)
//   4 kick-ins: the ball over a touch line → a kick-in for the opponent of the last toucher
//   5 goal kicks / corners: over a goal line outside the posts → a goal kick (the attackers touched last) / a corner
//   6 teams + roles: each track's team by shirt-colour votes; the goalkeeper = mostly inside a goal area + no crutches
//   7 crutch hand-pass: the ball deflected by a CRUTCH tip — INTENTIONAL (the crutch moved to the ball, then the ball
//     was controlled / trapped / directed by that player) vs incidental (a static crutch, the ball rolls on) — only
//     the intentional one is suggested as an offence
//   8 the other laws: the keeper actively playing outside the goal area (1st yellow / 2nd red), no offside;
//     (owner 2026-12-03, the WAFF laws re-read) KEEPER ENDANGERMENT — an opponent playing the ball while the keeper
//     holds it on the ground (9.4 → an IFK for the defence); the keeper SLIDING FEET FIRST at an opponent (9.3.2 —
//     his dive is allowed); a GOAL KICK over the centre line on the fly (7.3); an IFK for the attackers inside the
//     goal area placed ON the goal-area line (7.5); the referee is never a player; the keeper never commits a
//     crutch hand-pass (he has no crutches)
// Every suggestion carries the decision of the WAFF laws (amputeeRules.decide) and a confidence.
// ============================================================

import { AMPUTEE_PITCH, inGoalArea, betweenPosts, exitOf, dist, defendedSide } from './pitch.js';
import { decide, goalLineDecision, touchLineDecision } from './amputeeRules.js';

export const T = {
  trackMatch: 2.5,          // m — a detection joins the nearest track within this
  trackForget: 1500,        // ms — a track unseen this long is dropped
  touchAngle: 35,           // degrees — a ball direction change this big = a touch
  touchSpeedJump: 4,        // m/s — or a speed change this big
  footReach: 1.5,           // m — the toucher's foot within this of the ball
  crutchReach: 0.35,        // m — a crutch tip within this = a crutch contact (owner 12-06: was 0.6 — a crutch merely
                            //     passing by the ball was flagged; now a TIGHT contact only)
  stumpReach: 0.35,        // m — a residual-limb point (the stump) within this = a stump contact (9.2.3; only when a
                            //     detector gives the stump's point — players[].stumpTips; none does yet)
  crutchFootMargin: 0.4,    // m — … and the tip clearly closer to the ball than any foot that could have played it
  touchMaxGap: 500,         // ms — the 3 ball samples of a crutch contact must be continuous (no detection gap)
  tipFresh: 300,            // ms — the crutch tip seen at the moment of the contact (not a stale box)
  intentWindow: 800,        // ms — after a crutch contact: was the ball then controlled?
  slideSpeed: 2,            // m/s — a player going down at speed near the ball / an opponent
  strikeTipSpeed: 3.5,      // m/s — a crutch tip swung this fast into an opponent
  gkOutside: 0.5,           // m — the keeper's foot this far outside the goal area
  gkActive: 3,              // m — … with the ball this close (actively playing)
  gkHold: 500,              // ms
  gkHoldBall: 400,          // ms — the ball still at the keeper's feet this long = he holds it (9.4)
  gkHoldReach: 1.0,         // m
  goalKickWindow: 4000,     // ms — a goal kick crossing the halfway line untouched within this = "on the fly" (7.3)
  outHoldFrames: 3,         // an OUT = the ball seen beyond the line in 3 samples …
  outHoldMs: 250,           // … over at least this long (owner 12-06: one jumpy detection made a kick-in)
  outMargin: 0.75,          // m — clearly beyond the line (the calibration's error near the lines)
  outApproach: 5,           // m — the ball's last position inside was this close to the line it crossed (no teleport)
  outLastInMs: 1000,        // ms — … and seen inside this recently
  outGkGuard: 3,            // m — a touch-line exit within this of the keeper is not an out (the ball is at his hands)
  gkHeldMs: 500,            // ms — the ball at the keeper (≤ gkHoldReach × 1.5) this long before a goal-line exit = held
};

const other = (t) => (t === 'A' ? 'B' : 'A');
const vote = (votes) => { let best = null; let n = 0; for (const [k, v] of Object.entries(votes)) if (v > n) { best = k; n = v; } return best; };

// autoCrutch (owner 2026-12-08): the AUTOMATIC crutch suggestions (a crutch hand-pass, a crutch strike) — off in the
// app (15 false calls in 13 min of game 1, each also an automatic VAR); the crutch touch still counts as the last
// touch, and the referee marks a crutch hand-pass / asks the VAR himself
// lines (owner 2026-12-08, step 3): the pitch's real lines are known (a lines calibration). Without them (the local
// metres) NOTHING positional is said about the keeper — no "outside his area" (16 false calls in 5 min of game 1 once the
// keeper was recognised), and his team is not taken from the pitch's side (no team is guessed)
// keeperArea (owner 2026-12-15, the automatic pitch lock back for a tripod): "the keeper outside his area" only under a
// MANUAL lines calibration — an automatic lock's error near the goal area made 2 false calls on game 1 (12-08)
export function createAmputeeReferee({ pitch = AMPUTEE_PITCH, sides = { A: 'left', B: 'right' }, autoCrutch = true, lines = true, keeperArea = true } = {}) {
  let nextId = 1;
  let seq = 1;
  const tracks = new Map();         // id → { id, foot, hist:[{t,x,y}], tips:[{t,pts}], lying, teamVotes, roleVotes, inAreaN, n, crutchN, last }
  const ball = { hist: [], inside: false, outN: 0, out: false, insideSince: 0, lastIn: null, outSince: 0 };
  let lastTouch = null;             // { t, trackId, team, by, at:{x,y}, lying }
  const pending = [];               // crutch contacts awaiting the intent window
  const cooldown = new Map();       // key → until (ms)
  const strikeSeen = new Map();     // a swing's first look (the 2nd confirms it)
  const gkIncidents = { A: 0, B: 0 };
  const gkOut = new Map();          // trackId → since
  let goalKick = null;              // { team, t } — a confirmed goal kick being taken (7.3)
  let keeperHold = null;            // { trackId, since } — the keeper holding the ball on the ground (9.4)
  const state = { sides: { ...sides } };

  // THE GOALKEEPER'S TEAM = the end he guards (owner 12-06: his kit is a different colour — the shirt colours of the
  // two teams cannot tell his team, and a wrong team turned his save into a corner); a field player's = the colour votes
  const teamOf = (tr) => {
    if (lines && tr.foot && roleOf(tr) === 'gk') { const side = tr.foot.x < pitch.length / 2 ? 'left' : 'right'; return state.sides.A === side ? 'A' : 'B'; }
    return vote(tr.teamVotes);
  };
  const roleOf = (tr) => {
    // the goalkeeper: mostly inside a goal area and (almost) never on crutches
    if (tr.n >= 10 && tr.inAreaN / tr.n > 0.7 && tr.crutchN / tr.n < 0.2) return 'gk';
    return vote(tr.roleVotes) || 'field';
  };
  const cool = (key, t, ms) => { if ((cooldown.get(key) || 0) > t) return false; cooldown.set(key, t + ms); return true; };
  const speedOf = (hist, ms = 400) => {
    if (hist.length < 2) return 0;
    const a = hist[hist.length - 1];
    const b = [...hist].reverse().find(h => a.t - h.t >= ms) || hist[0];
    return a.t > b.t ? Math.hypot(a.x - b.x, a.y - b.y) / ((a.t - b.t) / 1000) : 0;
  };
  const suggest = (s) => ({ id: `s${seq++}`, ...s });
  const offence = (t, offenceId, tr, at, confidence, note) => {
    const team = teamOf(tr);
    if (!team) return null;
    const own = defendedSide(state.sides, team);
    const d = decide(offenceId, team, { inOwnGoalArea: inGoalArea(at, own, pitch, 0.3), inOpponentGoalArea: inGoalArea(at, defendedSide(state.sides, other(team)), pitch, 0.3), gkPriorOutside: offenceId === 'gk_outside' ? gkIncidents[team] : 0, byKeeper: roleOf(tr) === 'gk' });
    // where the restart is taken: 7.5 — ON the goal-area line in front of the offence; 7.3 — on the halfway line
    let location = { ...at };
    if (d.onAreaLine) {
      const x = own === 'left' ? pitch.goalAreaDepth : pitch.length - pitch.goalAreaDepth;
      const half = (pitch.goalAreaWidth || 10) / 2;
      location = { x, y: Math.min(pitch.width / 2 + half, Math.max(pitch.width / 2 - half, at.y)) };
    }
    if (d.spot === 'halfway') location = { x: pitch.length / 2, y: at.y };
    return suggest({ t, kind: d.restart === 'PK' ? 'penalty' : 'offence', ...d, trackId: tr.id, location, confidence: Math.round(confidence * 100) / 100, note: [note, d.lawNote].filter(Boolean).join(' · ') || null });
  };

  function associate(t, players) {
    const used = new Set();
    for (const p of players) {
      if (!p?.foot) continue;
      let best = null; let bd = T.trackMatch;
      for (const tr of tracks.values()) {
        if (used.has(tr.id)) continue;
        const d = dist(tr.foot, p.foot);
        if (d < bd) { bd = d; best = tr; }
      }
      const tr = best || { id: nextId++, hist: [], tips: [], stumps: [], teamVotes: {}, roleVotes: {}, inAreaN: 0, n: 0, crutchN: 0 };
      used.add(tr.id);
      tr.foot = { ...p.foot }; tr.last = t; tr.lying = !!p.lying; tr.n += 1;
      tr.hist.push({ t, x: p.foot.x, y: p.foot.y }); if (tr.hist.length > 30) tr.hist.shift();
      const tips = (p.crutchTips || []).filter(Boolean);
      tr.tips.push({ t, pts: tips }); if (tr.tips.length > 15) tr.tips.shift();
      if (tips.length) tr.crutchN += 1;
      // the RESIDUAL LIMB (owner 2026-12-15): the stump's lowest point, when a detector provides it (none does yet — the
      // rule waits for it); the same intent test as a crutch
      const stumps = (p.stumpTips || []).filter(Boolean);
      if (!tr.stumps) tr.stumps = [];
      tr.stumps.push({ t, pts: stumps }); if (tr.stumps.length > 15) tr.stumps.shift();
      if (inGoalArea(p.foot, 'left', pitch, 0.5) || inGoalArea(p.foot, 'right', pitch, 0.5)) tr.inAreaN += 1;
      if (p.team) tr.teamVotes[p.team] = (tr.teamVotes[p.team] || 0) + 1;
      if (p.role) tr.roleVotes[p.role] = (tr.roleVotes[p.role] || 0) + 1;
      tracks.set(tr.id, tr);
    }
    for (const [id, tr] of tracks) if (t - tr.last > T.trackForget) tracks.delete(id);
  }

  // the nearest crutch tip (or the stump's point: key 'stumps') of a track to a point, and how fast it moved toward it
  function tipNear(tr, pt, key = 'tips') {
    const list = tr[key] || [];
    const cur = list[list.length - 1];
    if (!cur?.pts.length) return null;
    let best = null; let bd = Infinity;
    for (const tip of cur.pts) { const d = dist(tip, pt); if (d < bd) { bd = d; best = tip; } }
    const prev = [...list].reverse().find(x => cur.t - x.t >= 150 && x.pts.length);
    let speed = 0; let toward = 0; let rel = 0;
    if (prev) {
      const pp = prev.pts.reduce((a, b) => (dist(a, best) < dist(b, best) ? a : b));
      const dt = (cur.t - prev.t) / 1000;
      speed = dist(pp, best) / dt;
      toward = (dist(pp, pt) - dist(best, pt)) / dt;               // > 0: the tip moved toward the point
      // RELATIVE to its own player (owner's games 12-07: in an amputee's gait the crutch moves fast with the body every
      // step — that is walking, not a swing): the tip's motion minus the player's foot motion over the same time
      const at = (tt) => tr.hist.reduce((a, b) => (Math.abs(b.t - tt) < Math.abs(a.t - tt) ? b : a), tr.hist[0]);
      const f0 = at(prev.t); const f1 = at(cur.t);
      if (f0 && f1) rel = Math.hypot((best.x - pp.x) - (f1.x - f0.x), (best.y - pp.y) - (f1.y - f0.y)) / dt;
    }
    return { tip: best, d: bd, speed, toward, rel };
  }

  function detectTouch() {
    const h = ball.hist;
    if (h.length < 3) return null;
    const [a, b, c] = h.slice(-3);
    const v1 = { x: (b.x - a.x) / ((b.t - a.t) / 1000), y: (b.y - a.y) / ((b.t - a.t) / 1000) };
    const v2 = { x: (c.x - b.x) / ((c.t - b.t) / 1000), y: (c.y - b.y) / ((c.t - b.t) / 1000) };
    const s1 = Math.hypot(v1.x, v1.y); const s2 = Math.hypot(v2.x, v2.y);
    const ang = s1 > 0.3 && s2 > 0.3 ? Math.acos(Math.max(-1, Math.min(1, (v1.x * v2.x + v1.y * v2.y) / (s1 * s2)))) * 180 / Math.PI : 0;
    const jump = Math.abs(s2 - s1);
    if (!(ang > T.touchAngle && Math.max(s1, s2) > 1.5) && !(jump > T.touchSpeedJump)) return null;
    // the contact happened between the last two ball samples — judge each player against both
    const at = { x: b.x, y: b.y };
    const pts = [{ x: b.x, y: b.y }, { x: c.x, y: c.y }];
    // a CRUTCH contact needs continuous ball samples (a detection gap can fake a direction change)
    const continuous = b.t - a.t <= T.touchMaxGap && c.t - b.t <= T.touchMaxGap;
    let foot = null; let footD = T.footReach; let crutch = null; let stump = null;
    for (const tr of tracks.values()) {
      const d = Math.min(...pts.map(q => dist(tr.foot, q)));
      if (d < footD) { footD = d; foot = tr; }
      // the GOALKEEPER has no crutches (an arm amputee) — his hand on the ball in his area is legal: a "crutch tip"
      // attributed to him (a neighbour's crutch box) never makes a crutch hand-pass
      if (roleOf(tr) === 'gk' || !continuous) continue;
      const cur = tr.tips[tr.tips.length - 1];
      if (!cur || Math.abs(cur.t - c.t) > T.tipFresh) continue;
      for (const q of pts) {
        const tn = tipNear(tr, q);
        if (tn && tn.d < T.crutchReach && (!crutch || tn.d < crutch.tn.d)) crutch = { tr, tn };
      }
      const cs = tr.stumps?.[tr.stumps.length - 1];
      if (cs?.pts.length && Math.abs(cs.t - c.t) <= T.tipFresh) {
        for (const q of pts) {
          const tn = tipNear(tr, q, 'stumps');
          if (tn && tn.d < T.stumpReach && (!stump || tn.d < stump.tn.d)) stump = { tr, tn };
        }
      }
    }
    // a STUMP contact: the residual limb closer than any foot (and than a crutch) — judged like a crutch hand-pass
    if (stump && (!foot || stump.tn.d < footD - T.crutchFootMargin) && (!crutch || stump.tn.d <= crutch.tn.d)) {
      return { t: b.t, trackId: stump.tr.id, team: teamOf(stump.tr), by: 'stump', at, speedBefore: s1, tip: stump.tn, lying: stump.tr.lying };
    }
    // a crutch contact: the tip closer than any foot that could have played it
    if (crutch && (!foot || crutch.tn.d < footD - T.crutchFootMargin)) {
      return { t: b.t, trackId: crutch.tr.id, team: teamOf(crutch.tr), by: 'crutch', at, speedBefore: s1, tip: crutch.tn, lying: crutch.tr.lying };
    }
    if (foot) return { t: b.t, trackId: foot.id, team: teamOf(foot), by: 'foot', at, speedBefore: s1, lying: foot.lying };
    return null;
  }

  function resolvePending(t, out) {
    for (let i = pending.length - 1; i >= 0; i--) {
      const p = pending[i];
      if (t - p.t < T.intentWindow) continue;
      pending.splice(i, 1);
      const tr = tracks.get(p.trackId);
      if (!tr) continue;
      const after = ball.hist.filter(h => h.t > p.t && h.t <= p.t + T.intentWindow);
      const near = after.length ? after.filter(h => dist(h, tr.foot) < 1.5).length / after.length : 0;
      const speedAfter = after.length >= 2 ? speedOf(after, 0) || speedOf(after) : 0;
      const trapped = p.speedBefore > 1 && speedAfter < 0.5 * p.speedBefore;
      const attackDir = defendedSide(state.sides, other(p.team || 'A')) === 'right' ? 1 : -1;
      const last = after[after.length - 1];
      const directed = last && (last.x - p.at.x) * attackDir > 1.5 && speedAfter > 1;
      const approach = p.tip.toward > 1;
      // INTENTIONAL = the crutch went TO the ball (REQUIRED — a static / passing crutch is never a hand-pass), then the
      // ball was kept / trapped / sent on by it (at least one, seen in ≥ 3 samples after the contact)
      const effect = near > 0.6 || trapped || directed;
      const score = (approach ? 0.4 : 0) + (near > 0.6 ? 0.35 : 0) + (trapped ? 0.15 : 0) + (directed ? 0.15 : 0);
      if (approach && effect && after.length >= 3 && score >= 0.55) {
        const byStump = p.by === 'stump';
        const s = !autoCrutch ? null : offence(t, byStump ? 'stump_handball' : 'crutch_handball', tr, p.at, Math.min(0.95, 0.35 + score * 0.6),
          [approach && (byStump ? 'הגדם נע אל הכדור' : 'הקב נע אל הכדור'), near > 0.6 && 'השחקן שלט בכדור אחרי המגע', trapped && 'הכדור נעצר על הקב', directed && 'הכדור הופנה קדימה'].filter(Boolean).join(' · '));
        if (s) out.push(s);
      }
    }
  }

  return {
    state,
    tracks,
    /** Swap the ends (half time). */
    swapSides() { state.sides = { A: state.sides.B, B: state.sides.A }; },
    /** The current goalkeeper incidents (the 2nd one is a red card). */
    gkIncidents: () => ({ ...gkIncidents }),
    /** Confirmed by the referee → counted (a rejected suggestion never counts). */
    confirm(s) { if (s?.offence === 'gk_outside') gkIncidents[s.against] = (gkIncidents[s.against] || 0) + 1; },
    /** The referee confirmed a GOAL KICK for `team` — the next untouched flight over the halfway line is checked (7.3). */
    goalKick(team, t) { goalKick = { team, t: t ?? null }; },
    /** The ball was put back in play (after an out / a goal) — the next exit can count again. */
    restart() { ball.out = false; ball.outN = 0; ball.hist = []; lastTouch = null; },
    lastTouch: () => lastTouch,
    rolesAndTeams: () => [...tracks.values()].map(tr => ({ id: tr.id, team: teamOf(tr), role: roleOf(tr), foot: tr.foot })),

    /**
     * One frame. frame = { t (ms), ball: {x,y} | null, players: [{ foot:{x,y}, crutchTips:[{x,y}], stumpTips?:[{x,y}], lying, team, role }] }
     * Returns the NEW suggestions of this frame (usually none).
     */
    update(frame) {
      const t = frame.t;
      const out = [];
      // the REFEREE is never a player: no track, no touch, no offence, no kick-in / corner attribution
      associate(t, (frame.players || []).filter(p => p?.role !== 'ref'));
      if (frame.ball) {
        ball.hist.push({ t, x: frame.ball.x, y: frame.ball.y });
        while (ball.hist.length && t - ball.hist[0].t > 2500) ball.hist.shift();
        const exit = exitOf(frame.ball, pitch, T.outMargin);
        if (!exitOf(frame.ball, pitch)) {
          ball.outN = 0; if (!ball.inside) ball.insideSince = t; ball.inside = true;
          ball.lastIn = { t, x: frame.ball.x, y: frame.ball.y };
        }
        // 3 / 4 / 5 — the ball left the pitch: CLEARLY beyond the line (outMargin), in 3 samples over ≥ 250 ms, coming
        // from a position near that line seen < 1 s before (no detection jump), and not the ball at the keeper
        if (exit && ball.inside && !ball.out) {
          if (ball.outN === 0) ball.outSince = t;
          ball.outN += 1;
          if (ball.outN >= T.outHoldFrames && t - ball.outSince >= T.outHoldMs) {
            ball.out = true; ball.inside = false;
            const li = ball.lastIn;
            const toLine = !li ? Infinity : exit === 'touch_line' ? Math.min(li.y, pitch.width - li.y)
              : exit === 'goal_line_left' ? li.x : pitch.length - li.x;
            const keepers = [...tracks.values()].filter(tr => roleOf(tr) === 'gk' && t - (tr.last ?? t) < 1000);
            const nearKeeper = (pt, r) => keepers.some(k => dist(k.foot, pt) <= r);
            const heldByKeeper = keepers.some(k => {
              const recent = ball.hist.filter(h => h.t <= ball.outSince && ball.outSince - h.t <= T.gkHeldMs);
              return recent.length >= 2 && recent.every(h => dist(h, k.foot) <= T.gkHoldReach * 1.5);
            });
            const plausible = li && ball.outSince - li.t <= T.outLastInMs && toLine <= T.outApproach;
            const keeperBall = exit === 'touch_line' ? (li && nearKeeper(li, T.outGkGuard)) || nearKeeper(frame.ball, T.outGkGuard) : heldByKeeper;
            if (!plausible || keeperBall) {
              ball.outN = 0; ball.out = false;     // not an out: it must come back inside to count again
            } else {
            const lt = lastTouch && t - lastTouch.t < 6000 ? lastTouch : null;
            if (exit === 'touch_line') {
              const d = touchLineDecision({ lastTouchTeam: lt?.team || null });
              out.push(suggest({ t, kind: 'kick_in', to: d.to, location: { x: frame.ball.x, y: Math.max(0, Math.min(pitch.width, frame.ball.y)) }, confidence: lt?.team ? 0.8 : 0.45, note: lt?.team ? null : 'לא ברור מי נגע אחרון' }));
            } else {
              const side = exit === 'goal_line_left' ? 'left' : 'right';
              const defending = state.sides.A === side ? 'A' : 'B';
              const crossing = li || frame.ball;                                 // the last point seen inside
              const d = goalLineDecision({ betweenPosts: betweenPosts(crossing.y, pitch), defendingTeam: defending, lastTouchTeam: lt?.team || null });
              out.push(suggest({ t, kind: d.type, to: d.to, location: { x: side === 'left' ? 0 : pitch.length, y: crossing.y },
                confidence: d.type === 'goal' ? 0.7 : (lt?.team ? 0.75 : 0.5),
                note: d.type === 'goal' ? 'הגובה מתחת לקורה (2.2 מ׳) לא נראה ממצלמה אחת — לאשר' : (lt?.team ? null : 'לא ברור מי נגע אחרון') }));
            }
            }
          }
        }
        // the touches: who played the ball, and how
        if (!ball.out) {
          const touch = detectTouch();
          if (touch && (!lastTouch || touch.t - lastTouch.t > 250)) {
            lastTouch = touch;
            if (touch.by === 'crutch' || touch.by === 'stump') pending.push(touch);   // 7 / 9.2.3 — judged after the intent window
            const tr = tracks.get(touch.trackId);
            // only a FIELD PLAYER of a known team (crutches seen) — game 1, 11:21 (owner 2026-12-13): a crouching cameraman by the
            // spare ball, wider than tall, was "a fallen player playing the ball" (also in the #124 version)
            if (touch.lying && tr && roleOf(tr) !== 'gk' && teamOf(tr) && (tr.crutchN || 0) > 0 && cool(`fallen-${tr.id}`, t, 3000)) {
              const s = offence(t, 'fallen_play', tr, touch.at, 0.6); if (s) out.push(s);
            }
          }
        }
      }
      // 7.3 — a GOAL KICK over the centre line ON THE FLY: the ball crosses the halfway line before anyone touched it
      if (goalKick && frame.ball) {
        if (goalKick.t == null) goalKick.t = t;
        const fromSide = defendedSide(state.sides, goalKick.team);
        const crossed = fromSide === 'left' ? frame.ball.x > pitch.length / 2 : frame.ball.x < pitch.length / 2;
        const touchedSince = lastTouch && lastTouch.t > goalKick.t + 150;
        if (touchedSince || t - goalKick.t > T.goalKickWindow) goalKick = null;
        else if (crossed) {
          const kicker = [...tracks.values()].find(tr => teamOf(tr) === goalKick.team) || { id: 0, teamVotes: { [goalKick.team]: 1 }, roleVotes: {}, n: 0, inAreaN: 0, crutchN: 0 };
          const sg = offence(t, 'goal_kick_over_centre', kicker, { x: pitch.length / 2, y: frame.ball.y }, 0.45, 'באוויר? הגובה לא נראה ממצלמה אחת — לבדוק / VAR');
          if (sg) out.push(sg);
          goalKick = null;
        }
      }
      // 9.4 — KEEPER ENDANGERMENT: the keeper holds the ball on the ground (the ball still at his feet, in his area) and
      // an OPPONENT plays it → an IFK for the defence
      if (frame.ball) {
        const still = ball.hist.length >= 2 && speedOf(ball.hist, 300) < 0.8;
        const gk = [...tracks.values()].find(tr => roleOf(tr) === 'gk' && dist(tr.foot, frame.ball) < T.gkHoldReach
          && inGoalArea(tr.foot, defendedSide(state.sides, teamOf(tr) || 'A'), pitch, 0.5));
        // (the hold is remembered for 0.5 s — the touch is recognised a frame or two after the ball left his hands)
        if (gk && still) { if (!keeperHold || keeperHold.trackId !== gk.id) keeperHold = { trackId: gk.id, since: t }; keeperHold.last = t; }
        else if (keeperHold && t - (keeperHold.last ?? keeperHold.since) > 500) keeperHold = null;
        const holding = keeperHold && (keeperHold.last ?? t) - keeperHold.since >= T.gkHoldBall;
        const lt = lastTouch && lastTouch.t >= t - 150 ? lastTouch : null;
        const keeper = keeperHold ? tracks.get(keeperHold.trackId) : null;
        if (holding && lt && keeper && lt.trackId !== keeper.id && lt.team && lt.team !== teamOf(keeper) && cool(`endanger-${keeper.id}`, t, 4000)) {
          const opp = tracks.get(lt.trackId);
          if (opp) { const sg = offence(t, 'keeper_endangerment', opp, frame.ball, 0.6, 'השוער החזיק את הכדור על הקרקע'); if (sg) out.push(sg); }
          keeperHold = null;
        }
      }
      resolvePending(t, out);
      const ballPt = frame.ball || null;
      for (const tr of tracks.values()) {
        const team = teamOf(tr);
        const role = roleOf(tr);
        if (!team) continue;
        const opp = [...tracks.values()].filter(o => o.id !== tr.id && teamOf(o) === other(team));
        // 1 — a slide tackle: down, at speed, at the ball / an opponent (the keeper may dive)
        if (role !== 'gk' && tr.lying && speedOf(tr.hist) > T.slideSpeed) {
          const nearBall = ballPt && dist(tr.foot, ballPt) < 1.8;
          const nearOpp = opp.some(o => dist(o.foot, tr.foot) < 1.5);
          if ((nearBall || nearOpp) && cool(`slide-${tr.id}`, t, 4000)) { const s = offence(t, 'slide_tackle', tr, tr.foot, nearOpp ? 0.75 : 0.6); if (s) out.push(s); }
        }
        // 9.3.2 — the KEEPER may dive; sliding FEET FIRST toward an OPPONENT (not the ball) is not permitted
        if (role === 'gk' && tr.lying && speedOf(tr.hist) > T.slideSpeed) {
          const nearOpp = opp.find(o => dist(o.foot, tr.foot) < 1.5);
          const nearBall = ballPt && dist(tr.foot, ballPt) < 1.2;
          if (nearOpp && !nearBall && cool(`gkslide-${tr.id}`, t, 4000)) { const s = offence(t, 'gk_feet_first_slide', tr, tr.foot, 0.5, 'צלילה אל הכדור מותרת — רק גלישה ברגליים אל יריב אסורה'); if (s) out.push(s); }
        }
        // 1 — a crutch swung into an opponent
        if (role !== 'gk') {
          for (const o of opp) {
            const tn = tipNear(tr, o.foot);
            // a SWING: the tip fast RELATIVE to its own player, toward the opponent, ending close to him — seen in TWO
            // looks in a row (a box's jump between two detections is one look)
            const key = `strike-${tr.id}-${o.id}`;
            const swing = tn && tn.d < 0.5 && tn.rel > T.strikeTipSpeed && tn.toward > 1.5;
            if (!swing) { strikeSeen.delete(key); continue; }
            const first = strikeSeen.get(key);
            if (first == null || t - first > 700) { strikeSeen.set(key, t); continue; }
            if (t - first < 100) continue;
            strikeSeen.delete(key);
            if (autoCrutch && cool(key, t, 4000)) { const s = offence(t, 'crutch_strike', tr, o.foot, 0.6, 'קב מונף במהירות אל יריב (יחסית לשחקן עצמו)'); if (s) out.push(s); }
          }
        }
        // 8 — the goalkeeper actively playing outside the goal area (momentum / far from the ball: not penalised)
        if (lines && keeperArea && role === 'gk') {
          const own = defendedSide(state.sides, team);
          const outside = !inGoalArea(tr.foot, own, pitch, T.gkOutside);
          const active = ballPt && dist(ballPt, tr.foot) < T.gkActive;
          if (outside && active) {
            if (!gkOut.has(tr.id)) gkOut.set(tr.id, t);
            if (t - gkOut.get(tr.id) >= T.gkHold && cool(`gk-${tr.id}`, t, 8000)) {
              const s = offence(t, 'gk_outside', tr, tr.foot, 0.7, gkIncidents[team] >= 1 ? 'פעם שנייה — כרטיס אדום' : 'פעם ראשונה — צהוב'); if (s) out.push(s);
            }
          } else gkOut.delete(tr.id);
        }
      }
      return out;
    },
  };
}
