// THE COMMUNITY's database layer (Stage 6.0) — NEW collections only; every write passes model.js first (the database
// rules — firestore.community.rules — enforce the same). Nothing runs while the COMMUNITY switch is off.
import { db } from '../services/firebase';
import { doc, getDoc, setDoc, updateDoc, addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { communityOn, COMMUNITY_FLAGS } from './flags';
import { buildInvite, respond } from './sessions/invite';
import { buildPost, buildReply, buildReport } from './forum/forum';
import { authFetch, apiUrl } from '../utils/api';
import { buildProfile, buildShare, pairId, ageBandOf } from './model';
import { getDocs, deleteDoc, query, where, orderBy, limit as qLimit } from 'firebase/firestore';
import { newFriendCode, isFriendCode, buildMessage, buildClassificationShare, friendshipState } from './model';
import { progressFromWorkouts, cardPayload } from './progress';
import { classify } from './classification';

const off = () => new Error('הקהילה כבויה (מתג COMMUNITY)');

/** The user's community profile, or null (no community profile yet). */
export async function getCommunityProfile(uid) {
  if (!communityOn()) throw off();
  const s = await getDoc(doc(db, 'communityProfiles', uid));
  return s.exists() ? s.data() : null;
}

/** Create / update the community profile — the band from the user's own profile age; the visibility defaults to only me. */
export async function saveCommunityProfile(uid, userProfile, fields) {
  if (!communityOn()) throw off();
  const r = buildProfile({ age: userProfile?.age, ...fields });
  if (!r.ok) return r;
  const prev = await getDoc(doc(db, 'communityProfiles', uid));
  await setDoc(doc(db, 'communityProfiles', uid), { ...r.doc, ...(prev.exists() ? { updatedAt: serverTimestamp() } : { createdAt: serverTimestamp() }) }, { merge: false });
  return r;
}

/** Share a progress card / a finished workout / a short text (only me unless chosen otherwise). */
export async function share(uid, userProfile, { level, to, groupId, kind, payload, sport }) {
  if (!communityOn()) throw off();
  const r = buildShare({ owner: uid, ageBand: ageBandOf(userProfile?.age), level, to, groupId, kind, payload, sport });
  if (!r.ok) return r;
  const ref = await addDoc(collection(db, 'communityShares'), { ...r.doc, createdAt: serverTimestamp() });
  return { ...r, id: ref.id };
}

/** A friend request (pending until the other side accepts). */
export async function requestFriend(uid, otherUid) {
  if (!communityOn()) throw off();
  const [a, b] = uid < otherUid ? [uid, otherUid] : [otherUid, uid];
  await setDoc(doc(db, 'communityFriendships', pairId(uid, otherUid)), { a, b, requestedBy: uid, status: 'pending', createdAt: serverTimestamp() });
}
export async function acceptFriend(uid, otherUid) {
  if (!communityOn()) throw off();
  await updateDoc(doc(db, 'communityFriendships', pairId(uid, otherUid)), { status: 'accepted', updatedAt: serverTimestamp() });
}
export async function blockUser(uid, otherUid) {
  if (!communityOn()) throw off();
  await updateDoc(doc(db, 'communityFriendships', pairId(uid, otherUid)), { status: 'blocked', blockedBy: uid, updatedAt: serverTimestamp() });
}

// ============================================================
// Stage 6.2 (owner 2026-12-20): friends, private messages, progress cards, the optional classification share
// ============================================================


/** My friend code (made once, kept in my community profile's code doc). */
export async function ensureFriendCode(uid) {
  if (!communityOn()) throw off();
  const mine = await getDocs(query(collection(db, 'communityFriendCodes'), where('uid', '==', uid)));
  const own = mine.docs.find(d => d.data()?.uid === uid);
  if (own) return own.id;
  for (let i = 0; i < 5; i++) {
    const code = newFriendCode();
    const ex = await getDoc(doc(db, 'communityFriendCodes', code));
    if (!ex.exists()) { await setDoc(doc(db, 'communityFriendCodes', code), { uid, createdAt: serverTimestamp() }); return code; }
  }
  throw new Error('לא הצלחתי ליצור קוד — נסה שוב');
}

/** A friend request by the friend's code. Returns { ok, error }. */
export async function requestFriendByCode(uid, code) {
  if (!communityOn()) throw off();
  const c = String(code || '').trim().toUpperCase();
  if (!isFriendCode(c)) return { ok: false, error: 'קוד חבר: 6 תווים' };
  const s = await getDoc(doc(db, 'communityFriendCodes', c));
  if (!s.exists()) return { ok: false, error: 'לא נמצא חבר עם הקוד הזה' };
  const other = s.data().uid;
  if (other === uid) return { ok: false, error: 'זה הקוד שלך' };
  const f = await getDoc(doc(db, 'communityFriendships', pairId(uid, other)));
  const st = friendshipState(f.exists() ? f.data() : null, uid);
  if (st !== 'none') return { ok: false, error: { friends: 'אתם כבר חברים', outgoing: 'כבר שלחת בקשה', incoming: 'הוא כבר שלח לך בקשה — אשר אותה', blocked_by_me: 'חסמת את המשתמש הזה', blocked_me: 'לא ניתן לשלוח בקשה' }[st] };
  await requestFriend(uid, other);
  return { ok: true };
}

/** Decline an incoming request / cancel my own / remove a friend / lift MY block — the friendship doc is deleted. */
export async function removeFriendship(uid, otherUid) {
  if (!communityOn()) throw off();
  await deleteDoc(doc(db, 'communityFriendships', pairId(uid, otherUid)));
}

/** My friendships, each with its state for me + the other member's public profile (when its visibility allows). */
export async function listFriendships(uid) {
  if (!communityOn()) throw off();
  const [qa, qb] = await Promise.all([
    getDocs(query(collection(db, 'communityFriendships'), where('a', '==', uid))),
    getDocs(query(collection(db, 'communityFriendships'), where('b', '==', uid))),
  ]);
  const seen = new Map();
  for (const d of [...qa.docs, ...qb.docs]) { const f = d.data(); if (f && (f.a === uid || f.b === uid)) seen.set(d.id, f); }
  const out = [];
  for (const f of seen.values()) {
    const other = f.a === uid ? f.b : f.a;
    let profile = null; try { const p = await getDoc(doc(db, 'communityProfiles', other)); profile = p.exists() ? p.data() : null; } catch { /* not visible to me */ }
    let cls = null; try { const c = await getDoc(doc(db, 'communityClassifications', other)); cls = c.exists() ? c.data() : null; } catch { /* not shared with me */ }
    out.push({ uid: other, state: friendshipState(f, uid), name: profile?.displayName || 'חבר', sport: profile?.sport || null, band: profile?.ageBand || null, classification: cls?.label || null });
  }
  return out;
}

/** Send a private message to an ACCEPTED friend (no pain report, no file — model + rules). */
export async function sendMessage(uid, friendUid, text) {
  if (!communityOn()) throw off();
  const r = buildMessage({ from: uid, text });
  if (!r.ok) return r;
  await addDoc(collection(db, 'communityConversations', pairId(uid, friendUid), 'messages'), { ...r.doc, createdAt: serverTimestamp() });
  return r;
}
export async function listMessages(uid, friendUid, n = 50) {
  if (!communityOn()) throw off();
  const s = await getDocs(query(collection(db, 'communityConversations', pairId(uid, friendUid), 'messages'), orderBy('createdAt', 'asc'), qLimit(n)));
  const t = (m) => (m.createdAt?.toMillis ? m.createdAt.toMillis() : 0);
  return s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => t(a) - t(b));
}

