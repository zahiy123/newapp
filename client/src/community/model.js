// ============================================================
// THE COMMUNITY — Stage 6.0: the data model + the privacy rules, as plain functions (owner 2026-12-20)
//
// ⛔ IRON LAW (PROJECT_MANIFEST.md, COMMUNITY_PLAN.md): the community is COMPLETELY SEPARATE from solo training and
// game mode — this folder imports nothing from them and nothing of theirs imports it. New Firestore collections only
// (communityProfiles, communityFriendships, communityShares, communityConversations, communityForumTopics,
// communityForumPosts); the database rules for them live in ./firestore.community.rules (the SAME checks as here —
// this file is the app's first line, the rules are the enforcement).
//
// PRIVACY: 4 levels — only me (the DEFAULT for everything) / one friend / my group / the forum (the whole community).
// AGE: 14+ only (from the age the user's own profile already holds); 14–17 = at most 'friend' (no public profile, no
// forum-level shares, forum posts only in moderated topics open to minors, held until a moderator approves).
// NEVER IN THE COMMUNITY: pain, the physiotherapist's notes / plans / limits, the anatomic scan, the per-rep images,
// any image / video data — every document is a WHITELIST of fields; anything else is refused.
// ============================================================

import { shareableFor, SPORT_MODES } from './sports.js';

export const PRIVACY = Object.freeze({ ONLY_ME: 'only_me', FRIEND: 'friend', GROUP: 'group', FORUM: 'forum' });
export const PRIVACY_LEVELS = Object.freeze([PRIVACY.ONLY_ME, PRIVACY.FRIEND, PRIVACY.GROUP, PRIVACY.FORUM]);
export const DEFAULT_PRIVACY = PRIVACY.ONLY_ME;
export const PRIVACY_LABELS = Object.freeze({
  only_me: { he: 'רק אני', en: 'Only me' },
  friend: { he: 'חבר אחד', en: 'One friend' },
  group: { he: 'הקבוצה שלי', en: 'My group' },
  forum: { he: 'הפורום — כל הקהילה', en: 'The forum — everyone' },
});

export const MIN_AGE = 14;
export const ADULT_AGE = 18;
export const AGE_BAND = Object.freeze({ MINOR: '14-17', ADULT: '18+' });
// the levels a 14–17-year-old may use (profile + shares)
export const MINOR_LEVELS = Object.freeze([PRIVACY.ONLY_ME, PRIVACY.FRIEND]);

/** The community age band from the profile's age: '18+' / '14-17' / null (under 14 or unknown → no community). */
export function ageBandOf(age) {
  const a = Number(age);
  if (!Number.isFinite(a) || a < MIN_AGE) return null;
  return a >= ADULT_AGE ? AGE_BAND.ADULT : AGE_BAND.MINOR;
}
/** The privacy levels allowed for this band. */
export const levelsFor = (band) => (band === AGE_BAND.ADULT ? PRIVACY_LEVELS : band === AGE_BAND.MINOR ? MINOR_LEVELS : []);

// ---- the whitelists (the rules hold the same lists) ----
export const PROFILE_FIELDS = Object.freeze(['displayName', 'sport', 'about', 'photoUrl', 'visibility', 'ageBand', 'createdAt', 'updatedAt']);
export const SHARE_FIELDS = Object.freeze(['owner', 'level', 'to', 'groupId', 'kind', 'payload', 'createdAt']);
export const SHARE_KINDS = Object.freeze(['progress_card', 'workout_done', 'text']);
// what a shared card may carry: counts and short words — never a body / pain / clinical / image field
export const PAYLOAD_FIELDS = Object.freeze(['title', 'text', 'minutes', 'workouts', 'streakWeeks', 'accuracyPct', 'sport', 'exercises', 'periodDays']);
export const SPORTS = Object.freeze(['football', 'footballAmputee', 'basketball', 'basketballWheelchair', 'tennis', 'tennisWheelchair', 'fitness', 'rehabSport', 'rehab']);
export const LIMITS = Object.freeze({ displayName: 40, about: 200, photoUrl: 500, payloadText: 280, title: 80, message: 1000, forumPost: 2000, exercises: 10 });

// words that mark a medical / private field anywhere in an object (the second line of defence: a deep scan)
const FORBIDDEN = /pain|physio|clinic|clinician|therap|scan|anatom|injur|diagnos|medical|constraint|limit(s|ation)|image|photo(?!Url$)|frame|snapshot|video|base64|repimage|dataurl/i;

