// /co-training — REAL CO-TRAINING for two (Stage 6.5, owner 2026-12-20). A SEPARATE screen of the community — the
// solo workout screen is not touched. Used AS IS (never edited): the camera + skeleton (hooks/usePose), the voice
// (hooks/useSpeech), the coach's live words (utils/aiCoach → aiCue), the movement analyzers (utils/exerciseAnalysis).
//   • side by side: my camera with MY skeleton | the partner's live video with HIS skeleton (his points, sent)
//   • "I'm ready" from both → a synced warm-up → the exercises (each counts his own reps) → a shared finish
//   • the app's coach for two: my corrections by MY name, spoken here only; they appear on my tile on his screen as a
//     SILENT caption; the joint lines (start / together / finish) made once by the leader with both names, said on both
//   • "it hurts": stops the co-training for me (the existing coach's pain words, here only); my video becomes a "pause"
//     card; the partner sees only "pause" — never why. "Hide my camera": a card instead of my video.
//   • one camera stream (~360p, 15 fps); when my detection slows down the outgoing video steps down first
// SAFETY v1: a trainee with active physiotherapist limits cannot start co-training yet (the limits are applied by the
// solo workout — integrating them here is a next step); the full pain window stays in the solo workout, unchanged.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { useAuth } from '../../context/AuthContext';
import { usePose } from '../../hooks/usePose';
import { useSpeech } from '../../hooks/useSpeech';
import { aiCue } from '../../utils/aiCoach';
import * as analyzers from '../../utils/exerciseAnalysis';
import { communityOn, COMMUNITY_FLAGS } from '../flags';
import { ageBandOf } from '../model';
import { classify, coTrainingMatch } from '../classification';
import { listFriendships, getCommunityProfile } from '../api';
import { CO_PLAN_V1 } from './plan';
import { createSession, reduce, bothReady, nextEvent, secondsLeft, currentStep, PHASE } from './session';
import { createCoCoach } from './coCoach';
import { createQualityGovernor } from './quality';
import { useCoLink, newSessionCode } from './useCoLink';

const SK = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];             // the points sent (head, arms, hips, legs)
const SK_LINES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];
const r3 = (v) => Math.round(v * 1000) / 1000;

function cardTrack(text) {                                                  // a still card sent instead of my camera
  const c = document.createElement('canvas'); c.width = 320; c.height = 180;
  const g = c.getContext('2d'); g.fillStyle = '#111827'; g.fillRect(0, 0, 320, 180);
  g.fillStyle = '#ffffff'; g.font = 'bold 28px sans-serif'; g.textAlign = 'center'; g.fillText(text, 160, 100);
  const s = c.captureStream(2); return s.getVideoTracks()[0];
}

