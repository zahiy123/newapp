// /chat/:uid — Stage 6.2's preview page: a 1-on-1 conversation with an ACCEPTED friend (text only; a pain report / a
// file is blocked before sending — and by the rules). A plain working page, not the design.
import { useEffect, useState, useCallback } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { communityOn } from './flags';
import { listMessages, sendMessage, listFriendships } from './api';
import { textBlockReason, MESSAGE_MAX } from './model';

export default function ChatPreview() {
  const { user } = useAuth();
  const uid = user?.uid;
  const { uid: friendUid } = useParams();
  const [friend, setFriend] = useState(null);
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState('');
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    if (!communityOn() || !uid) return;
    const f = (await listFriendships(uid)).find(x => x.uid === friendUid) || null;
    setFriend(f);
    if (f?.state === 'friends') setMsgs(await listMessages(uid, friendUid));
  }, [uid, friendUid]);
  useEffect(() => { Promise.resolve().then(load); const id = setInterval(load, 3000); return () => clearInterval(id); }, [load]);

  if (!communityOn()) return <div dir="rtl" className="p-6">הקהילה כבויה.</div>;
  if (friend && friend.state !== 'friends') return <div dir="rtl" className="max-w-2xl mx-auto p-4 text-sm">הודעות רק בין חברים מאושרים. <Link to="/friends" className="underline">לחברים</Link></div>;

  async function send() {
    const why = textBlockReason(text);
    if (why) { setErr(why); return; }
    const r = await sendMessage(uid, friendUid, text);
    if (!r.ok) { setErr(r.errors.join(' · ')); return; }
    setText(''); setErr(''); await load();
  }
  return (
    <div dir="rtl" className="max-w-2xl mx-auto p-4 space-y-3 text-gray-900">
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">שלב 6.2, תצוגה מקדימה בלבד: הודעות פרטיות, רק בין חברים מאושרים. דיווחי כאב וקבצים לא נשלחים.</div>
      <h1 className="text-xl font-bold">{friend?.name || '…'}</h1>
      <div className="rounded-lg border p-3 text-sm space-y-1">
        {msgs.length ? msgs.map(m => <div key={m.id}><b>{m.from === uid ? 'אני' : friend?.name}:</b> {m.text}</div>) : <div className="text-gray-600">עוד אין הודעות</div>}
      </div>
      <label htmlFor="c-msg" className="block text-sm">הודעה
        <input id="c-msg" value={text} maxLength={MESSAGE_MAX} onChange={e => { setText(e.target.value); setErr(''); }} className="mt-1 w-full rounded border px-2 py-1.5" />
      </label>
      <button type="button" onClick={send} className="rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white">שלח</button>
      {err && <div className="text-sm text-red-700">{err}</div>}
      <Link to="/friends" className="text-sm underline">← חזרה לחברים</Link>
    </div>
  );
}