/** Every key (deep) of an object that looks medical / private, e.g. ['payload.painLevel']. */
export function forbiddenKeys(obj, path = '') {
  const out = [];
  if (!obj || typeof obj !== 'object') return out;
  for (const [k, v] of Object.entries(obj)) {
    const p = path ? `${path}.${k}` : k;
    if (FORBIDDEN.test(k) && !(path === '' && k === 'photoUrl')) out.push(p);
    if (v && typeof v === 'object') out.push(...forbiddenKeys(v, p));
    if (typeof v === 'string' && /^data:/i.test(v)) out.push(`${p} (data:)`);
  }
  return out;
}

const str = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;

/**
 * A community profile to write: the user's own profile age decides the band; the visibility defaults to only me and
 * is capped for 14–17. Returns { ok, doc, errors }.
 */
export function buildProfile({ age, displayName, sport, about, photoUrl, visibility } = {}) {
  const errors = [];
  const ageBand = ageBandOf(age);
  if (!ageBand) errors.push('הקהילה פתוחה מגיל 14 ומעלה');
  if (!str(displayName, LIMITS.displayName)) errors.push(`שם תצוגה: 1–${LIMITS.displayName} תווים`);
  const vis = visibility || DEFAULT_PRIVACY;
  if (!PRIVACY_LEVELS.includes(vis)) errors.push('רמת פרטיות לא מוכרת');
  else if (ageBand && !levelsFor(ageBand).includes(vis)) errors.push('בגילאי 14–17 הפרופיל גלוי לכל היותר לחברים מאושרים');
  if (sport != null && !SPORTS.includes(sport)) errors.push('ענף לא מוכר');
  if (about != null && !(typeof about === 'string' && about.length <= LIMITS.about)) errors.push(`"על עצמי": עד ${LIMITS.about} תווים`);
  if (photoUrl != null && !(typeof photoUrl === 'string' && /^https:\/\//.test(photoUrl) && photoUrl.length <= LIMITS.photoUrl)) errors.push('תמונה: קישור https בלבד');
  const doc = { displayName: (displayName || '').trim(), visibility: vis, ageBand };
  if (sport != null) doc.sport = sport;
  if (about != null) doc.about = about;
  if (photoUrl != null) doc.photoUrl = photoUrl;
  return { ok: errors.length === 0, doc, errors };
}

/**
 * Something to share (a progress card / a finished workout / a short text): the level defaults to only me; a minor
 * may share only with himself / one friend; 'friend' needs the friend; the payload is a whitelist. Returns { ok, doc, errors }.
 */
export function buildShare({ owner, ageBand, level, to, groupId, kind, payload, sport } = {}) {
  const errors = [];
  const lvl = level || DEFAULT_PRIVACY;
  if (!owner) errors.push('אין משתמש');
  if (!PRIVACY_LEVELS.includes(lvl)) errors.push('רמת פרטיות לא מוכרת');
  else if (!levelsFor(ageBand).includes(lvl)) errors.push(ageBand ? 'בגילאי 14–17 משתפים רק עם עצמך או עם חבר מאושר' : 'הקהילה פתוחה מגיל 14 ומעלה');
  if (lvl === PRIVACY.FRIEND && !to) errors.push('לשיתוף עם חבר צריך לבחור חבר');
  if (lvl === PRIVACY.GROUP && !groupId) errors.push('לשיתוף עם קבוצה צריך לבחור קבוצה');
  if (!SHARE_KINDS.includes(kind)) errors.push('סוג שיתוף לא מוכר');
  const p = payload || {};
  for (const k of Object.keys(p)) if (!PAYLOAD_FIELDS.includes(k)) errors.push(`השדה "${k}" לא יכול להיות משותף`);
  // (6.1) the member's sport / mode may only NARROW what is shared — rehab: no exercise names, no sport
  if (sport != null) {
    if (!SPORT_MODES[sport]) errors.push('ענף לא מוכר');
    else for (const k of Object.keys(p)) if (PAYLOAD_FIELDS.includes(k) && !shareableFor(sport).includes(k)) errors.push(`ב${SPORT_MODES[sport].he} לא משתפים את "${k}"`);
  }
  const bad = forbiddenKeys(p);
  if (bad.length) errors.push(`מידע רפואי / פרטי לא משותף לעולם: ${bad.join(', ')}`);
  for (const k of ['text', 'title', 'sport']) if (p[k] != null && !(typeof p[k] === 'string' && p[k].length <= (k === 'title' ? LIMITS.title : LIMITS.payloadText))) errors.push(`"${k}" ארוך מדי`);
  // (6.2) no pain report / no file in a card's free text (the rules hold the same pattern)
  for (const k of ['text', 'title']) if (typeof p[k] === 'string' && p[k].trim()) { const why = textBlockReason(p[k]); if (why) errors.push(why); }
  for (const k of ['minutes', 'workouts', 'streakWeeks', 'accuracyPct', 'periodDays']) if (p[k] != null && !(typeof p[k] === 'number' && Number.isFinite(p[k]) && p[k] >= 0 && p[k] <= 100000)) errors.push(`"${k}" חייב להיות מספר`);
  if (p.exercises != null && !(Array.isArray(p.exercises) && p.exercises.length <= LIMITS.exercises && p.exercises.every(e => typeof e === 'string' && e.length <= 60))) errors.push('רשימת התרגילים לא תקינה');
  const doc = { owner, level: lvl, kind, payload: p };
  if (lvl === PRIVACY.FRIEND) doc.to = to;
  if (lvl === PRIVACY.GROUP) doc.groupId = groupId;
  return { ok: errors.length === 0, doc, errors };
}

/** The id of a friendship / a conversation between two users: the two uids, sorted, joined by '_'. */
export const pairId = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);

// ============================================================
// Stage 6.2 (owner 2026-12-20): friends, private messages, progress cards, the optional classification share
// ============================================================

// A PAIN REPORT or an embedded image never travels in a message / a card text (the rules hold the same patterns):
// "כאב 6", "כואב לי 7", "pain: 8" … and data: / base64 payloads. Pain stays with the trainee and his clinician.
const PAIN_SCORE = /(כאב|כואב|pain)[^0-9\n]{0,6}(10|[0-9])(?![0-9])/i;
const EMBEDDED = /(data:|base64,)/i;
/** Why a free text cannot be sent in the community (or null). */
export function textBlockReason(text) {
  if (typeof text !== 'string' || !text.trim()) return 'הודעה ריקה';
  if (EMBEDDED.test(text)) return 'אי אפשר לצרף קבצים או תמונות';
  if (PAIN_SCORE.test(text)) return 'דיווח על כאב לא נשלח בקהילה — הוא נשאר אצלך ואצל המטפל (חלון הכאב באימון)';
  return null;
}
export const MESSAGE_MAX = LIMITS.message;

/** A private message (only between accepted friends — the rules check the friendship). Returns { ok, doc, errors }. */
export function buildMessage({ from, text } = {}) {
  const errors = [];
  if (!from) errors.push('אין משתמש');
  const why = textBlockReason(text);
  if (why) errors.push(why);
  else if (text.length > LIMITS.message) errors.push(`עד ${LIMITS.message} תווים`);
  return { ok: errors.length === 0, doc: { from, text: typeof text === 'string' ? text.trim() : '' }, errors };
}

// the friend code: 6 characters without the confusing ones (0/O, 1/I/L)
const CODE_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const newFriendCode = (rand = Math.random) => Array.from({ length: 6 }, () => CODE_ABC[Math.floor(rand() * CODE_ABC.length)]).join('');
export const isFriendCode = (c) => typeof c === 'string' && /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/.test(c);

/** The state of a friendship for ME: 'none' | 'incoming' | 'outgoing' | 'friends' | 'blocked_by_me' | 'blocked_me'. */
export function friendshipState(f, me) {
  if (!f) return 'none';
  if (f.status === 'accepted') return 'friends';
  if (f.status === 'blocked') return f.blockedBy === me ? 'blocked_by_me' : 'blocked_me';
  return f.requestedBy === me ? 'outgoing' : 'incoming';
}

/**
 * The OPTIONAL classification share (the trainee's choice): 'hidden' = NOTHING is stored (the default); otherwise a
 * separate document with its own visibility (a 14–17 member: at most a friend). Returns { ok, doc|null, errors }.
 */
export function buildClassificationShare({ ageBand, visibility, cls } = {}) {
  if (!visibility || visibility === 'hidden') return { ok: true, doc: null, errors: [] };
  const errors = [];
  if (!PRIVACY_LEVELS.includes(visibility) || visibility === PRIVACY.ONLY_ME) errors.push('רמת שיתוף לא מוכרת');
  else if (!levelsFor(ageBand).includes(visibility)) errors.push(ageBand ? 'בגילאי 14–17 משתפים את הסיווג רק עם חברים מאושרים' : 'הקהילה פתוחה מגיל 14 ומעלה');
  if (!cls?.key || !cls?.he) errors.push('אין סיווג');
  return { ok: errors.length === 0, doc: errors.length ? null : { visibility, key: String(cls.key).slice(0, 60), label: String(cls.he).slice(0, 120) }, errors };
}