export default function CoTrainingScreen() {
  const { user, userProfile } = useAuth();
  const uid = user?.uid;
  const band = ageBandOf(userProfile?.age);
  const coOn = communityOn() && COMMUNITY_FLAGS.CO_TRAINING === true;
  const [stage, setStage] = useState('setup');                             // setup → live → done
  const [friends, setFriends] = useState([]);
  const [blocked, setBlocked] = useState(null);
  const [friendUid, setFriendUid] = useState('');
  const [role, setRole] = useState('leader');
  const [code, setCode] = useState('');
  const [stream, setStream] = useState(null);
  const [session, setSession] = useState(null);
  const [myName, setMyName] = useState('');
  const [partnerCaption, setPartnerCaption] = useState('');
  const [hidden, setHidden] = useState(false);
  const [qLevel, setQLevel] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [note, setNote] = useState('');
  const myVideo = useRef(null); const myCanvas = useRef(null); const partnerVideo = useRef(null); const partnerCanvas = useRef(null);
  const sessionRef = useRef(null); const coachRef = useRef(null); const analyzerState = useRef({}); const lastIndex = useRef(-1);
  const partnerSk = useRef(null); const govRef = useRef(createQualityGovernor()); const poseTicks = useRef({ n: 0, last: null });
  const jointSaid = useRef(new Set());
  const [myReps, setMyReps] = useState({});                                  // my reps per step (the finish summary)
  const live = stage === 'live';
  const pose = usePose(myCanvas, null, null, live);
  const { speak } = useSpeech('he-IL', userProfile?.age);
  const friend = friends.find(f => f.uid === friendUid);
  const onMsgRef = useRef(null);                                            // the partner's messages (set below)
  const link = useCoLink({ enabled: live && !!code && !!stream, role, code, me: uid, partner: friendUid, stream, onMessageRef: onMsgRef });
  useEffect(() => { sessionRef.current = session; }, [session]);

  // the setup's checks: the age, the friends, and the physiotherapist's limits (v1: not with active limits)
  useEffect(() => {
    if (!coOn || !uid || !band) return;
    listFriendships(uid).then(l => setFriends(l.filter(f => f.state === 'friends'))).catch(() => {});
    getCommunityProfile(uid).then(p => setMyName(p?.displayName || user?.displayName || '')).catch(() => {});
    getDocs(collection(db, 'users', uid, 'clinicalConstraints')).then(s => { if (s.size > 0) setBlocked('יש לך מגבלות מהפיזיותרפיסט — כרגע הן נאכפות רק באימון האישי. אימון משותף ייפתח לך כשהמגבלות ישולבו בו.'); }).catch(() => {});
  }, [coOn, uid, band, user?.displayName]);

  const emit = useCallback((ev) => { setSession(s => (s ? reduce(s, ev) : s)); link.send({ k: 'ev', ev }); }, [link]);
  const sayAt = useCallback((text, at) => { setTimeout(() => speak(text), Math.max(0, at - Date.now())); }, [speak]);
  const joint = useCallback(async (kind, exercise) => {
    if (jointSaid.current.has(kind)) return; jointSaid.current.add(kind);
    const text = await aiCue(coachRef.current.joint(kind, { exercise }));        // live words only — no fixed sentence
    if (!text) return;
    const at = Date.now() + 700; link.send({ k: 'joint', text, at }); sayAt(text, at);
  }, [link, sayAt]);

  async function begin() {
    const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 15, max: 15 } }, audio: false });
    setStream(s);
    const leader = role === 'leader' ? uid : friendUid;
    setSession(createSession({ me: uid, partner: friendUid, leader, plan: CO_PLAN_V1 }));
    coachRef.current = createCoCoach({ myName: myName || 'אני', partnerName: friend?.name || 'השותף', sport: classify(userProfile || {}).mode });
    setStage('live');
  }

  // my camera into my tile + the skeleton loop (usePose draws MY skeleton on my canvas)
  useEffect(() => {
    if (!live || !stream || !myVideo.current) return undefined;
    myVideo.current.srcObject = stream; myVideo.current.play().catch(() => {});
    if (pose.ready) pose.startLoop(myVideo.current);
    return () => pose.stopLoop();
  }, [live, stream, pose.ready]);                                                                  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (partnerVideo.current && link.remoteStream) { partnerVideo.current.srcObject = link.remoteStream; partnerVideo.current.play().catch(() => {}); } }, [link.remoteStream]);

  // the messages from the partner
  useEffect(() => {
    onMsgRef.current = (m) => {
      if (m.k === 'ev') setSession(s => (s ? reduce(s, m.ev) : s));
      else if (m.k === 'cap') { setPartnerCaption(m.text); setTimeout(() => setPartnerCaption(c => (c === m.text ? '' : c)), 5000); }
      else if (m.k === 'joint') sayAt(m.text, m.at);
      else if (m.k === 'sk') partnerSk.current = m.p;
    };
  });

  // the analysis (10 a second): my reps + my corrections; my skeleton points to the partner
  useEffect(() => {
    if (!live) return undefined;
    const id = setInterval(async () => {
      const s = sessionRef.current; const lm = pose.landmarksRef.current;
      if (lm && lm !== poseTicks.current.last) { poseTicks.current.n += 1; poseTicks.current.last = lm; }
      if (lm) link.send({ k: 'sk', p: SK.map(i => (lm[i] ? [r3(lm[i].x), r3(lm[i].y)] : null)) });
      if (!s || ![PHASE.WARMUP, PHASE.EXERCISE].includes(s.phase) || s.paused[s.me] || !lm || Date.now() < s.phaseAt) return;
      const st = currentStep(s);
      if (s.index !== lastIndex.current) { analyzerState.current = {}; lastIndex.current = s.index; }
      const fn = analyzers[st.analyzer]; if (!fn) return;
      const out = fn(lm, analyzerState.current); analyzerState.current = out || {};
      const count = Math.max(out?.reps || 0, out?.feedback?.count || 0);
      if (st.reps && count > (s.reps[s.me] || 0)) { emit({ type: 'rep', who: s.me, index: s.index, count }); setMyReps(r => ({ ...r, [st.id]: count })); }
      const facts = coachRef.current.myCorrection(out?.feedback, { exercise: st.he, rep: count, now: Date.now() });
      if (facts) {
        const text = (await aiCue(facts)) || out.feedback.text;      // (the device's own measured line if the AI is late — as solo)
        speak(text); link.send({ k: 'cap', text });                 // spoken HERE only; a silent caption THERE
      }
    }, 100);
    return () => clearInterval(id);
  }, [live, emit, link, speak, pose.landmarksRef]);

  // the leader's clock: start when both are ready, move on, finish; + the joint lines
  useEffect(() => {
    if (!live) return undefined;
    const id = setInterval(() => {
      const t = Date.now(); setNow(t);
      const s = sessionRef.current; if (!s || s.leader !== s.me) return;
      if (bothReady(s)) { emit({ type: 'start', at: t + 3000 }); joint('start'); return; }
      const e = nextEvent(s, t);
      if (e) {
        emit(e);
        if (e.type === 'goto' && e.index === 2) joint('together', CO_PLAN_V1.steps[2].he);
        if (e.type === 'finish' || (e.type === 'goto' && e.index >= CO_PLAN_V1.steps.length)) joint('finish');
      }
    }, 500);
    return () => clearInterval(id);
  }, [live, emit, joint]);

  // the partner's skeleton on his tile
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

  // the video gives way to MY detection: every 2 s the quality step from my pose rate + the link's loss
  useEffect(() => {
    if (!live) return undefined;
    const id = setInterval(async () => {
      // (no person in the picture = no skeleton — that is not a slow detector: measured only while someone is seen)
      const fps = poseTicks.current.n ? poseTicks.current.n / 2 : null; poseTicks.current.n = 0;
      const st = await link.stats();
      const lvl = govRef.current.update({ poseFps: fps, lossPct: st?.lossPct || 0 }, Date.now());
      if (lvl !== qLevel) { setQLevel(lvl); link.setVideoParams(govRef.current.params()); }
    }, 2000);
    return () => clearInterval(id);
  }, [live, link, qLevel]);

  async function hurts() {
    const s = sessionRef.current; if (!s || s.stopped[s.me]) return;
    emit({ type: 'pause', who: s.me, reason: 'pain' });
    await link.replaceVideoTrack(cardTrack('הפסקה'));
    setNote('האימון המשותף נעצר בשבילך. אם הכאב ממשיך, עצור ופנה למטפל שלך.');
    const text = await aiCue(coachRef.current.pain());
    if (text) speak(text);
  }
  async function toggleHide() {
    const s = sessionRef.current; if (!s || s.stopped[s.me]) return;
    const h = !hidden; setHidden(h);
    await link.replaceVideoTrack(h ? cardTrack('המצלמה מוסתרת') : stream.getVideoTracks()[0]);
    emit(h ? { type: 'pause', who: s.me, reason: 'hidden' } : { type: 'resume', who: s.me });
  }
  function leave() { stream?.getTracks().forEach(t => t.stop()); setStage('done'); }
  useEffect(() => () => stream?.getTracks().forEach(t => t.stop()), [stream]);

  if (!coOn) return <div dir="rtl" className="max-w-2xl mx-auto p-4 text-sm">האימון המשותף כבוי (המתג CO_TRAINING כבוי). <Link to="/community" className="underline">לקהילה</Link></div>;
  if (!band) return <div dir="rtl" className="max-w-2xl mx-auto p-4 text-sm">הקהילה פתוחה מגיל 14 ומעלה.</div>;

  if (stage === 'setup') {
    const match = friend ? coTrainingMatch(userProfile || {}, { sport: friend.sport }) : null;
    return (
      <div dir="rtl" className="max-w-2xl mx-auto p-4 space-y-4 text-gray-900">
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">שלב 6.5, תצוגה מקדימה בלבד: אימון משותף אמיתי לשניים. המתג כבוי באתר; מסך האימון האישי לא נגוע.</div>
        <h1 className="text-xl font-bold">אימון משותף</h1>
        {blocked ? <div className="rounded-lg border p-3 text-sm">{blocked}</div> : (
          <div className="rounded-lg border p-3 text-sm space-y-2">
            <div>{CO_PLAN_V1.he}: {CO_PLAN_V1.steps.map(s => s.he).join(' · ')}</div>
            <label htmlFor="co-friend" className="block">עם מי
              <select id="co-friend" value={friendUid} onChange={e => setFriendUid(e.target.value)} className="mt-1 w-full rounded border px-2 py-1.5">
                <option value="">בחר חבר</option>
                {friends.map(f => <option key={f.uid} value={f.uid}>{f.name}</option>)}
              </select>
            </label>
            {match && <div className="text-gray-600">{match.mode === 'same' ? 'אותו אימון יחד' : 'במקביל, יחד בווידאו'}{match.reasons[0] ? ` · ${match.reasons[0]}` : ''}</div>}
            <div className="flex gap-2">
              <button type="button" className={role === 'leader' ? 'rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white' : 'rounded border px-4 py-2 text-sm'} onClick={() => { setRole('leader'); setCode(newSessionCode()); }}>אני פותח</button>
              <button type="button" className={role === 'partner' ? 'rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white' : 'rounded border px-4 py-2 text-sm'} onClick={() => { setRole('partner'); setCode(''); }}>אני מצטרף</button>
            </div>
            {role === 'leader'
              ? <div>קוד האימון: <b className="tracking-widest">{code || '—'}</b> — תן אותו לחבר</div>
              : <label htmlFor="co-code" className="block">הקוד מהחבר<input id="co-code" value={code} maxLength={6} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} className="mt-1 w-full rounded border px-2 py-1.5" /></label>}
            <button type="button" disabled={!friendUid || code.length !== 6} onClick={begin} className="rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white">הפעל מצלמה והתחבר</button>
            <div className="text-gray-600">הווידאו עובר רק בין שני המכשירים ולא נשמר. כאב ומידע רפואי לא משותפים לעולם.</div>
          </div>
        )}
        <Link to="/community" className="text-sm underline">← חזרה לקהילה</Link>
      </div>
    );
  }

  const s = session;
  const st = s ? currentStep(s) : null;
  const left = s ? secondsLeft(s, now) : null;
  const waitStart = s && s.phaseAt && s.index === 0 && s.phaseAt - now > 600;           // (only the joint start's countdown)
  const partnerName = friend?.name || 'השותף';
  if (stage === 'done' || s?.phase === PHASE.DONE) {
    return (
      <div dir="rtl" className="max-w-2xl mx-auto p-4 space-y-3 text-gray-900">
        <h1 className="text-xl font-bold">סיימתם אימון משותף</h1>
        <div className="rounded-lg border p-3 text-sm">{CO_PLAN_V1.steps.filter(x => x.reps).map(x => <div key={x.id}>{x.he}: {myReps[x.id] || 0} חזרות</div>)}</div>
        <Link to="/community" className="text-sm underline">← חזרה לקהילה</Link>
      </div>
    );
  }
  return (
    <div dir="rtl" className="max-w-2xl mx-auto p-2 space-y-2 text-gray-900">
      <div className="text-sm">{{ idle: 'מתחיל…', waiting: `ממתין ל${partnerName}… (קוד ${code})`, connecting: 'מתחבר…', connected: `✅ מחובר ל${partnerName}`, disconnected: `${partnerName} התנתק — ממשיכים לבד`, failed: link.error }[link.status] || link.status}{qLevel ? ` · איכות הווידאו: ${['', 'מופחת', 'נמוך', 'מינימלי'][qLevel]} (הזיהוי שלך קודם)` : ''}</div>
      <div className="grid grid-cols-2 gap-2">
        <div className="relative rounded-lg bg-black">
          <video ref={myVideo} muted playsInline className="w-full rounded-lg" />
          <canvas ref={myCanvas} width={640} height={360} className="absolute inset-0 w-full h-full" />
          <div className="absolute top-2 left-2 rounded bg-black/60 px-2 py-1 text-xs text-white">{myName || 'אני'} · {s?.reps[s.me] || 0}</div>
        </div>
        <div className="relative rounded-lg bg-black">
          <video ref={partnerVideo} muted playsInline className="w-full rounded-lg" />
          <canvas ref={partnerCanvas} width={640} height={360} className="absolute inset-0 w-full h-full" />
          <div className="absolute top-2 left-2 rounded bg-black/60 px-2 py-1 text-xs text-white">{partnerName} · {s?.reps[s.partner] || 0}</div>
          {s?.paused[s.partner] && <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-white font-bold">הפסקה</div>}
          {partnerCaption && <div className="absolute bottom-2 left-2 right-2 rounded bg-black/60 px-2 py-1 text-xs text-white">{partnerCaption}</div>}
        </div>
      </div>
      <div className="rounded-lg border p-3 text-sm">
        {s?.phase === PHASE.LOBBY
          ? (s.ready[s.me] ? `ממתין ש${partnerName} ילחץ "אני מוכן"…` : 'כששניכם מוכנים — מתחילים יחד בחימום')
          : waitStart ? `מתחילים בעוד ${Math.ceil((s.phaseAt - now) / 1000)}…` : `${st?.he || ''} · ${left ?? ''} ש׳${st?.reps ? ` · יעד ${st.reps} חזרות` : ''}`}
      </div>
      {note && <div className="rounded-lg border p-3 text-sm">{note}</div>}
      <div className="flex gap-2">
        {s?.phase === PHASE.LOBBY && !s.ready[s.me] && <button type="button" onClick={() => emit({ type: 'ready', who: s.me, value: true })} className="rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white">אני מוכן</button>}
        <button type="button" onClick={toggleHide} className="rounded border px-4 py-2 text-sm">{hidden ? 'הצג את המצלמה שלי' : 'הסתר את המצלמה שלי'}</button>
        <button type="button" onClick={hurts} className="rounded border px-4 py-2 text-sm">🚦 כואב לי</button>
        <button type="button" onClick={leave} className="rounded border px-4 py-2 text-sm">סיים</button>
      </div>
    </div>
  );
}
