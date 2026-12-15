// ============================================================
// cameraFusion — TWO PHONES, ONE PITCH (owner 2026-12-15: "two phones at once — two sides / two angles — for a
// better coverage and fewer occlusions")
//
// PURE. Each camera already turns its own video into PITCH FRAMES in metres (the referee screen's 10-a-second frame:
// { t, ball:{x,y}|null, players:[{ foot, crutchTips, stumpTips, lying, team, role }] }) with ITS OWN lines calibration.
// The calibration's landmarks are named as THAT camera sees them (near / far, left / right) — a phone on the OPPOSITE
// touch line sees the pitch turned 180°: its frames are rotated into camera 1's coordinates (toMaster).
// Then, moment by moment:
//   • the ball: both see it in the same place → the weighted mean; they disagree → the one that continues the ball's
//     path (no teleport); only one sees it → that one (the other's occlusion is covered)
//   • the players: the same player seen by both (feet within matchDist, no team conflict) → one player (the weighted
//     foot; the crutch / stump points of both; down if the better view says so); seen by one only → kept
//   • each observation's weight = how close it is to the camera that saw it (a near player has more pixels)
// The fused frames go to ONE referee (amputeeReferee) exactly like a single camera's frames.
// ============================================================

import { AMPUTEE_PITCH, dist } from './pitch.js';

/** Where a phone stands (on its own pitch drawing): the near touch line is y = W for a camera named "near". */
export const PLACEMENTS = {
  near_centre: { he: 'בצד הקרוב, מול קו האמצע', rotate: false, at: (P) => ({ x: P.length / 2, y: P.width + 6 }) },
  near_left: { he: 'בצד הקרוב, מול החצי השמאלי', rotate: false, at: (P) => ({ x: P.length / 4, y: P.width + 6 }) },
  near_right: { he: 'בצד הקרוב, מול החצי הימני', rotate: false, at: (P) => ({ x: (3 * P.length) / 4, y: P.width + 6 }) },
  // the OPPOSITE touch line: what it calls "left / near" is camera 1's "right / far" → a 180° turn
  far_centre: { he: 'בצד הנגדי של המגרש, מול קו האמצע', rotate: true, at: (P) => ({ x: P.length / 2, y: P.width + 6 }) },
  far_left: { he: 'בצד הנגדי, מול החצי שנראה לו שמאלי', rotate: true, at: (P) => ({ x: P.length / 4, y: P.width + 6 }) },
  far_right: { he: 'בצד הנגדי, מול החצי שנראה לו ימני', rotate: true, at: (P) => ({ x: (3 * P.length) / 4, y: P.width + 6 }) },
};

const rot = (pt, P) => (pt ? { ...pt, x: P.length - pt.x, y: P.width - pt.y } : pt);

/** A camera's pitch frame in camera 1's coordinates (a 180° turn for a phone on the opposite side). */
export function toMaster(frame, placement = 'near_centre', P = AMPUTEE_PITCH) {
  if (!frame) return frame;
  if (!PLACEMENTS[placement]?.rotate) return frame;
  return {
    ...frame,
    ball: rot(frame.ball, P),
    players: (frame.players || []).map(p => ({ ...p, foot: rot(p.foot, P), crutchTips: (p.crutchTips || []).map(q => rot(q, P)), stumpTips: (p.stumpTips || []).map(q => rot(q, P)) })),
  };
}

/** The camera's position in camera 1's coordinates (its own drawing turned when it stands on the other side). */
export function cameraPosition(placement = 'near_centre', P = AMPUTEE_PITCH) {
  const pl = PLACEMENTS[placement] || PLACEMENTS.near_centre;
  const at = pl.at(P);
  return pl.rotate ? rot(at, P) : at;
}

/** How much a point seen by this camera is trusted: 1 at the camera, ½ at 30 m, ⅓ at 60 m. */
export const viewWeight = (pt, camPos) => (pt && camPos ? 1 / (1 + dist(pt, camPos) / 30) : 0.5);

const wmean = (a, wa, b, wb) => ({ x: (a.x * wa + b.x * wb) / (wa + wb), y: (a.y * wa + b.y * wb) / (wa + wb) });
const mergePts = (a = [], b = [], tol = 0.3) => {
  const out = [...a];
  for (const q of b) if (!out.some(p => dist(p, q) < tol)) out.push(q);
  return out;
};

export const FUSION = { matchDist: 1.5, teamConflictDist: 0.6, ballAgree: 2.5, ballMaxSpeed: 35 };

/**
 * One fused frame from two cameras' frames of the same moment (both already in camera 1's coordinates).
 * cams: [{ frame, pos }] (a frame may be null — that camera has no sample at this moment). prevBall: the last fused ball.
 * Returns { t, ball, players, src: { ball: 1|2|'both'|null, players: { both, only1, only2 } } }.
 */
