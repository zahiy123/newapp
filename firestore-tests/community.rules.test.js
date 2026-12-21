// THE COMMUNITY's rules (Stage 6.0, owner 2026-12-20) on the emulator — run: npm run test:community (in firestore-tests/)
// The community block (client/src/community/firestore.community.rules) is MERGED IN MEMORY into the app's own
// firestore.rules — the file on disk is not changed. Two proofs:
//   1. the EXISTING paths behave exactly as before (the same checks as rules.test.js, now on the merged rules)
//   2. the community: age 14+, the 4 privacy levels (only me by default), 14–17 limited to friends / the moderated
//      forum, medical data never written, messages only between accepted friends
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, addDoc } from 'firebase/firestore';

const base = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
const community = readFileSync(new URL('../client/src/community/firestore.community.rules', import.meta.url), 'utf8');
// insert the block inside `match /databases/{database}/documents { … }` — before its last two closing braces
const cut = base.lastIndexOf('}', base.lastIndexOf('}') - 1);
const merged = base.slice(0, cut) + community + '\n  ' + base.slice(cut);

let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-community', firestore: { rules: merged, host: '127.0.0.1', port: 8085 } });
});
after(async () => { await env.cleanup(); });
const seed = async (fn) => env.withSecurityRulesDisabled(async (ctx) => fn(ctx.firestore()));
beforeEach(async () => {
  await env.clearFirestore();
  await seed(async (db) => {
    // the app's own data (the existing paths)
    await setDoc(doc(db, 'users/alice'), { name: 'Alice', age: 30 });
    await setDoc(doc(db, 'users/alice/workouts/w1'), { reps: 10 });
    await setDoc(doc(db, 'users/alice/painLog/p1'), { level: 4 });
    await setDoc(doc(db, 'users/alice/clinicalConstraints/c1'), { knee: 90 });
    await setDoc(doc(db, 'assignments/pt_alice'), { clinicianId: 'pt', traineeId: 'alice', status: 'active' });
    await setDoc(doc(db, 'users/bob'), { age: 25 });
    await setDoc(doc(db, 'users/teen'), { age: 15 });
    await setDoc(doc(db, 'users/teen2'), { age: 16 });
    await setDoc(doc(db, 'users/kid'), { age: 12 });
    await setDoc(doc(db, 'users/noage'), { name: 'x' });
  });
});
const as = (uid) => env.authenticatedContext(uid).firestore();
const profile = (extra = {}) => ({ displayName: 'Test', visibility: 'only_me', ageBand: '18+', ...extra });
async function members(...pairs) {          // [uid, band, visibility]
  await seed(async (db) => { for (const [uid, band, vis] of pairs) await setDoc(doc(db, `communityProfiles/${uid}`), { displayName: uid, ageBand: band, visibility: vis || 'only_me' }); });
}
async function friends(a, b, status = 'accepted') {
  const [x, y] = a < b ? [a, b] : [b, a];
  await seed(async (db) => setDoc(doc(db, `communityFriendships/${x}_${y}`), { a: x, b: y, requestedBy: a, status }));
}

// ---------- 1. the existing paths — unchanged ----------
test('EXISTING: a trainee reads + writes his own data (every collection the app uses)', async () => {
  const db = as('alice');
  await assertSucceeds(getDoc(doc(db, 'users/alice')));
  await assertSucceeds(setDoc(doc(db, 'users/alice'), { name: 'A' }, { merge: true }));
  for (const sub of ['workouts', 'painLog', 'games', 'coachNotebook', 'anatomic_data', 'validationReps', 'gameLinks']) {
    await assertSucceeds(addDoc(collection(db, `users/alice/${sub}`), { x: 1 }));
    await assertSucceeds(getDocs(collection(db, `users/alice/${sub}`)));
  }
});
test('EXISTING: nobody reads another user; the clinician\'s collections are read-only; the portal is server-only', async () => {
  await assertFails(getDoc(doc(as('bob'), 'users/alice')));
  await assertFails(getDoc(doc(as('bob'), 'users/alice/painLog/p1')));
  await assertSucceeds(getDoc(doc(as('alice'), 'users/alice/clinicalConstraints/c1')));
  await assertFails(setDoc(doc(as('alice'), 'users/alice/clinicalConstraints/c1'), { knee: 120 }));
  await assertFails(getDoc(doc(as('alice'), 'assignments/pt_alice')));
  await assertFails(setDoc(doc(as('alice'), 'auditLog/y'), { x: 1 }));
});
test('EXISTING: a community member still cannot read anyone\'s training / pain data', async () => {
  await members(['alice', '18+', 'forum'], ['bob', '18+', 'forum']);
  await friends('alice', 'bob');
  await assertFails(getDoc(doc(as('bob'), 'users/alice/painLog/p1')));
  await assertFails(getDoc(doc(as('bob'), 'users/alice/workouts/w1')));
});

