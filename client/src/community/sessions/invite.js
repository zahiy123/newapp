// ============================================================
// COMMUNITY 6.4 — TRAINING INVITATIONS between ACCEPTED friends (owner 2026-12-20). A pure state machine; the database
// rules (firestore.community.rules → communityInvites) enforce the same transitions.
//
// ⛔ IRON LAW: community only, behind the SESSIONS switch (off). Nothing here reads or writes solo training / game mode.
//
//   proposed ──(the invitee) accept ─────────────────────────→ scheduled
//            ──(the invitee) counter: another time ─→ countered ──(the inviter) accept → scheduled
//                                                         └──(the inviter) counter … (at most 3 counters in all)
//            ──(whose turn it is) decline ────────────→ declined
//   proposed / countered ──(the one WAITING) cancel = withdraw → cancelled
//   scheduled ──(either) cancel ──────────────────────────→ cancelled
//
// An invitation carries ONLY: who, when (UTC start + minutes + the inviter's time zone), the kind, the sport, a short
// clean note. Never pain, physio limits or any medical field (the rules: a whitelist of fields + no pain score in the note).
// ============================================================

import { textBlockReason } from '../model';
import { SPORT_IDS } from '../sports';

export const STATUS = Object.freeze({ PROPOSED: 'proposed', COUNTERED: 'countered', SCHEDULED: 'scheduled', DECLINED: 'declined', CANCELLED: 'cancelled' });
export const STATUS_HE = Object.freeze({ proposed: 'הזמנה ממתינה', countered: 'הוצע מועד אחר', scheduled: 'נקבע', declined: 'נדחה', cancelled: 'בוטל' });
export const MAX_COUNTERS = 3;
export const MIN_MINUTES = 15;
export const MAX_MINUTES = 120;
export const NOTE_MAX = 140;
export const MIN_LEAD_MS = 5 * 60000;              // at least 5 minutes ahead
export const MAX_AHEAD_MS = 90 * 86400000;         // at most 90 days ahead
const OPEN = new Set([STATUS.PROPOSED, STATUS.COUNTERED]);
const ALLOWED_FIELDS = ['from', 'to', 'status', 'turn', 'rounds', 'start', 'minutes', 'tz', 'kind', 'sport', 'note', 'lastBy'];

export const isOpen = (inv) => OPEN.has(inv?.status);
export const otherOf = (inv, uid) => (uid === inv.from ? inv.to : inv.from);

/** A proposed time: { start (UTC ms), minutes, tz } → null if fine, else a Hebrew reason. */
export function slotProblem({ start, minutes, tz } = {}, now = Date.now()) {
  if (!Number.isInteger(start)) return 'בחר תאריך ושעה';
  if (start < now + MIN_LEAD_MS) return 'המועד צריך להיות לפחות 5 דקות מעכשיו';
  if (start > now + MAX_AHEAD_MS) return 'אפשר לקבוע עד 90 יום קדימה';
  if (!Number.isInteger(minutes) || minutes < MIN_MINUTES || minutes > MAX_MINUTES) return `משך האימון: ${MIN_MINUTES}–${MAX_MINUTES} דקות`;
  if (typeof tz !== 'string' || !tz || tz.length > 64) return 'אזור הזמן חסר';
  return null;
}

/** A new invitation (the inviter → an ACCEPTED friend). → { ok, doc } | { ok: false, reason } */
export function buildInvite({ from, to, friendState, start, minutes, tz, sport = null, note = '' }, now = Date.now()) {
  if (!from || !to || from === to) return { ok: false, reason: 'בחר חבר' };
  if (friendState !== 'friends') return { ok: false, reason: 'אפשר להזמין רק חבר מאושר' };
  const bad = slotProblem({ start, minutes, tz }, now); if (bad) return { ok: false, reason: bad };
  const n = noteProblem(note); if (n) return { ok: false, reason: n };
  if (sport != null && !SPORT_IDS.includes(sport)) return { ok: false, reason: 'ענף לא מוכר' };
  const doc = { from, to, status: STATUS.PROPOSED, turn: to, rounds: 0, start, minutes, tz, kind: 'co_training', lastBy: from };
  if (sport) doc.sport = sport;
  if (note.trim()) doc.note = note.trim();
  return { ok: true, doc };
}
function noteProblem(note) {
  if (!note || (typeof note === 'string' && !note.trim())) return null;
  if (typeof note !== 'string' || note.length > NOTE_MAX) return `הערה עד ${NOTE_MAX} תווים`;
  return textBlockReason(note);
}