/** The progress card from MY finished workouts (read-only) — its payload, for my sport. */
export async function myProgressCard(uid, userProfile, { days = 28 } = {}) {
  if (!communityOn()) throw off();
  const s = await getDocs(collection(db, 'users', uid, 'workouts'));
  const stats = progressFromWorkouts(s.docs.map(d => d.data()), { days });
  return { stats, payload: cardPayload(stats, { sport: classify(userProfile || {}).mode }) };
}

/** The OPTIONAL classification share: 'hidden' deletes it (nothing stored); else stored at that level. */
export async function setClassificationShare(uid, userProfile, visibility) {
  if (!communityOn()) throw off();
  const r = buildClassificationShare({ ageBand: ageBandOf(userProfile?.age), visibility, cls: classify(userProfile || {}) });
  if (!r.ok) return r;
  if (!r.doc) { await deleteDoc(doc(db, 'communityClassifications', uid)); return r; }
  await setDoc(doc(db, 'communityClassifications', uid), { ...r.doc, updatedAt: serverTimestamp() });
  return r;
}
export async function getClassificationShare(uid) {
  if (!communityOn()) throw off();
  const s = await getDoc(doc(db, 'communityClassifications', uid));
  return s.exists() ? s.data().visibility : 'hidden';
}

// ============================================================
// Stage 6.4 (owner 2026-12-20): TRAINING INVITATIONS between accepted friends — behind the SESSIONS switch (off).
// Every write passes sessions/invite.js first; the rules (communityInvites) enforce the same transitions.
// ============================================================

export const sessionsOn = () => communityOn() && COMMUNITY_FLAGS.SESSIONS === true;
const sessionsOff = () => new Error('הזימון כבוי (מתג SESSIONS)');

