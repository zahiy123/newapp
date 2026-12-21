// ============================================================
// COMMUNITY 6.3 — THE FORUM (owner 2026-12-20): a basic, SAFE forum for the whole community. Behind COMMUNITY_FORUM (off).
//
// ⛔ IRON LAW: community only — nothing of solo training / game mode is read or written.
//   • topics are made by the server (the owner as moderator) — by sport / track; members write POSTS and REPLIES, TEXT ONLY
//     (no file, image, embedded data or HTML), "well done" (kudos), and REPORTS (to the moderator)
//   • NO offensive language (curses / insults / slurs, Hebrew + English — OFFENSIVE_SRC, the same in the rules)
//   • NEVER pain or medical in the forum: a personal pain report, a pain score, physiotherapist limits / instructions, a
//     diagnosis, surgery or medication of one's own are refused — here AND by the database rules (the SAME patterns:
//     MEDICAL_SRC / MEDIA_SRC appear verbatim in firestore.community.rules; a test checks it)
//   • 14–17: posts / replies ONLY in moderated topics open to minors, always held until the moderator approves; they read
//     only those topics; the classification is NEVER shown next to a minor's post (an adult: only if he shares it at the
//     forum level — 6.2's optional classification share)
// (a text filter is a safety net, not a guarantee — the report button + the moderator are the second line)
// ============================================================

import { textBlockReason } from '../model';

export const POST_MAX = 2000;
export const TITLE_MAX = 80;
export const REPLY_MAX = 1000;
export const REPORT_REASONS = Object.freeze({ offensive: 'פוגעני', medical: 'מידע רפואי או כאב', spam: 'ספאם', other: 'אחר' });

// a personal pain report / physio limits / a diagnosis, surgery or medication of one's own (Hebrew + English)
export const MEDICAL_SRC = 'כואב לי|כואבת לי|יש לי כאב|סובל מכאב|סובלת מכאב|כאבים שלי|הפיזיותרפיסט שלי|הפיזיותרפיסטית שלי|הפיזיו שלי|המטפל שלי אסר|המטפלת שלי אסרה|המגבלה שלי|המגבלות שלי|אסור לי לכופף|אסור לי להעמיס|אובחנתי|האבחנה שלי|עברתי ניתוח|הניתוח שלי|התרופות שלי|אני לוקח תרופ|אני לוקחת תרופ|אני לוקח כדור|אני לוקחת כדור|הסריקה שלי|[Mm]y pain|[Mm]y physio|[Mm]y diagnosis|[Mm]y surgery|[Mm]y medication|[Ii]t hurts|in pain';
// OFFENSIVE LANGUAGE (6.3, the owner): a basic list of curses / insults / slurs (incl. disability slurs), Hebrew + English.
// Matched on the LOWER-CASED text as whole words (an explicit boundary — \b does not work for Hebrew; a Hebrew word may
// carry up to two prefix letters ו/ה/ש/ב/ל/כ/מ), so 'תמותה' / 'כוס' / 'shitake' are not caught. No backslash: the same text is
// copied verbatim into the rules (lower() + matches there). A basic net — reports + the moderator stay the second line.
export const OFFENSIVE_SRC = '(^|[^א-ת])[והשבלכמ]{0,2}(זונה|זונות|שרמוטה|שרמוטות|כוס אמא|כוס אמק|כוס אמך|כוסאמק|כוסעמק|כוס עמק|מניאק|מניאקית|מניאקים|חרא|חארה|תזדיין|תזדייני|תזדיינו|מזדיין|מפגר|מפגרת|מפגרים|דביל|דבילית|דבילים|אידיוט|אידיוטית|אידיוטים|טמבל|סתום תפה|סתמי תפה|תמות|תמותי|לך תמות|נכה מסכן|נכה מעפן|קוקסינל|הומו מסריח|ערבי מסריח|יהודי מסריח)([^א-ת]|$)|(^|[^a-z])(fuck|fucking|fucker|fucked|f[*]ck|motherfucker|shit|shitty|bullshit|bitch|bitches|cunt|asshole|bastard|dickhead|retard|retarded|cripple|faggot|fag|nigger|nigga|whore|slut|moron|idiot|kys|kill yourself|go die)([^a-z]|$)';
// an attachment by another way: HTML / an embedded media or document link
export const MEDIA_SRC = '<[a-zA-Z/]|https?://[^ ]+[.](png|jpg|jpeg|gif|webp|heic|mp4|mov|avi|pdf|doc|docx)';
const MEDICAL = new RegExp(MEDICAL_SRC, 's');
const OFFENSIVE = new RegExp(OFFENSIVE_SRC, 's');
/** Offensive language? (the lower-cased text, whole words — the same as the rules). */
export const isOffensive = (text) => typeof text === 'string' && OFFENSIVE.test(text.toLowerCase());
const MEDIA = new RegExp(MEDIA_SRC, 's');

