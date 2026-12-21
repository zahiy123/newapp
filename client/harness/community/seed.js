// THE UI PREVIEW ONLY (Stage 6.2): demo community members in the preview's in-memory store, so the friends / chat /
// card pages can be tried — נועה (18+) sent the demo trainee a friend request; יוסי (16) is an accepted friend with two
// messages. Not part of the community's code; the app never loads it.
import { db } from '../../src/services/firebase';
import { doc, setDoc } from 'firebase/firestore';

const T = (min) => ({ toMillis: () => Date.now() - min * 60000, toDate: () => new Date(Date.now() - min * 60000) });
await setDoc(doc(db, 'users/demo-noa'), { age: 24 });
await setDoc(doc(db, 'communityProfiles/demo-user'), { displayName: 'דני', visibility: 'only_me', ageBand: '18+', sport: 'footballAmputee' });
await setDoc(doc(db, 'users/demo-yossi'), { age: 16 });
await setDoc(doc(db, 'communityProfiles/demo-noa'), { displayName: 'נועה', visibility: 'forum', ageBand: '18+', sport: 'footballAmputee' });
await setDoc(doc(db, 'communityProfiles/demo-yossi'), { displayName: 'יוסי', visibility: 'friend', ageBand: '14-17', sport: 'football' });
await setDoc(doc(db, 'communityFriendCodes/NKA234'), { uid: 'demo-noa' });
await setDoc(doc(db, 'communityFriendCodes/YSS567'), { uid: 'demo-yossi' });
await setDoc(doc(db, 'communityFriendships/demo-noa_demo-user'), { a: 'demo-noa', b: 'demo-user', requestedBy: 'demo-noa', status: 'pending' });
await setDoc(doc(db, 'communityFriendships/demo-user_demo-yossi'), { a: 'demo-user', b: 'demo-yossi', requestedBy: 'demo-yossi', status: 'accepted' });
await setDoc(doc(db, 'communityClassifications/demo-noa'), { visibility: 'forum', key: 'football|leg|aided', label: 'כדורגל קטועים · קטיעת רגל ימין מעל הברך · תותבת' });
await setDoc(doc(db, 'communityConversations/demo-user_demo-yossi/messages/m1'), { from: 'demo-yossi', text: 'היי דני, מתאמנים מחר?', createdAt: T(30) });
await setDoc(doc(db, 'communityConversations/demo-user_demo-yossi/messages/m2'), { from: 'demo-user', text: 'כן, ב-7 בערב', createdAt: T(25) });

// (6.4) invitations in every state — from both sides (the store is per tab: the two-sided flow is proven on the emulator)
const at = (days, h, m = 0) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, m, 0, 0); return d.getTime(); };
const soon = Math.round((Date.now() + 40 * 60000) / 60000) * 60000;
const TZ = 'Asia/Jerusalem';
await setDoc(doc(db, 'communityInvites/inv-1'), { from: 'demo-yossi', to: 'demo-user', status: 'proposed', turn: 'demo-user', rounds: 0, start: at(1, 18), minutes: 45, tz: TZ, kind: 'co_training', sport: 'football', note: 'נעשה כוח?', lastBy: 'demo-yossi' });
await setDoc(doc(db, 'communityInvites/inv-2'), { from: 'demo-user', to: 'demo-yossi', status: 'countered', turn: 'demo-user', rounds: 1, start: at(2, 19, 30), minutes: 30, tz: TZ, kind: 'co_training', sport: 'footballAmputee', lastBy: 'demo-yossi' });
await setDoc(doc(db, 'communityInvites/inv-3'), { from: 'demo-user', to: 'demo-yossi', status: 'scheduled', turn: 'demo-yossi', rounds: 0, start: soon, minutes: 30, tz: TZ, kind: 'co_training', sport: 'footballAmputee', lastBy: 'demo-yossi' });
await setDoc(doc(db, 'communityInvites/inv-4'), { from: 'demo-user', to: 'demo-yossi', status: 'proposed', turn: 'demo-yossi', rounds: 0, start: at(3, 17), minutes: 60, tz: TZ, kind: 'co_training', sport: 'footballAmputee', lastBy: 'demo-user' });
await setDoc(doc(db, 'communityInvites/inv-5'), { from: 'demo-yossi', to: 'demo-user', status: 'declined', turn: 'demo-user', rounds: 0, start: at(-2, 18), minutes: 45, tz: TZ, kind: 'co_training', sport: 'football', lastBy: 'demo-user' });

