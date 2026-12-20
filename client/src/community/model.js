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
  for (const k of ['minutes', 'workouts', 'streakWeeks', 'accuracyPct', 'periodDays']) if (p[k] != null && !(typeof p[k] === 'number' && Number.isFinite(p[k]) && p[k] >= 0 && p[k] <= 100000)) errors.push(`"${k}" חייב להיות מספר`);
  if (p.exercises != null && !(Array.isArray(p.exercises) && p.exercises.length <= LIMITS.exercises && p.exercises.every(e => typeof e === 'string' && e.length <= 60))) errors.push('רשימת התרגילים לא תקינה');
  const doc = { owner, level: lvl, kind, payload: p };
  if (lvl === PRIVACY.FRIEND) doc.to = to;
  if (lvl === PRIVACY.GROUP) doc.groupId = groupId;
  return { ok: errors.length === 0, doc, errors };
}

/** The id of a friendship / a conversation between two users: the two uids, sorted, joined by '_'. */
export const pairId = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
