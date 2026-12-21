// ============================================================
// COMMUNITY 6.7 v2 — the 3D SCENE from the referee's snapshot. Pure (no WebGL here — testable): the simulation's field
// (x along the length, y across) becomes the world (x, 0, y) in metres — a 40 × 20 m pitch, goals 6 m wide, 2 m high.
//   • static: the grass (mown stripes), the lines + the centre circle, the two goals (posts, bar, a back net), the stands
//   • the players: legs + a team-coloured shirt + a head; amputee football — two crutches; a wheelchair sport — a chair on
//     two wheels; each with a shadow. MY OWN figure is not drawn (the camera is my eyes) — unless I am on the bench
//   • the ball with its shadow (its height = a small hop while it rolls fast)
// ============================================================
import { trs, mul, rotZ } from './three/math';
import { FIELD } from './sim';

export const COLORS = Object.freeze({
  grassA: [0.18, 0.55, 0.22], grassB: [0.16, 0.5, 0.2], line: [0.95, 0.95, 0.95], post: [1, 1, 1], net: [0.75, 0.75, 0.8],
  A: [0.15, 0.35, 0.9], B: [0.85, 0.15, 0.15], bot: [0.55, 0.55, 0.6], skin: [0.85, 0.68, 0.55], shorts: [0.12, 0.12, 0.15],
  ball: [0.98, 0.98, 0.98], shadow: [0.07, 0.2, 0.08], stand: [0.35, 0.37, 0.42], crowd: [0.7, 0.55, 0.3], crutch: [0.7, 0.72, 0.75], chair: [0.2, 0.2, 0.22],
});
const H = FIELD.h; const W = FIELD.w;
const inst = (mesh, model, color) => ({ mesh, model, color });

/** The pitch that does not move (built once). */
export function staticScene() {
  const out = [];
  out.push(inst('box', trs([W / 2, -0.06, H / 2], 0, [W + 16, 0.1, H + 16]), COLORS.grassB));
  for (let i = 0; i < 8; i++) out.push(inst('box', trs([(i + 0.5) * (W / 8), -0.01, H / 2], 0, [W / 8, 0.02, H]), i % 2 ? COLORS.grassA : COLORS.grassB));
  const line = (x, z, sx, sz) => out.push(inst('box', trs([x, 0.005, z], 0, [sx, 0.02, sz]), COLORS.line));
  line(W / 2, 0, W, 0.12); line(W / 2, H, W, 0.12); line(0, H / 2, 0.12, H); line(W, H / 2, 0.12, H); line(W / 2, H / 2, 0.12, H);
  for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2; out.push(inst('box', trs([W / 2 + Math.cos(a) * 3, 0.006, H / 2 + Math.sin(a) * 3], -a, [0.12, 0.02, 0.8]), COLORS.line)); }
  for (const gx of [0, W]) {
    const back = gx === 0 ? -1 : 1;
    for (const gz of [H / 2 - FIELD.goal / 2, H / 2 + FIELD.goal / 2]) out.push(inst('cylinder', trs([gx, 1, gz], 0, [0.12, 2, 0.12]), COLORS.post));
    out.push(inst('box', trs([gx, 2, H / 2], 0, [0.12, 0.12, FIELD.goal]), COLORS.post));
    out.push(inst('box', trs([gx + back * 1.2, 1, H / 2], 0, [0.04, 2, FIELD.goal]), COLORS.net));
    out.push(inst('box', trs([gx + back * 0.6, 2, H / 2], 0, [1.2, 0.04, FIELD.goal]), COLORS.net));
  }
  // the stands around the pitch (a sense of a real ground)
  for (const [x, z, sx, sz] of [[W / 2, -6, W + 10, 3], [W / 2, H + 6, W + 10, 3], [-7, H / 2, 3, H + 10], [W + 7, H / 2, 3, H + 10]]) {
    out.push(inst('box', trs([x, 1.5, z], 0, [sx, 3, sz]), COLORS.stand));
    out.push(inst('box', trs([x, 3.2, z], 0, [sx, 0.6, sz]), COLORS.crowd));
  }
  return out;
}

/** The figure of one player: { x, y, team, bot, facing } + the sport ('footballAmputee' crutches / a wheelchair). */
export function figure({ x, y, team, bot, facing = 0 }, sport) {
  const out = []; const shirt = bot ? COLORS.bot : COLORS[team];
  const wheel = /Wheelchair/.test(sport || '');
  out.push(inst('cylinder', trs([x, 0.01, y], 0, [0.9, 0.01, 0.9]), COLORS.shadow));
  if (wheel) {
    out.push(inst('box', trs([x, 0.5, y], facing, [0.6, 0.15, 0.6]), COLORS.chair));
    for (const side of [-1, 1]) {
      const ox = Math.sin(facing) * 0.35 * side; const oz = Math.cos(facing) * 0.35 * side;
      out.push(inst('cylinder', mul(trs([x + ox, 0.35, y + oz], facing + Math.PI / 2, [0.7, 0.06, 0.7]), rotZ(Math.PI / 2)), COLORS.chair));
    }
    out.push(inst('cylinder', trs([x, 0.95, y], 0, [0.55, 0.7, 0.55]), shirt));
    out.push(inst('sphere', trs([x, 1.5, y], 0, [0.36, 0.38, 0.36]), COLORS.skin));
    return out;
  }
  out.push(inst('cylinder', trs([x, 0.45, y], 0, [0.32, 0.9, 0.32]), COLORS.shorts));
  out.push(inst('cylinder', trs([x, 1.25, y], 0, [0.55, 0.75, 0.55]), shirt));
  out.push(inst('sphere', trs([x, 1.85, y], 0, [0.36, 0.4, 0.36]), COLORS.skin));
  if (sport === 'footballAmputee') {
    for (const side of [-1, 1]) {
      const ox = Math.sin(facing) * 0.45 * side; const oz = Math.cos(facing) * 0.45 * side;
      out.push(inst('cylinder', trs([x + ox, 0.65, y + oz], 0, [0.05, 1.3, 0.05]), COLORS.crutch));
    }
  }
  return out;
}

/** The moving part from a snapshot `pic` (+ the previous one — the facing of each player). me: my id (not drawn — my eyes). */
export function dynamicScene(pic, { me, sport, prev = null } = {}) {
  if (!pic) return [];
  const out = [];
  for (const [id, [x, y, team, bench, bot]] of Object.entries(pic.players)) {
    if (bench || (id === me && !pic.players[me]?.[3])) continue;
    const p = prev?.players?.[id];
    const facing = p && (p[0] !== x || p[1] !== y) ? Math.atan2(x - p[0], y - p[1]) : (team === 'A' ? Math.PI / 2 : -Math.PI / 2);
    out.push(...figure({ x, y, team, bot: !!bot, facing }, sport));
  }
  const b = pic.ball; const pb = prev?.ball;
  const speed = pb ? Math.hypot(b.x - pb.x, b.y - pb.y) : 0;
  const hop = Math.min(0.5, speed * 0.25);
  out.push(inst('cylinder', trs([b.x, 0.012, b.y], 0, [0.4, 0.01, 0.4]), COLORS.shadow));
  out.push(inst('sphere', trs([b.x, 0.22 + hop, b.y], 0, [0.44, 0.44, 0.44]), COLORS.ball));
  return out;
}
