// ============================================================
// COMMUNITY 6.7 — THE VIRTUAL PITCH: the match SIMULATION (owner 2026-12-21; COMMUNITY_PLAN §7). Pure + deterministic.
//
// ⛔ IRON LAW: community only (VIRTUAL_PITCH off). No game-mode code is used or touched (game mode = the real-match referee).
//   • 10 steps a second; the HOST's device runs it and is the referee (the plan §7.4) — the others send their inputs and
//     draw the host's snapshots. Nothing in the match is decided by the display (the plan's rule)
//   • THE BODY drives the player: an input is { effort 0–1, kick, pass, power 0–1 } — effort / power ALREADY relative to the
//     player's OWN ability (input.js calibrates each one in the warm-up), so two different bodies giving their own best
//     move the same (the plan §7.3: success relative to the player himself). Where to go is steered automatically (to the
//     ball / back to his position) — the body sets how hard, and when to kick / pass
//   • a field of 40 × 20; team A attacks to the right (x = 40), team B to the left; a goal mouth 6 wide
//   • a player who stops (the pain window) goes to the bench and a BOT comes on for him (the plan: "the figure goes off")
//   • (v3, the owner) NO AUTOMATION of a human: with no detected movement (effort under EFFORT_DEAD — the detector's
//     jitter) his figure does not move, pass or kick; nothing ever teleports him (a goal kick moves only a bot); only the
//     restarts after a goal put everyone back on their spots (the law of the game). A bot never drives a human — only the
//     pain window puts a bot on in his place (substitute). A human who stands OR dawdles with the ball loses it: a close
//     opponent working harder takes it, and after HOLD_TICKS (3 s) with the ball any close opponent takes it
//   • (v2) input.lean −1…1 — the body's lean steers: a side-step from the automatic line, and the shot's aim
//     (a player facing his attack: his right = +y for team A, −y for team B — the 3D view's right too)
// ============================================================

export const DT = 0.1;                      // 10 steps a second
export const FIELD = Object.freeze({ w: 40, h: 20, goal: 6 });
export const MAX_SPEED = 5;                 // units / s at the player's own full effort
export const SHOT_SPEED = 16;               // units / s at the player's own full kick
export const PASS_SPEED = 11;
export const CONTROL_R = 0.9;               // how close to the ball to take it
export const TACKLE_R = 0.8;
export const BOT_EFFORT = 0.55;
export const GOAL_PAUSE = 20;               // steps (2 s) after a goal
export const EFFORT_DEAD = 0.15;            // a human's effort below this = standing (the detector's jitter is not running)
export const HOLD_TICKS = 30;               // 3 s with the ball without a pass / a shot → any close opponent can take it
const FRICTION = 0.93;

const r1 = (v) => Math.round(v * 10) / 10;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clampY = (y) => Math.max(0.5, Math.min(FIELD.h - 0.5, y));
const goalX = (team) => (team === 'A' ? FIELD.w : 0);                     // the goal a team ATTACKS
const ownGoalX = (team) => (team === 'A' ? 0 : FIELD.w);
const inMouth = (y) => Math.abs(y - FIELD.h / 2) <= FIELD.goal / 2;

/** The home spot of the i-th of n players of a team (a defender behind, the rest up front). */
// (6.8) the bigger formats — team A's spots (B mirrored): defenders behind, a midfielder, attackers up front
const FORMATIONS = Object.freeze({
  4: [[8, 7, 'def'], [8, 13, 'def'], [19, 6, 'att'], [19, 14, 'att']],
  5: [[8, 10, 'def'], [11, 5, 'def'], [11, 15, 'def'], [19, 7, 'att'], [19, 13, 'att']],
  6: [[7, 10, 'def'], [10, 5, 'def'], [10, 15, 'def'], [15, 10, 'mid'], [20, 6, 'att'], [20, 14, 'att']],
});
export function homeOf(team, i, n) {
  if (FORMATIONS[n]) { const [x, y, role] = FORMATIONS[n][i % n]; return { x: team === 'A' ? x : FIELD.w - x, y, role }; }
  const def = n >= 2 && i === 0;
  const x = def ? 9 : 20 - (n > 2 ? (i % 2) * 3 : 0);
  const ys = n === 1 ? [10] : def ? [10] : [6, 14, 10];
  const y = ys[(def ? 0 : i - (n >= 2 ? 1 : 0)) % ys.length];
  return { x: team === 'A' ? x : FIELD.w - x, y, role: def ? 'def' : 'att' };
}

