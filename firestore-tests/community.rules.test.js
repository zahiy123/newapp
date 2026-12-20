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
test('FORUM: topics are server-made; a minor posts only in moderated minors\' topics, held until approved; an adult reads approved posts', async () => {
  await members(['alice', '18+'], ['bob', '18+'], ['teen', '14-17']);
  await seed(async (db) => {
    await setDoc(doc(db, 'communityForumTopics/open'), { title: 'כללי', moderated: false, minorsAllowed: false });
    await setDoc(doc(db, 'communityForumTopics/youth'), { title: 'נוער', moderated: true, minorsAllowed: true });
  });
  await assertFails(setDoc(doc(as('alice'), 'communityForumTopics/new'), { title: 'x', moderated: false, minorsAllowed: true }));
  await assertSucceeds(setDoc(doc(as('alice'), 'communityForumPosts/p1'), { author: 'alice', topicId: 'open', text: 'שלום לכולם', approved: true }));
  await assertSucceeds(getDoc(doc(as('bob'), 'communityForumPosts/p1')));
  await assertFails(getDoc(doc(as('teen'), 'communityForumPosts/p1')));                                     // not a minors' topic
  await assertFails(setDoc(doc(as('teen'), 'communityForumPosts/t1'), { author: 'teen', topicId: 'open', text: 'היי', approved: false }));
  await assertFails(setDoc(doc(as('teen'), 'communityForumPosts/t2'), { author: 'teen', topicId: 'youth', text: 'היי', approved: true }));
  await assertSucceeds(setDoc(doc(as('teen'), 'communityForumPosts/t3'), { author: 'teen', topicId: 'youth', text: 'היי', approved: false }));
  await assertSucceeds(getDoc(doc(as('teen'), 'communityForumPosts/t3')));                                  // his own
  await assertFails(getDoc(doc(as('bob'), 'communityForumPosts/t3')));                                      // held for moderation
  await assertFails(updateDoc(doc(as('teen'), 'communityForumPosts/t3'), { approved: true }));
  await assertFails(setDoc(doc(as('alice'), 'communityForumPosts/p2'), { author: 'alice', topicId: 'open', text: 'x', approved: true, painLevel: 5 }));
});