/** Invite an ACCEPTED friend to a co-training at a time. → { ok, id } | { ok: false, reason } */
export async function sendInvite(uid, { to, friendState, start, minutes, tz, sport, note }) {
  if (!sessionsOn()) throw sessionsOff();
  const r = buildInvite({ from: uid, to, friendState, start, minutes, tz, sport, note });
  if (!r.ok) return r;
  const ref = await addDoc(collection(db, 'communityInvites'), { ...r.doc, createdAt: serverTimestamp() });
  return { ok: true, id: ref.id };
}

/** Accept / counter (another time) / decline / cancel. → { ok } | { ok: false, reason } */
export async function respondToInvite(uid, inv, action, opts = {}) {
  if (!sessionsOn()) throw sessionsOff();
  const r = respond(inv, uid, action, opts);
  if (!r.ok) return r;
  await updateDoc(doc(db, 'communityInvites', inv.id), { ...r.changes, updatedAt: serverTimestamp() });
  return { ok: true };
}

/** My invitations (sent + received), the soonest first. */
export async function listInvites(uid) {
  if (!sessionsOn()) throw sessionsOff();
  const [qa, qb] = await Promise.all([
    getDocs(query(collection(db, 'communityInvites'), where('from', '==', uid))),
    getDocs(query(collection(db, 'communityInvites'), where('to', '==', uid))),
  ]);
  const seen = new Map();
  for (const d of [...qa.docs, ...qb.docs]) { const x = d.data(); if (x && (x.from === uid || x.to === uid)) seen.set(d.id, { id: d.id, ...x }); }
  return [...seen.values()].sort((a, b) => a.start - b.start);
}

// ============================================================
// Stage 6.3 (owner 2026-12-20): THE FORUM — behind the COMMUNITY_FORUM switch (off). Every write passes forum/forum.js
// first; the rules (communityForum*) enforce the same (text only, never pain / medical, 14–17 limits).
// ============================================================
export const forumOn = () => communityOn() && COMMUNITY_FLAGS.COMMUNITY_FORUM === true;
const forumOff = () => new Error('הפורום כבוי (מתג COMMUNITY_FORUM)');
const ms = (v) => (v?.toMillis ? v.toMillis() : typeof v === 'number' ? v : 0);
const withId = (d) => ({ id: d.id, ...d.data() });

/** The server-made topics. */
export async function listTopics() {
  if (!forumOn()) throw forumOff();
  const s = await getDocs(collection(db, 'communityForumTopics'));
  return s.docs.map(withId).sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
}
export async function getTopic(id) {
  if (!forumOn()) throw forumOff();
  const s = await getDoc(doc(db, 'communityForumTopics', id));
  return s.exists() ? { id, ...s.data() } : null;
}
/** A topic's approved posts (a minor: only the minors' ones) + my own held ones — the newest first. */
export async function listPosts(uid, topicId, band) {
  if (!forumOn()) throw forumOff();
  const minor = band !== '18+';
  const approvedQ = minor
    ? query(collection(db, 'communityForumPosts'), where('topicId', '==', topicId), where('approved', '==', true), where('minorsOk', '==', true))
    : query(collection(db, 'communityForumPosts'), where('topicId', '==', topicId), where('approved', '==', true));
  const [a, mine] = await Promise.all([getDocs(approvedQ), getDocs(query(collection(db, 'communityForumPosts'), where('author', '==', uid)))]);
  const seen = new Map();
  for (const d of [...a.docs, ...mine.docs]) {
    const x = withId(d);
    if (x.topicId === topicId && (x.author === uid || (x.approved === true && (!minor || x.minorsOk === true)))) seen.set(x.id, x);
  }
  return [...seen.values()].sort((x, y) => ms(y.createdAt) - ms(x.createdAt));
}
/** A post's approved replies (+ my own held ones) — the oldest first. */
export async function listReplies(uid, postId, band) {
  if (!forumOn()) throw forumOff();
  const minor = band !== '18+';
  const approvedQ = minor
    ? query(collection(db, 'communityForumReplies'), where('postId', '==', postId), where('approved', '==', true), where('minorsOk', '==', true))
    : query(collection(db, 'communityForumReplies'), where('postId', '==', postId), where('approved', '==', true));
  const [a, mine] = await Promise.all([getDocs(approvedQ), getDocs(query(collection(db, 'communityForumReplies'), where('author', '==', uid)))]);
  const seen = new Map();
  for (const d of [...a.docs, ...mine.docs]) {
    const x = withId(d);
    if (x.postId === postId && (x.author === uid || (x.approved === true && (!minor || x.minorsOk === true)))) seen.set(x.id, x);
  }
  return [...seen.values()].sort((x, y) => ms(x.createdAt) - ms(y.createdAt));
}
/** Write a post (my community name; my classification only if I share it at the forum level and ask). */
export async function createPost(uid, { topic, band, title, text, showClass }) {
  if (!forumOn()) throw forumOff();
  const me = await getCommunityProfile(uid);
  let classShare = null;
  if (showClass) { try { const c = await getDoc(doc(db, 'communityClassifications', uid)); classShare = c.exists() ? c.data() : null; } catch { classShare = null; } }
  const r = buildPost({ author: uid, authorName: me?.displayName, topicId: topic.id, topic, band, title, text, classShare, showClass });
  if (!r.ok) return r;
  const ref = await addDoc(collection(db, 'communityForumPosts'), { ...r.doc, createdAt: serverTimestamp() });
  return { ok: true, id: ref.id, held: !r.doc.approved };
}
export async function createReply(uid, { post, topic, band, text }) {
  if (!forumOn()) throw forumOff();
  const me = await getCommunityProfile(uid);
  const r = buildReply({ author: uid, authorName: me?.displayName, post, postId: post.id, topic, band, text });
  if (!r.ok) return r;
  const ref = await addDoc(collection(db, 'communityForumReplies'), { ...r.doc, createdAt: serverTimestamp() });
  return { ok: true, id: ref.id, held: !r.doc.approved };
}
export async function deleteForumItem(kind, id) {
  if (!forumOn()) throw forumOff();
  await deleteDoc(doc(db, kind === 'reply' ? 'communityForumReplies' : 'communityForumPosts', id));
}
/** "Well done" (one per member per post) — toggles. → the new count + mine. */
export async function toggleKudos(uid, postId) {
  if (!forumOn()) throw forumOff();
  const ref = doc(db, 'communityForumKudos', `${postId}_${uid}`);
  const s = await getDoc(ref);
  if (s.exists()) await deleteDoc(ref); else await setDoc(ref, { who: uid, postId, createdAt: serverTimestamp() });
  return kudosOf(uid, postId);
}
export async function kudosOf(uid, postId) {
  if (!forumOn()) throw forumOff();
  const s = await getDocs(query(collection(db, 'communityForumKudos'), where('postId', '==', postId)));
  const list = s.docs.map(d => d.data()).filter(k => k.postId === postId);
  return { count: list.length, mine: list.some(k => k.who === uid) };
}
/** Report a post / a reply to the moderator. */
export async function reportForumItem(uid, kind, targetId, reason) {
  if (!forumOn()) throw forumOff();
  const r = buildReport({ reporter: uid, kind, targetId, reason });
  if (!r.ok) return r;
  await addDoc(collection(db, 'communityForumReports'), { ...r.doc, createdAt: serverTimestamp() });
  return { ok: true };
}

