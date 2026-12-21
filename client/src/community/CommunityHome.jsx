// /community — Stage 6.0's preview page: the infrastructure only (the community profile, the 4 privacy levels with
// "only me" by default, age 14+). A plain working page, NOT the community's design (the UI waits for the style the
// owner and his partner choose).
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { communityOn } from './flags';
import { ageBandOf, levelsFor, PRIVACY_LABELS, DEFAULT_PRIVACY, SPORTS } from './model';
import { getCommunityProfile, saveCommunityProfile, getClassificationShare, setClassificationShare } from './api';
import { classify } from './classification';

const NEVER = ['דיווחי כאב וחלון הכאב', 'הדגשים, המגבלות והתוכנית של הפיזיותרפיסט', 'הסריקה האנטומית', 'התמונות שנשלחות למאמן בכל חזרה', 'וידאו (לא נשמר בכלל)'];

export default function CommunityHome() {
  const { user, userProfile } = useAuth();
  const band = ageBandOf(userProfile?.age);
  const [saved, setSaved] = useState(null);
  const [form, setForm] = useState({ displayName: '', sport: '', visibility: DEFAULT_PRIVACY });
  const [msg, setMsg] = useState('');
  const [clsShare, setClsShare] = useState('hidden');          // (6.2) the optional classification share — hidden by default
  const [clsMsg, setClsMsg] = useState('');

  useEffect(() => {
    if (!communityOn() || !user?.uid || !band) return;
    getCommunityProfile(user.uid).then((p) => { if (p) { setSaved(p); setForm({ displayName: p.displayName || '', sport: p.sport || '', visibility: p.visibility || DEFAULT_PRIVACY }); getClassificationShare(user.uid).then(setClsShare).catch(() => {}); } }).catch(() => {});
  }, [user?.uid, band]);

  if (!communityOn()) return <div dir="rtl" className="p-6">הקהילה כבויה (המתג COMMUNITY כבוי).</div>;

  async function save() {
    const r = await saveCommunityProfile(user.uid, userProfile, { displayName: form.displayName, sport: form.sport || null, visibility: form.visibility });
    if (r.ok) { setSaved(r.doc); setMsg('נשמר'); } else setMsg(r.errors.join(' · '));
  }

  return (
    <div dir="rtl" className="max-w-2xl mx-auto p-4 space-y-4 text-gray-900">
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">שלב 6.0, תצוגה מקדימה בלבד: תשתית הקהילה. המתג כבוי באתר, והאימון היחיד ומצב המשחק לא נגועים.</div>
      <h1 className="text-xl font-bold">הקהילה</h1>
      {!band ? (
        <p className="text-sm">הקהילה פתוחה מגיל 14 ומעלה. האימון האישי שלך לא משתנה.</p>
      ) : (
        <>
          <p className="text-sm text-gray-600">קבוצת גיל: {band === '18+' ? '18 ומעלה' : '14–17 (הפרופיל גלוי לכל היותר לחברים מאושרים, והפורום מפוקח)'}</p>
          <div className="space-y-3 rounded-lg border p-3">
            <label htmlFor="c-name" className="block text-sm font-medium">שם תצוגה
              <input id="c-name" value={form.displayName} maxLength={40} onChange={e => setForm({ ...form, displayName: e.target.value })} className="mt-1 w-full rounded border px-2 py-1.5" />
            </label>
            <label htmlFor="c-sport" className="block text-sm font-medium">ענף (רשות)
              <select id="c-sport" value={form.sport} onChange={e => setForm({ ...form, sport: e.target.value })} className="mt-1 w-full rounded border px-2 py-1.5">
                <option value="">—</option>
                {SPORTS.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <fieldset className="text-sm">
              <legend className="font-medium">מי רואה את הפרופיל שלך</legend>
              {levelsFor(band).map(l => (
                <label key={l} htmlFor={`c-vis-${l}`} className="flex items-center gap-2 py-0.5">
                  <input id={`c-vis-${l}`} type="radio" name="vis" checked={form.visibility === l} onChange={() => setForm({ ...form, visibility: l })} />
                  {PRIVACY_LABELS[l].he}{l === DEFAULT_PRIVACY ? ' (ברירת מחדל)' : ''}
                </label>
              ))}
            </fieldset>
            <button type="button" onClick={save} className="rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white">שמור</button>
            {msg && <div className="text-sm">{msg}</div>}
          </div>
          {saved && <pre className="rounded bg-gray-50 p-2 text-xs" dir="ltr">{JSON.stringify(saved, null, 2)}</pre>}
        </>
      )}
      <div className="rounded-lg border p-3 text-sm">
        <div className="font-medium">לעולם לא משותף, בשום רמה:</div>
        <ul className="list-disc ps-5">{NEVER.map(n => <li key={n}>{n}</li>)}</ul>
      </div>
      {saved && (
        <fieldset className="rounded-lg border p-3 text-sm">
          <legend className="font-medium">שיתוף הסיווג שלך (רשות)</legend>
          <div className="text-gray-600">{classify(userProfile || {}).he}</div>
          {['hidden', ...levelsFor(band).filter(l => l !== 'only_me')].map(l => (
            <label key={l} htmlFor={`c-cls-${l}`} className="flex items-center gap-2 py-0.5">
              <input id={`c-cls-${l}`} type="radio" name="cls" checked={clsShare === l} onChange={async () => { const r = await setClassificationShare(user.uid, userProfile, l); if (r.ok) { setClsShare(l); setClsMsg(l === 'hidden' ? 'מוסתר — לא נשמר כלום' : 'נשמר'); } else setClsMsg(r.errors.join(' · ')); }} />
              {l === 'hidden' ? 'מוסתר (ברירת מחדל)' : PRIVACY_LABELS[l].he}
            </label>
          ))}
          {clsMsg && <div>{clsMsg}</div>}
        </fieldset>
      )}
      <Link to="/friends" className="text-sm underline">חברים והודעות ←</Link>
      <Link to="/card" className="text-sm underline">כרטיס ההתקדמות שלי ←</Link>
      <Link to="/sports" className="text-sm underline">הענפים והסיווג ←</Link>
      <Link to="/co-training" className="text-sm underline">אימון משותף ←</Link>
      <Link to="/room" className="text-sm underline">חדר אימון (זוגי / עד 4) ←</Link>
      <Link to="/pitch" className="text-sm underline">המגרש הווירטואלי ←</Link>
      <Link to="/invites" className="text-sm underline">הזמנות לאימון ←</Link>
      <Link to="/forum" className="text-sm underline">הפורום ←</Link>
    </div>
  );
}