// ---------- 2. the community ----------
test('AGE 14+: an adult and a 15-year-old can join (with the band their age gives); a 12-year-old / no age cannot; a wrong band is refused', async () => {
  await assertSucceeds(setDoc(doc(as('bob'), 'communityProfiles/bob'), profile()));
  await assertSucceeds(setDoc(doc(as('teen'), 'communityProfiles/teen'), profile({ ageBand: '14-17' })));
  await assertFails(setDoc(doc(as('kid'), 'communityProfiles/kid'), profile({ ageBand: '14-17' })));
  await assertFails(setDoc(doc(as('noage'), 'communityProfiles/noage'), profile()));
  await assertFails(setDoc(doc(as('teen2'), 'communityProfiles/teen2'), profile({ ageBand: '18+' })));   // a minor claiming 18+
  await assertFails(setDoc(doc(as('bob'), 'communityProfiles/alice'), profile()));                         // someone else's
});
test('AGE 14–17: the profile is at most friend-visible; an adult may pick any level', async () => {
  await assertFails(setDoc(doc(as('teen'), 'communityProfiles/teen'), profile({ ageBand: '14-17', visibility: 'forum' })));
  await assertFails(setDoc(doc(as('teen'), 'communityProfiles/teen'), profile({ ageBand: '14-17', visibility: 'group' })));
  await assertSucceeds(setDoc(doc(as('teen'), 'communityProfiles/teen'), profile({ ageBand: '14-17', visibility: 'friend' })));
  await assertSucceeds(setDoc(doc(as('bob'), 'communityProfiles/bob'), profile({ visibility: 'forum' })));
});
test('PRIVACY: an only-me profile is seen by its owner alone; friend → accepted friends; forum → members (adults only)', async () => {
  await members(['alice', '18+', 'only_me'], ['bob', '18+', 'friend'], ['carol', '18+', 'forum'], ['teen', '14-17', 'friend']);
  await assertSucceeds(getDoc(doc(as('alice'), 'communityProfiles/alice')));
  await assertFails(getDoc(doc(as('bob'), 'communityProfiles/alice')));
  await assertFails(getDoc(doc(as('alice'), 'communityProfiles/bob')));          // not friends yet
  await friends('alice', 'bob');
  await assertSucceeds(getDoc(doc(as('alice'), 'communityProfiles/bob')));
  await assertSucceeds(getDoc(doc(as('teen'), 'communityProfiles/carol')));
  await assertFails(getDoc(doc(as('alice'), 'communityProfiles/teen')));          // a minor: only his friends
});
test('NEVER MEDICAL: pain / physio / scan / image fields cannot be written into any community document', async () => {
  await members(['alice', '18+'], ['bob', '18+']);
  await friends('alice', 'bob');
  const db = as('alice');
  await assertFails(setDoc(doc(db, 'communityProfiles/alice'), profile({ painLevel: 4 })));
  await assertFails(setDoc(doc(db, 'communityProfiles/alice'), profile({ physioNote: 'x' })));
  for (const bad of [{ painLevel: 3 }, { physioNotes: 'knee' }, { scan: { knee: 90 } }, { repImage: 'data:image/jpeg;base64,xx' }, { clinicalConstraints: {} }]) {
    await assertFails(setDoc(doc(db, 'communityShares/s1'), { owner: 'alice', level: 'only_me', kind: 'progress_card', payload: { minutes: 30, ...bad } }));
    await assertFails(setDoc(doc(db, 'communityShares/s2'), { owner: 'alice', level: 'only_me', kind: 'progress_card', payload: { minutes: 30 }, ...bad }));
  }
  await assertSucceeds(setDoc(doc(db, 'communityShares/ok'), { owner: 'alice', level: 'only_me', kind: 'progress_card', payload: { minutes: 30, workouts: 4, accuracyPct: 84, title: 'השבוע שלי' } }));
});
test('SHARES: only me → the owner alone; friend → that accepted friend only; forum → members; a minor shares only with himself / a friend', async () => {
  await members(['alice', '18+'], ['bob', '18+'], ['carol', '18+'], ['teen', '14-17']);
  await friends('alice', 'bob');
  const card = (level, extra = {}) => ({ owner: 'alice', level, kind: 'progress_card', payload: { minutes: 20 }, ...extra });
  await assertSucceeds(setDoc(doc(as('alice'), 'communityShares/me'), card('only_me')));
  await assertFails(getDoc(doc(as('bob'), 'communityShares/me')));
  await assertFails(setDoc(doc(as('alice'), 'communityShares/x'), card('friend', { to: 'carol' })));      // not a friend
  await assertSucceeds(setDoc(doc(as('alice'), 'communityShares/fr'), card('friend', { to: 'bob' })));
  await assertSucceeds(getDoc(doc(as('bob'), 'communityShares/fr')));
  await assertFails(getDoc(doc(as('carol'), 'communityShares/fr')));
  await assertSucceeds(setDoc(doc(as('alice'), 'communityShares/fo'), card('forum')));
  await assertSucceeds(getDoc(doc(as('carol'), 'communityShares/fo')));
  await assertSucceeds(setDoc(doc(as('alice'), 'communityShares/gr'), card('group', { groupId: 'g1' })));
  await assertFails(getDoc(doc(as('bob'), 'communityShares/gr')));                                       // (groups: 6.3)
  await assertFails(setDoc(doc(as('teen'), 'communityShares/t1'), { owner: 'teen', level: 'forum', kind: 'text', payload: { text: 'hi' } }));
  await assertSucceeds(setDoc(doc(as('teen'), 'communityShares/t2'), { owner: 'teen', level: 'only_me', kind: 'text', payload: { text: 'hi' } }));
  await assertFails(setDoc(doc(as('kid'), 'communityShares/k1'), { owner: 'kid', level: 'only_me', kind: 'text', payload: { text: 'hi' } }));   // not a member
});
test('FRIENDS: a request → only the OTHER side accepts; either side blocks; strangers see nothing', async () => {
  await members(['alice', '18+'], ['bob', '18+'], ['carol', '18+']);
  const req = { a: 'alice', b: 'bob', requestedBy: 'alice', status: 'pending' };
  await assertSucceeds(setDoc(doc(as('alice'), 'communityFriendships/alice_bob'), req));
  await assertFails(updateDoc(doc(as('alice'), 'communityFriendships/alice_bob'), { status: 'accepted' }));   // the requester
  await assertFails(getDoc(doc(as('carol'), 'communityFriendships/alice_bob')));
  await assertSucceeds(updateDoc(doc(as('bob'), 'communityFriendships/alice_bob'), { status: 'accepted' }));
  await assertSucceeds(updateDoc(doc(as('alice'), 'communityFriendships/alice_bob'), { status: 'blocked', blockedBy: 'alice' }));
  await assertFails(deleteDoc(doc(as('bob'), 'communityFriendships/alice_bob')));                           // only the blocker lifts it
  await assertFails(setDoc(doc(as('alice'), 'communityFriendships/alice_carol'), { a: 'alice', b: 'carol', requestedBy: 'alice', status: 'accepted' }));
});
test('MESSAGES: only between ACCEPTED friends (a pending / blocked pair cannot write or read)', async () => {
  await members(['alice', '18+'], ['bob', '18+'], ['teen', '14-17']);
  const msg = (from) => ({ from, text: 'נתאמן מחר?' });
  await friends('alice', 'teen', 'pending');
  await assertFails(addDoc(collection(as('alice'), 'communityConversations/alice_teen/messages'), msg('alice')));
  await friends('alice', 'bob');
  await assertSucceeds(addDoc(collection(as('alice'), 'communityConversations/alice_bob/messages'), msg('alice')));
  await assertFails(addDoc(collection(as('alice'), 'communityConversations/alice_bob/messages'), msg('bob')));    // impersonation
  await assertSucceeds(getDocs(collection(as('bob'), 'communityConversations/alice_bob/messages')));
  await assertFails(getDocs(collection(as('teen'), 'communityConversations/alice_bob/messages')));
});
const post = (author, topicId, extra = {}) => ({ author, authorName: author, topicId, text: 'שלום לכולם', approved: true, minorsOk: false, ...extra });
async function forumTopics() {
  await seed(async (db) => {
    await setDoc(doc(db, 'communityForumTopics/open'), { title: 'כללי', moderated: false, minorsAllowed: false });
    await setDoc(doc(db, 'communityForumTopics/youth'), { title: 'נוער', moderated: true, minorsAllowed: true });
    await setDoc(doc(db, 'communityForumTopics/rehab'), { title: 'שיקום', moderated: true, minorsAllowed: false });
  });
}
test('FORUM: topics are server-made; a minor posts only in moderated minors\' topics, held until approved; an adult reads approved posts', async () => {
  await members(['alice', '18+'], ['bob', '18+'], ['teen', '14-17']);
  await forumTopics();
  await assertFails(setDoc(doc(as('alice'), 'communityForumTopics/new'), { title: 'x', moderated: false, minorsAllowed: true }));
  await assertSucceeds(setDoc(doc(as('alice'), 'communityForumPosts/p1'), post('alice', 'open')));
  await assertSucceeds(getDoc(doc(as('bob'), 'communityForumPosts/p1')));
  await assertFails(getDoc(doc(as('teen'), 'communityForumPosts/p1')));                                     // not a minors' topic
  await assertFails(setDoc(doc(as('teen'), 'communityForumPosts/t1'), post('teen', 'open', { approved: false })));
  await assertFails(setDoc(doc(as('teen'), 'communityForumPosts/t2'), post('teen', 'youth', { minorsOk: true })));   // not held
  await assertSucceeds(setDoc(doc(as('teen'), 'communityForumPosts/t3'), post('teen', 'youth', { approved: false, minorsOk: true })));
  await assertSucceeds(getDoc(doc(as('teen'), 'communityForumPosts/t3')));                                  // his own
  await assertFails(getDoc(doc(as('bob'), 'communityForumPosts/t3')));                                      // held for moderation
  await assertFails(updateDoc(doc(as('teen'), 'communityForumPosts/t3'), { approved: true }));
  await assertFails(setDoc(doc(as('alice'), 'communityForumPosts/p2'), post('alice', 'open', { painLevel: 5 })));
});