/**
 * A new match. teams: { A: [ids], B: [ids] } (the same size — the format); bots: ids that are bots; seconds: the match
 * length (the safety limit). → the state.
 */
export function createMatch({ teams, bots = [], seconds = 360 }) {
  const players = {};
  for (const team of ['A', 'B']) {
    teams[team].forEach((id, i) => { const h = homeOf(team, i, teams[team].length); players[id] = { id, team, i, x: h.x, y: h.y, role: h.role, bot: bots.includes(id), bench: false, cool: 0 }; });
  }
  const s = { t: 0, clock: seconds, phase: 'play', pause: 0, score: { A: 0, B: 0 }, size: teams.A.length, players, ball: { x: FIELD.w / 2, y: FIELD.h / 2, vx: 0, vy: 0 }, owner: null, lastGoal: null, events: [] };
  return kickoff(s, 'A');
}

function kickoff(s, team) {
  const n = { ...s, ball: { x: FIELD.w / 2, y: FIELD.h / 2, vx: 0, vy: 0 }, owner: null, phase: 'play', pause: 0, players: { ...s.players } };
  const byTeam = { A: [], B: [] };
  for (const p of Object.values(n.players)) if (!p.bench) byTeam[p.team].push(p);
  for (const t of ['A', 'B']) byTeam[t].forEach((p, i) => { const h = homeOf(t, i, byTeam[t].length); n.players[p.id] = { ...p, x: h.x, y: h.y, role: h.role, cool: 0 }; });
  const taker = byTeam[team].find(p => p.role === 'att') || byTeam[team][0];
  if (taker) { n.players[taker.id] = { ...n.players[taker.id], x: FIELD.w / 2 + (team === 'A' ? -0.6 : 0.6), y: FIELD.h / 2 }; n.owner = taker.id; }
  n.holdSince = s.t;                                                   // the dawdle clock starts with the kickoff
  return n;
}

/** A player steps out (the pain window / he left): to the bench; a BOT comes on in his place. */
export function substitute(s, id) {
  const p = s.players[id]; if (!p || p.bench) return s;
  const sub = `bot-sub-${id}`;
  return { ...s, owner: s.owner === id ? null : s.owner, players: { ...s.players, [id]: { ...p, bench: true }, [sub]: { ...p, id: sub, bot: true, bench: false, cool: 0 } }, events: [...s.events, { t: s.t, type: 'sub', out: id, in: sub }] };
}

/** The bots' input (deterministic): their effort, and a shot when close to the goal. */
function botInput(s, p) {
  const owner = s.owner === p.id;
  const shoot = owner && Math.abs(goalX(p.team) - p.x) < 11;
  return { effort: BOT_EFFORT, kick: shoot, pass: false, power: 0.8 };
}

/**
 * One step (0.1 s). inputs: { [id]: { effort, kick, pass, power } } — the humans' (missing = standing still).
 * → the next state (a goal / a substitution / the end are in state.events).
 */
