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
