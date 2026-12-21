// COMMUNITY 6.8 — SMOOTH VIEW over a network: snapshots arrive ~10 a second (later through a server, with a delay and a
// jitter); the 3D view draws a moment ~150 ms in the PAST, between the two snapshots around it — smooth, never a jump.
// Pure. (The match itself is never decided here — only where things are drawn.)
export const DELAY_MS = 150;
export const KEEP = 20;

export const createBuffer = () => ({ list: [] });
/** A snapshot arrived (its local arrival time). */
export function push(buf, pic, at) {
  if (pic == null) return buf;
  const last = buf.list[buf.list.length - 1];
  if (last && pic.t <= last.snap.t) return buf;                         // an old / repeated one
  buf.list.push({ snap: pic, at }); if (buf.list.length > KEEP) buf.list.shift();
  return buf;
}
const lerp = (a, b, k) => a + (b - a) * k;
/** The picture to draw at `now`: between the two snapshots around (now − DELAY_MS); before / after them — the nearest. */
export function sample(buf, now) {
  const l = buf.list; if (!l.length) return null;
  const t = now - DELAY_MS;
  if (t <= l[0].at) return l[0].snap;
  for (let i = 1; i < l.length; i++) {
    if (t <= l[i].at) {
      const a = l[i - 1]; const b = l[i]; const k = (t - a.at) / ((b.at - a.at) || 1);
      const players = {};
      for (const [id, pb] of Object.entries(b.snap.players)) {
        const pa = a.snap.players[id];
        players[id] = pa && !pb[3] && !pa[3] ? [lerp(pa[0], pb[0], k), lerp(pa[1], pb[1], k), ...pb.slice(2)] : pb;
      }
      const goal = b.snap.phase === 'goal' && a.snap.phase !== 'goal';   // a goal / a restart: no sliding across the pitch
      return { ...b.snap, players: goal ? b.snap.players : players, ball: goal ? b.snap.ball : { x: lerp(a.snap.ball.x, b.snap.ball.x, k), y: lerp(a.snap.ball.y, b.snap.ball.y, k) } };
    }
  }
  return l[l.length - 1].snap;
}