// ---------- 6.2 (owner 2026-12-20): friends, messages, cards, the optional classification ----------
test('6.2 FRIENDS: the other side declines (deletes a pending request); the requester cancels; a block cuts messages; only the blocker lifts it', async () => {
  await members(['alice', '18+'], ['bob', '18+'], ['carol', '18+']);
  await assertSucceeds(setDoc(doc(as('alice'), 'communityFriendships/alice_bob'), { a: 'alice', b: 'bob', requestedBy: 'alice', status: 'pending' }));
  await assertSucceeds(deleteDoc(doc(as('bob'), 'communityFriendships/alice_bob')));                            // declined
  await assertSucceeds(setDoc(doc(as('alice'), 'communityFriendships/alice_carol'), { a: 'alice', b: 'carol', requestedBy: 'alice', status: 'pending' }));
  await assertSucceeds(deleteDoc(doc(as('alice'), 'communityFriendships/alice_carol')));                       // cancelled
  await friends('alice', 'bob');
  await assertSucceeds(addDoc(collection(as('bob'), 'communityConversations/alice_bob/messages'), { from: 'bob', text: 'מתי מתאמנים?' }));
  await assertSucceeds(updateDoc(doc(as('bob'), 'communityFriendships/alice_bob'), { status: 'blocked', blockedBy: 'bob' }));
  await assertFails(addDoc(collection(as('alice'), 'communityConversations/alice_bob/messages'), { from: 'alice', text: 'היי' }));
  await assertFails(getDocs(collection(as('alice'), 'communityConversations/alice_bob/messages')));
  await assertFails(deleteDoc(doc(as('alice'), 'communityFriendships/alice_bob')));                            // not the blocker
  await assertSucceeds(deleteDoc(doc(as('bob'), 'communityFriendships/alice_bob')));                           // the blocker lifts it
});
test('6.2 MESSAGES: a pain score / an embedded file is refused; ordinary text passes; a 14–17 member only with an accepted friend', async () => {
  await members(['alice', '18+'], ['bob', '18+'], ['teen', '14-17']);
  await friends('alice', 'bob');
  const send = (t) => addDoc(collection(as('alice'), 'communityConversations/alice_bob/messages'), { from: 'alice', text: t });
  for (const bad of ['הכאב היום 6', 'כואב לי 7 בברך', 'pain: 8', 'Pain 10', 'data:image/png;base64,AAA']) await assertFails(send(bad));
  for (const ok of ['נתאמן מחר ב-7?', 'עשיתי 3 סטים', 'כל הכבוד על האימון!']) await assertSucceeds(send(ok));
  await assertFails(addDoc(collection(as('teen'), 'communityConversations/bob_teen/messages'), { from: 'teen', text: 'היי' }));   // not friends
  await friends('teen', 'bob');
  await assertSucceeds(addDoc(collection(as('teen'), 'communityConversations/bob_teen/messages'), { from: 'teen', text: 'היי' }));
});
test('6.2 CARDS: a progress card at the 4 levels; a pain score in its text / title is refused', async () => {
  await members(['alice', '18+'], ['bob', '18+']);
  await friends('alice', 'bob');
  const card = (level, payload, extra = {}) => ({ owner: 'alice', level, kind: 'progress_card', payload, ...extra });
  await assertSucceeds(setDoc(doc(as('alice'), 'communityShares/c1'), card('only_me', { minutes: 120, workouts: 4, streakWeeks: 3, accuracyPct: 82, periodDays: 28 })));
  await assertSucceeds(setDoc(doc(as('alice'), 'communityShares/c2'), card('friend', { minutes: 120 }, { to: 'bob' })));
  await assertSucceeds(setDoc(doc(as('alice'), 'communityShares/c3'), card('group', { minutes: 120 }, { groupId: 'g1' })));
  await assertSucceeds(setDoc(doc(as('alice'), 'communityShares/c4'), card('forum', { minutes: 120, title: 'החודש שלי' })));
  await assertFails(setDoc(doc(as('alice'), 'communityShares/c5'), card('forum', { minutes: 120, text: 'כאב 5 אבל המשכתי' })));
  await assertFails(setDoc(doc(as('alice'), 'communityShares/c6'), card('forum', { minutes: 120, title: 'pain 9' })));
});
test('6.2 FRIEND CODE: a member registers his own code; others look it up; nobody takes or edits another\'s', async () => {
  await members(['alice', '18+'], ['bob', '18+']);
  await assertSucceeds(setDoc(doc(as('alice'), 'communityFriendCodes/AB3DEF'), { uid: 'alice' }));
  await assertSucceeds(getDoc(doc(as('bob'), 'communityFriendCodes/AB3DEF')));
  await assertFails(setDoc(doc(as('bob'), 'communityFriendCodes/XY7ZQR'), { uid: 'alice' }));                   // someone else's uid
  await assertFails(setDoc(doc(as('bob'), 'communityFriendCodes/ab0'), { uid: 'bob' }));                        // a bad code
  await assertFails(updateDoc(doc(as('bob'), 'communityFriendCodes/AB3DEF'), { uid: 'bob' }));
  await assertFails(getDoc(doc(as('kid'), 'communityFriendCodes/AB3DEF')));                                     // not a member
});
test('6.2 CLASSIFICATION: hidden by default (no document); shared only at the chosen level; 14–17 at most a friend; never medical extras', async () => {
  await members(['alice', '18+'], ['bob', '18+'], ['carol', '18+'], ['teen', '14-17']);
  await friends('alice', 'bob');
  const cls = (visibility, extra = {}) => ({ visibility, key: 'football|leg|aided', label: 'כדורגל קטועים · קטיעת רגל שמאל מתחת לברך · קביים', ...extra });
  await assertFails(getDoc(doc(as('bob'), 'communityClassifications/alice')).then(s => { if (!s.exists()) throw new Error('none'); }));   // nothing stored
  await assertFails(setDoc(doc(as('alice'), 'communityClassifications/alice'), cls('only_me')));                // 'hidden' = no doc at all
  await assertSucceeds(setDoc(doc(as('alice'), 'communityClassifications/alice'), cls('friend')));
  await assertSucceeds(getDoc(doc(as('bob'), 'communityClassifications/alice')));
  await assertFails(getDoc(doc(as('carol'), 'communityClassifications/alice')));
  await assertSucceeds(setDoc(doc(as('alice'), 'communityClassifications/alice'), cls('forum')));
  await assertSucceeds(getDoc(doc(as('carol'), 'communityClassifications/alice')));
  await assertFails(setDoc(doc(as('teen'), 'communityClassifications/teen'), cls('forum')));
  await assertSucceeds(setDoc(doc(as('teen'), 'communityClassifications/teen'), cls('friend')));
  await assertFails(setDoc(doc(as('alice'), 'communityClassifications/alice'), cls('friend', { painLevel: 3 })));
  await assertFails(setDoc(doc(as('bob'), 'communityClassifications/alice'), cls('forum')));                    // someone else's
  await assertSucceeds(deleteDoc(doc(as('alice'), 'communityClassifications/alice')));                          // back to hidden
});

