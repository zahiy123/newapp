// /co-training — REAL CO-TRAINING for two (Stage 6.5 v2, owner 2026-12-20). A SEPARATE community screen — the solo
// workout screen is not touched. Used AS IS (never edited): the camera + skeleton (hooks/usePose), the voice
// (hooks/useSpeech), the coach's live words (utils/aiCoach → aiCue), the app's own exercise → analyzer mapping and
// analyzers (utils/exerciseAnalysis → getAnalyzer).
//   • EACH trainee picks HIS OWN workout — a day of his own plan (built for his body) — and trains it; both on the
//     screen side by side (my camera + my skeleton | the partner's live video + his skeleton points), each one's
//     exercise, reps / target and time on his tile; "I'm ready" from both → a common start → a shared finish
//   • the app's coach for two: for each trainee BY NAME, what is good and what to improve — spoken on his own device
//     only; on the partner's screen it appears as a SILENT caption with his name ("דני: ✓ …" / "דני: ↺ …");
//     the joint lines (start / together / finish) made once by the leader with both names, said on both
//   • "it hurts": stops the co-training for me; my video becomes a "pause" card; the partner sees only "pause"
// ⚠ v2 safety (until the owner decides how the solo workout's builder is reached — workouts.js): the stored day is
// used only for a trainee with no physiotherapist limits / plan and no pain in the last 14 days.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { useAuth } from '../../context/AuthContext';
import { usePose } from '../../hooks/usePose';
import { useSpeech } from '../../hooks/useSpeech';
import { aiCue } from '../../utils/aiCoach';
import { getAnalyzer } from '../../utils/exerciseAnalysis';
import { communityOn, COMMUNITY_FLAGS } from '../flags';
import { ageBandOf } from '../model';
import { classify } from '../classification';
import { listFriendships, getCommunityProfile } from '../api';
import { workoutsFromPlan, planFromWorkout, storedPlanAllowed } from './workouts';
import { createSession, reduce, bothReady, myNextStep, secondsLeft, stepOf, PHASE } from './session';
import { createCoCoach, captionFor, captionText } from './coCoach';
import { createQualityGovernor } from './quality';
import { useCoLink, newSessionCode } from './useCoLink';

const SK = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
const SK_LINES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];
const r3 = (v) => Math.round(v * 1000) / 1000;
const DAY = 86400000;
const when = (d) => { const v = d?.createdAt || d?.date || d?.at || d?.timestamp; return v?.toMillis ? v.toMillis() : v?.toDate ? v.toDate().getTime() : typeof v === 'number' ? v : null; };

function cardTrack(text) {
  const c = document.createElement('canvas'); c.width = 320; c.height = 180;
  const g = c.getContext('2d'); g.fillStyle = '#111827'; g.fillRect(0, 0, 320, 180);
  g.fillStyle = '#ffffff'; g.font = 'bold 28px sans-serif'; g.textAlign = 'center'; g.fillText(text, 160, 100);
  return c.captureStream(2).getVideoTracks()[0];
}

