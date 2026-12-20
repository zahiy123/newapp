// /invites — TRAINING INVITATIONS (Stage 6.4, owner 2026-12-20). A community screen, behind the SESSIONS switch (off);
// opened only by the community preview. Invite an ACCEPTED friend → he accepts or offers another time → the final OK;
// decline / cancel; "add to calendar" (.ics, made on this device); in-app reminders. Never pain / physio / medical:
// the invitation holds only who / when / the sport / a short clean note; a physio / pain warning is shown to ME only.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
import { db } from '../services/firebase';
import { useAuth } from '../context/AuthContext';
import { communityOn } from './flags';
import { ageBandOf } from './model';
import { sportLabel } from './sports';
import { listFriendships, getCommunityProfile, listInvites, sendInvite, respondToInvite, sessionsOn } from './api';
import { STATUS, STATUS_HE, MAX_COUNTERS, actionsFor, overlapsWith, remindersFor, untilHe, otherOf } from './sessions/invite';
import { toIcs, downloadIcs } from './sessions/calendar';

const DAY = 86400000;
const when = (d) => { const v = d?.createdAt || d?.date || d?.at || d?.timestamp; return v?.toMillis ? v.toMillis() : v?.toDate ? v.toDate().getTime() : typeof v === 'number' ? v : null; };
const fmt = (ms) => new Date(ms).toLocaleString('he-IL', { weekday: 'long', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
const tzNow = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } };
const toMs = (date, time) => { if (!date || !time) return null; const t = new Date(`${date}T${time}`).getTime(); return Number.isFinite(t) ? t : null; };
const MINUTES = [20, 30, 45, 60, 90];