// ============================================================
// Stage 6.3 (owner 2026-12-21): THE MODERATOR — the server decides (server/routes/communityModeration.js: a verified
// token + ADMIN_EMAILS, fail closed); behind the MODERATION switch (off). The author's notices: read / dismiss here.
// ============================================================
export const moderationOn = () => forumOn() && COMMUNITY_FLAGS.MODERATION === true;
const MOD_ERRORS = { not_moderator: 'המסך הזה למנחה בלבד', auth_required: 'צריך להתחבר', auth_not_configured: 'השרת לא מוגדר לאימות — המסך סגור', moderation_off: 'המודרציה כבויה בשרת', already_approved: 'כבר אושר', already_resolved: 'הדיווח כבר טופל', not_found: 'כבר לא קיים' };
async function modCall(method, path, body) {
  if (!moderationOn()) throw new Error('המודרציה כבויה (מתג MODERATION)');
  let res;
  try { res = await authFetch(apiUrl(`/api/community/moderation${path}`), { method, ...(body ? { body: JSON.stringify(body) } : {}) }); } catch { return { ok: false, reason: 'אין חיבור לשרת' }; }
  const j = await res.json().catch(() => ({}));
  return res.ok ? { ok: true, ...j } : { ok: false, status: res.status, reason: MOD_ERRORS[j.error] || 'שגיאה בשרת' };
}
export const moderationQueue = () => modCall('GET', '/queue');
export const moderationApprove = (kind, id) => modCall('POST', '/approve', { kind, id });
export const moderationReject = (kind, id, reason) => modCall('POST', '/reject', { kind, id, reason });
export const moderationResolveReport = (id, action, reason) => modCall('POST', '/reports/resolve', { id, action, reason });

/** My notices from the moderator (a rejected / removed post or reply + why — never the text). */
export async function listNotices(uid) {
  if (!forumOn()) throw forumOff();
  const s = await getDocs(collection(db, 'communityNotices', uid, 'items'));
  return s.docs.map(withId).sort((a, b) => ms(b.at) - ms(a.at));
}
export async function dismissNotice(uid, id) {
  if (!forumOn()) throw forumOff();
  await deleteDoc(doc(db, 'communityNotices', uid, 'items', id));
}
