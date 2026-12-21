// ============================================================
// COMMUNITY 6.6 — THE TRAINING ROOM for up to 6 (owner 2026-12-21; COMMUNITY_PLAN §6). Pure rules of the room.
//
// ⛔ IRON LAW: community only, behind CO_TRAINING (off). Solo training / game mode are not touched; the 6.5 pieces
// (the shared goal → each one's own workout, the expert coach on MY device, the live link) are reused as they are.
//   • WHO: the host invites up to 5 friends; EVERY member is an accepted friend of EVERY other member (checked when
//     joining — here and by the rules). So the chat, the video and the presence are always between friends — which is
//     also the 14–17 rule (video / messages only with accepted friends)
//   • ON SCREEN: the presence board, each one's exercise + reps, the GROUP COUNTER, a live GROUP CHALLENGE (co-operative:
//     a shared target — never a ranking between different bodies / classifications), a short text chat
//   • VIDEO: small and low, for the first 4 members only (each pair a direct link — a mesh); members 5–6: name cards
//   • a member's state holds ONLY: name, ready, the exercise, reps, the goals the catalog can build for him, the coach's
//     caption, 'paused', the last-seen time — never pain / physio / medical (a pain stop = 'paused', no reason)
// ============================================================

export const MAX_MEMBERS = 6;
export const MAX_VIDEO = 4;                 // members with small video (the first by joining order)
export const PRESENT_MS = 40000;            // seen within this → present
export const HEARTBEAT_MS = 15000;
export const WRITE_GAP_MS = 3000;           // my state at most every 3 s
export const ROOM_LADDER_LEVEL = 2;         // the room's video starts at the 'low' step (180 kbps, ÷1.5, 12 fps)

export const CHALLENGES = Object.freeze({
  reps: { he: 'חזרות יחד', unit: 'חזרות', targets: [50, 100, 200, 300] },
  minutes: { he: 'דקות פעילות יחד', unit: 'דקות', targets: [10, 20, 30, 45] },
});

const asMs = (v) => (v?.toMillis ? v.toMillis() : typeof v === 'number' ? v : null);

/** May `uid` join? (invited, room open, not full, an accepted friend of EVERY member). friendsWith(u) → bool. */
export function joinProblem(room, uid, friendsWith) {
  if (!room) return 'החדר לא נמצא';
  if (room.status === 'done') return 'החדר נסגר';
  if (room.members?.includes(uid)) return null;
  if (!room.invited?.includes(uid)) return 'לא הוזמנת לחדר הזה';
  if ((room.members?.length || 0) >= MAX_MEMBERS) return `החדר מלא (עד ${MAX_MEMBERS})`;
  const strangers = (room.members || []).filter(m => !friendsWith(m));
  if (strangers.length) return 'בחדר יש מי שאינו חבר מאושר שלך — בחדר כולם חברים של כולם';
  return null;
}

/** A new room: the host + up to 5 invited ACCEPTED friends. → { ok, doc } | { ok: false, reason } */
export function buildRoom({ host, invited = [], friendsOfHost = [] }) {
  const list = [...new Set(invited)].filter(u => u && u !== host);
  if (!list.length) return { ok: false, reason: 'הזמן לפחות חבר אחד' };
  if (list.length > MAX_MEMBERS - 1) return { ok: false, reason: `עד ${MAX_MEMBERS - 1} חברים` };
  if (list.some(u => !friendsOfHost.includes(u))) return { ok: false, reason: 'אפשר להזמין רק חברים מאושרים' };
  return { ok: true, doc: { host, members: [host], invited: list, status: 'lobby' } };
}

/** Is a member present now? */
export const isPresent = (m, now = Date.now()) => { const t = asMs(m?.lastSeen); return t != null && now - t <= PRESENT_MS; };

/** The members in joining order (the room's members list), with their state. */
export const ordered = (room, states = {}) => (room?.members || []).map((uid, i) => ({ uid, order: i, ...(states[uid] || {}) }));

/** Who has small video: the first MAX_VIDEO members (by joining order). */
export const videoMembers = (room) => (room?.members || []).slice(0, MAX_VIDEO);

/** MY video links: me ↔ every other video member (pairs; the smaller uid leads). [] if I am not a video member. */
export function myLinks(room, me) {
  const v = videoMembers(room);
  if (!v.includes(me)) return [];
  return v.filter(u => u !== me).map(u => ({ partner: u, role: me < u ? 'leader' : 'partner', code: pairCode(room.code, me, u) }));
}

/** A pair's 6-digit handshake code (the same on both devices; the live link's own format). */
export function pairCode(roomCode, a, b) {
  const s = `${roomCode}|${a < b ? a : b}|${a < b ? b : a}`;
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return String(100000 + (h % 900000));
}

/** The group counter: everyone's reps + active minutes together. */
export function groupTotals(states = {}) {
  let reps = 0; let activeSec = 0;
  for (const s of Object.values(states)) { reps += Number(s?.total) || 0; activeSec += Number(s?.activeSec) || 0; }
  return { reps, minutes: Math.floor(activeSec / 60) };
}

/** The live group challenge's progress: { pct, done, have, target, unit }. */
export function challengeProgress(challenge, states = {}) {
  if (!challenge || !CHALLENGES[challenge.type]) return null;
  const t = groupTotals(states);
  const have = challenge.type === 'reps' ? t.reps : t.minutes;
  const target = challenge.target;
  return { have, target, unit: CHALLENGES[challenge.type].unit, pct: Math.min(100, Math.round((have / target) * 100)), done: have >= target };
}
export function buildChallenge(type, target) {
  if (!CHALLENGES[type] || !CHALLENGES[type].targets.includes(target)) return { ok: false, reason: 'אתגר לא מוכר' };
  return { ok: true, challenge: { type, target } };
}

/** The goals EVERY present member can train (the catalog's per-body lists — each member's own `goals`). */
export function roomGoals(states = {}, members = []) {
  const lists = members.map(u => states[u]?.goals).filter(Array.isArray);
  if (!lists.length || lists.length < members.length) return [];
  return lists.reduce((acc, l) => acc.filter(g => l.includes(g)));
}

/** MY member state — ONLY these fields ever leave the device (never pain / physio / medical). */
export const STATE_FIELDS = Object.freeze(['name', 'ready', 'goals', 'step', 'steps', 'reps', 'target', 'total', 'activeSec', 'cap', 'capKind', 'paused', 'done', 'lastSeen']);
export function myState(fields) {
  const out = {};
  for (const k of STATE_FIELDS) if (fields[k] !== undefined) out[k] = fields[k];
  if (out.cap != null) out.cap = String(out.cap).slice(0, 200);
  if (out.paused != null) out.paused = !!out.paused;               // a pause carries no reason
  return out;
}

/** A presence line: "4 מתוך 5 מחוברים". */
export function presenceHe(room, states, now = Date.now()) {
  const ms = room?.members || [];
  return `${ms.filter(u => isPresent(states[u], now)).length} מתוך ${ms.length} מחוברים`;
}