export function fuseFrames(c1, c2, { prevBall = null, dtMs = 100, opts = FUSION } = {}) {
  const f1 = c1?.frame || null; const f2 = c2?.frame || null;
  const t = f1?.t ?? f2?.t ?? 0;
  // THE BALL
  let ball = null; let bsrc = null;
  const b1 = f1?.ball || null; const b2 = f2?.ball || null;
  if (b1 && b2) {
    const w1 = viewWeight(b1, c1.pos); const w2 = viewWeight(b2, c2.pos);
    if (dist(b1, b2) <= opts.ballAgree) { ball = wmean(b1, w1, b2, w2); bsrc = 'both'; }
    else if (prevBall) {
      // they disagree: the one that continues the ball's path (a ball cannot jump further than ballMaxSpeed allows)
      const reach = Math.max(1.5, (opts.ballMaxSpeed * Math.max(dtMs, 100)) / 1000);
      const d1 = dist(b1, prevBall); const d2 = dist(b2, prevBall);
      const ok1 = d1 <= reach; const ok2 = d2 <= reach;
      if (ok1 && (!ok2 || d1 <= d2)) { ball = { x: b1.x, y: b1.y }; bsrc = 1; } else if (ok2) { ball = { x: b2.x, y: b2.y }; bsrc = 2; } else { ball = w1 >= w2 ? { x: b1.x, y: b1.y } : { x: b2.x, y: b2.y }; bsrc = w1 >= w2 ? 1 : 2; }
    } else { ball = w1 >= w2 ? { x: b1.x, y: b1.y } : { x: b2.x, y: b2.y }; bsrc = w1 >= w2 ? 1 : 2; }
  } else if (b1) { ball = { x: b1.x, y: b1.y }; bsrc = 1; } else if (b2) { ball = { x: b2.x, y: b2.y }; bsrc = 2; }

  // THE PLAYERS — the referee (role 'ref') is kept apart; the closest pairs first
  const p1 = (f1?.players || []).filter(p => p?.foot); const p2 = (f2?.players || []).filter(p => p?.foot);
  const pairs = [];
  for (let i = 0; i < p1.length; i++) for (let j = 0; j < p2.length; j++) {
    const d = dist(p1[i].foot, p2[j].foot);
    if (d > opts.matchDist) continue;
    const conflict = p1[i].team && p2[j].team && p1[i].team !== p2[j].team;
    if (conflict && d > opts.teamConflictDist) continue;          // two players of different teams side by side
    if ((p1[i].role === 'ref') !== (p2[j].role === 'ref')) continue;
    pairs.push({ i, j, d });
  }
  pairs.sort((a, b) => a.d - b.d);
  const used1 = new Set(); const used2 = new Set(); const players = [];
  for (const { i, j } of pairs) {
    if (used1.has(i) || used2.has(j)) continue;
    used1.add(i); used2.add(j);
    const a = p1[i]; const b = p2[j];
    const wa = viewWeight(a.foot, c1.pos); const wb = viewWeight(b.foot, c2.pos);
    const better = wa >= wb ? a : b;
    players.push({
      foot: wmean(a.foot, wa, b.foot, wb),
      crutchTips: mergePts(a.crutchTips, b.crutchTips), stumpTips: mergePts(a.stumpTips, b.stumpTips),
      lying: !!better.lying || (!!a.lying && !!b.lying),
      team: better.team || a.team || b.team || undefined,
      role: a.role === 'gk' || b.role === 'gk' ? 'gk' : (a.role === 'ref' ? 'ref' : (better.role || a.role || b.role)),
      seen: 'both',
    });
  }
  p1.forEach((p, i) => { if (!used1.has(i)) players.push({ ...p, seen: 1 }); });
  p2.forEach((p, j) => { if (!used2.has(j)) players.push({ ...p, seen: 2 }); });
  return { t, ball, players, src: { ball: bsrc, players: { both: used1.size, only1: p1.length - used1.size, only2: p2.length - used2.size } } };
}

/**
 * Do the two cameras call the same team 'A'? (Each phone's operator taps the two kits — a swapped tap makes camera 2's
 * A = camera 1's B.) Pairs of players seen by both: the share that agree. < 0.35 over ≥ 20 pairs → swap camera 2.
 */
export function teamAgreement(pairsOfTeams) {
  const n = pairsOfTeams.filter(([a, b]) => a && b).length;
  if (!n) return { n: 0, agree: null, swap: false };
  const agree = pairsOfTeams.filter(([a, b]) => a && b && a === b).length / n;
  return { n, agree: Math.round(agree * 100) / 100, swap: n >= 20 && agree < 0.35 };
}

export const swapTeams = (frame) => (frame ? { ...frame, players: (frame.players || []).map(p => ({ ...p, team: p.team === 'A' ? 'B' : p.team === 'B' ? 'A' : p.team })) } : frame);
