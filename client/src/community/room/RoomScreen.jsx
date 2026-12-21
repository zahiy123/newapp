// /room — THE TRAINING ROOM for up to 4 (Stage 6.6 v2, owner 2026-12-21: a window for every member + the coach in the
// centre; the sport + the goal chosen before the start; no shared counter — each counts his own). A SEPARATE community screen behind CO_TRAINING
// (off); opened only by the community preview. Reused AS IS: the camera + skeleton (usePose), the voice (useSpeech),
// the coach's live words (aiCue), the app's analyzers (getAnalyzer), the solo workout's expert coach
// (useExpertExecution), and 6.5's pieces — the shared goal → each one's own workout (goalWorkout), the live link
// (useCoLink, one per video pair), the quality ladder.
//   • the host picks the SPORT + the GOAL, then invites up to 3 friends whose sport can share it; everyone in the room is a
//     friend of everyone (room.js + the rules); each member gets HIS OWN workout around the goal
//   • every member's window (his live video, his exercise + HIS OWN reps), the coach in the centre, a short chat
//   • MY coach speaks to ME only; others see my line as a silent caption with my name; pain → 'הפסקה' (no reason)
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
import { sportLabel } from '../sports';
import { ageBandOf } from '../model';
import { classify } from '../classification';
import { listFriendships, getCommunityProfile } from '../api';
import { forumTextProblem } from '../forum/forum';
import { coGoals, goalName, buildGoalWorkout, coTrainingAllowed, limbsOf, BLOCK_HE } from '../coTraining/goalWorkout';
import { createCoCoach, lineKind, myTraineeData, captionText } from '../coTraining/coCoach';
import { LADDER } from '../coTraining/quality';
import { useCoLink, newSessionCode } from '../coTraining/useCoLink';
import { roomData } from './roomTransport';
import { MAX_MEMBERS, HEARTBEAT_MS, WRITE_GAP_MS, ROOM_LADDER_LEVEL, buildRoom, joinProblem, isPresent, ordered, myLinks, myState, presenceHe,
  sportOptions, sportsShare } from './room';

const DAY = 86400000;
// every window the same 16:9 size (a style attribute, not a new style class — the live site's CSS stays the same)
const WIN = { aspectRatio: '16 / 9' };
const FILL = { width: '100%', height: '100%', objectFit: 'cover' };
const when = (d) => { const v = d?.createdAt || d?.date || d?.at || d?.timestamp; return v?.toMillis ? v.toMillis() : v?.toDate ? v.toDate().getTime() : typeof v === 'number' ? v : null; };
function cardTrack(text) {
  const c = document.createElement('canvas'); c.width = 320; c.height = 180;
  const g = c.getContext('2d'); g.fillStyle = '#111827'; g.fillRect(0, 0, 320, 180);
  g.fillStyle = '#ffffff'; g.font = 'bold 28px sans-serif'; g.textAlign = 'center'; g.fillText(text, 160, 100);
  return c.captureStream(2).getVideoTracks()[0];
}

/** One small video tile of a video partner (a slot of the mesh). */
function PeerVideo({ stream }) {
  const ref = useRef(null);
  useEffect(() => { if (ref.current && stream) { ref.current.srcObject = stream; ref.current.play().catch(() => {}); } }, [stream]);
  return <video ref={ref} muted playsInline className="rounded-lg" style={FILL} />;
}

