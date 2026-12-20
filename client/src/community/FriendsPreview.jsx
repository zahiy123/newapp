// /friends — Stage 6.2's preview page: my friend code, adding a friend by code, incoming / outgoing requests (accept /
// decline / cancel), friends (chat / block), blocked (lift my block). A plain working page, not the design.
import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { communityOn } from './flags';
import { ensureFriendCode, requestFriendByCode, listFriendships, acceptFriend, removeFriendship, blockUser, getCommunityProfile } from './api';

export default function FriendsPreview() {
  const { user } = useAuth();
  const uid = user?.uid;
  const [code, setCode] = useState('');
  const [add, setAdd] = useState('');
  const [list, setList] = useState([]);
  const [msg, setMsg] = useState('');
  const [hasProfile, setHasProfile] = useState(null);

  const load = useCallback(async () => {
    if (!communityOn() || !uid) return;
    const p = await getCommunityProfile(uid); setHasProfile(!!p);
    if (!p) return;
    setCode(await ensureFriendCode(uid));
    setList(await listFriendships(uid));
  }, [uid]);
  useEffect(() => { Promise.resolve().then(load); }, [load]);

  if (!communityOn()) return <div dir="rtl" className="p-6">הקהילה כבויה.</div>;
  if (hasProfile === false) return <div dir="rtl" className="max-w-2xl mx-auto p-4 text-sm">קודם צור פרופיל קהילה. <Link to="/community" className="underline">לקהילה</Link></div>;

  const act = async (fn, done) => { try { await fn(); setMsg(done); } catch (e) { setMsg(e.message); } await load(); };
  const group = (s) => list.filter(f => f.state === s);
  const row = (f, buttons) => (
    <div key={f.uid} className="flex items-center justify-between gap-2 py-1">
      <span>{f.name}{f.classification ? <span className="text-gray-600"> · {f.classification}</span> : null}</span>
      <span className="flex gap-2">{buttons}</span>
    </div>
  );
  return (
    <div dir="rtl" className="max-w-2xl mx-auto p-4 space-y-4 text-gray-900">
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">שלב 6.2, תצוגה מקדימה בלבד: חברים. המתג כבוי באתר.</div>
      <h1 className="text-xl font-bold">חברים</h1>
      <div className="rounded-lg border p-3 text-sm space-y-2">
        <div>הקוד שלך: <b className="tracking-widest">{code || '…'}</b> — תן אותו רק למי שאתה רוצה שיוסיף אותך</div>
        <label htmlFor="c-add" className="block">הוספת חבר לפי קוד
          <input id="c-add" value={add} maxLength={6} onChange={e => setAdd(e.target.value.toUpperCase())} className="mt-1 w-full rounded border px-2 py-1.5" />
        </label>
        <button type="button" onClick={() => act(async () => { const r = await requestFriendByCode(uid, add); if (!r.ok) throw new Error(r.error); setAdd(''); }, 'הבקשה נשלחה — ממתינה לאישור של החבר')} className="rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white">שלח בקשה</button>
        {msg && <div>{msg}</div>}
      </div>
      <div className="rounded-lg border p-3 text-sm">
        <div className="font-medium">בקשות שקיבלת</div>
        {group('incoming').length ? group('incoming').map(f => row(f, [
          <button key="a" type="button" className="underline" onClick={() => act(() => acceptFriend(uid, f.uid), `${f.name} חבר שלך עכשיו`)}>אשר</button>,
          <button key="d" type="button" className="underline" onClick={() => act(() => removeFriendship(uid, f.uid), 'הבקשה נדחתה')}>דחה</button>,
          <button key="b" type="button" className="underline" onClick={() => act(() => blockUser(uid, f.uid), 'נחסם')}>חסום</button>,
        ])) : <div className="text-gray-600">אין</div>}
      </div>
      <div className="rounded-lg border p-3 text-sm">
        <div className="font-medium">בקשות ששלחת</div>
        {group('outgoing').length ? group('outgoing').map(f => row(f, [<button key="c" type="button" className="underline" onClick={() => act(() => removeFriendship(uid, f.uid), 'הבקשה בוטלה')}>בטל</button>])) : <div className="text-gray-600">אין</div>}
      </div>
      <div className="rounded-lg border p-3 text-sm">
        <div className="font-medium">החברים שלך</div>
        {group('friends').length ? group('friends').map(f => row(f, [
          <Link key="m" to={`/chat/${f.uid}`} className="underline">הודעות</Link>,
          <button key="r" type="button" className="underline" onClick={() => act(() => removeFriendship(uid, f.uid), 'הוסר מהחברים')}>הסר</button>,
          <button key="b" type="button" className="underline" onClick={() => act(() => blockUser(uid, f.uid), 'נחסם')}>חסום</button>,
        ])) : <div className="text-gray-600">עוד אין</div>}
      </div>
      {group('blocked_by_me').length > 0 && (
        <div className="rounded-lg border p-3 text-sm">
          <div className="font-medium">חסומים</div>
          {group('blocked_by_me').map(f => row(f, [<button key="u" type="button" className="underline" onClick={() => act(() => removeFriendship(uid, f.uid), 'החסימה הוסרה')}>הסר חסימה</button>]))}
        </div>
      )}
      <Link to="/community" className="text-sm underline">← חזרה לקהילה</Link>
    </div>
  );
}