/** What THIS user may do now with the invitation. */
export function actionsFor(inv, uid, now = Date.now()) {
  if (!inv || (uid !== inv.from && uid !== inv.to)) return [];
  if (inv.status === STATUS.SCHEDULED) return inv.start + inv.minutes * 60000 > now ? ['calendar', 'cancel'] : [];
  if (!isOpen(inv)) return [];
  if (inv.turn === uid) return ['accept', ...(inv.rounds < MAX_COUNTERS ? ['counter'] : []), 'decline'];
  return ['cancel'];
}

/**
 * One response → the CHANGES to write ({ ok, changes }) or { ok: false, reason }. The same transitions the rules allow:
 * accept / counter / decline only by the one whose turn it is; cancel by the waiting one (an open invitation) or by either
 * (a scheduled one); a counter moves the turn to the other side and counts a round (at most 3).
 */
export function respond(inv, uid, action, { start, minutes, tz, note } = {}, now = Date.now()) {
  if (!actionsFor(inv, uid, now).includes(action) || action === 'calendar') return { ok: false, reason: 'הפעולה לא אפשרית עכשיו' };
  if (action === 'accept') return { ok: true, changes: { status: STATUS.SCHEDULED, lastBy: uid } };
  if (action === 'decline') return { ok: true, changes: { status: STATUS.DECLINED, lastBy: uid } };
  if (action === 'cancel') return { ok: true, changes: { status: STATUS.CANCELLED, lastBy: uid } };
  // counter: another time (+ optionally another length / a short note)
  const slot = { start, minutes: minutes ?? inv.minutes, tz: tz || inv.tz };
  const bad = slotProblem(slot, now); if (bad) return { ok: false, reason: bad };
  if (slot.start === inv.start && slot.minutes === inv.minutes) return { ok: false, reason: 'בחר מועד אחר' };
  const n = noteProblem(note); if (n) return { ok: false, reason: n };
  return { ok: true, changes: { status: STATUS.COUNTERED, turn: otherOf(inv, uid), rounds: inv.rounds + 1, ...slot, ...(note?.trim() ? { note: note.trim() } : {}), lastBy: uid } };
}

/** Apply changes locally (the same doc the database will hold) — never an unknown field. */
export const applyChanges = (inv, changes) => Object.fromEntries(Object.entries({ ...inv, ...changes }).filter(([k]) => ALLOWED_FIELDS.includes(k) || k === 'id'));

/** The time-overlap WARNING (a warning, not a block — the plan §5.1): my other open / scheduled invitations at the same time. */
export function overlapsWith(slot, invites, exceptId = null) {
  const a0 = slot.start; const a1 = slot.start + slot.minutes * 60000;
  return invites.filter(x => x.id !== exceptId && (isOpen(x) || x.status === STATUS.SCHEDULED))
    .filter(x => x.start < a1 && x.start + x.minutes * 60000 > a0);
}

/** IN-APP REMINDERS: my scheduled sessions starting within 24 h (the soonest first); 'now' from 10 min before to the end. */
export function remindersFor(invites, now = Date.now()) {
  return invites.filter(x => x.status === STATUS.SCHEDULED && x.start + x.minutes * 60000 > now && x.start - now <= 86400000)
    .sort((a, b) => a.start - b.start)
    .map(x => ({ id: x.id, start: x.start, minutesTo: Math.max(0, Math.round((x.start - now) / 60000)), now: x.start - now <= 10 * 60000 }));
}

/** How long until a time, in Hebrew ("בעוד 25 דקות" / "בעוד 3 שעות" / "עכשיו"). */
export function untilHe(minutesTo) {
  if (minutesTo <= 0) return 'עכשיו';
  if (minutesTo < 60) return `בעוד ${minutesTo} דקות`;
  const h = Math.round(minutesTo / 60); return h === 1 ? 'בעוד שעה' : `בעוד ${h} שעות`;
}