export default function RoomScreen() {
  const { user, userProfile } = useAuth();
  const uid = user?.uid;
  const band = ageBandOf(userProfile?.age);
  const on = communityOn() && COMMUNITY_FLAGS.CO_TRAINING === true;
  const lp = useMemo(() => limbsOf(userProfile || {}), [userProfile]);
  const cls = useMemo(() => classify(userProfile || {}), [userProfile]);
  const me = useMemo(() => myTraineeData(userProfile, cls, lp), [userProfile, cls, lp]);
  const seated = me.seated || cls.mobility === 'wheelchair';
  const myGoals = useMemo(() => (uid && userProfile ? coGoals(userProfile, uid).map(g => g.id) : []), [userProfile, uid]);
  const sportContexts = useMemo(() => sportContextsFor(userProfile || {}), [userProfile]);
  const data = roomData();

  const [stage, setStage] = useState('setup');
  const [friends, setFriends] = useState([]);
  const [blocked, setBlocked] = useState(null);
  const [invites, setInvites] = useState([]);
  const [pick, setPick] = useState([]);
  const [myName, setMyName] = useState('');
  const [code, setCode] = useState('');
  const [room, setRoom] = useState(null);
  const [states, setStates] = useState({});
  const [msgs, setMsgs] = useState([]);
  const [chat, setChat] = useState('');
  const [note, setNote] = useState('');
  const [stream, setStream] = useState(null);
  const [plan, setPlan] = useState(null);
  const [prog, setProg] = useState({ index: -1, stepAt: null, reps: 0, log: [], paused: false, stopped: false, done: false });
  const [ready, setReady] = useState(false);
  const [cap, setCap] = useState(null);           // { text, kind }
  const [camHidden, setCamHidden] = useState(false);
  const [roomSport, setRoomSport] = useState('');
  const [goalPick, setGoalPick] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const myVideo = useRef(null); const myCanvas = useRef(null);
  const analyzerState = useRef({}); const lastIndex = useRef(-1); const execRef = useRef(null); const progRef = useRef(prog);
  const coachRef = useRef(null); const lastWrite = useRef(0); const dummyMsg = useRef(null);
  useEffect(() => { progRef.current = prog; }, [prog]);

  const live = stage === 'room';
  const pose = usePose(myCanvas, null, null, live);
  const { speak, speakPriority } = useSpeech('he-IL', userProfile?.age);
  const nameOf = (u) => (u === uid ? (myName || 'אני') : states[u]?.name || friends.find(f => f.uid === u)?.name || 'חבר');

  // setup: my friends, my invitations, the safety gate (physio limits / recent pain — until option A)
  useEffect(() => {
    if (!on || !uid || !band) return;
    listFriendships(uid).then(l => setFriends(l.filter(f => f.state === 'friends'))).catch(() => {});
    getCommunityProfile(uid).then(p => setMyName(p?.displayName || user?.displayName || '')).catch(() => {});
    Promise.all([
      ...['clinicalConstraints', 'clinicianPlans', 'clinicalLocks'].map(c => getDoc(doc(db, 'users', uid, c, 'current')).then(s => (s.exists() ? 1 : 0)).catch(() => 0)),
      getDocs(collection(db, 'users', uid, 'painLog')).then(s => s.docs.filter(d => { const t = when(d.data()); return t == null || Date.now() - t < 14 * DAY; }).length).catch(() => 0),
    ]).then(([a, b, c, pain]) => { const r = coTrainingAllowed({ clinicalDocs: a + b + c, recentPain: pain }); if (!r.ok) setBlocked(r.reason); });
  }, [on, uid, band, user?.displayName]);
  useEffect(() => {
    if (!on || !uid || stage !== 'setup') return undefined;
    const tick = () => data.invitesFor(uid).then(setInvites).catch(() => {});
    tick(); const id = setInterval(tick, 3000); return () => clearInterval(id);
  }, [on, uid, stage, data]);

  const friendsWith = useCallback((u) => u === uid || friends.some(f => f.uid === u), [friends, uid]);
  async function openCamera() {
    const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 15, max: 15 } }, audio: false });
    setStream(s);
    coachRef.current = createCoCoach({ myName: myName || 'אני', partnerName: 'החברים', sport: cls.mode, body: me.body });
  }
  // BEFORE THE START: the sport (mine, or one that shares a workout with it) and the goal inside it (the catalog for my body)
  const sportNow = roomSport || cls.mode;
  const sportGoals = useMemo(() => (uid && userProfile ? coGoals(sportNow === cls.mode ? userProfile : { ...userProfile, sport: sportNow }, uid) : []), [userProfile, uid, sportNow, cls.mode]);
  const goalNow = sportGoals.some(g => g.id === goalPick) ? goalPick : sportGoals[0]?.id || '';
  const invitable = friends.filter(f => f.sport && sportsShare(sportNow, f.sport));
  async function create() {
    const r = buildRoom({ host: uid, invited: pick.filter(u => invitable.some(f => f.uid === u)), friendsOfHost: friends.map(f => f.uid), sport: sportNow, goal: goalNow });
    if (!r.ok) { setNote(r.reason); return; }
    const c = newSessionCode();
    await data.createRoom(c, r.doc);
    await openCamera(); setCode(c); setStage('room');
  }
  async function join(r) {
    const problem = joinProblem(r, uid, friendsWith, { mySport: cls.mode, myGoals });
    if (problem) { setNote(problem); return; }
    await data.join(r.code, uid);
    await openCamera(); setCode(r.code); setStage('room');
  }

  // the room, everyone's state, the chat
  useEffect(() => {
    if (!live || !code) return undefined;
    const a = data.watchRoom(code, setRoom); const b = data.watchStates(code, setStates); const c = data.watchMessages(code, setMsgs);
    return () => { a(); b(); c(); };
  }, [live, code, data]);
  useEffect(() => { if (!live) return undefined; const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, [live]);

  // MY state → the room (only the whitelisted fields; throttled; a heartbeat)
  const st = plan && prog.index >= 0 ? plan.steps[prog.index] || null : null;
  const stateNow = useCallback(() => myState({
    name: myName || 'אני', ready, step: prog.index, steps: plan?.steps.length || 0, reps: prog.reps,
    target: st?.reps ?? null, cap: cap?.text ?? null, capKind: cap?.kind ?? null, paused: prog.paused || prog.stopped, done: prog.done,
  }), [myName, ready, prog, plan, st, cap]);
  useEffect(() => {
    if (!live || !code || !uid) return undefined;
    const t = Date.now();
    const wait = Math.max(0, WRITE_GAP_MS - (t - lastWrite.current));
    const id = setTimeout(() => { lastWrite.current = Date.now(); data.writeState(code, uid, stateNow()).catch(() => {}); }, wait);
    return () => clearTimeout(id);
  }, [live, code, uid, data, stateNow]);
  useEffect(() => {
    if (!live || !code || !uid) return undefined;
    const id = setInterval(() => { lastWrite.current = Date.now(); data.writeState(code, uid, stateNow()).catch(() => {}); }, HEARTBEAT_MS);
    return () => clearInterval(id);
  }, [live, code, uid, data, stateNow]);

  // the goal set by the host → MY full workout around it, for MY body (the catalog)
  useEffect(() => {
    if (!room?.goal || plan?.goal === room.goal) return;
    const p = buildGoalWorkout(userProfile || {}, uid, room.goal, room.code);
    Promise.resolve().then(() => { setPlan(p); setReady(false); });
  }, [room?.goal, room?.code, plan?.goal, userProfile, uid]);
  // the start (the host's common moment) → my first step
  useEffect(() => {
    if (room?.status === 'live' && room.startAt && plan && progRef.current.index < 0) Promise.resolve().then(() => setProg(p => ({ ...p, index: 0, stepAt: room.startAt })));
  }, [room?.status, room?.startAt, plan]);

  // my clock: the time / the target → my next step (MY reps only — no shared counter)
  useEffect(() => {
    if (!live) return undefined;
    const id = setInterval(() => {
      const p = progRef.current; const t = Date.now();
      if (!plan || p.index < 0 || p.done || p.stopped || t < (p.stepAt ?? Infinity)) return;
      const step = plan.steps[p.index]; if (!step) return;
      const over = t - p.stepAt >= step.seconds * 1000 || (step.reps && p.reps >= step.reps);
      if (!over) return;
      setProg(q => {
        const log = [...q.log, { he: step.he, reps: q.reps, timed: !step.reps }];
        const next = q.index + 1;
        return next >= plan.steps.length ? { ...q, log, reps: 0, done: true } : { ...q, index: next, stepAt: t, log, reps: 0 };
      });
    }, 1000);
    return () => clearInterval(id);
  }, [live, plan]);

  // THE PROFESSIONAL COACH on MY exercise (as 6.5): said HERE; the line → my state's caption (good / fix) for the others
  const counting = live && room?.status === 'live' && !!st && !prog.paused && !prog.stopped && !prog.done && now >= (prog.stepAt ?? Infinity);
  const coachVoice = useCallback((text, opts = {}) => {
    if (!text || (opts.validIf && !opts.validIf())) return;
    speakPriority(text, opts);
    const kind = lineKind(opts); setCap(kind ? { text, kind } : null);
  }, [speakPriority]);
  const execution = useExpertExecution({
    enabled: counting, counting, quiet: false, playerName: myName,
    cueKey: st ? getAnalyzer(st.analyzerName, { seated }).cueKey : null, exerciseName: st?.he, catalogId: st?.catalogId || null,
    sportContexts, limbProfile: lp, landmarksRef: pose.landmarksRef, isHe: true, speakPriority: coachVoice,
    brainEnabled: false, sessionGoal: room?.goal || null,
  });
  useEffect(() => { execRef.current = execution; });
  useEffect(() => {
    if (!live || !stream || !myVideo.current) return undefined;
    myVideo.current.srcObject = stream; myVideo.current.play().catch(() => {});
    if (pose.ready) pose.startLoop(myVideo.current);
    return () => pose.stopLoop();
  }, [live, stream, pose.ready]);                                                                  // eslint-disable-line react-hooks/exhaustive-deps
  // MY count (10 a second): the expert coach's reps where it counts the exercise, else the analyzer's; its lines when no profile
  useEffect(() => {
    if (!live) return undefined;
    const id = setInterval(async () => {
      const p = progRef.current; const lm = pose.landmarksRef.current;
      if (!plan || p.index < 0 || p.done || p.stopped || p.paused || !lm || Date.now() < (p.stepAt ?? Infinity)) return;
      const step = plan.steps[p.index]; if (!step) return;
      if (p.index !== lastIndex.current) { analyzerState.current = {}; lastIndex.current = p.index; }
      const out = getAnalyzer(step.analyzerName, { seated }).analyze(lm, analyzerState.current); analyzerState.current = out || {};
      const ex = execRef.current; const expert = !!ex?.active;
      const count = expert && ex.profile?.kind === 'reps' ? ex.repCountRef.current : Math.max(out?.reps || 0, out?.feedback?.count || 0);
      if (step.reps && count > p.reps) setProg(q => (q.index === p.index ? { ...q, reps: count } : q));
      if (expert) return;
      const line = coachRef.current?.myLine(out?.feedback, { exercise: step.he, rep: count, now: Date.now() });
      if (line) { const text = (await aiCue(line.facts)) || line.fallback; if (text) { speak(text); setCap({ text, kind: line.kind }); } }
    }, 100);
    return () => clearInterval(id);
  }, [live, plan, seated, pose.landmarksRef, speak]);

  // VIDEO: up to 3 direct links (me ↔ each other video member), low quality from the start
  const links = room ? myLinks({ ...room, code }, uid) : [];
  const slot = (i) => ({ enabled: live && !!stream && !!links[i], role: links[i]?.role || 'leader', code: links[i]?.code || '', me: uid, partner: links[i]?.partner || '', stream, onMessageRef: dummyMsg });
  const l0 = useCoLink(slot(0)); const l1 = useCoLink(slot(1)); const l2 = useCoLink(slot(2));
  const linkObjs = useMemo(() => [l0, l1, l2], [l0, l1, l2]);
  const lowSet = useRef(new Set());
  useEffect(() => {
    linkObjs.forEach((l, i) => { if (l.status === 'connected' && !lowSet.current.has(i)) { lowSet.current.add(i); l.setVideoParams(LADDER[ROOM_LADDER_LEVEL]); } });
  }, [linkObjs]);
  const streamOf = (u) => { const i = links.findIndex(x => x.partner === u); return i >= 0 ? linkObjs[i].remoteStream : null; };
  const allLinks = (fn) => Promise.all(linkObjs.map(l => fn(l).catch?.(() => {}))).catch(() => {});

  async function hurts() {
    if (prog.stopped) return;
    setProg(p => ({ ...p, stopped: true, paused: true })); setCap(null);
    await allLinks(l => l.replaceVideoTrack(cardTrack('הפסקה')));
    setNote('האימון נעצר בשבילך. אם הכאב ממשיך, עצור ופנה למטפל שלך.');
    const text = await aiCue(coachRef.current?.pain());              // spoken HERE only — the room sees only 'הפסקה'
    if (text) speak(text);
  }
  async function toggleHide() {
    if (prog.stopped) return;
    const h = !camHidden; setCamHidden(h); setProg(p => ({ ...p, paused: h }));
    await allLinks(l => l.replaceVideoTrack(h ? cardTrack('המצלמה מוסתרת') : stream.getVideoTracks()[0]));
  }
  async function sendChat() {
    const problem = forumTextProblem(chat, 500); if (problem) { setNote(problem); return; }
    await data.sendMessage(code, { from: uid, name: myName || 'אני', text: chat.trim() }); setChat('');
  }
  async function leave() {
    if (room?.host === uid) await data.hostUpdate(code, { status: 'done' }); else await data.leave(code, uid);
    stream?.getTracks().forEach(t => t.stop()); setStage('done');
  }
  useEffect(() => () => stream?.getTracks().forEach(t => t.stop()), [stream]);

  if (!on) return <div dir="rtl" className="max-w-2xl mx-auto p-4 text-sm">חדר האימון כבוי (המתג CO_TRAINING כבוי). <Link to="/community" className="underline">לקהילה</Link></div>;
  if (!band) return <div dir="rtl" className="max-w-2xl mx-auto p-4 text-sm">הקהילה פתוחה מגיל 14 ומעלה.</div>;

  if (stage === 'setup') {
    return (
      <div dir="rtl" className="max-w-2xl mx-auto p-4 space-y-4 text-gray-900">
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">שלב 6.6, תצוגה מקדימה בלבד: חדר אימון עד {MAX_MEMBERS}. כולם חברים של כולם, כל אחד באימון שלו. המתג כבוי באתר.</div>
        <h1 className="text-xl font-bold">חדר אימון</h1>
        {note && <div className="rounded-lg border p-3 text-sm">{note}</div>}
        {blocked ? <div className="rounded-lg border p-3 text-sm">{blocked}</div> : (
          <>
            {invites.map(r => (
              <div key={r.code} className="rounded-lg border p-3 text-sm space-y-2">
                <div>📨 {friends.find(f => f.uid === r.host)?.name || 'חבר'} הזמין אותך לחדר · {r.members.length} בחדר</div>
                <button type="button" onClick={() => join(r)} className="rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white">הצטרף</button>
              </div>
            ))}
            <div className="rounded-lg border p-3 text-sm space-y-2">
              <h2 className="font-bold">פתח חדר</h2>
              <label htmlFor="room-sport" className="block">ענף האימון
                <select id="room-sport" value={sportNow} onChange={e => { setRoomSport(e.target.value); setGoalPick(''); setPick([]); }} className="mt-1 w-full rounded border px-2 py-1.5">
                  {sportOptions(cls.mode).map(m => <option key={m} value={m}>{sportLabel(m)}</option>)}
                </select>
              </label>
              <label htmlFor="room-goal" className="block">מטרת האימון
                <select id="room-goal" value={goalNow} onChange={e => setGoalPick(e.target.value)} className="mt-1 w-full rounded border px-2 py-1.5">
                  {sportGoals.map(g => <option key={g.id} value={g.id}>{g.he}{g.mine ? ' (המטרה שלך)' : ''}</option>)}
                </select>
              </label>
              <div className="text-gray-600">כל אחד יקבל אימון מלא סביב המטרה, מותאם לגוף שלו. בחר עד {MAX_MEMBERS - 1} חברים מהענף; רק מי שחבר של כל מי שכבר בחדר יוכל להצטרף.</div>
              {invitable.map(f => (
                <label key={f.uid} htmlFor={`rf-${f.uid}`} className="block">
                  <input id={`rf-${f.uid}`} type="checkbox" checked={pick.includes(f.uid)} onChange={e => setPick(p => (e.target.checked ? [...p, f.uid] : p.filter(x => x !== f.uid)))} /> {f.name}
                </label>
              ))}
              {friends.length > invitable.length && <div className="text-gray-600">{friends.length - invitable.length} חברים בענף אחר — לא מוזמנים לחדר הזה.</div>}
              <button type="button" disabled={!pick.length || pick.length > MAX_MEMBERS - 1 || !goalNow} onClick={create} className="rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white">פתח חדר והפעל מצלמה</button>
              <div className="text-gray-600">עד {MAX_MEMBERS} בחדר, לכל אחד חלון וידאו, והמאמן במרכז. הווידאו עובר ישירות בין המכשירים ולא נשמר. כאב ומידע רפואי לא משותפים.</div>
            </div>
          </>
        )}
        <Link to="/community" className="text-sm underline">← חזרה לקהילה</Link>
      </div>
    );
  }
  if (stage === 'done' || room?.status === 'done') {
    const mine = prog.log.filter(x => !x.timed);
    return (
      <div dir="rtl" className="max-w-2xl mx-auto p-4 space-y-3 text-gray-900">
        <h1 className="text-xl font-bold">החדר נסגר{room?.goal ? ` · ${goalName(room.goal)}` : ''}</h1>
        <div className="rounded-lg border p-3 text-sm">{mine.length ? mine.map((x, i) => <div key={i}>{x.he}: {x.reps} חזרות</div>) : 'האימון שלך: אין חזרות שנספרו'}</div>
        <Link to="/community" className="text-sm underline">← חזרה לקהילה</Link>
      </div>
    );
  }

  const isHost = room?.host === uid;
  const members = ordered(room, states);
  const slots = members.length <= 2 ? 2 : MAX_MEMBERS;                 // 2 windows side by side, or a 2×2 of 4
  const presentReady = (room?.members || []).filter(u => isPresent(states[u], now)).every(u => states[u]?.ready);
  const tileLine = (u, s) => {
    if (room?.status !== 'live') return s?.ready ? 'מוכן' : room?.goal ? 'מתכונן…' : '';
    if (s?.paused) return 'הפסקה';
    if (s?.done) return 'סיים';
    if (u === uid && st) return `${BLOCK_HE[st.block] || ''} · ${st.he} · ${st.reps ? `${prog.reps}/${st.reps}` : `${Math.max(0, Math.ceil((st.seconds * 1000 - (now - prog.stepAt)) / 1000))} ש׳`}`;
    return s?.steps ? `תרגיל ${Math.max(0, (s.step ?? 0) + 1)}/${s.steps}${s.target ? ` · ${s.reps}/${s.target}` : ''}` : '';
  };
  async function startRoom() { await data.hostUpdate(code, { status: 'live', startAt: Date.now() + 3000 }); }
  const coachLine = prog.stopped ? 'האימון נעצר בשבילך' : cap?.text || (room?.status === 'live' ? (st ? `${st.he}${st.reps ? ` · ${prog.reps}/${st.reps}` : ''}` : prog.done ? 'סיימת — כל הכבוד' : '') : room?.goal ? `${goalName(room.goal)} · כל אחד באימון שלו` : '');

  return (
    <div dir="rtl" className="max-w-2xl mx-auto p-2 space-y-2 text-gray-900">
      <div className="text-sm">חדר {code} · {presenceHe(room, states, now)}{room?.sport ? ` · ${sportLabel(room.sport)}` : ''}{room?.goal ? ` · ${goalName(room.goal)}` : ''}</div>
      <div className="relative">
      <div className="grid grid-cols-2 gap-2">
        {members.map(m => {
          const s = states[m.uid]; const mine = m.uid === uid; const remote = !mine ? streamOf(m.uid) : null;
          const present = mine || isPresent(s, now);
          const capLine = !mine && s?.cap ? captionText({ name: nameOf(m.uid), kind: s.capKind, text: s.cap }) : mine && cap ? cap.text : '';
          return (
            <div key={m.uid} className="relative rounded-lg bg-black" style={WIN}>
              {mine ? <><video ref={myVideo} muted playsInline className="rounded-lg" style={FILL} /><canvas ref={myCanvas} width={640} height={360} className="absolute inset-0 w-full h-full" /></>
                : remote ? <PeerVideo stream={remote} /> : <div className="flex items-center justify-center text-white font-bold" style={FILL}>{nameOf(m.uid)} · מתחבר לווידאו…</div>}
              <div className="absolute top-2 left-2 rounded bg-black/60 px-2 py-1 text-xs text-white">{present ? '🟢' : '⚪'} {nameOf(m.uid)}{m.uid === room?.host ? ' (מארח)' : ''} · {tileLine(m.uid, mine ? stateNow() : s)}</div>
              {s?.paused && !mine && <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-white font-bold">הפסקה</div>}
              {capLine && <div className="absolute bottom-2 left-2 right-2 rounded bg-black/60 px-2 py-1 text-xs text-white">{capLine}</div>}
            </div>
          );
        })}
        {Array.from({ length: Math.max(0, slots - members.length) }, (_, i) => <div key={`free-${i}`} className="flex items-center justify-center rounded-lg bg-black text-white" style={WIN}>מקום פנוי</div>)}
      </div>
      {coachLine && <div className="absolute inset-0 flex items-center justify-center"><div className="rounded bg-black/60 px-2 py-1 text-xs text-white">🧑‍🏫 {coachLine}</div></div>}
      </div>
      {room?.status === 'lobby' && (
        <div className="rounded-lg border p-3 text-sm space-y-2">
          <div>{room?.sport ? `${sportLabel(room.sport)} · ` : ''}המטרה: <b>{room?.goal ? goalName(room.goal) : '—'}</b> — כל אחד באימון משלו, וכל אחד סופר את החזרות שלו.</div>
          {isHost && <button type="button" disabled={!room.goal || !ready || !presentReady || (room.members || []).length < 2} onClick={startRoom} className="rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white">התחילו יחד</button>}
          {plan && <div className="text-gray-600">האימון שלך: {plan.steps.map(x => `${BLOCK_HE[x.block] || ''}: ${x.he}`).join(' · ')}</div>}
          {plan && !ready && <button type="button" onClick={() => setReady(true)} className="rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white">אני מוכן</button>}
        </div>
      )}
      {room?.status === 'live' && room.startAt - now > 500 && <div className="rounded-lg border p-3 text-sm">מתחילים בעוד {Math.ceil((room.startAt - now) / 1000)}…</div>}
      {note && <div className="rounded-lg border p-3 text-sm">{note}</div>}
      <div className="rounded-lg border p-3 text-sm space-y-2">
        <h2 className="font-bold">צ׳אט החדר</h2>
        {msgs.slice(-8).map(x => <div key={x.id}><b>{x.name}</b>: {x.text}</div>)}
        <div className="flex gap-2">
          <input aria-label="הודעה לחדר" value={chat} maxLength={500} onChange={e => setChat(e.target.value)} className="mt-1 w-full rounded border px-2 py-1.5" />
          <button type="button" disabled={!chat.trim()} onClick={sendChat} className="rounded border px-4 py-2 text-sm">שלח</button>
        </div>
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={toggleHide} className="rounded border px-4 py-2 text-sm">{camHidden ? 'הצג את המצלמה שלי' : 'הסתר את המצלמה שלי'}</button>
        <button type="button" onClick={hurts} className="rounded border px-4 py-2 text-sm">🚦 כואב לי</button>
        <button type="button" onClick={leave} className="rounded border px-4 py-2 text-sm">{isHost ? 'סגור את החדר' : 'צא מהחדר'}</button>
      </div>
    </div>
  );
}
