// THE COMMUNITY's database layer (Stage 6.0) — NEW collections only; every write passes model.js first (the database
// rules — firestore.community.rules — enforce the same). Nothing runs while the COMMUNITY switch is off.
import { db } from '../services/firebase';
import { doc, getDoc, setDoc, updateDoc, addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { communityOn } from './flags';
import { buildProfile, buildShare, pairId, ageBandOf } from './model';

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
export async function share(uid, userProfile, { level, to, groupId, kind, payload }) {
  if (!communityOn()) throw off();
  const r = buildShare({ owner: uid, ageBand: ageBandOf(userProfile?.age), level, to, groupId, kind, payload });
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