test('6.5 CO-TRAINING: only two ACCEPTED friends open a session (the leader creates it); only they read / answer it; the pair cannot be changed', async () => {
  await members(['alice', '18+'], ['bob', '18+'], ['carol', '18+'], ['teen', '14-17']);
  await friends('alice', 'bob');
  const sess = (leader, partner, extra = {}) => ({ leader, partner, offer: { type: 'offer', sdp: 'x', id: '1' }, answer: null, ...extra });
  await assertSucceeds(setDoc(doc(as('alice'), 'communityCoSessions/123456'), sess('alice', 'bob')));
  await assertFails(setDoc(doc(as('alice'), 'communityCoSessions/223456'), sess('alice', 'carol')));      // not friends
  await assertFails(setDoc(doc(as('teen'), 'communityCoSessions/323456'), sess('teen', 'bob')));          // a minor, not his friend
  await assertFails(setDoc(doc(as('bob'), 'communityCoSessions/423456'), sess('alice', 'bob')));          // not the leader
  await assertFails(setDoc(doc(as('alice'), 'communityCoSessions/abc'), sess('alice', 'bob')));           // a bad code
  await assertSucceeds(getDoc(doc(as('bob'), 'communityCoSessions/123456')));
  await assertFails(getDoc(doc(as('carol'), 'communityCoSessions/123456')));
  await assertSucceeds(updateDoc(doc(as('bob'), 'communityCoSessions/123456'), { answer: { type: 'answer', sdp: 'y', for: '1' } }));
  await assertFails(updateDoc(doc(as('bob'), 'communityCoSessions/123456'), { partner: 'carol' }));
  await assertFails(updateDoc(doc(as('alice'), 'communityCoSessions/123456'), { video: 'data:...' }));
});

// ---------- 6.4 TRAINING INVITATIONS ----------
const HOUR = 3600000;
const invite = (from, to, extra = {}) => ({ from, to, status: 'proposed', turn: to, rounds: 0, start: Date.now() + 26 * HOUR, minutes: 45, tz: 'Asia/Jerusalem', kind: 'co_training', sport: 'footballAmputee', lastBy: from, ...extra });

test('6.4 INVITE: only to an ACCEPTED friend (a stranger / pending / blocked / a minor\'s non-friend cannot); a sane future time; never medical', async () => {
  await members(['alice', '18+'], ['bob', '18+'], ['carol', '18+'], ['dave', '18+'], ['teen', '14-17']);
  await friends('alice', 'bob'); await friends('alice', 'carol', 'pending'); await friends('alice', 'dave', 'blocked'); await friends('teen', 'alice');
  await assertSucceeds(setDoc(doc(as('alice'), 'communityInvites/i1'), invite('alice', 'bob')));
  await assertSucceeds(setDoc(doc(as('teen'), 'communityInvites/i2'), invite('teen', 'alice')));              // a minor → his accepted friend
  await assertFails(setDoc(doc(as('teen'), 'communityInvites/i3'), invite('teen', 'bob')));                   // a minor → not his friend
  await assertFails(setDoc(doc(as('alice'), 'communityInvites/i4'), invite('alice', 'carol')));               // pending
  await assertFails(setDoc(doc(as('alice'), 'communityInvites/i5'), invite('alice', 'dave')));                // blocked
  await assertFails(setDoc(doc(as('bob'), 'communityInvites/i6'), invite('alice', 'bob')));                   // in someone else's name
  await assertFails(setDoc(doc(as('alice'), 'communityInvites/i7'), invite('alice', 'bob', { status: 'scheduled' })));   // self-accepted
  await assertFails(setDoc(doc(as('alice'), 'communityInvites/i8'), invite('alice', 'bob', { start: Date.now() - HOUR })));   // the past
  await assertFails(setDoc(doc(as('alice'), 'communityInvites/i9'), invite('alice', 'bob', { minutes: 300 })));
  for (const bad of [{ painLevel: 6 }, { physioLimits: 'knee 90' }, { note: 'כואב לי 7 בברך' }, { note: 'data:image/png;base64,AA' }, { location: 'Tel Aviv street 5' }]) {
    await assertFails(setDoc(doc(as('alice'), 'communityInvites/ibad'), invite('alice', 'bob', bad)));
  }
  await assertSucceeds(getDoc(doc(as('bob'), 'communityInvites/i1')));
  await assertFails(getDoc(doc(as('carol'), 'communityInvites/i1')));                                         // a third person
});

test('6.4 FLOW: invite → another time → another time → the FINAL OK (the right side each time; at most 3 counters); cancel; decline', async () => {
  await members(['alice', '18+'], ['bob', '18+']);
  await friends('alice', 'bob');
  const ref = (who) => doc(as(who), 'communityInvites/f1');
  await assertSucceeds(setDoc(ref('alice'), invite('alice', 'bob')));
  await assertFails(updateDoc(ref('alice'), { status: 'scheduled', lastBy: 'alice' }));                       // not her turn
  const t1 = Date.now() + 50 * HOUR;
  await assertFails(updateDoc(ref('bob'), { status: 'countered', turn: 'bob', rounds: 1, start: t1, lastBy: 'bob' }));   // the turn must move
  await assertSucceeds(updateDoc(ref('bob'), { status: 'countered', turn: 'alice', rounds: 1, start: t1, lastBy: 'bob' }));
  await assertFails(updateDoc(ref('bob'), { status: 'scheduled', lastBy: 'bob' }));                           // now alice's turn
  await assertSucceeds(updateDoc(ref('alice'), { status: 'countered', turn: 'bob', rounds: 2, start: t1 + HOUR, lastBy: 'alice' }));
  await assertSucceeds(updateDoc(ref('bob'), { status: 'countered', turn: 'alice', rounds: 3, start: t1 + 2 * HOUR, lastBy: 'bob' }));
  await assertFails(updateDoc(ref('alice'), { status: 'countered', turn: 'bob', rounds: 4, start: t1 + 3 * HOUR, lastBy: 'alice' }));   // a 4th
  await assertFails(updateDoc(ref('alice'), { status: 'scheduled', lastBy: 'alice', start: t1 }));           // accept must not move the time
  await assertSucceeds(updateDoc(ref('alice'), { status: 'scheduled', lastBy: 'alice' }));                   // the final OK
  await assertFails(updateDoc(ref('bob'), { status: 'countered', turn: 'alice', rounds: 3, start: t1, lastBy: 'bob' }));   // scheduled: no counter
  await assertFails(updateDoc(ref('bob'), { status: 'cancelled', lastBy: 'alice' }));                         // in her name
  await assertSucceeds(updateDoc(ref('bob'), { status: 'cancelled', lastBy: 'bob' }));                       // either cancels a scheduled one
  await assertFails(updateDoc(ref('alice'), { status: 'scheduled', lastBy: 'alice' }));                       // closed
  await assertFails(deleteDoc(ref('alice')));                                                                  // kept as history
  // decline by the invitee; the inviter may only WITHDRAW an open one (not decline it)
  await assertSucceeds(setDoc(doc(as('alice'), 'communityInvites/f2'), invite('alice', 'bob')));
  await assertFails(updateDoc(doc(as('alice'), 'communityInvites/f2'), { status: 'declined', lastBy: 'alice' }));
  await assertSucceeds(updateDoc(doc(as('bob'), 'communityInvites/f2'), { status: 'declined', lastBy: 'bob' }));
  await assertSucceeds(setDoc(doc(as('alice'), 'communityInvites/f3'), invite('alice', 'bob')));
  await assertFails(updateDoc(doc(as('bob'), 'communityInvites/f3'), { status: 'cancelled', lastBy: 'bob' }));   // his turn: decline, not withdraw
  await assertSucceeds(updateDoc(doc(as('alice'), 'communityInvites/f3'), { status: 'cancelled', lastBy: 'alice' }));
});

