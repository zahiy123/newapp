// /co-training — REAL CO-TRAINING for two (Stage 6.5 v3, owner 2026-12-20). A SEPARATE community screen — the solo
// workout screen is not touched. Used AS IS (never edited): the camera + skeleton (hooks/usePose), the voice
// (hooks/useSpeech), the app's catalog (engine/catalog), the body profile (engine/limbProfile), the exercise → analyzer
// mapping (utils/exerciseAnalysis getAnalyzer), the coach's live words (utils/aiCoach) and the PROFESSIONAL expert coach
// of the solo workout (hooks/training/useExpertExecution — a shared hook, not Training.jsx).
//   • the two CHOOSE ONE GOAL together (one proposes, the other agrees) from the goals the catalog builds for BOTH;
//     each device then builds the full workout around it for ITS OWN trainee's body: warm-up → main → finish
//   • each device reads ITS OWN trainee's data (level, classification, standing / seated) + measures its own movement
//     locally (its own skeleton, its own analyzer + expert coach, its own count, its own detection speed)
//   • the coach, by name: corrections + what worked — spoken on his own device; a SILENT caption with his name on the
//     partner's screen ("דני: ✓ …" / "דני: ↺ …"). Medical data / physio limits / pain never leave the device
//   • "it hurts": stops the co-training for me; the partner sees only "pause", never why
// ⚠ safety (until option A): only for a trainee with no physiotherapist limits / plan and no pain in the last 14 days.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { useAuth } from '../../context/AuthContext';
import { usePose } from '../../hooks/usePose';
import { useSpeech } from '../../hooks/useSpeech';
import { aiCue } from '../../utils/aiCoach';
import { getAnalyzer } from '../../utils/exerciseAnalysis';
import { useExpertExecution } from '../../hooks/training/useExpertExecution';
import { sportContextsFor } from '../../engine/sports/sportLibrary';
import { communityOn, COMMUNITY_FLAGS } from '../flags';
import { ageBandOf } from '../model';
import { classify } from '../classification';
import { listFriendships, getCommunityProfile } from '../api';
import { coGoals, jointGoals, goalName, buildGoalWorkout, coTrainingAllowed, limbsOf, BLOCK_HE } from './goalWorkout';
import { createSession, reduce, bothReady, goalAgreed, myNextStep, secondsLeft, stepOf, PHASE } from './session';
import { createCoCoach, captionFor, captionText, lineKind, myTraineeData } from './coCoach';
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
  // MY trainee data — read on MY device, used by MY coach only, never sent
  const lp = useMemo(() => limbsOf(userProfile || {}), [userProfile]);
  const cls = useMemo(() => classify(userProfile || {}), [userProfile]);
  const me = useMemo(() => myTraineeData(userProfile, cls, lp), [userProfile, cls, lp]);
  const seated = me.seated || cls.mobility === 'wheelchair';
  const myGoals = useMemo(() => (uid && userProfile ? coGoals(userProfile, uid) : []), [userProfile, uid]);
  const sportContexts = useMemo(() => sportContextsFor(userProfile || {}), [userProfile]);
  const [stage, setStage] = useState('setup');
  const [friends, setFriends] = useState([]);
  const [blocked, setBlocked] = useState(null);
  const [friendUid, setFriendUid] = useState('');
  const [role, setRole] = useState('leader');
  const [code, setCode] = useState('');
  const [stream, setStream] = useState(null);
  const [session, setSession] = useState(null);
  const [myName, setMyName] = useState('');
  const [pick, setPick] = useState('');
  const [partnerCap, setPartnerCap] = useState('');
  const [myCap, setMyCap] = useState('');
  const [camHidden, setCamHidden] = useState(false);
  const [qLevel, setQLevel] = useState(0);
  const [poseFps, setPoseFps] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const [note, setNote] = useState('');
  const [myReps, setMyReps] = useState({});
  const myVideo = useRef(null); const myCanvas = useRef(null); const partnerVideo = useRef(null); const partnerCanvas = useRef(null);
  const sessionRef = useRef(null); const coachRef = useRef(null); const analyzerState = useRef({}); const lastIndex = useRef(-1);
  const partnerSk = useRef(null); const govRef = useRef(createQualityGovernor()); const poseTicks = useRef({ n: 0, last: null });
  const jointSaid = useRef(new Set()); const goalsSent = useRef(false); const planFor = useRef(null); const onMsgRef = useRef(null); const execRef = useRef(null);
  const live = stage === 'live';
  const pose = usePose(myCanvas, null, null, live);
  const { speak, speakPriority } = useSpeech('he-IL', userProfile?.age);
  const friend = friends.find(f => f.uid === friendUid);
  const link = useCoLink({ enabled: live && !!code && !!stream, role, code, me: uid, partner: friendUid, stream, onMessageRef: onMsgRef });
  useEffect(() => { sessionRef.current = session; }, [session]);

  useEffect(() => {
    if (!coOn || !uid || !band) return;
    listFriendships(uid).then(l => setFriends(l.filter(f => f.state === 'friends'))).catch(() => {});
    getCommunityProfile(uid).then(p => setMyName(p?.displayName || user?.displayName || '')).catch(() => {});
    Promise.all([
      ...['clinicalConstraints', 'clinicianPlans', 'clinicalLocks'].map(c => getDoc(doc(db, 'users', uid, c, 'current')).then(s => (s.exists() ? 1 : 0)).catch(() => 0)),
      getDocs(collection(db, 'users', uid, 'painLog')).then(s => s.docs.filter(d => { const t = when(d.data()); return t == null || Date.now() - t < 14 * DAY; }).length).catch(() => 0),
    ]).then(([a, b, c, pain]) => { const r = coTrainingAllowed({ clinicalDocs: a + b + c, recentPain: pain }); if (!r.ok) setBlocked(r.reason); });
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
    const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 15, max: 15 } }, audio: false });
    setStream(s);
    setSession(createSession({ me: uid, partner: friendUid, leader: role === 'leader' ? uid : friendUid }));
    coachRef.current = createCoCoach({ myName: myName || 'אני', partnerName: friend?.name || 'השותף', sport: cls.mode, body: me.body });
    setStage('live');
  }

  useEffect(() => {
    if (!live || !stream || !myVideo.current) return undefined;
    myVideo.current.srcObject = stream; myVideo.current.play().catch(() => {});
    if (pose.ready) pose.startLoop(myVideo.current);
    return () => pose.stopLoop();
  }, [live, stream, pose.ready]);                                                                  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (partnerVideo.current && link.remoteStream) { partnerVideo.current.srcObject = link.remoteStream; partnerVideo.current.play().catch(() => {}); } }, [link.remoteStream]);
  // once connected: the goals the catalog can build for ME (their ids only — nothing medical)
  useEffect(() => { if (link.status === 'connected' && !goalsSent.current) { goalsSent.current = true; const list = myGoals.map(g => g.id); Promise.resolve().then(() => emit({ type: 'goals', who: uid, list })); } }, [link.status, emit, uid, myGoals]);
  // the goal agreed → MY device builds MY full workout around it (my body, the catalog) and shares its exercise list
  useEffect(() => {
    if (!session || !goalAgreed(session) || session.p[uid]?.plan) return;
    const key = `${session.goal.goal}|${session.goal.by}|${session.goal.at}`; if (planFor.current === key) return; planFor.current = key;
    const plan = buildGoalWorkout(userProfile || {}, uid, session.goal.goal, code);
    Promise.resolve().then(() => emit({ type: 'plan', who: uid, plan }));
  }, [session, uid, userProfile, code, emit]);

  useEffect(() => {
    onMsgRef.current = (m) => {
      if (m.k === 'ev') setSession(s => (s ? reduce(s, m.ev) : s));
      else if (m.k === 'cap') { const t = captionText(m); setPartnerCap(t); setTimeout(() => setPartnerCap(c => (c === t ? '' : c)), 6000); }
      else if (m.k === 'joint') sayAt(m.text, m.at);
      else if (m.k === 'sk') partnerSk.current = m.p;
    };
  });

  // THE PROFESSIONAL COACH (the solo workout's expert coach, AS IS) on MY current exercise. Its voice: said HERE; its
  // corrections / praise → a silent caption with my name THERE (positioning lines stay mine)
  const s0 = session; const myStep = s0 ? stepOf(s0, s0.me) : null; const mx = s0?.p[s0.me];
  const counting = live && s0?.phase === PHASE.TRAINING && !!myStep && !mx?.paused && !mx?.done && now >= (mx?.stepAt ?? Infinity);
  const coachVoice = useCallback((text, opts = {}) => {
    if (!text || (opts.validIf && !opts.validIf())) return;
    speakPriority(text, opts); setMyCap(text);
    const kind = lineKind(opts);
    if (kind) link.send(captionFor(myName || 'אני', { kind }, text));
  }, [speakPriority, link, myName]);
  const execution = useExpertExecution({
    enabled: counting,
    counting,
    quiet: false,
    playerName: myName,
    cueKey: myStep ? getAnalyzer(myStep.analyzerName, { seated }).cueKey : null,
    exerciseName: myStep?.he,
    catalogId: myStep?.catalogId || null,
    sportContexts,
    limbProfile: lp,
    landmarksRef: pose.landmarksRef,
    isHe: true,
    speakPriority: coachVoice,
    brainEnabled: false,                    // (its learned policy lives in the solo workout's storage — not written from here)
    sessionGoal: s0?.goal?.goal || null,
  });
  useEffect(() => { execRef.current = execution; });

  // MY analysis (10 a second): MY exercise → the app's own analyzer + the expert coach's count; MY reps to the partner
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
      const ex = execRef.current; const expert = !!ex?.active;
      // the count: the expert coach's measured reps where it counts this exercise (as solo), else the analyzer's
      const count = expert && ex.profile?.kind === 'reps' ? ex.repCountRef.current : Math.max(out?.reps || 0, out?.feedback?.count || 0);
      if (st.reps && count > x.reps) { emit({ type: 'rep', who: s.me, index: x.index, count }); setMyReps(r => ({ ...r, [st.he]: count })); }
      if (expert) return;                                              // the expert coach speaks for this exercise
      const line = coachRef.current.myLine(out?.feedback, { exercise: st.he, rep: count, now: Date.now() });
      if (line) {
        const text = (await aiCue(line.facts)) || line.fallback;      // (the analyzer's own measured line if the AI is late — as solo)
        if (!text) return;
        speak(text); setMyCap(text);
        const cap = captionFor(myName || 'אני', line, text); if (cap) link.send(cap);
      }
    }, 100);
    return () => clearInterval(id);
  }, [live, emit, link, speak, pose.landmarksRef, seated, myName]);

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
      const fps = poseTicks.current.n ? poseTicks.current.n / 2 : null; poseTicks.current.n = 0; setPoseFps(fps);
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
    const h = !camHidden; setCamHidden(h);
    await link.replaceVideoTrack(h ? cardTrack('המצלמה מוסתרת') : stream.getVideoTracks()[0]);
    emit(h ? { type: 'pause', who: s.me, reason: 'hidden' } : { type: 'resume', who: s.me });
  }
  function leave() { stream?.getTracks().forEach(t => t.stop()); setStage('done'); }
  useEffect(() => () => stream?.getTracks().forEach(t => t.stop()), [stream]);

  if (!coOn) return <div dir="rtl" className="max-w-2xl mx-auto p-4 text-sm">האימון המשותף כבוי (המתג CO_TRAINING כבוי). <Link to="/community" className="underline">לקהילה</Link></div>;
  if (!band) return <div dir="rtl" className="max-w-2xl mx-auto p-4 text-sm">הקהילה פתוחה מגיל 14 ומעלה.</div>;

  if (stage === 'setup') {
    return (
      <div dir="rtl" className="max-w-2xl mx-auto p-4 space-y-4 text-gray-900">
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">שלב 6.5, תצוגה מקדימה בלבד: אימון משותף. בוחרים יחד מטרה, וכל אחד מקבל אימון מלא סביבה שמותאם לגוף שלו. המתג כבוי באתר.</div>
        <h1 className="text-xl font-bold">אימון משותף</h1>
        {blocked ? <div className="rounded-lg border p-3 text-sm">{blocked}</div> : (
          <div className="rounded-lg border p-3 text-sm space-y-2">
            <div className="text-gray-600">הנתונים שלך למאמן (נשארים במכשיר שלך): {[me.classification, me.level && `רמה: ${me.level}`, me.stance].filter(Boolean).join(' · ')}</div>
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
            <button type="button" disabled={!friendUid || code.length !== 6 || !myGoals.length} onClick={begin} className="rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white">הפעל מצלמה והתחבר</button>
            <div className="text-gray-600">הווידאו עובר רק בין שני המכשירים ולא נשמר. כאב, מגבלות ומידע רפואי לא משותפים לעולם.</div>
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
    if (s.phase === PHASE.LOBBY) return x.plan ? `${x.plan.steps.length} תרגילים${x.ready ? ' · מוכן' : ''}` : '';
    if (x.stopped || x.paused) return 'הפסקה';
    if (x.done) return 'סיים';
    if (!st) return '';
    const left = secondsLeft(s, who, now);
    return `${BLOCK_HE[st.block] || ''} · ${st.he} · ${st.reps ? `${x.reps}/${st.reps}` : `${left ?? ''} ש׳`}`;
  };
  if (stage === 'done' || s?.phase === PHASE.DONE) {
    return (
      <div dir="rtl" className="max-w-2xl mx-auto p-4 space-y-3 text-gray-900">
        <h1 className="text-xl font-bold">סיימתם אימון משותף{s?.goal ? ` · ${goalName(s.goal.goal)}` : ''}</h1>
        <div className="rounded-lg border p-3 text-sm">{Object.keys(myReps).length ? Object.entries(myReps).map(([k, v]) => <div key={k}>{k}: {v} חזרות</div>) : 'אין חזרות שנספרו'}</div>
        <Link to="/community" className="text-sm underline">← חזרה לקהילה</Link>
      </div>
    );
  }

  // THE SHARED GOAL (lobby): the goals the catalog builds for BOTH; one proposes, the other agrees
  const partnerIds = s?.p[s.partner]?.goals;
  const joint2 = partnerIds ? jointGoals(myGoals, partnerIds.map(id => ({ id, he: goalName(id), mine: false }))) : [];
  const g = s?.goal; const agreed = s ? goalAgreed(s) : false;
  const lobby = s?.phase === PHASE.LOBBY ? (
    <div className="rounded-lg border p-3 text-sm space-y-2">
      {!partnerIds ? <div>ממתין ל{partnerName}…</div> : !joint2.length ? <div>אין מטרה שהאפליקציה יכולה לבנות לשניכם יחד.</div> : (
        <>
          <label htmlFor="co-goal" className="block">מטרת האימון המשותף
            <select id="co-goal" value={pick || g?.goal || joint2[0].id} onChange={e => setPick(e.target.value)} className="mt-1 w-full rounded border px-2 py-1.5">
              {joint2.map(x => <option key={x.id} value={x.id}>{x.he}{x.mineA ? ' (המטרה שלך)' : ''}</option>)}
            </select>
          </label>
          {(!g || (pick && pick !== g.goal)) && <button type="button" onClick={() => emit({ type: 'propose', who: uid, goal: pick || joint2[0].id, at: Date.now() })} className="rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white">הצע ל{partnerName}</button>}
          {g && !agreed && (g.by === uid ? <div>הצעת: {goalName(g.goal)} — ממתין ש{partnerName} יסכים…</div>
            : <div className="flex gap-2"><span>{partnerName} מציע: <b>{goalName(g.goal)}</b></span><button type="button" onClick={() => emit({ type: 'agree', who: uid, goal: g.goal })} className="rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white">מסכים</button></div>)}
          {agreed && <div>המטרה: <b>{goalName(g.goal)}</b> — כל אחד מקבל אימון מלא סביבה שמותאם לגוף שלו.</div>}
          {agreed && s.p[uid].plan && <div className="text-gray-600">{s.p[uid].plan.steps.map(x => `${BLOCK_HE[x.block] || ''}: ${x.he}`).join(' · ')}</div>}
        </>
      )}
    </div>
  ) : null;
  const waitStart = s?.phase === PHASE.TRAINING && s.startAt && s.startAt - now > 600;
  return (
    <div dir="rtl" className="max-w-2xl mx-auto p-2 space-y-2 text-gray-900">
      <div className="text-sm">{{ idle: 'מתחיל…', waiting: `ממתין ל${partnerName}… (קוד ${code})`, connecting: 'מתחבר…', connected: `✅ מחובר ל${partnerName}`, disconnected: `${partnerName} התנתק — ממשיכים לבד`, failed: link.error }[link.status] || link.status}{poseFps != null ? ` · הזיהוי שלך: ${Math.round(poseFps)} בשנייה` : ''}{qLevel ? ` · איכות הווידאו: ${['', 'מופחת', 'נמוך', 'מינימלי'][qLevel]} (הזיהוי שלך קודם)` : ''}</div>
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
      {lobby}
      <div className="rounded-lg border p-3 text-sm">
        {s?.phase === PHASE.LOBBY
          ? (!agreed ? 'בחרו יחד מטרה לאימון' : !s.p[s.partner].plan ? `ממתין שהאימון של ${partnerName} ייבנה…` : s.p[s.me].ready ? `ממתין ש${partnerName} ילחץ "אני מוכן"…` : 'כששניכם מוכנים, מתחילים יחד: חימום, תרגילים וסיום')
          : waitStart ? `מתחילים בעוד ${Math.ceil((s.startAt - now) / 1000)}…` : `מתאמנים יחד · ${s?.goal ? goalName(s.goal.goal) : ''}`}
      </div>
      {note && <div className="rounded-lg border p-3 text-sm">{note}</div>}
      <div className="flex gap-2">
        {s?.phase === PHASE.LOBBY && agreed && s.p[s.me].plan && !s.p[s.me].ready && <button type="button" onClick={() => emit({ type: 'ready', who: s.me, value: true })} className="rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white">אני מוכן</button>}
        <button type="button" onClick={toggleHide} className="rounded border px-4 py-2 text-sm">{camHidden ? 'הצג את המצלמה שלי' : 'הסתר את המצלמה שלי'}</button>
        <button type="button" onClick={hurts} className="rounded border px-4 py-2 text-sm">🚦 כואב לי</button>
        <button type="button" onClick={leave} className="rounded border px-4 py-2 text-sm">סיים</button>
      </div>
    </div>
  );
}
