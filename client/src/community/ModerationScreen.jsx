// /moderation — THE MODERATOR's screen (Stage 6.3, owner 2026-12-21). Behind the MODERATION switch (off); opened only
// by the community preview. The SERVER decides who may use it (a verified token + ADMIN_EMAILS — today the owner only;
// fail closed) — this screen only shows what the server returns: the held posts / replies (14–17 first, with the
// 24-hour target) and the open reports ('medical' first): the text, the topic, the age band — never a profile.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { communityOn } from './flags';
import { moderationOn, moderationQueue, moderationApprove, moderationReject, moderationResolveReport } from './api';
import { MOD_REASONS, REPORT_REASONS, TEEN_TARGET_HOURS, dueHe } from './forum/forum';

const BAND_HE = { '14-17': 'נוער 14–17', '18+': 'בוגר' };

function Decide({ onApprove, onReject, approveLabel = 'אשר ופרסם', rejectLabel = 'דחה' }) {
  const [reason, setReason] = useState('');
  return (
    <div className="flex gap-2">
      {onApprove && <button type="button" onClick={onApprove} className="rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white">{approveLabel}</button>}
      <select aria-label="סיבת הדחייה" value={reason} onChange={e => setReason(e.target.value)} className="mt-1 w-full rounded border px-2 py-1.5">
        <option value="">סיבה…</option>
        {Object.entries(MOD_REASONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <button type="button" disabled={!reason} onClick={() => onReject(reason)} className="rounded border px-4 py-2 text-sm">{rejectLabel}</button>
    </div>
  );
}

export default function ModerationScreen() {
  const [q, setQ] = useState(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const load = useCallback(async () => {
    const r = await moderationQueue();
    if (!r.ok) { setErr(r.reason); setQ(null); return; }
    setErr(''); setQ(r);
  }, []);
  useEffect(() => { if (moderationOn()) Promise.resolve().then(load); }, [load]);
  const act = async (p, done) => { const r = await p; setMsg(r.ok ? done : r.reason); load(); };

  if (!communityOn() || !moderationOn()) return <div dir="rtl" className="max-w-2xl mx-auto p-4 text-sm">המודרציה כבויה (המתג MODERATION כבוי). <Link to="/community" className="underline">לקהילה</Link></div>;
  return (
    <div dir="rtl" className="max-w-2xl mx-auto p-4 space-y-4 text-gray-900">
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">שלב 6.3, תצוגה מקדימה בלבד: מסך המנחה. השרת בודק שאתה המנחה. המתג כבוי באתר.</div>
      <h1 className="text-xl font-bold">אישור תוכן</h1>
      {err && <div className="rounded-lg border p-3 text-sm">{err}</div>}
      {msg && <div className="rounded-lg border p-3 text-sm">{msg}</div>}
      {q && (
        <>
          <div className="rounded-lg border p-3 text-sm">ממתינים: <b>{q.summary.pending}</b> · מהם נוער: <b>{q.summary.teenPending}</b>{q.summary.overdue ? <> · <b>{q.summary.overdue} באיחור</b> מיעד {TEEN_TARGET_HOURS} השעות</> : null} · דיווחים פתוחים: <b>{q.summary.reports}</b></div>
          <h2 className="font-bold">ממתינים לאישור</h2>
          {!q.items.length && <div className="text-sm text-gray-600">אין תוכן שממתין.</div>}
          {q.items.map(i => (
            <div key={`${i.kind}-${i.id}`} className="rounded-lg border p-3 text-sm space-y-2">
              <div className="text-gray-600">{i.kind === 'post' ? 'פוסט' : 'תגובה'} · {i.topicTitle} · {BAND_HE[i.band] || i.band}{i.dueAt ? ` · ${dueHe(i.dueAt)}` : ''}</div>
              {i.title && <div className="font-bold">{i.title}</div>}
              <div>{i.text}</div>
              <Decide onApprove={() => act(moderationApprove(i.kind, i.id), 'פורסם')} onReject={(reason) => act(moderationReject(i.kind, i.id, reason), 'נדחה, והכותב קיבל הודעה עם הסיבה')} />
            </div>
          ))}
          <h2 className="font-bold">דיווחים</h2>
          {!q.reports.length && <div className="text-sm text-gray-600">אין דיווחים פתוחים.</div>}
          {q.reports.map(r => (
            <div key={r.id} className="rounded-lg border p-3 text-sm space-y-2">
              <div className="text-gray-600">דיווח: {REPORT_REASONS[r.reason] || r.reason} · {r.kind === 'post' ? 'פוסט' : 'תגובה'}{r.target ? ` · ${r.target.topicTitle}` : ''}</div>
              {r.target ? <div>{r.target.title ? <b>{r.target.title}: </b> : null}{r.target.text}</div> : <div className="text-gray-600">התוכן כבר נמחק.</div>}
              <Decide approveLabel="השאר (הדיווח לא מוצדק)" rejectLabel="הסר" onApprove={() => act(moderationResolveReport(r.id, 'dismiss'), 'הדיווח נסגר, התוכן נשאר')}
                onReject={(reason) => act(moderationResolveReport(r.id, 'remove', reason), 'התוכן הוסר, והכותב קיבל הודעה עם הסיבה')} />
            </div>
          ))}
        </>
      )}
      <Link to="/forum" className="text-sm underline">← לפורום</Link>
    </div>
  );
}
