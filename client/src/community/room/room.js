// ============================================================
// COMMUNITY 6.6 — THE TRAINING ROOM (owner 2026-12-21; COMMUNITY_PLAN §6). Pure rules of the room.
// v2 (the owner, 2026-12-21): the room is for up to FOUR — every member has a WINDOW (his video) and the coach sits in the
//   centre (no hidden name cards); the goal is chosen BY SPORT before the start; NO shared reps counter / challenge — each
//   trainee counts and moves on by himself.
//
// ⛔ IRON LAW: community only, behind CO_TRAINING (off). Solo training / game mode are not touched; the 6.5 pieces
// (the goal → each one's own workout, the expert coach on MY device, the live link) are reused as they are.
//   • WHO: the host invites up to 3 friends whose sport can share his chosen sport; EVERY member is an accepted friend of
//     EVERY other member (checked when joining — here and by the rules) — so the chat / the video / the presence are always
//     between friends (also the 14–17 rule)
//   • BEFORE THE START: the host picks the SPORT (his own, or one the sport modes say can share a workout with it) and the
//     GOAL inside it; each member then gets HIS OWN full workout around that goal (his body — the catalog)
//   • a member's state holds ONLY: name, ready, his step, his reps, the coach's caption, 'paused', the last-seen time —
//     never pain / physio / medical (a pain stop = 'paused', no reason)
// ============================================================

import { SPORT_MODES, sportLabel } from '../sports';

export const MAX_MEMBERS = 4;               // (v2: was 6 — every member gets a window; the coach in the centre)
// (v3, the owner) two kinds of room: PAIR — 2, the SAME workout in sync (pair.js, + the virtual ball in passing exercises);
// GROUP — up to 4, each one's own workout around the goal
export const MODES = Object.freeze({ pair: { he: 'אימון זוגי — אותו אימון לשניכם, בסנכרון', max: 2 }, group: { he: 'חדר עד 4 — כל אחד באימון שלו', max: 4 } });
// (6.7) the virtual pitch uses the same room (presence / the friends rule) — up to 6 devices (3 v 3); its own screen
export const PITCH_MAX = 6;
export const TRAINING_MODES = Object.freeze(['pair', 'group']);
export const maxOf = (room) => (room?.mode === 'pitch' ? PITCH_MAX : MODES[room?.mode]?.max || MAX_MEMBERS);
export const MAX_VIDEO = 4;                 // = everyone
export const PRESENT_MS = 40000;            // seen within this → present
export const HEARTBEAT_MS = 15000;
export const WRITE_GAP_MS = 3000;           // my state at most every 3 s
export const ROOM_LADDER_LEVEL = 2;         // the room's video starts at the 'low' step (180 kbps, ÷1.5, 12 fps)

const asMs = (v) => (v?.toMillis ? v.toMillis() : typeof v === 'number' ? v : null);

/** May `uid` join? (invited, open, not full, his sport can share the room's, the goal builds for his body, a friend of EVERY member). */
export function joinProblem(room, uid, friendsWith, { mySport = null, myGoals = null } = {}) {
  if (!room) return 'החדר לא נמצא';
  if (room.status === 'done') return 'החדר נסגר';
  if (room.members?.includes(uid)) return null;
  if (!room.invited?.includes(uid)) return 'לא הוזמנת לחדר הזה';
  if ((room.members?.length || 0) >= maxOf(room)) return `החדר מלא (עד ${maxOf(room)})`;
  if (room.sport && mySport && !sportsShare(room.sport, mySport)) return `החדר באימון ${sportLabel(room.sport)} — הענף שלך לא חולק איתו אימון`;
  if (room.goal && Array.isArray(myGoals) && !myGoals.includes(room.goal)) return 'מטרת החדר לא נבנית לאימון שלך — בקש מהמארח מטרה אחרת';
  const strangers = (room.members || []).filter(m => !friendsWith(m));
  if (strangers.length) return 'בחדר יש מי שאינו חבר מאושר שלך — בחדר כולם חברים של כולם';
  return null;
}

/** A new room: the host + up to 3 invited ACCEPTED friends, the SPORT + the GOAL chosen before the start. → { ok, doc } | { ok: false, reason } */
export function buildRoom({ host, invited = [], friendsOfHost = [], sport, goal, mode = 'group' }) {
  const list = [...new Set(invited)].filter(u => u && u !== host);
  if (!list.length) return { ok: false, reason: 'הזמן לפחות חבר אחד' };
  if (!MODES[mode]) return { ok: false, reason: 'בחר סוג אימון' };
  if (list.length > MODES[mode].max - 1) return { ok: false, reason: mode === 'pair' ? 'באימון זוגי מזמינים חבר אחד' : `עד ${MODES[mode].max - 1} חברים` };
  if (list.some(u => !friendsOfHost.includes(u))) return { ok: false, reason: 'אפשר להזמין רק חברים מאושרים' };
  if (!SPORT_MODES[sport]) return { ok: false, reason: 'בחר ענף' };
  if (!goal) return { ok: false, reason: 'בחר מטרה' };
  return { ok: true, doc: { host, members: [host], invited: list, status: 'lobby', sport, goal, mode } };
}

/** Is a member present now? */
export const isPresent = (m, now = Date.now()) => { const t = asMs(m?.lastSeen); return t != null && now - t <= PRESENT_MS; };

/** The members in joining order (the room's members list), with their state. */
export const ordered = (room, states = {}) => (room?.members || []).map((uid, i) => ({ uid, order: i, ...(states[uid] || {}) }));

/** The sports a room can be opened in by a host of `mode`: his own + the ones that share a workout with it (both ways). */
export function sportOptions(mode) {
  const m = SPORT_MODES[mode]; if (!m) return [];
  return [mode, ...m.coTraining.sameWorkoutWith.filter(x => x !== mode && SPORT_MODES[x]?.coTraining.sameWorkoutWith.includes(mode))];
}
/** Can a trainee of sport `b` train in a room of sport `a`? (the same, or the sport modes say they share a workout) */
export const sportsShare = (a, b) => a === b || (!!SPORT_MODES[a] && !!SPORT_MODES[b] && SPORT_MODES[a].coTraining.sameWorkoutWith.includes(b) && SPORT_MODES[b].coTraining.sameWorkoutWith.includes(a));

/** Who has video: everyone (the first MAX_VIDEO by joining order). */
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

/** MY member state — ONLY these fields ever leave the device (never pain / physio / medical; v2: no shared totals). */
export const STATE_FIELDS = Object.freeze(['name', 'ready', 'step', 'steps', 'reps', 'target', 'cap', 'capKind', 'paused', 'done', 'canDo', 'passes', 'received', 'warm', 'lastSeen']);
export function myState(fields) {
  const out = {};
  for (const k of STATE_FIELDS) if (fields[k] !== undefined) out[k] = fields[k];
  if (out.cap != null) out.cap = String(out.cap).slice(0, 200);
  if (out.paused != null) out.paused = !!out.paused;               // a pause carries no reason
  if (out.canDo != null) out.canDo = (Array.isArray(out.canDo) ? out.canDo : []).filter(x => typeof x === 'string').slice(0, 20);
  return out;
}

/** A presence line: "4 מתוך 5 מחוברים". */
export function presenceHe(room, states, now = Date.now()) {
  const ms = room?.members || [];
  return `${ms.filter(u => isPresent(states[u], now)).length} מתוך ${ms.length} מחוברים`;
}
