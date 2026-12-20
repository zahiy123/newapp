// /card — Stage 6.2's preview page: my progress card (from my own finished workouts, read-only) and who sees it — the
// 4 levels, "only me" by default (a 14–17 member: only me / a friend). A plain working page, not the design.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { communityOn } from './flags';
import { myProgressCard, share, listFriendships } from './api';
import { ageBandOf, levelsFor, PRIVACY_LABELS, DEFAULT_PRIVACY } from './model';
import { METRIC_LABELS } from './sports';
import { classify } from './classification';

export default function CardPreview() {
  const { user, userProfile } = useAuth();
  const uid = user?.uid;
  const band = ageBandOf(userProfile?.age);
  const [card, setCard] = useState(null);
  const [level, setLevel] = useState(DEFAULT_PRIVACY);
  const [to, setTo] = useState('');
  const [friends, setFriends] = useState([]);
  const [title, setTitle] = useState('החודש שלי');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    if (!communityOn() || !uid || !band) return;
    myProgressCard(uid, userProfile).then(setCard).catch(e => setMsg(e.message));
    listFriendships(uid).then(l => setFriends(l.filter(f => f.state === 'friends'))).catch(() => {});
  }, [uid, band, userProfile]);

  if (!communityOn()) return <div dir="rtl" className="p-6">הקהילה כבויה.</div>;
  if (!band) return <div dir="rtl" className="max-w-2xl mx-auto p-4 text-sm">הקהילה פתוחה מגיל 14 ומעלה.</div>;

  async function doShare() {
    const r = await share(uid, userProfile, { level, to: level === 'friend' ? to : undefined, groupId: level === 'group' ? 'preview-group' : undefined, kind: 'progress_card', payload: { ...card.payload, title } , sport: classify(userProfile).mode });
    setMsg(r.ok ? `נשמר — רואה אותו: ${PRIVACY_LABELS[level].he}${level === 'group' ? ' (קבוצות ייפתחו בשלב 6.3 — עד אז רק אתה)' : ''}` : r.errors.join(' · '));
  }
  return (
    <div dir="rtl" className="max-w-2xl mx-auto p-4 space-y-4 text-gray-900">
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">שלב 6.2, תצוגה מקדימה בלבד: כרטיס התקדמות. נבנה מהאימונים שלך בלי לשנות אותם; בלי כאב ובלי מידע רפואי.</div>
      <h1 className="text-xl font-bold">כרטיס ההתקדמות שלי</h1>
      <div className="rounded-lg border p-3 text-sm space-y-1">
        <label htmlFor="c-title" className="block">כותרת
          <input id="c-title" value={title} maxLength={80} onChange={e => setTitle(e.target.value)} className="mt-1 w-full rounded border px-2 py-1.5" />
        </label>
        {card ? Object.entries(card.payload).map(([k, v]) => <div key={k}>{METRIC_LABELS[k] || k}: <b>{k === 'accuracyPct' ? `${v}%` : v}</b></div>) : <div className="text-gray-600">…</div>}
      </div>
      <fieldset className="rounded-lg border p-3 text-sm">
        <legend className="font-medium">מי רואה את הכרטיס</legend>
        {levelsFor(band).map(l => (
          <label key={l} htmlFor={`c-lvl-${l}`} className="flex items-center gap-2 py-0.5">
            <input id={`c-lvl-${l}`} type="radio" name="lvl" checked={level === l} onChange={() => setLevel(l)} />
            {PRIVACY_LABELS[l].he}{l === DEFAULT_PRIVACY ? ' (ברירת מחדל)' : ''}
          </label>
        ))}
        {level === 'friend' && (
          <select id="c-to" value={to} onChange={e => setTo(e.target.value)} className="mt-1 w-full rounded border px-2 py-1.5">
            <option value="">בחר חבר</option>
            {friends.map(f => <option key={f.uid} value={f.uid}>{f.name}</option>)}
          </select>
        )}
      </fieldset>
      <button type="button" disabled={!card} onClick={doShare} className="rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white">שמור</button>
      {msg && <div className="text-sm">{msg}</div>}
      <Link to="/community" className="text-sm underline">← חזרה לקהילה</Link>
    </div>
  );
}