export default function InvitesPreview() {
  const { user, userProfile } = useAuth();
  const uid = user?.uid;
  const band = ageBandOf(userProfile?.age);
  const on = communityOn() && sessionsOn();
  const [friends, setFriends] = useState([]);
  const [invites, setInvites] = useState([]);
  const [mySport, setMySport] = useState(null);
  const [warnMe, setWarnMe] = useState(false);
  const [form, setForm] = useState({ to: '', date: '', time: '', minutes: 45, note: '' });
  const [counter, setCounter] = useState(null);          // { id, date, time, minutes }
  const [msg, setMsg] = useState('');
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(() => listInvites(uid).then(setInvites).catch(() => {}), [uid]);
  useEffect(() => {
    if (!on || !uid || !band) return;
    Promise.resolve().then(load);
    listFriendships(uid).then(l => setFriends(l.filter(f => f.state === 'friends'))).catch(() => {});
    getCommunityProfile(uid).then(p => setMySport(p?.sport || null)).catch(() => {});
    // MY physio limits / recent pain → a warning to ME only (never written into the invitation, never shown to the friend)
    Promise.all([
      ...['clinicalConstraints', 'clinicianPlans', 'clinicalLocks'].map(c => getDoc(doc(db, 'users', uid, c, 'current')).then(s => (s.exists() ? 1 : 0)).catch(() => 0)),
      getDocs(collection(db, 'users', uid, 'painLog')).then(s => s.docs.filter(d => { const t = when(d.data()); return t == null || Date.now() - t < 14 * DAY; }).length).catch(() => 0),
    ]).then(v => setWarnMe(v.some(Boolean)));
  }, [on, uid, band, load]);
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(id); }, []);

  const nameOf = (u) => friends.find(f => f.uid === u)?.name || 'חבר';
  const bandOf = (u) => friends.find(f => f.uid === u)?.band || null;
  const start = toMs(form.date, form.time);
  const clash = useMemo(() => (start ? overlapsWith({ start, minutes: Number(form.minutes) }, invites) : []), [start, form.minutes, invites]);
  const reminders = remindersFor(invites, now);

  async function send() {
    setMsg('');
    const f = friends.find(x => x.uid === form.to);
    const r = await sendInvite(uid, { to: form.to, friendState: f?.state, start, minutes: Number(form.minutes), tz: tzNow(), sport: mySport, note: form.note });
    if (!r.ok) { setMsg(r.reason); return; }
    setMsg(`ההזמנה נשלחה ל${f.name}`); setForm(x => ({ ...x, date: '', time: '', note: '' })); load();
  }
  async function act(inv, action) {
    setMsg('');
    let opts = {};
    if (action === 'counter') {
      if (!counter || counter.id !== inv.id) { setCounter({ id: inv.id, date: '', time: '', minutes: inv.minutes }); return; }
      opts = { start: toMs(counter.date, counter.time), minutes: Number(counter.minutes), tz: tzNow() };
    }
    const r = await respondToInvite(uid, inv, action, opts);
    if (!r.ok) { setMsg(r.reason); return; }
    setCounter(null);
    setMsg({ accept: 'האימון נקבע', counter: 'הצעת מועד אחר', decline: 'ההזמנה נדחתה', cancel: 'בוטל' }[action]); load();
  }
  function addToCalendar(inv) {
    const other = otherOf(inv, uid);
    downloadIcs(toIcs({ inv, partnerName: nameOf(other), myBand: band, partnerBand: bandOf(other) }), `co-training-${new Date(inv.start).toISOString().slice(0, 10)}.ics`);
  }

  if (!communityOn()) return <div dir="rtl" className="max-w-2xl mx-auto p-4 text-sm">הקהילה כבויה. </div>;
  if (!on) return <div dir="rtl" className="max-w-2xl mx-auto p-4 text-sm">הזימון כבוי (המתג SESSIONS כבוי). <Link to="/community" className="underline">לקהילה</Link></div>;
  if (!band) return <div dir="rtl" className="max-w-2xl mx-auto p-4 text-sm">הקהילה פתוחה מגיל 14 ומעלה.</div>;

  const mineTurn = invites.filter(x => (x.status === STATUS.PROPOSED || x.status === STATUS.COUNTERED) && x.turn === uid);
  const theirTurn = invites.filter(x => (x.status === STATUS.PROPOSED || x.status === STATUS.COUNTERED) && x.turn !== uid);
  const scheduled = invites.filter(x => x.status === STATUS.SCHEDULED && x.start + x.minutes * 60000 > now);
  const past = invites.filter(x => !mineTurn.includes(x) && !theirTurn.includes(x) && !scheduled.includes(x));

  const card = (inv) => {
    const other = otherOf(inv, uid); const acts = actionsFor(inv, uid, now);
    return (
      <div key={inv.id} className="rounded-lg border p-3 text-sm space-y-2">
        <div><b>{nameOf(other)}</b> · {fmt(inv.start)} · {inv.minutes} דקות{inv.sport ? ` · ${sportLabel(inv.sport)}` : ''}</div>
        <div className="text-gray-600">{STATUS_HE[inv.status]}{inv.status === STATUS.COUNTERED ? ` (${inv.lastBy === uid ? 'הצעת' : `${nameOf(other)} הציע`} · סבב ${inv.rounds} מתוך ${MAX_COUNTERS})` : ''}{inv.status === STATUS.CANCELLED || inv.status === STATUS.DECLINED ? ` · ${inv.lastBy === uid ? 'על ידך' : `על ידי ${nameOf(other)}`}` : ''}{(inv.status === STATUS.PROPOSED || inv.status === STATUS.COUNTERED) && inv.turn !== uid ? ` · ממתין לתשובה של ${nameOf(other)}` : ''}</div>
        {inv.note && <div>“{inv.note}”</div>}
        {counter?.id === inv.id && (
          <div className="flex gap-2">
            <input type="date" aria-label="תאריך חלופי" value={counter.date} onChange={e => setCounter(c => ({ ...c, date: e.target.value }))} className="mt-1 w-full rounded border px-2 py-1.5" />
            <input type="time" aria-label="שעה חלופית" value={counter.time} onChange={e => setCounter(c => ({ ...c, time: e.target.value }))} className="mt-1 w-full rounded border px-2 py-1.5" />
          </div>
        )}
        {!!acts.length && (
          <div className="flex gap-2">
            {acts.includes('accept') && <button type="button" onClick={() => act(inv, 'accept')} className="rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white">{inv.status === STATUS.COUNTERED ? 'אשר סופית' : 'אשר'}</button>}
            {acts.includes('counter') && <button type="button" onClick={() => act(inv, 'counter')} className="rounded border px-4 py-2 text-sm">{counter?.id === inv.id ? 'שלח מועד חלופי' : 'הצע מועד אחר'}</button>}
            {acts.includes('decline') && <button type="button" onClick={() => act(inv, 'decline')} className="rounded border px-4 py-2 text-sm">דחה</button>}
            {acts.includes('calendar') && <button type="button" onClick={() => addToCalendar(inv)} className="rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white">הוסף ליומן</button>}
            {acts.includes('cancel') && <button type="button" onClick={() => act(inv, 'cancel')} className="rounded border px-4 py-2 text-sm">{inv.status === STATUS.SCHEDULED ? 'בטל אימון' : 'בטל הזמנה'}</button>}
          </div>
        )}
      </div>
    );
  };
  const section = (title, list) => (list.length ? <div className="space-y-2"><h2 className="font-bold">{title}</h2>{list.map(card)}</div> : null);

  return (
    <div dir="rtl" className="max-w-2xl mx-auto p-4 space-y-4 text-gray-900">
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">שלב 6.4, תצוגה מקדימה בלבד: הזמנות לאימון בין חברים מאושרים. המתג כבוי באתר.</div>
      <h1 className="text-xl font-bold">הזמנות לאימון</h1>
      {reminders.map(r => {
        const inv = invites.find(x => x.id === r.id);
        return <div key={r.id} className="rounded-lg border p-3 text-sm">⏰ תזכורת: אימון משותף עם {nameOf(otherOf(inv, uid))} {untilHe(r.minutesTo)}{r.now && <> · <Link to="/co-training" className="underline">להצטרפות</Link></>}</div>;
      })}
      {warnMe && <div className="rounded-lg border p-3 text-sm">שים לב (רק אתה רואה את זה): יש לך מגבלות מהפיזיותרפיסט או דיווח כאב לאחרונה. אפשר לקבוע מועד, אבל האימון המשותף עצמו ייפתח לך רק אחרי חיבור מנוע האימון.</div>}
      {msg && <div className="rounded-lg border p-3 text-sm">{msg}</div>}

      <div className="rounded-lg border p-3 text-sm space-y-2">
        <h2 className="font-bold">הזמנה חדשה</h2>
        {!friends.length ? <div className="text-gray-600">אפשר להזמין רק חברים מאושרים. <Link to="/friends" className="underline">לחברים</Link></div> : (
          <>
            <label htmlFor="inv-friend" className="block">את מי
              <select id="inv-friend" value={form.to} onChange={e => setForm(x => ({ ...x, to: e.target.value }))} className="mt-1 w-full rounded border px-2 py-1.5">
                <option value="">בחר חבר</option>
                {friends.map(f => <option key={f.uid} value={f.uid}>{f.name}</option>)}
              </select>
            </label>
            <div className="flex gap-2">
              <label htmlFor="inv-date" className="block">תאריך<input id="inv-date" type="date" value={form.date} onChange={e => setForm(x => ({ ...x, date: e.target.value }))} className="mt-1 w-full rounded border px-2 py-1.5" /></label>
              <label htmlFor="inv-time" className="block">שעה<input id="inv-time" type="time" value={form.time} onChange={e => setForm(x => ({ ...x, time: e.target.value }))} className="mt-1 w-full rounded border px-2 py-1.5" /></label>
              <label htmlFor="inv-min" className="block">משך
                <select id="inv-min" value={form.minutes} onChange={e => setForm(x => ({ ...x, minutes: Number(e.target.value) }))} className="mt-1 w-full rounded border px-2 py-1.5">
                  {MINUTES.map(m => <option key={m} value={m}>{m} דק׳</option>)}
                </select>
              </label>
            </div>
            <label htmlFor="inv-note" className="block">הערה קצרה (לא חובה)<input id="inv-note" value={form.note} maxLength={140} onChange={e => setForm(x => ({ ...x, note: e.target.value }))} className="mt-1 w-full rounded border px-2 py-1.5" /></label>
            {!!clash.length && <div className="text-gray-600">שים לב: באותה שעה יש לך כבר {clash.length === 1 ? 'אימון או הזמנה' : `${clash.length} אימונים או הזמנות`} ({clash.map(x => nameOf(otherOf(x, uid))).join(', ')}).</div>}
            <button type="button" disabled={!form.to || !start} onClick={send} className="rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white">שלח הזמנה</button>
            <div className="text-gray-600">בהזמנה יש רק מועד, משך, ענף והערה. מידע רפואי, מגבלות וכאב לא נשלחים.</div>
          </>
        )}
      </div>

      {section('ממתינות לתשובה שלך', mineTurn)}
      {section('נקבעו', scheduled)}
      {section('ממתינות לחבר', theirTurn)}
      {section('קודמות', past)}
      <Link to="/community" className="text-sm underline">← חזרה לקהילה</Link>
    </div>
  );
}