test('6.4 LISTS: each one lists only his own invitations (sent / received); a block stops a pending one from being accepted', async () => {
  await members(['alice', '18+'], ['bob', '18+'], ['carol', '18+']);
  await friends('alice', 'bob'); await friends('carol', 'bob');
  await assertSucceeds(setDoc(doc(as('alice'), 'communityInvites/l1'), invite('alice', 'bob')));
  await assertSucceeds(setDoc(doc(as('carol'), 'communityInvites/l2'), invite('carol', 'bob')));
  const { query, where } = await import('firebase/firestore');
  await assertSucceeds(getDocs(query(collection(as('alice'), 'communityInvites'), where('from', '==', 'alice'))));
  await assertSucceeds(getDocs(query(collection(as('bob'), 'communityInvites'), where('to', '==', 'bob'))));
  await assertFails(getDocs(query(collection(as('alice'), 'communityInvites'), where('to', '==', 'bob'))));   // not hers
  await assertFails(getDocs(collection(as('alice'), 'communityInvites')));                                    // no blanket read
  await seed(async (db) => updateDoc(doc(db, 'communityFriendships/alice_bob'), { status: 'blocked', blockedBy: 'bob' }));
  await assertFails(updateDoc(doc(as('bob'), 'communityInvites/l1'), { status: 'scheduled', lastBy: 'bob' }));
  await assertSucceeds(updateDoc(doc(as('bob'), 'communityInvites/l1'), { status: 'declined', lastBy: 'bob' }));
});

// ---------- 6.3 THE FORUM (owner 2026-12-20) ----------
test('6.3 TEXT ONLY, NEVER MEDICAL: a pain report / physio limits / a diagnosis / medication / a file, image or HTML are refused (posts, titles, replies)', async () => {
  await members(['alice', '18+']);
  await forumTopics();
  const bad = ['כואב לי בגדם אחרי האימון', 'הפיזיותרפיסט שלי אמר לא לרוץ', 'המגבלות שלי: כיפוף עד 90', 'אובחנתי עם דלקת', 'אני לוקח תרופות נגד כאבים', 'כאב 7 היום',
    'My physio said no', 'it hurts after runs', 'תראו https://x.com/a/photo.jpg', '<img src=x>', 'data:image/png;base64,AAAA'];
  for (const [i, t] of bad.entries()) {
    await assertFails(setDoc(doc(as('alice'), `communityForumPosts/b${i}`), post('alice', 'open', { text: t })));
    await assertFails(setDoc(doc(as('alice'), `communityForumPosts/bt${i}`), post('alice', 'open', { title: t })));
  }
  for (const [i, t] of ['איך מחזקים את רגל הבעיטה?', 'טיפ: חימום של 10 דקות לפני משחק', 'מי מגיע לאימון בשבת? https://example.com/schedule'].entries()) {
    await assertSucceeds(setDoc(doc(as('alice'), `communityForumPosts/g${i}`), post('alice', 'open', { text: t, title: 'שאלה' })));
  }
  await assertSucceeds(setDoc(doc(as('alice'), 'communityForumPosts/base'), post('alice', 'open')));
  await assertFails(setDoc(doc(as('alice'), 'communityForumReplies/r1'), { author: 'alice', authorName: 'alice', postId: 'base', topicId: 'open', text: 'כואב לי גם', approved: true, minorsOk: false }));
  await assertSucceeds(setDoc(doc(as('alice'), 'communityForumReplies/r2'), { author: 'alice', authorName: 'alice', postId: 'base', topicId: 'open', text: 'גם אני!', approved: true, minorsOk: false }));
  await assertFails(setDoc(doc(as('alice'), 'communityForumPosts/fake'), post('alice', 'open', { authorName: 'מנהל' })));      // another name
  await assertFails(setDoc(doc(as('alice'), 'communityForumPosts/x'), post('alice', 'open', { attachment: 'https://x.com/a.pdf' })));
});

test('6.3 REPLIES: only to an approved post; a minor only in the minors\' topics, held; moderated topics hold an adult\'s reply too; no edits', async () => {
  await members(['alice', '18+'], ['bob', '18+'], ['teen', '14-17']);
  await forumTopics();
  await seed(async (db) => {
    await setDoc(doc(db, 'communityForumPosts/open1'), post('alice', 'open'));
    await setDoc(doc(db, 'communityForumPosts/youth1'), post('bob', 'youth', { minorsOk: true }));
    await setDoc(doc(db, 'communityForumPosts/held1'), post('bob', 'rehab', { approved: false }));
  });
  const reply = (author, postId, topicId, extra = {}) => ({ author, authorName: author, postId, topicId, text: 'תודה על הטיפ', approved: true, minorsOk: false, ...extra });
  await assertSucceeds(setDoc(doc(as('bob'), 'communityForumReplies/a1'), reply('bob', 'open1', 'open')));
  await assertFails(setDoc(doc(as('alice'), 'communityForumReplies/a2'), reply('alice', 'held1', 'rehab', { approved: false })));   // not approved yet
  await assertFails(setDoc(doc(as('alice'), 'communityForumReplies/a3'), reply('alice', 'open1', 'youth')));                         // a wrong topic
  await assertFails(setDoc(doc(as('teen'), 'communityForumReplies/a4'), reply('teen', 'open1', 'open', { approved: false })));       // a minor: adults' topic
  await assertFails(setDoc(doc(as('teen'), 'communityForumReplies/a5'), reply('teen', 'youth1', 'youth', { minorsOk: true })));      // a minor: not held
  await assertSucceeds(setDoc(doc(as('teen'), 'communityForumReplies/a6'), reply('teen', 'youth1', 'youth', { minorsOk: true, approved: false })));
  await assertFails(setDoc(doc(as('alice'), 'communityForumReplies/a7'), reply('alice', 'youth1', 'youth', { minorsOk: true })));    // moderated → held
  await assertSucceeds(setDoc(doc(as('alice'), 'communityForumReplies/a8'), reply('alice', 'youth1', 'youth', { minorsOk: true, approved: false })));
  await assertSucceeds(getDoc(doc(as('alice'), 'communityForumReplies/a1')));
  await assertFails(getDoc(doc(as('teen'), 'communityForumReplies/a1')));                                    // a minor: not in the adults' topic
  await assertFails(getDoc(doc(as('bob'), 'communityForumReplies/a6')));                                     // held
  await assertFails(updateDoc(doc(as('bob'), 'communityForumReplies/a1'), { text: 'שונה' }));                // no edits
  await assertSucceeds(deleteDoc(doc(as('bob'), 'communityForumReplies/a1')));
});