export default function CoTrainingScreen() {
  const { user, userProfile } = useAuth();
  const uid = user?.uid;
  const band = ageBandOf(userProfile?.age);
  const coOn = communityOn() && COMMUNITY_FLAGS.CO_TRAINING === true;
  const seated = classify(userProfile || {}).mobility === 'wheelchair';
  const [stage, setStage] = useState('setup');
  const [friends, setFriends] = useState([]);
  const [blocked, setBlocked] = useState(null);
  const [workouts, setWorkouts] = useState([]);
  const [workoutId, setWorkoutId] = useState('');
  const [friendUid, setFriendUid] = useState('');
  const [role, setRole] = useState('leader');
  const [code, setCode] = useState('');
  const [stream, setStream] = useState(null);
  const [session, setSession] = useState(null);
  const [myName, setMyName] = useState('');
  const [partnerCap, setPartnerCap] = useState('');
  const [myCap, setMyCap] = useState('');
  const [hidden, setHidden] = useState(false);
  const [qLevel, setQLevel] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [note, setNote] = useState('');
  const [myReps, setMyReps] = useState({});
  const myVideo = useRef(null); const myCanvas = useRef(null); const partnerVideo = useRef(null); const partnerCanvas = useRef(null);
  const sessionRef = useRef(null); const coachRef = useRef(null); const analyzerState = useRef({}); const lastIndex = useRef(-1);
  const partnerSk = useRef(null); const govRef = useRef(createQualityGovernor()); const poseTicks = useRef({ n: 0, last: null });
  const jointSaid = useRef(new Set()); const planSent = useRef(false); const onMsgRef = useRef(null); const myPlanRef = useRef(null);
  const live = stage === 'live';
  const pose = usePose(myCanvas, null, null, live);
  const { speak } = useSpeech('he-IL', userProfile?.age);
  const friend = friends.find(f => f.uid === friendUid);
  const link = useCoLink({ enabled: live && !!code && !!stream, role, code, me: uid, partner: friendUid, stream, onMessageRef: onMsgRef });
  useEffect(() => { sessionRef.current = session; }, [session]);

  // the setup: my friends, MY OWN workouts (my plan), and the v2 safety (physio limits / recent pain)
  useEffect(() => {
    if (!coOn || !uid || !band) return;
    listFriendships(uid).then(l => setFriends(l.filter(f => f.state === 'friends'))).catch(() => {});
    getCommunityProfile(uid).then(p => setMyName(p?.displayName || user?.displayName || '')).catch(() => {});
    getDoc(doc(db, 'users', uid)).then(s => { const ws = workoutsFromPlan(s.exists() ? s.data().trainingPlan : null); setWorkouts(ws); if (ws[0]) setWorkoutId(ws[0].id); }).catch(() => {});
    Promise.all([
      ...['clinicalConstraints', 'clinicianPlans', 'clinicalLocks'].map(c => getDoc(doc(db, 'users', uid, c, 'current')).then(s => (s.exists() ? 1 : 0)).catch(() => 0)),
      getDocs(collection(db, 'users', uid, 'painLog')).then(s => s.docs.filter(d => { const t = when(d.data()); return t == null || Date.now() - t < 14 * DAY; }).length).catch(() => 0),
    ]).then(([a, b, c, pain]) => { const r = storedPlanAllowed({ clinicalDocs: a + b + c, recentPain: pain }); if (!r.ok) setBlocked(r.reason); });
  }, [coOn, uid, band, user?.displayName]);

  const emit = useCallback((ev) => { setSession(s => (s ? reduce(s, ev) : s)); link.send({ k: 'ev', ev }); }, [link]);
  const sayAt = useCallback((text, at) => { setTimeout(() => speak(text), Math.max(0, at - Date.now())); }, [speak]);
  const joint = useCallback(async (kind) => {
    if (jointSaid.current.has(kind)) return; jointSaid.current.add(kind);
    const text = await aiCue(coachRef.current.joint(kind));            // live words only — no fixed sentence
    if (!text) return;
    const at = Date.now() + 700; link.send({ k: 'joint', text, at }); sayAt(text, at);
  }, [link, sayAt]);

  async function begin() {
    const w = workouts.find(x => x.id === workoutId); if (!w) return;
    const plan = planFromWorkout(w); myPlanRef.current = plan;
    const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 15, max: 15 } }, audio: false });
    setStream(s);
    setSession(createSession({ me: uid, partner: friendUid, leader: role === 'leader' ? uid : friendUid, plans: { [uid]: plan } }));
    coachRef.current = createCoCoach({ myName: myName || 'אני', partnerName: friend?.name || 'השותף', sport: classify(userProfile || {}).mode });
    setStage('live');
  }

  useEffect(() => {
    if (!live || !stream || !myVideo.current) return undefined;
    myVideo.current.srcObject = stream; myVideo.current.play().catch(() => {});
    if (pose.ready) pose.startLoop(myVideo.current);
    return () => pose.stopLoop();
  }, [live, stream, pose.ready]);                                                                  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (partnerVideo.current && link.remoteStream) { partnerVideo.current.srcObject = link.remoteStream; partnerVideo.current.play().catch(() => {}); } }, [link.remoteStream]);
  // once connected: my workout to the partner (its exercise names / targets only)
  useEffect(() => { if (link.status === 'connected' && !planSent.current && myPlanRef.current) { planSent.current = true; link.send({ k: 'ev', ev: { type: 'plan', who: uid, plan: myPlanRef.current } }); } }, [link.status, link, uid]);

  useEffect(() => {
    onMsgRef.current = (m) => {
      if (m.k === 'ev') setSession(s => (s ? reduce(s, m.ev) : s));
      else if (m.k === 'cap') { const t = captionText(m); setPartnerCap(t); setTimeout(() => setPartnerCap(c => (c === t ? '' : c)), 6000); }
      else if (m.k === 'joint') sayAt(m.text, m.at);
      else if (m.k === 'sk') partnerSk.current = m.p;
    };
  });

  // MY analysis (10 a second): MY exercise → the app's own analyzer for it → my reps + my coach line
  useEffect(() => {
    if (!live) return undefined;
    const id = setInterval(async () => {
      const s = sessionRef.current; const lm = pose.landmarksRef.current;
      if (lm && lm !== poseTicks.current.last) { poseTicks.current.n += 1; poseTicks.current.last = lm; }
      if (lm) link.send({ k: 'sk', p: SK.map(i => (lm[i] ? [r3(lm[i].x), r3(lm[i].y)] : null)) });
      if (!s || s.phase !== PHASE.TRAINING) return;
      const x = s.p[s.me]; const st = stepOf(s, s.me);
      if (!st || x.paused || x.done || !lm || Date.now() < (x.stepAt ?? 0)) return;
      if (x.index !== lastIndex.current) { analyzerState.current = {}; lastIndex.current = x.index; }
      const { analyze } = getAnalyzer(st.analyzerName, { seated });
      const out = analyze(lm, analyzerState.current); analyzerState.current = out || {};
      const count = Math.max(out?.reps || 0, out?.feedback?.count || 0);
      if (st.reps && count > x.reps) { emit({ type: 'rep', who: s.me, index: x.index, count }); setMyReps(r => ({ ...r, [st.he]: count })); }
      const line = coachRef.current.myLine(out?.feedback, { exercise: st.he, rep: count, now: Date.now() });
      if (line) {
        const text = (await aiCue(line.facts)) || line.fallback;      // (the analyzer's own measured line if the AI is late — as solo)
        if (!text) return;
        speak(text); setMyCap(text);                                   // spoken HERE only
        const cap = captionFor(myName || 'אני', line, text); if (cap) link.send(cap);   // a SILENT caption THERE, with my name
      }
    }, 100);
    return () => clearInterval(id);
  }, [live, emit, link, speak, pose.landmarksRef, seated, myName]);

  // the clock: my own progress; the leader also starts the session + the joint lines
  useEffect(() => {
    if (!live) return undefined;
    const id = setInterval(() => {
      const t = Date.now(); setNow(t);
      const s = sessionRef.current; if (!s) return;
      if (s.leader === s.me && bothReady(s)) { emit({ type: 'start', at: t + 3000 }); joint('start'); return; }
      const e = myNextStep(s, t); if (e) emit(e);
      if (s.leader === s.me && s.phase === PHASE.TRAINING) {
        const half = Object.values(s.p).some(x => x.plan && x.index > 0 && x.index >= Math.floor(x.plan.steps.length / 2));
        if (half) joint('together');
      }
      if (s.leader === s.me && s.phase === PHASE.DONE) joint('finish');
    }, 500);
    return () => clearInterval(id);
  }, [live, emit, joint]);

  useEffect(() => {
    if (!live) return undefined;
    let raf;
    const draw = () => {
      const c = partnerCanvas.current; const p = partnerSk.current;
      if (c) {
        const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height);
        if (p) {
          const pt = (i) => { const k = SK.indexOf(i); return p[k] ? [p[k][0] * c.width, p[k][1] * c.height] : null; };
          g.strokeStyle = '#22d3ee'; g.lineWidth = 3;
          for (const [a, b] of SK_LINES) { const A = pt(a); const B = pt(b); if (A && B) { g.beginPath(); g.moveTo(...A); g.lineTo(...B); g.stroke(); } }
        }
      }
      raf = requestAnimationFrame(draw);
    };
    draw(); return () => cancelAnimationFrame(raf);
  }, [live]);

  useEffect(() => {
    if (!live) return undefined;
    const id = setInterval(async () => {
      const fps = poseTicks.current.n ? poseTicks.current.n / 2 : null; poseTicks.current.n = 0;
      const st = await link.stats();
      const lvl = govRef.current.update({ poseFps: fps, lossPct: st?.lossPct || 0 }, Date.now());
      if (lvl !== qLevel) { setQLevel(lvl); link.setVideoParams(govRef.current.params()); }
    }, 2000);
    return () => clearInterval(id);
  }, [live, link, qLevel]);

  async function hurts() {
    const s = sessionRef.current; if (!s || s.p[s.me].stopped) return;
    emit({ type: 'pause', who: s.me, reason: 'pain', at: Date.now() });
    await link.replaceVideoTrack(cardTrack('הפסקה'));
    setNote('האימון המשותף נעצר בשבילך. אם הכאב ממשיך, עצור ופנה למטפל שלך.');
    const text = await aiCue(coachRef.current.pain());                 // spoken HERE only — never captioned to the partner
    if (text) speak(text);
  }
  async function toggleHide() {
    const s = sessionRef.current; if (!s || s.p[s.me].stopped) return;
    const h = !hidden; setHidden(h);
    await link.replaceVideoTrack(h ? cardTrack('המצלמה מוסתרת') : stream.getVideoTracks()[0]);
    emit(h ? { type: 'pause', who: s.me, reason: 'hidden' } : { type: 'resume', who: s.me });
  }
  function leave() { stream?.getTracks().forEach(t => t.stop()); setStage('done'); }
  useEffect(() => () => stream?.getTracks().forEach(t => t.stop()), [stream]);

  if (!coOn) return <div dir="rtl" className="max-w-2xl mx-auto p-4 text-sm">האימון המשותף כבוי (המתג CO_TRAINING כבוי). <Link to="/community" className="underline">לקהילה</Link></div>;
  if (!band) return <div dir="rtl" className="max-w-2xl mx-auto p-4 text-sm">הקהילה פתוחה מגיל 14 ומעלה.</div>;

  if (stage === 'setup') {
    const w = workouts.find(x => x.id === workoutId);
    return (
      <div dir="rtl" className="max-w-2xl mx-auto p-4 space-y-4 text-gray-900">
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">שלב 6.5, תצוגה מקדימה בלבד: אימון משותף. כל אחד מתאמן באימון שלו מהתוכנית שלו, ושניכם על המסך. המתג כבוי באתר.</div>
        <h1 className="text-xl font-bold">אימון משותף</h1>
        {blocked ? <div className="rounded-lg border p-3 text-sm">{blocked}</div> : (
          <div className="rounded-lg border p-3 text-sm space-y-2">
            <label htmlFor="co-workout" className="block">האימון שלך
              <select id="co-workout" value={workoutId} onChange={e => setWorkoutId(e.target.value)} className="mt-1 w-full rounded border px-2 py-1.5">
                {!workouts.length && <option value="">אין לך עדיין תוכנית אימונים</option>}
                {workouts.map(x => <option key={x.id} value={x.id}>{x.he}</option>)}
              </select>
            </label>
            {w && <div className="text-gray-600">{w.exercises.map(e => e.name).join(' · ')}</div>}
            <label htmlFor="co-friend" className="block">עם מי
              <select id="co-friend" value={friendUid} onChange={e => setFriendUid(e.target.value)} className="mt-1 w-full rounded border px-2 py-1.5">
                <option value="">בחר חבר</option>
                {friends.map(f => <option key={f.uid} value={f.uid}>{f.name}</option>)}
              </select>
            </label>
            <div className="flex gap-2">
              <button type="button" className={role === 'leader' ? 'rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white' : 'rounded border px-4 py-2 text-sm'} onClick={() => { setRole('leader'); setCode(newSessionCode()); }}>אני פותח</button>
              <button type="button" className={role === 'partner' ? 'rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white' : 'rounded border px-4 py-2 text-sm'} onClick={() => { setRole('partner'); setCode(''); }}>אני מצטרף</button>
            </div>
            {role === 'leader'
              ? <div>קוד האימון: <b className="tracking-widest">{code || '—'}</b> — תן אותו לחבר</div>
              : <label htmlFor="co-code" className="block">הקוד מהחבר<input id="co-code" value={code} maxLength={6} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} className="mt-1 w-full rounded border px-2 py-1.5" /></label>}
            <button type="button" disabled={!friendUid || code.length !== 6 || !w} onClick={begin} className="rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white">הפעל מצלמה והתחבר</button>
            <div className="text-gray-600">הווידאו עובר רק בין שני המכשירים ולא נשמר. כאב ומידע רפואי לא משותפים לעולם.</div>
          </div>
        )}
        <Link to="/community" className="text-sm underline">← חזרה לקהילה</Link>
      </div>
    );
  }

  const s = session;
  const partnerName = friend?.name || 'השותף';
  const tileInfo = (who) => {
    if (!s) return '';
    const x = s.p[who]; const st = stepOf(s, who);
    if (s.phase === PHASE.LOBBY) return x.plan ? `${x.plan.he}${x.ready ? ' · מוכן' : ''}` : 'בוחר אימון…';
    if (x.stopped || x.paused) return 'הפסקה';
    if (x.done) return 'סיים';
    if (!st) return '';
    const left = secondsLeft(s, who, now);
    return `${st.he} · ${st.reps ? `${x.reps}/${st.reps}` : `${left ?? ''} ש׳`}`;
  };
  if (stage === 'done' || s?.phase === PHASE.DONE) {
    return (
      <div dir="rtl" className="max-w-2xl mx-auto p-4 space-y-3 text-gray-900">
        <h1 className="text-xl font-bold">סיימתם אימון משותף</h1>
        <div className="rounded-lg border p-3 text-sm">{Object.keys(myReps).length ? Object.entries(myReps).map(([k, v]) => <div key={k}>{k}: {v} חזרות</div>) : 'אין חזרות שנספרו'}</div>
        <Link to="/community" className="text-sm underline">← חזרה לקהילה</Link>
      </div>
    );
  }
  const waitStart = s?.phase === PHASE.TRAINING && s.startAt && s.startAt - now > 600;
  return (
    <div dir="rtl" className="max-w-2xl mx-auto p-2 space-y-2 text-gray-900">
      <div className="text-sm">{{ idle: 'מתחיל…', waiting: `ממתין ל${partnerName}… (קוד ${code})`, connecting: 'מתחבר…', connected: `✅ מחובר ל${partnerName}`, disconnected: `${partnerName} התנתק — ממשיכים לבד`, failed: link.error }[link.status] || link.status}{qLevel ? ` · איכות הווידאו: ${['', 'מופחת', 'נמוך', 'מינימלי'][qLevel]} (הזיהוי שלך קודם)` : ''}</div>
      <div className="grid grid-cols-2 gap-2">
        <div className="relative rounded-lg bg-black">
          <video ref={myVideo} muted playsInline className="w-full rounded-lg" />
          <canvas ref={myCanvas} width={640} height={360} className="absolute inset-0 w-full h-full" />
          <div className="absolute top-2 left-2 rounded bg-black/60 px-2 py-1 text-xs text-white">{myName || 'אני'} · {tileInfo(s?.me)}</div>
          {myCap && <div className="absolute bottom-2 left-2 right-2 rounded bg-black/60 px-2 py-1 text-xs text-white">{myCap}</div>}
        </div>
        <div className="relative rounded-lg bg-black">
          <video ref={partnerVideo} muted playsInline className="w-full rounded-lg" />
          <canvas ref={partnerCanvas} width={640} height={360} className="absolute inset-0 w-full h-full" />
          <div className="absolute top-2 left-2 rounded bg-black/60 px-2 py-1 text-xs text-white">{partnerName} · {tileInfo(s?.partner)}</div>
          {(s?.p[s.partner]?.paused || s?.p[s.partner]?.stopped) && <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-white font-bold">הפסקה</div>}
          {partnerCap && <div className="absolute bottom-2 left-2 right-2 rounded bg-black/60 px-2 py-1 text-xs text-white">{partnerCap}</div>}
        </div>
      </div>
      <div className="rounded-lg border p-3 text-sm">
        {s?.phase === PHASE.LOBBY
          ? (!s.p[s.partner].plan ? `ממתין שהאימון של ${partnerName} יגיע…` : s.p[s.me].ready ? `ממתין ש${partnerName} ילחץ "אני מוכן"…` : 'כששניכם מוכנים, מתחילים יחד: כל אחד את האימון שלו')
          : waitStart ? `מתחילים בעוד ${Math.ceil((s.startAt - now) / 1000)}…` : 'מתאמנים יחד'}
      </div>
      {note && <div className="rounded-lg border p-3 text-sm">{note}</div>}
      <div className="flex gap-2">
        {s?.phase === PHASE.LOBBY && !s.p[s.me].ready && <button type="button" onClick={() => emit({ type: 'ready', who: s.me, value: true })} className="rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white">אני מוכן</button>}
        <button type="button" onClick={toggleHide} className="rounded border px-4 py-2 text-sm">{hidden ? 'הצג את המצלמה שלי' : 'הסתר את המצלמה שלי'}</button>
        <button type="button" onClick={hurts} className="rounded border px-4 py-2 text-sm">🚦 כואב לי</button>
        <button type="button" onClick={leave} className="rounded border px-4 py-2 text-sm">סיים</button>
      </div>
    </div>
  );
}