// (6.3) the forum: server-made topics (by sport / track; one moderated, one moderated + open to minors) and a few posts
const P = (min) => ({ toMillis: () => Date.now() - min * 60000 });
await setDoc(doc(db, 'communityForumTopics/general'), { title: 'כללי', about: 'היכרות, טיפים ושאלות', moderated: false, minorsAllowed: false, order: 1 });
await setDoc(doc(db, 'communityForumTopics/footballAmputee'), { title: 'כדורגל קטועים', about: 'טכניקה, קביים, משחקים', moderated: false, minorsAllowed: false, order: 2 });
await setDoc(doc(db, 'communityForumTopics/rehab'), { title: 'שיקום וחזרה לספורט', about: 'חוויות וטיפים — בלי פרטים רפואיים אישיים', moderated: true, minorsAllowed: false, order: 3 });
await setDoc(doc(db, 'communityForumTopics/youth'), { title: 'נוער (14–17)', about: 'נושא מפוקח לנוער', moderated: true, minorsAllowed: true, order: 4 });
await setDoc(doc(db, 'communityForumPosts/fp1'), { author: 'demo-noa', authorName: 'נועה', topicId: 'footballAmputee', title: 'מסירה עם קביים', text: 'מה עוזר לכם לייצב את הקביים לפני מסירה ארוכה?', approved: true, minorsOk: false, classLabel: 'כדורגל קטועים · קטיעת רגל ימין מעל הברך · תותבת', createdAt: P(90) });
await setDoc(doc(db, 'communityForumReplies/fr1'), { author: 'demo-user', authorName: 'דני', postId: 'fp1', topicId: 'footballAmputee', text: 'אני שם את הקביים קצת לפני הכדור ונועל את הכתפיים', approved: true, minorsOk: false, createdAt: P(60) });
await setDoc(doc(db, 'communityForumKudos/fp1_demo-yossi'), { who: 'demo-yossi', postId: 'fp1' });
await setDoc(doc(db, 'communityForumPosts/fp2'), { author: 'demo-yossi', authorName: 'יוסי', topicId: 'youth', title: 'אימון לפני מבחן כושר', text: 'מישהו עושה אימון קצר בבוקר לפני בית ספר?', approved: true, minorsOk: true, createdAt: P(30) });

// (6.3 moderation) a notice the server wrote to Dani (a rejected reply — the reason only, never the text)
await setDoc(doc(db, 'communityNotices/demo-user/items/n1'), { type: 'rejected', what: 'reply', topicTitle: 'שיקום וחזרה לספורט', reason: 'personal_info', reasonHe: 'פרטים אישיים', at: Date.now() - 3600000 });

// (6.6 the room) four more demo members — all mutual accepted friends with דני, יוסי and each other (a room of 6:
// everyone a friend of everyone); in the two-tab test they are played by a "bot" page (room_e2e.mjs)
const BOTS = [['demo-maya', 'מאיה'], ['demo-omer', 'עומר'], ['demo-lior', 'ליאור'], ['demo-tal', 'טל']];
for (const [u, n] of BOTS) { await setDoc(doc(db, `users/${u}`), { age: 22 }); await setDoc(doc(db, `communityProfiles/${u}`), { displayName: n, visibility: 'friend', ageBand: '18+', sport: 'footballAmputee' }); }
const everyone = ['demo-user', 'demo-yossi', ...BOTS.map(b => b[0])];
for (let i = 0; i < everyone.length; i++) for (let j = i + 1; j < everyone.length; j++) {
  const [a, b] = everyone[i] < everyone[j] ? [everyone[i], everyone[j]] : [everyone[j], everyone[i]];
  await setDoc(doc(db, `communityFriendships/${a}_${b}`), { a, b, requestedBy: a, status: 'accepted' });
}