test('6.3 LISTS + 14–17: the queries the app makes pass; a minor lists only the minors\' topics; a blanket read is refused', async () => {
  await members(['alice', '18+'], ['teen', '14-17']);
  await forumTopics();
  await seed(async (db) => {
    await setDoc(doc(db, 'communityForumPosts/o1'), post('alice', 'open'));
    await setDoc(doc(db, 'communityForumPosts/y1'), post('alice', 'youth', { minorsOk: true }));
    await setDoc(doc(db, 'communityForumPosts/y2'), post('teen', 'youth', { minorsOk: true, approved: false }));
  });
  const { query, where } = await import('firebase/firestore');
  const posts = (who) => collection(as(who), 'communityForumPosts');
  await assertSucceeds(getDocs(query(posts('alice'), where('topicId', '==', 'open'), where('approved', '==', true))));
  await assertSucceeds(getDocs(query(posts('teen'), where('topicId', '==', 'youth'), where('approved', '==', true), where('minorsOk', '==', true))));
  await assertFails(getDocs(query(posts('teen'), where('topicId', '==', 'open'), where('approved', '==', true))));   // adults' posts
  await assertSucceeds(getDocs(query(posts('teen'), where('author', '==', 'teen'))));                                  // his own (held) ones
  await assertFails(getDocs(posts('alice')));                                                                           // held ones of others
});

test('6.3 CLASSIFICATION next to a post: only an ADULT who shares it at the forum level, with that exact label; never a minor', async () => {
  await members(['alice', '18+'], ['bob', '18+'], ['teen', '14-17']);
  await forumTopics();
  await seed(async (db) => {
    await setDoc(doc(db, 'communityClassifications/alice'), { visibility: 'forum', key: 'k', label: 'כדורגל קטועים · קטיעת רגל שמאל' });
    await setDoc(doc(db, 'communityClassifications/bob'), { visibility: 'friend', key: 'k', label: 'כדורגל' });
    await setDoc(doc(db, 'communityClassifications/teen'), { visibility: 'friend', key: 'k', label: 'כדורגל' });
  });
  await assertSucceeds(setDoc(doc(as('alice'), 'communityForumPosts/c1'), post('alice', 'open', { classLabel: 'כדורגל קטועים · קטיעת רגל שמאל' })));
  await assertFails(setDoc(doc(as('alice'), 'communityForumPosts/c2'), post('alice', 'open', { classLabel: 'משהו אחר' })));
  await assertFails(setDoc(doc(as('bob'), 'communityForumPosts/c3'), post('bob', 'open', { classLabel: 'כדורגל' })));          // shared to friends only
  await assertFails(setDoc(doc(as('teen'), 'communityForumPosts/c4'), post('teen', 'youth', { approved: false, minorsOk: true, classLabel: 'כדורגל' })));
});

test('6.3 KUDOS + REPORTS: one "well done" per member per visible post; reports go to the moderator only', async () => {
  await members(['alice', '18+'], ['bob', '18+'], ['teen', '14-17']);
  await forumTopics();
  await seed(async (db) => {
    await setDoc(doc(db, 'communityForumPosts/o1'), post('alice', 'open'));
    await setDoc(doc(db, 'communityForumPosts/h1'), post('alice', 'rehab', { approved: false }));
  });
  await assertSucceeds(setDoc(doc(as('bob'), 'communityForumKudos/o1_bob'), { who: 'bob', postId: 'o1' }));
  await assertFails(setDoc(doc(as('bob'), 'communityForumKudos/o1_alice'), { who: 'alice', postId: 'o1' }));   // in another's name
  await assertFails(setDoc(doc(as('bob'), 'communityForumKudos/h1_bob'), { who: 'bob', postId: 'h1' }));       // not approved
  await assertFails(setDoc(doc(as('teen'), 'communityForumKudos/o1_teen'), { who: 'teen', postId: 'o1' }));    // a minor: adults' topic
  await assertSucceeds(setDoc(doc(as('teen'), 'communityForumReports/r1'), { reporter: 'teen', kind: 'post', targetId: 'o1', reason: 'offensive' }));
  await assertSucceeds(setDoc(doc(as('bob'), 'communityForumReports/r2'), { reporter: 'bob', kind: 'post', targetId: 'o1', reason: 'medical' }));
  await assertFails(setDoc(doc(as('bob'), 'communityForumReports/r3'), { reporter: 'bob', kind: 'post', targetId: 'nope', reason: 'spam' }));
  await assertFails(setDoc(doc(as('bob'), 'communityForumReports/r4'), { reporter: 'alice', kind: 'post', targetId: 'o1', reason: 'spam' }));
  await assertFails(getDoc(doc(as('bob'), 'communityForumReports/r2')));                                       // the moderator only
  await assertFails(getDoc(doc(as('alice'), 'communityForumReports/r2')));                                     // not even the post's author
});

test('6.3 OFFENSIVE LANGUAGE: curses / insults / slurs (Hebrew + English, any case) refused in posts, titles and replies; ordinary words pass', async () => {
  await members(['alice', '18+']);
  await forumTopics();
  for (const [i, t] of ['אתה מפגר', 'יא בן זונה', 'והמניאק הזה', 'נכה מסכן', 'this is FUCKING hard', 'you retard', 'kys'].entries()) {
    await assertFails(setDoc(doc(as('alice'), `communityForumPosts/o${i}`), post('alice', 'open', { text: t })));
    await assertFails(setDoc(doc(as('alice'), `communityForumPosts/ot${i}`), post('alice', 'open', { title: t })));
  }
  for (const [i, t] of ['שיעור התמותה ירד', 'כוס מים לפני האימון', 'shitake mushrooms', 'Scunthorpe United'].entries()) {
    await assertSucceeds(setDoc(doc(as('alice'), `communityForumPosts/ok${i}`), post('alice', 'open', { text: t })));
  }
  await assertSucceeds(setDoc(doc(as('alice'), 'communityForumPosts/base'), post('alice', 'open')));
  await assertFails(setDoc(doc(as('alice'), 'communityForumReplies/r1'), { author: 'alice', authorName: 'alice', postId: 'base', topicId: 'open', text: 'דביל', approved: true, minorsOk: false }));
});