export function step(s0, inputs = {}) {
  if (s0.phase === 'end') return s0;
  let s = { ...s0, t: s0.t + 1, players: { ...s0.players }, ball: { ...s0.ball }, events: [] };
  if (s.phase === 'goal') {
    s.pause -= 1;
    return s.pause > 0 ? s : kickoff(s, s.lastGoal === 'A' ? 'B' : 'A');
  }
  s.clock = r1(s.clock - DT);
  if (s.clock <= 0) return { ...s, clock: 0, phase: 'end', owner: null, events: [{ t: s.t, type: 'end' }] };
  const field = Object.values(s.players).filter(p => !p.bench);
  const inp = (p) => {
    if (p.bot) return botInput(s, p);
    const i = { effort: 0, kick: false, pass: false, power: 0.6, lean: 0, ...(inputs[p.id] || {}) };
    return (Number(i.effort) || 0) < EFFORT_DEAD ? { ...i, effort: 0, lean: 0 } : i;        // standing = standing
  };
  const right = (team) => (team === 'A' ? 1 : -1);
  const ballAt = s.owner ? s.players[s.owner] : s.ball;
  // who chases: the closest of each team to the ball; the rest hold their spot (pulled towards the ball's side)
  const chaser = {};
  for (const team of ['A', 'B']) {
    const mine = field.filter(p => p.team === team);
    chaser[team] = mine.reduce((a, p) => (!a || dist(p, ballAt) < dist(a, ballAt) ? p : a), null)?.id;
  }
  // 1. movement — the body's effort sets the speed (his own best = full speed)
  for (const p of field) {
    const i = inp(p);
    const effort = Math.max(0, Math.min(1, Number(i.effort) || 0));
    let target;
    if (s.owner === p.id) target = { x: goalX(p.team), y: FIELD.h / 2 };
    else if (chaser[p.team] === p.id) target = ballAt;
    else { const h = homeOf(p.team, p.i, s.size); target = { x: h.x + (ballAt.x - h.x) * 0.3, y: h.y }; }
    const lean = Math.max(-1, Math.min(1, Number(i.lean) || 0));
    if (lean) target = { x: target.x, y: clampY(target.y + lean * 4 * right(p.team)) };
    const d = dist(p, target);
    const v = MAX_SPEED * effort * (s.owner === p.id ? 0.85 : 1) * DT;
    const k = d > 0 ? Math.min(1, v / d) : 0;
    s.players[p.id] = { ...s.players[p.id], x: r1(p.x + (target.x - p.x) * k), y: r1(clampY(p.y + (target.y - p.y) * k)), cool: Math.max(0, p.cool - 1), effort };
  }
  // 2. the ball holder's action: a shot / a pass (his own power); else he carries it
  if (s.owner) {
    const o = s.players[s.owner]; const i = inp(o);
    const mates = field.filter(p => p.team === o.team && p.id !== o.id);
    if (i.kick || (i.pass && !mates.length)) {
      const lean = Math.max(-1, Math.min(1, Number(i.lean) || 0));
      const aim = { x: goalX(o.team), y: FIELD.h / 2 + (lean ? lean * 2.4 * right(o.team) : ((s.t % 5) - 2) * 0.6) };
      const d = dist(o, aim) || 1; const sp = SHOT_SPEED * Math.max(0.3, Math.min(1, i.power ?? 0.6));
      s.ball = { x: o.x, y: o.y, vx: ((aim.x - o.x) / d) * sp, vy: ((aim.y - o.y) / d) * sp };
      s.players[o.id] = { ...o, cool: 8 }; s.owner = null; s.events.push({ t: s.t, type: 'shot', by: o.id });
    } else if (i.pass) {
      const to = mates.reduce((a, p) => (!a || Math.abs(goalX(o.team) - p.x) < Math.abs(goalX(o.team) - a.x) ? p : a), null);
      const d = dist(o, to) || 1;
      s.ball = { x: o.x, y: o.y, vx: ((to.x - o.x) / d) * PASS_SPEED, vy: ((to.y - o.y) / d) * PASS_SPEED };
      s.players[o.id] = { ...o, cool: 8 }; s.owner = null; s.events.push({ t: s.t, type: 'pass', by: o.id, to: to.id });
    } else {
      const dir = o.team === 'A' ? 1 : -1;
      s.ball = { x: r1(o.x + 0.5 * dir), y: o.y, vx: 0, vy: 0 };
      // a tackle: a close opponent working HARDER (relative to his own best) than the holder takes it
      const opp = field.filter(p => p.team !== o.team && dist(s.players[p.id], o) <= TACKLE_R && s.players[p.id].cool === 0);
      const dawdled = s.t - (s.holdSince ?? s.t) >= HOLD_TICKS;
      const taker = opp.find(p => dawdled || (s.players[p.id].effort ?? 0) > (s.players[o.id].effort ?? 0) + 0.1);
      if (taker) { s.owner = taker.id; s.players[o.id] = { ...s.players[o.id], cool: 10 }; s.events.push({ t: s.t, type: 'steal', by: taker.id }); }
    }
  } else {
    // 3. the free ball: it rolls, slows, bounces off the side lines; a goal / a goal kick at the ends
    const b = s.ball; let x = b.x + b.vx * DT; let y = b.y + b.vy * DT; let vx = b.vx * FRICTION; let vy = b.vy * FRICTION;
    if (y < 0.3 || y > FIELD.h - 0.3) { vy = -vy; y = clampY(y); }
    if (x <= 0 || x >= FIELD.w) {
      const scorer = x >= FIELD.w ? 'A' : 'B';
      if (inMouth(y)) {
        s.score = { ...s.score, [scorer]: s.score[scorer] + 1 };
        return { ...s, phase: 'goal', pause: GOAL_PAUSE, lastGoal: scorer, owner: null, ball: { x: x <= 0 ? 0 : FIELD.w, y: r1(y), vx: 0, vy: 0 }, events: [...s.events, { t: s.t, type: 'goal', team: scorer }] };
      }
      const keeperTeam = x >= FIELD.w ? 'B' : 'A';                     // a goal kick for the defending side
      x = ownGoalX(keeperTeam) === 0 ? 2.5 : FIELD.w - 2.5; vx = 0; vy = 0;
      // the ball waits on the spot; only a BOT is brought to it — a human is never moved by the referee
      const k = field.filter(p => p.team === keeperTeam && p.bot).reduce((a, p) => (!a || dist(p, { x, y }) < dist(a, { x, y }) ? p : a), null);
      if (k) { s.players[k.id] = { ...s.players[k.id], x, y: r1(y) }; s.owner = k.id; }
    }
    s.ball = { x: r1(x), y: r1(y), vx, vy };
    // 4. taking a free ball: the closest player in reach (not one who just kicked)
    if (!s.owner && Math.hypot(vx, vy) < 9) {
      const near = field.map(p => s.players[p.id]).filter(p => p.cool === 0 && dist(p, s.ball) <= CONTROL_R)
        .sort((a, c) => dist(a, s.ball) - dist(c, s.ball))[0];
      if (near) s.owner = near.id;
    }
  }
  if (s.owner !== s0.owner) s.holdSince = s.t;                       // who holds the ball since when (the dawdle rule)
  return s;
}

/** The small picture the host sends 10 times a second (and the screen draws). */
export function snapshot(s) {
  return {
    t: s.t, clock: s.clock, phase: s.phase, score: s.score, owner: s.owner, ball: { x: r1(s.ball.x), y: r1(s.ball.y) },
    // [x, y, team, bench, bot, effort] — the effort the referee used this step (0–1, relative to the player's own best)
    players: Object.fromEntries(Object.values(s.players).map(p => [p.id, [r1(p.x), r1(p.y), p.team, p.bench ? 1 : 0, p.bot ? 1 : 0, r1(p.effort ?? 0)]])),
  };
}
export const clockHe = (sec) => `${Math.floor(Math.max(0, sec) / 60)}:${String(Math.floor(Math.max(0, sec) % 60)).padStart(2, '0')}`;