/** A forum text → null if fine, else a Hebrew reason. */
export function forumTextProblem(text, max = POST_MAX) {
  if (typeof text !== 'string' || !text.trim()) return 'כתוב משהו';
  if (text.length > max) return `עד ${max} תווים`;
  const base = textBlockReason(text); if (base) return base;          // a pain score / an embedded file (6.2)
  if (MEDIA.test(text)) return 'בפורום אפשר לכתוב טקסט בלבד, בלי קבצים, תמונות או קוד';
  if (isOffensive(text)) return 'השפה הזאת לא מתאימה לקהילה. נסח בלי קללות, עלבונות או כינויי גנאי';
  if (MEDICAL.test(text)) return 'מידע רפואי או כאב אישי לא נכתבים בפורום. שאל את המטפל שלך, או כתוב את השאלה בלי פרטים אישיים';
  return null;
}

/** May this member write in this topic? (the band from his community profile) */
export function canPostIn(topic, band) {
  if (!topic) return false;
  if (band === '18+') return true;
  return band === '14-17' && topic.minorsAllowed === true && topic.moderated === true;
}
/** The topics this member sees: a 14–17 member only the moderated topics open to minors. */
export const visibleTopics = (topics, band) => topics.filter(t => band === '18+' || (t.minorsAllowed === true && t.moderated === true));

/** Held for the moderator? A minor always; anyone in a moderated topic. */
export const heldFor = (topic, band) => band !== '18+' || topic?.moderated === true;

/** The classification label next to MY post: only an adult who shares it at the forum level (6.2), and only if he asks. */
export function classLabelFor({ band, classShare, show }) {
  return show && band === '18+' && classShare?.visibility === 'forum' && typeof classShare.label === 'string' ? classShare.label : null;
}

/** A new post (a thread). → { ok, doc } | { ok: false, reason } */
export function buildPost({ author, authorName, topicId, topic, band, title = '', text, classShare = null, showClass = false }) {
  if (!author || !authorName) return { ok: false, reason: 'צריך פרופיל קהילה' };
  if (!canPostIn(topic, band)) return { ok: false, reason: band === '14-17' ? 'בגיל 14–17 כותבים רק בנושאים המפוקחים לנוער' : 'אי אפשר לכתוב בנושא הזה' };
  const t = title.trim();
  if (t) { if (t.length > TITLE_MAX) return { ok: false, reason: `כותרת עד ${TITLE_MAX} תווים` }; const p = forumTextProblem(t, TITLE_MAX); if (p) return { ok: false, reason: p }; }
  const p = forumTextProblem(text, POST_MAX); if (p) return { ok: false, reason: p };
  const doc = { author, authorName, topicId, text: text.trim(), approved: !heldFor(topic, band), minorsOk: topic.minorsAllowed === true };
  if (t) doc.title = t;
  const label = classLabelFor({ band, classShare, show: showClass }); if (label) doc.classLabel = label;
  return { ok: true, doc };
}

/** A reply to a VISIBLE post. → { ok, doc } | { ok: false, reason } */
export function buildReply({ author, authorName, post, postId, topic, band, text }) {
  if (!author || !authorName) return { ok: false, reason: 'צריך פרופיל קהילה' };
  if (!post || post.approved !== true) return { ok: false, reason: 'אפשר להגיב רק לפוסט שאושר' };
  if (!canPostIn(topic, band)) return { ok: false, reason: 'בגיל 14–17 מגיבים רק בנושאים המפוקחים לנוער' };
  const p = forumTextProblem(text, REPLY_MAX); if (p) return { ok: false, reason: p };
  return { ok: true, doc: { author, authorName, postId, topicId: post.topicId, text: text.trim(), approved: !heldFor(topic, band), minorsOk: post.minorsOk === true } };
}

/** A report to the moderator. */
export function buildReport({ reporter, kind, targetId, reason }) {
  if (!reporter || !['post', 'reply'].includes(kind) || !targetId || !REPORT_REASONS[reason]) return { ok: false, reason: 'דיווח לא תקין' };
  return { ok: true, doc: { reporter, kind, targetId, reason } };
}

/** The moderator's rejection reasons — the SAME keys + Hebrew as the server (server/routes/communityModeration.js REJECT_REASONS; a test checks it). */
export const MOD_REASONS = Object.freeze({
  offensive: 'שפה פוגענית', medical: 'מידע רפואי או כאב אישי', personal_info: 'פרטים אישיים', spam: 'ספאם או פרסומת',
  off_topic: 'לא קשור לנושא', other: 'לא מתאים לקהילה',
});
export const TEEN_TARGET_HOURS = 24;
/** "the 24-hour target": time left / overdue, in Hebrew. */
export function dueHe(dueAt, now = Date.now()) {
  const h = Math.round((dueAt - now) / 3600000);
  return dueAt <= now ? `באיחור של ${Math.max(1, -h)} שעות מיעד ה-24 שעות` : `נשארו ${Math.max(1, h)} שעות ליעד`;
}