test('6.3 MODERATION data: the author alone reads / dismisses his notices (written by the server only); the moderation log is closed to everyone', async () => {
  await members(['alice', '18+'], ['bob', '18+']);
  await seed(async (db) => {
    await setDoc(doc(db, 'communityNotices/alice/items/n1'), { type: 'rejected', what: 'post', topicTitle: 'כללי', reason: 'spam', reasonHe: 'ספאם או פרסומת', at: 1 });
    await setDoc(doc(db, 'communityModerationLog/l1'), { action: 'reject', by: 'owner', at: 1 });
  });
  await assertSucceeds(getDoc(doc(as('alice'), 'communityNotices/alice/items/n1')));
  await assertSucceeds(getDocs(collection(as('alice'), 'communityNotices/alice/items')));
  await assertFails(getDoc(doc(as('bob'), 'communityNotices/alice/items/n1')));                                  // someone else's
  await assertFails(setDoc(doc(as('alice'), 'communityNotices/alice/items/fake'), { type: 'rejected', reason: 'x' }));   // only the server writes
  await assertFails(setDoc(doc(as('bob'), 'communityNotices/alice/items/fake'), { type: 'removed' }));
  await assertFails(updateDoc(doc(as('alice'), 'communityNotices/alice/items/n1'), { reason: 'other' }));
  await assertFails(deleteDoc(doc(as('bob'), 'communityNotices/alice/items/n1')));
  await assertSucceeds(deleteDoc(doc(as('alice'), 'communityNotices/alice/items/n1')));                          // dismissed
  await assertFails(getDoc(doc(as('alice'), 'communityModerationLog/l1')));
  await assertFails(setDoc(doc(as('alice'), 'communityModerationLog/l2'), { action: 'approve' }));
  // a member can never approve his own (or anyone's) held post from the app — only the server (the Admin SDK)
  await seed(async (db) => {
    await setDoc(doc(db, 'communityForumTopics/rehab'), { title: 'שיקום', moderated: true, minorsAllowed: false });
    await setDoc(doc(db, 'communityForumPosts/h1'), { author: 'alice', authorName: 'alice', topicId: 'rehab', text: 'שלום', approved: false, minorsOk: false });
  });
  await assertFails(updateDoc(doc(as('alice'), 'communityForumPosts/h1'), { approved: true }));
  await assertFails(updateDoc(doc(as('bob'), 'communityForumPosts/h1'), { approved: true, approvedBy: 'bob' }));
});

// ---------- 6.6 THE TRAINING ROOM (v2: up to 4, a window each; the sport + the goal before the start; no shared counter) ----------
const room = (host, invited, extra = {}) => ({ code: '424242', host, members: [host], invited, status: 'lobby', sport: 'footballAmputee', goal: 'strength', mode: 'group', ...extra });
async function allFriends(...uids) { for (let i = 0; i < uids.length; i++) for (let j = i + 1; j < uids.length; j++) await friends(uids[i], uids[j]); }

test('6.6 ROOM: the sport + the goal set when opening; the host invites only his friends (up to 3); joining as a friend of EVERY member', async () => {
  await members(['h', '18+'], ['a', '18+'], ['b', '18+'], ['c', '18+'], ['x', '18+'], ['teen', '14-17']);
  await allFriends('h', 'a', 'b', 'c');
  await friends('h', 'x'); await friends('h', 'teen'); await friends('a', 'teen');
  const ref = (who) => doc(as(who), 'communityRooms/424242');
  await assertFails(setDoc(ref('h'), room('h', ['a', 'stranger'])));                              // not his friend
  await assertFails(setDoc(ref('h'), room('h', ['a', 'b', 'c', 'x'])));                           // 4 invited (the room is up to 4)
  await assertFails(setDoc(ref('h'), room('h', ['a'], { goal: '' })));                             // a goal before the start
  await assertFails(setDoc(ref('h'), room('h', ['a'], { sport: 'chess' })));                       // a known sport
  await assertFails(setDoc(ref('h'), room('h', ['a'], { challenge: { type: 'reps', target: 100 } })));   // no shared challenge any more
  await assertFails(setDoc(ref('a'), room('h', ['a'])));                                           // in another's name
  await assertSucceeds(setDoc(ref('h'), room('h', ['a', 'teen', 'x'])));
  await assertSucceeds(updateDoc(ref('a'), { members: ['h', 'a'] }));
  await assertFails(updateDoc(ref('x'), { members: ['h', 'a', 'x'] }));                           // x is not a's friend
  await assertSucceeds(updateDoc(ref('teen'), { members: ['h', 'a', 'teen'] }));                  // a minor: friends of h + a
  await assertSucceeds(updateDoc(ref('teen'), { members: ['h', 'a'] }));                           // leaves
  await assertFails(updateDoc(ref('b'), { members: ['h', 'a', 'b'] }));                           // not invited
  await assertSucceeds(getDoc(ref('x')));                                                         // invited → may see it
  await assertFails(getDoc(ref('b')));
  await assertFails(updateDoc(ref('a'), { status: 'live' }));                                     // only the host
  await assertFails(updateDoc(ref('h'), { sport: 'fitness' }));                                    // the sport never changes
  await assertSucceeds(updateDoc(ref('h'), { goal: 'power' }));                                    // the goal — before the start
  await assertSucceeds(updateDoc(ref('h'), { status: 'live', startAt: Date.now() }));
  await assertFails(updateDoc(ref('h'), { goal: 'mobility' }));                                    // not after the start
  await assertFails(updateDoc(ref('h'), { invited: ['a', 'teen', 'stranger'] }));                 // invite only friends
});

test('6.6 ROOM full at 4: three friends join, nobody else (the members limit)', async () => {
  await members(['h', '18+'], ['a', '18+'], ['b', '18+'], ['c', '18+'], ['d', '18+']);
  await allFriends('h', 'a', 'b', 'c', 'd');
  const ref = (who) => doc(as(who), 'communityRooms/424242');
  await assertSucceeds(setDoc(ref('h'), room('h', ['a', 'b', 'c'])));
  let ms = ['h'];
  for (const u of ['a', 'b', 'c']) { ms = [...ms, u]; await assertSucceeds(updateDoc(ref(u), { members: ms })); }
  await assertFails(updateDoc(ref('h'), { invited: ['a', 'b', 'c', 'd'] }));                     // a 4th invitation
  await seed(async (db) => updateDoc(doc(db, 'communityRooms/424242'), { invited: ['a', 'b', 'd'] }));
  await assertFails(updateDoc(ref('d'), { members: [...ms, 'd'] }));                              // a 5th member
});

