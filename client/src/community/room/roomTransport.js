// COMMUNITY 6.6 — THE ROOM's data: the room document, each member's own state, the room's chat.
//   • the app: Firestore — communityRooms/{code} (+ /members/{uid}, /messages/{id}); the community rules: only mutual
//     accepted friends join, each member writes only his own state, whitelisted fields, clean text (firestore.community.rules)
//   • the UI preview (its in-memory store is per tab): a BroadcastChannel between the tabs (the same idea as the live link's
//     handshake in useCoLink) — so several tabs can share one room
import { db } from '../../services/firebase';
import { doc, collection, getDoc, getDocs, setDoc, updateDoc, addDoc, onSnapshot, query, where, orderBy, limit, serverTimestamp } from 'firebase/firestore';

const preview = () => typeof window !== 'undefined' && (window.__LINK_SIGNAL === 'broadcast' || db?.__demo === true);

// ---------- the app: Firestore ----------
async function changeMembers(code, next) {
  for (let i = 0; i < 3; i++) {
    const s = await getDoc(doc(db, 'communityRooms', code));
    const ms = next(s.exists() ? s.data().members || [] : []);
    if (!ms) return;
    try { await updateDoc(doc(db, 'communityRooms', code), { members: ms }); return; } catch (e) { if (i === 2) throw e; }
  }
}
const fsTransport = {
  async createRoom(code, d) { await setDoc(doc(db, 'communityRooms', code), { ...d, code, createdAt: serverTimestamp() }); },
  async getRoom(code) { const s = await getDoc(doc(db, 'communityRooms', code)); return s.exists() ? { ...s.data(), code } : null; },
  async invitesFor(uid) {
    const s = await getDocs(query(collection(db, 'communityRooms'), where('invited', 'array-contains', uid)));
    return s.docs.map(d => ({ ...d.data(), code: d.id })).filter(r => r.invited?.includes(uid) && r.status !== 'done');
  },
  // the members list: read → the same list + me (the rules check exactly that); someone joined at the same moment → retry
  async join(code, uid) { await changeMembers(code, (ms) => (ms.includes(uid) ? null : [...ms, uid])); },
  async leave(code, uid) { await changeMembers(code, (ms) => (ms.includes(uid) ? ms.filter(u => u !== uid) : null)); },
  async hostUpdate(code, fields) { await updateDoc(doc(db, 'communityRooms', code), fields); },
  watchRoom(code, cb) { return onSnapshot(doc(db, 'communityRooms', code), (s) => cb(s.exists() ? { ...s.data(), code } : null), () => {}); },
  async writeState(code, uid, state) { await setDoc(doc(db, 'communityRooms', code, 'members', uid), { ...state, lastSeen: serverTimestamp() }, { merge: true }); },
  watchStates(code, cb) {
    return onSnapshot(collection(db, 'communityRooms', code, 'members'), (s) => cb(Object.fromEntries(s.docs.map(d => [d.id, d.data()]))), () => {});
  },
  async sendMessage(code, msg) { await addDoc(collection(db, 'communityRooms', code, 'messages'), { ...msg, at: serverTimestamp() }); },
  watchMessages(code, cb) {
    return onSnapshot(query(collection(db, 'communityRooms', code, 'messages'), orderBy('at', 'asc'), limit(100)), (s) => cb(s.docs.map(d => ({ id: d.id, ...d.data() }))), () => {});
  },
};

// ---------- the preview: a BroadcastChannel replica shared by the tabs ----------
function broadcastTransport() {
  const ch = new BroadcastChannel('community-rooms');
  const R = { rooms: {}, states: {}, msgs: {} };
  const subs = new Set();
  const emit = () => subs.forEach(f => f());
  const apply = (m) => {
    if (m.t === 'room') R.rooms[m.code] = m.doc;
    else if (m.t === 'state') R.states[m.code] = { ...(R.states[m.code] || {}), [m.uid]: { ...((R.states[m.code] || {})[m.uid] || {}), ...m.state } };
    else if (m.t === 'msg') { const l = R.msgs[m.code] || []; if (!l.some(x => x.id === m.msg.id)) R.msgs[m.code] = [...l, m.msg]; }
    else if (m.t === 'full') {
      Object.assign(R.rooms, m.data.rooms);
      for (const [c, s] of Object.entries(m.data.states)) R.states[c] = { ...(R.states[c] || {}), ...s };
      for (const [c, l] of Object.entries(m.data.msgs)) for (const msg of l) apply({ t: 'msg', code: c, msg });
    }
  };
  ch.onmessage = (e) => { if (e.data?.t === 'sync?') { ch.postMessage({ t: 'full', data: R }); return; } apply(e.data); emit(); };
  ch.postMessage({ t: 'sync?' });
  const send = (m) => { apply(m); ch.postMessage(m); emit(); };
  const watch = (pick, cb) => { const f = () => cb(pick()); subs.add(f); f(); return () => subs.delete(f); };
  const room = (code) => (R.rooms[code] ? { ...R.rooms[code] } : null);
  return {
    async createRoom(code, d) { send({ t: 'room', code, doc: { ...d, code, createdAt: Date.now() } }); },
    async getRoom(code) { return room(code); },
    async invitesFor(uid) { return Object.values(R.rooms).filter(r => r.invited?.includes(uid) && r.status !== 'done'); },
    async join(code, uid) { const r = room(code); if (r && !r.members.includes(uid)) send({ t: 'room', code, doc: { ...r, members: [...r.members, uid] } }); },
    async leave(code, uid) { const r = room(code); if (r) send({ t: 'room', code, doc: { ...r, members: r.members.filter(u => u !== uid) } }); },
    async hostUpdate(code, fields) { const r = room(code); if (r) send({ t: 'room', code, doc: { ...r, ...fields } }); },
    watchRoom(code, cb) { return watch(() => room(code), cb); },
    async writeState(code, uid, state) { send({ t: 'state', code, uid, state: { ...state, lastSeen: Date.now() } }); },
    watchStates(code, cb) { return watch(() => ({ ...(R.states[code] || {}) }), cb); },
    async sendMessage(code, msg) { send({ t: 'msg', code, msg: { ...msg, id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, at: Date.now() } }); },
    watchMessages(code, cb) { return watch(() => [...(R.msgs[code] || [])], cb); },
  };
}

let bt = null;
/** The room's data layer for this environment. */
export const roomData = () => (preview() ? (bt ||= broadcastTransport()) : fsTransport);