test('6.6 ROOM STATE + CHAT: each member writes only his own whitelisted state (no shared totals, no pain / medical); chat between members, clean text', async () => {
  await members(['h', '18+'], ['a', '18+'], ['z', '18+']);
  await allFriends('h', 'a'); await friends('h', 'z');
  await seed(async (db) => setDoc(doc(db, 'communityRooms/424242'), room('h', ['a', 'z'], { members: ['h', 'a'] })));
  const st = (who, uid, data) => setDoc(doc(as(who), `communityRooms/424242/members/${uid}`), data);
  await assertSucceeds(st('a', 'a', { name: 'a', ready: true, step: 1, steps: 8, reps: 5, target: 24, cap: 'ברכיים ישרות', capKind: 'good', paused: false, done: false }));
  await assertFails(st('h', 'a', { name: 'h' }));                                                  // someone else's state
  await assertFails(st('z', 'z', { name: 'z' }));                                                  // invited, not a member
  for (const bad of [{ total: 40 }, { activeSec: 300 }, { goals: ['strength'] }, { painLevel: 4 }, { reason: 'pain' }, { cap: 'כואב לי בברך' }, { cap: 'אתה מפגר' }, { capKind: 'pain' }]) {
    await assertFails(st('a', 'a', { name: 'a', ...bad }));
  }
  await assertSucceeds(getDoc(doc(as('h'), 'communityRooms/424242/members/a')));
  await assertFails(getDoc(doc(as('z'), 'communityRooms/424242/members/a')));
  const msg = (who, text) => addDoc(collection(as(who), 'communityRooms/424242/messages'), { from: who, name: who, text });
  await assertSucceeds(msg('a', 'יאללה עוד סט!'));
  await assertFails(msg('a', 'כואב לי 7'));
  await assertFails(msg('a', 'דביל'));
  await assertFails(msg('z', 'היי'));
  await assertFails(addDoc(collection(as('a'), 'communityRooms/424242/messages'), { from: 'h', name: 'h', text: 'x' }));
  await assertSucceeds(getDocs(collection(as('h'), 'communityRooms/424242/messages')));
  await assertFails(getDocs(collection(as('z'), 'communityRooms/424242/messages')));
});

test('6.6 v3 PAIR: 2 only (one invited); the host sets the offer + the shared workout before the start; the partner answers in his own state; own passes / receptions', async () => {
  await members(['h', '18+'], ['a', '18+'], ['b', '18+']);
  await allFriends('h', 'a', 'b');
  const ref = (who) => doc(as(who), 'communityRooms/424242');
  await assertFails(setDoc(ref('h'), room('h', ['a', 'b'], { mode: 'pair' })));                 // a pair invites ONE friend
  await assertFails(setDoc(ref('h'), room('h', ['a'], { mode: 'trio' })));
  await assertSucceeds(setDoc(ref('h'), room('h', ['a'], { mode: 'pair' })));
  await assertSucceeds(updateDoc(ref('a'), { members: ['h', 'a'] }));
  await assertFails(updateDoc(ref('h'), { invited: ['a', 'b'] }));                                 // still one
  await assertFails(updateDoc(ref('a'), { offer: ['pushUp'] }));                                   // only the host
  await assertSucceeds(updateDoc(ref('h'), { offer: ['gluteBridge', 'pushUp', 'plank', 'shadowPass'] }));
  const st = (who, data) => setDoc(doc(as(who), `communityRooms/424242/members/${who}`), data);
  await assertSucceeds(st('a', { name: 'a', canDo: ['gluteBridge', 'pushUp', 'shadowPass'] }));
  await assertFails(st('a', { name: 'a', canDo: 'everything' }));
  await assertSucceeds(updateDoc(ref('h'), { shared: { patterns: ['gluteBridge', 'pushUp', 'shadowPass'], seconds: [60, 60, 60] } }));
  await assertFails(updateDoc(ref('h'), { shared: { patterns: ['a', 'b'], seconds: [60] } }));      // a length for every exercise
  await assertFails(updateDoc(ref('h'), { mode: 'group' }));                                       // the mode never changes
  await assertSucceeds(updateDoc(ref('h'), { status: 'live', startAt: Date.now() }));
  await assertFails(updateDoc(ref('h'), { shared: { patterns: ['plank'], seconds: [60] } }));      // not after the start
  await assertSucceeds(st('a', { name: 'a', step: 2, reps: 6, passes: 4, received: 3 }));
  await assertFails(st('a', { name: 'a', passes: 'many' }));
});

// ---------- 6.7 THE VIRTUAL PITCH (a room of kind 'pitch': up to 6 — 3 v 3; stage A's formats) ----------
test('6.7 PITCH: a pitch room — stage A formats only, up to 6 (5 invited), everyone a friend of everyone; the warm-up flag in the own state', async () => {
  await members(['h', '18+'], ['a', '18+'], ['b', '18+'], ['c', '18+'], ['d', '18+'], ['e', '18+'], ['f', '18+'], ['teen', '14-17']);
  await allFriends('h', 'a', 'b', 'c', 'd', 'e', 'f'); await friends('h', 'teen');
  const pitch = (extra = {}) => room('h', ['a', 'b', 'c', 'd', 'e'], { mode: 'pitch', goal: 'pitch', format: '3v3', ...extra });
  const ref = (who) => doc(as(who), 'communityRooms/424242');
  await assertFails(setDoc(ref('h'), pitch({ format: '7v7' })));                                     // up to 6v6 (6.8)
  await assertSucceeds(setDoc(doc(as('h'), 'communityRooms/525252'), { ...pitch({ format: '6v6' }), code: '525252' }));   // 6v6 — up to 6 devices + bots
  await assertFails(setDoc(ref('h'), pitch({ invited: ['a', 'b', 'c', 'd', 'e', 'f'] })));             // 6 invited
  await assertFails(setDoc(ref('h'), room('h', ['a'], { format: '1v1' })));                           // a format only on a pitch room
  await assertSucceeds(setDoc(ref('h'), pitch()));
  let ms = ['h'];
  for (const u of ['a', 'b', 'c', 'd', 'e']) { ms = [...ms, u]; await assertSucceeds(updateDoc(ref(u), { members: ms })); }   // 6 — every friend check holds
  await seed(async (db) => updateDoc(doc(db, 'communityRooms/424242'), { invited: ['a', 'b', 'c', 'd', 'f'] }));
  await assertFails(updateDoc(ref('f'), { members: [...ms, 'f'] }));                                   // a 7th
  await assertSucceeds(setDoc(doc(as('a'), 'communityRooms/424242/members/a'), { name: 'a', warm: true, ready: true }));
  await assertFails(setDoc(doc(as('a'), 'communityRooms/424242/members/a'), { name: 'a', warm: 'yes' }));
  await assertFails(setDoc(doc(as('a'), 'communityRooms/424242/members/a'), { name: 'a', score: 5 }));   // the score is the host's, not stored
  await assertSucceeds(updateDoc(ref('h'), { status: 'live', startAt: Date.now() }));
  await assertFails(updateDoc(ref('h'), { format: '1v1' }));                                          // the format never changes
});

test('6.7 PITCH + 14–17: a minor joins only a pitch room where he is a friend of every player', async () => {
  await members(['h', '18+'], ['a', '18+'], ['teen', '14-17']);
  await friends('h', 'a'); await friends('h', 'teen');
  await assertSucceeds(setDoc(doc(as('h'), 'communityRooms/424242'), room('h', ['a', 'teen'], { mode: 'pitch', goal: 'pitch', format: '2v2' })));
  await assertSucceeds(updateDoc(doc(as('a'), 'communityRooms/424242'), { members: ['h', 'a'] }));
  await assertFails(updateDoc(doc(as('teen'), 'communityRooms/424242'), { members: ['h', 'a', 'teen'] }));   // not a's friend
});
