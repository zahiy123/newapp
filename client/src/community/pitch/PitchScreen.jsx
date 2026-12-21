// /pitch — THE VIRTUAL PITCH (Stage 6.7, owner 2026-12-21; COMMUNITY_PLAN §7) — stage A: 1 v 1 against a bot, 2 v 2,
// 3 v 3. A community screen behind VIRTUAL_PITCH (off); opened only by the community preview.
// v2 (the owner): a FIRST-PERSON 3D pitch around the trainee (the players, the ball, the goals, the stands) instead of a
// flat 2D map — our own small WebGL renderer (three/render.js; no library added), the eyes from viewer.js (a WebXR
// headset can give each eye later — the VR hook); PHYSICAL CONTROL ONLY: running in place / a soft touch (a pass) / a
// strong kick (a shot) / leaning to steer — no game buttons (an internal test hook only, for the automated tests).
//   • the body plays: the camera's skeleton (usePose, AS IS) → input.js (effort / kick / power, relative to MY own best —
//     measured in the mandatory warm-up) → sim.js on the HOST's device (the referee, 10 steps a second) → its snapshot to
//     everyone over the room's direct links (useCoLink, data only — no video)
//   • (v2) NO game buttons. The automated tests (the preview's camera shows no person) drive the input through an internal
//     hook — window.__PITCH_TEST_INPUT — read ONLY when window.__PITCH_TEST === true (the test harness sets it; the app never)
//   • 'it hurts' → my figure goes to the bench and a bot comes on; nothing about why is sent
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { useAuth } from '../../context/AuthContext';
import { usePose } from '../../hooks/usePose';
import { communityOn, COMMUNITY_FLAGS } from '../flags';
import { ageBandOf } from '../model';
import { classify } from '../classification';
import { sportLabel } from '../sports';
import { listFriendships, getCommunityProfile } from '../api';
import { coTrainingAllowed, limbsOf } from '../coTraining/goalWorkout';
import { useCoLink, newSessionCode } from '../coTraining/useCoLink';
import { roomData } from '../room/roomTransport';
import { joinProblem, isPresent, pairCode, myState, sportsShare, presenceHe } from '../room/room';
import { createMatch, step, substitute, snapshot, clockHe, DT } from './sim';
import { createRenderer } from './three/render';
import { staticScene, dynamicScene } from './scene3d';
import { firstPerson, viewOf } from './viewer';
import { createBodyInput, inputMode, warmFrame, finishWarmUp, matchFrame } from './input';
import { formatsFor, rolesFor, teamsFor, versusBot, buildPitchRoom, maxInvited, MATCH_SEC, WARMUP_SEC, startProblem } from './match';

const DAY = 86400000;
const when = (d) => { const v = d?.createdAt || d?.date || d?.at || d?.timestamp; return v?.toMillis ? v.toMillis() : v?.toDate ? v.toDate().getTime() : typeof v === 'number' ? v : null; };
const COLORS = { A: '#2563eb', B: '#dc2626', field: '#15803d', line: '#ffffff', ball: '#facc15' };

/** The test hook (the automated tests only — never the app): an input the test sets, read when __PITCH_TEST is on. */
const testInput = () => (typeof window !== 'undefined' && window.__PITCH_TEST === true ? window.__PITCH_TEST_INPUT || null : null);

/**
 * THE 3D PITCH in first person. ~30 frames a second; when the pose detector is starving (slowRef), fewer frames and a
 * smaller picture — MY movement detection comes first (as the video in 6.5).
 */
function Pitch3D({ snap, me, sport, seated, slowRef }) {
  const canvasRef = useRef(null); const snapRef = useRef(snap); const prevRef = useRef(null);
  const [noGL, setNoGL] = useState(false);
  useEffect(() => { if (snapRef.current !== snap) { prevRef.current = snapRef.current; snapRef.current = snap; } }, [snap]);
  useEffect(() => {
    const c = canvasRef.current; if (!c) return undefined;
    const r = createRenderer(c);
    if (!r) { Promise.resolve().then(() => setNoGL(true)); return undefined; }
    const still = staticScene(); let cam = null; let last = 0; let raf = 0;
    const frame = (t) => {
      raf = requestAnimationFrame(frame);
      const slow = !!slowRef.current;
      if (t - last < (slow ? 50 : 33)) return;
      const dt = last ? (t - last) / 1000 : 0.033; last = t;
      const scale = Math.min(window.devicePixelRatio || 1, 1.5) * (slow ? 0.6 : 1);
      const w = Math.max(2, Math.round(c.clientWidth * scale)); const h = Math.max(2, Math.round(c.clientHeight * scale));
      if (c.width !== w || c.height !== h) r.size(w, h);
      cam = firstPerson(snapRef.current, me, cam, dt, { seated });
      r.draw([...still, ...dynamicScene(snapRef.current, { me, sport, prev: prevRef.current })], viewOf(cam, w / h));
      if (window.__LINK_SIGNAL === 'broadcast') window.__pitch3d = { frames: r.frames(), eye: cam.eye, target: cam.target, size: [w, h] };   // (the preview's test)
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); r.dispose(); };
  }, [me, sport, seated, slowRef]);
  if (noGL) return <div className="rounded-lg border p-3 text-sm">הדפדפן הזה לא תומך בתלת-ממד (WebGL) — המגרש הווירטואלי צריך דפדפן עדכני.</div>;
  return <canvas ref={canvasRef} aria-label="המגרש הווירטואלי בתלת-ממד" className="rounded-lg" style={{ width: '100%', aspectRatio: '16 / 9', background: '#87bff2' }} />;
}

export default function PitchScreen() {
  const { user, userProfile } = useAuth();
  const uid = user?.uid;
  const band = ageBandOf(userProfile?.age);
  const on = communityOn() && COMMUNITY_FLAGS.VIRTUAL_PITCH === true;
  const cls = useMemo(() => classify(userProfile || {}), [userProfile]);
  const lp = useMemo(() => limbsOf(userProfile || {}), [userProfile]);
  const seated = !!lp.wheelchair || cls.mobility === 'wheelchair';
  const formats = formatsFor(cls.mode);
  const data = roomData();

  const [stage, setStage] = useState('setup');            // setup → warmup → (lobby) → match → done
  const [kind, setKind] = useState('bot');                 // bot | friends
  const [format, setFormat] = useState(formats.find(f => f !== '1v1') || formats[0] || '');
  const [friends, setFriends] = useState([]);
  const [blocked, setBlocked] = useState(null);
  const [invites, setInvites] = useState([]);
  const [pick, setPick] = useState([]);
  const [myName, setMyName] = useState('');
  const [code, setCode] = useState('');
  const [room, setRoom] = useState(null);
  const [states, setStates] = useState({});
  const [stream, setStream] = useState(null);
  const [warmLeft, setWarmLeft] = useState(null);
  const [warmOk, setWarmOk] = useState(null);
  const [snap, setSnap] = useState(null);
  const [note, setNote] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const myVideo = useRef(null); const myCanvas = useRef(null);
  const body = useRef(createBodyInput(inputMode(seated)));
  const slowRef = useRef(false); const poseTicks = useRef({ n: 0, last: null });
  const simRef = useRef(null); const inputsRef = useRef({}); const linkMsg = useRef(null);
  const dataOnly = useMemo(() => (typeof MediaStream !== 'undefined' ? new MediaStream() : null), []);
  const pose = usePose(myCanvas, null, null, stage !== 'setup' && stage !== 'done');
  const nameOf = useCallback((u) => (u === uid ? (myName || 'אני') : states[u]?.name || friends.find(f => f.uid === u)?.name || (u?.startsWith('bot') ? 'בוט' : 'חבר')), [uid, myName, states, friends]);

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
    const tick = () => data.invitesFor(uid).then(l => setInvites(l.filter(r => r.mode === 'pitch'))).catch(() => {});
    tick(); const id = setInterval(tick, 3000); return () => clearInterval(id);
  }, [on, uid, stage, data]);

  const friendsWith = useCallback((u) => u === uid || friends.some(f => f.uid === u), [friends, uid]);
  const invitable = friends.filter(f => f.sport && sportsShare(cls.mode, f.sport) && formatsFor(f.sport).includes(format));
  async function openCamera() {
    const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 15, max: 15 } }, audio: false });
    setStream(s);
  }
  async function startVsBot() { await openCamera(); setStage('warmup'); }
  async function createRoom() {
    const r = buildPitchRoom({ host: uid, invited: pick.filter(u => invitable.some(f => f.uid === u)), friendsOfHost: friends.map(f => f.uid), sport: cls.mode, format });
    if (!r.ok) { setNote(r.reason); return; }
    const c = newSessionCode(); await data.createRoom(c, r.doc);
    setCode(c); await openCamera(); setStage('warmup');
  }
  async function join(r) {
    const problem = joinProblem(r, uid, friendsWith);
    if (problem) { setNote(problem); return; }
    await data.join(r.code, uid); setCode(r.code); await openCamera(); setStage('warmup');
  }

  // the room (with friends): the room, everyone's state; my state (name, warm, present)
  useEffect(() => {
    if (!code) return undefined;
    const a = data.watchRoom(code, setRoom); const b = data.watchStates(code, setStates);
    return () => { a(); b(); };
  }, [code, data]);
  const warm = warmOk != null;
  useEffect(() => {
    if (!code || !uid) return undefined;
    const write = () => data.writeState(code, uid, myState({ name: myName || 'אני', warm, ready: warm })).catch(() => {});
    write(); const id = setInterval(write, 10000); return () => clearInterval(id);
  }, [code, uid, data, myName, warm]);
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);

  // the camera + skeleton
  useEffect(() => {
    if (!stream || !myVideo.current) return undefined;
    myVideo.current.srcObject = stream; myVideo.current.play().catch(() => {});
    if (pose.ready) pose.startLoop(myVideo.current);
    return () => pose.stopLoop();
  }, [stream, pose.ready, stage]);                                                                 // eslint-disable-line react-hooks/exhaustive-deps

  // THE WARM-UP (mandatory; = my calibration): run in place, a few kicks (a wheelchair: push + arm strokes)
  useEffect(() => {
    if (stage !== 'warmup') return undefined;
    const total = (typeof window !== 'undefined' && window.__PITCH_WARMUP_SEC) || WARMUP_SEC;
    const t0 = Date.now(); Promise.resolve().then(() => setWarmLeft(total));
    const id = setInterval(() => {
      warmFrame(body.current, pose.landmarksRef.current, Date.now());
      const left = Math.max(0, Math.ceil(total - (Date.now() - t0) / 1000));
      setWarmLeft(left);
      if (left === 0) { clearInterval(id); setWarmOk(finishWarmUp(body.current)); setStage(code ? 'lobby' : 'match'); }
    }, 100);
    return () => clearInterval(id);
  }, [stage, code, pose.landmarksRef]);

  // the links: the HOST ↔ each player (data only); a player ↔ the host
  const isHost = !code || room?.host === uid;
  const peers = code && room ? (isHost ? (room.members || []).filter(u => u !== uid) : [room.host]) : [];
  const slot = (i) => { const u = peers[i]; return { enabled: !!u && !!dataOnly && stage !== 'setup', role: u && uid < u ? 'leader' : 'partner', code: u ? pairCode(`p${code}`, uid, u) : '', me: uid, partner: u || '', stream: dataOnly, onMessageRef: linkMsg }; };
  const L0 = useCoLink(slot(0)); const L1 = useCoLink(slot(1)); const L2 = useCoLink(slot(2)); const L3 = useCoLink(slot(3)); const L4 = useCoLink(slot(4));
  const links = useMemo(() => [L0, L1, L2, L3, L4], [L0, L1, L2, L3, L4]);
  const linksRef = useRef(links); useEffect(() => { linksRef.current = links; });
  useEffect(() => {
    linkMsg.current = (m) => {
      if (m?.k === 'snap') setSnap(m.s);                                         // (a player) the host's picture
      else if (m?.k === 'in' && m.who) inputsRef.current[m.who] = { ...(inputsRef.current[m.who] || {}), ...m.i, kick: !!(inputsRef.current[m.who]?.kick || m.i.kick), pass: !!(inputsRef.current[m.who]?.pass || m.i.pass) };
      else if (m?.k === 'sub' && m.who && simRef.current) simRef.current = substitute(simRef.current, m.who);
    };
  });

  // MY input every 0.1 s: ONLY my body (relative to my own best) — + the automated tests' hook (never in the app)
  const myInput = useCallback(() => {
    const lm = pose.landmarksRef.current;
    if (lm && lm !== poseTicks.current.last) { poseTicks.current.n += 1; poseTicks.current.last = lm; }
    const b = matchFrame(body.current, lm, Date.now());
    const h = testInput();
    if (!h) return b;
    window.__PITCH_TEST_INPUT = { ...h, kick: false, pass: false };          // a kick / a pass is one moment
    return { effort: Math.max(b.effort, h.effort || 0), kick: b.kick || !!h.kick, pass: b.pass || !!h.pass, power: h.power ?? b.power, lean: h.lean ?? b.lean };
  }, [pose.landmarksRef]);
  // the pose detector's pace → the 3D view gives way when it starves (< 12 a second)
  useEffect(() => {
    if (stage !== 'match') return undefined;
    const id = setInterval(() => { const fps = poseTicks.current.n / 2; poseTicks.current.n = 0; slowRef.current = poseTicks.current.last != null && fps < 12; }, 2000);
    return () => clearInterval(id);
  }, [stage]);

  // THE MATCH: the host runs the simulation (the referee) and sends its picture; the others send their input
  const startMatch = useCallback(() => {
    const t = code ? teamsFor(room.members, room.format) : versusBot(uid);
    simRef.current = createMatch({ teams: { A: t.A, B: t.B }, bots: t.bots, seconds: (typeof window !== 'undefined' && window.__PITCH_MATCH_SEC) || MATCH_SEC });
    if (code) data.hostUpdate(code, { status: 'live', startAt: Date.now() }).catch(() => {});
    setStage('match');
  }, [code, room, uid, data]);
  useEffect(() => {
    if (stage === 'match' && !code && !simRef.current) Promise.resolve().then(startMatch);
    if (stage === 'lobby' && code && room?.status === 'live' && !isHost) Promise.resolve().then(() => setStage('match'));
  }, [stage, code, room?.status, isHost, startMatch]);
  useEffect(() => {
    if (stage !== 'match') return undefined;
    const id = setInterval(() => {
      if (isHost && simRef.current) {
        const inputs = { ...inputsRef.current, [uid]: myInput() };
        for (const k of Object.keys(inputsRef.current)) inputsRef.current[k] = { ...inputsRef.current[k], kick: false, pass: false };
        simRef.current = step(simRef.current, inputs);
        const s = snapshot(simRef.current); setSnap(s);
        if (typeof window !== 'undefined' && window.__LINK_SIGNAL === 'broadcast') window.__pitchSnap = s;   // (the preview's test reads the referee's picture)
        linksRef.current.forEach(l => l.send({ k: 'snap', s }));
        if (simRef.current.phase === 'end') { clearInterval(id); if (code) data.hostUpdate(code, { status: 'done' }).catch(() => {}); }
      } else if (!isHost) linksRef.current[0]?.send({ k: 'in', who: uid, i: myInput() });
    }, DT * 1000);
    return () => clearInterval(id);
  }, [stage, isHost, uid, myInput, code, data]);

  function hurts() {
    setNote('יצאת לספסל — בוט נכנס במקומך. אם הכאב ממשיך, עצור ופנה למטפל שלך.');
    if (isHost && simRef.current) simRef.current = substitute(simRef.current, uid);
    else links[0]?.send({ k: 'sub', who: uid });
  }
  function leave() {
    if (code && isHost) data.hostUpdate(code, { status: 'done' }).catch(() => {});
    else if (code) data.leave(code, uid).catch(() => {});
    stream?.getTracks().forEach(t => t.stop()); setStage('done');
  }
  useEffect(() => () => stream?.getTracks().forEach(t => t.stop()), [stream]);

  if (!on) return <div dir="rtl" className="max-w-2xl mx-auto p-4 text-sm">המגרש הווירטואלי כבוי (המתג VIRTUAL_PITCH כבוי). <Link to="/community" className="underline">לקהילה</Link></div>;
  if (!band) return <div dir="rtl" className="max-w-2xl mx-auto p-4 text-sm">הקהילה פתוחה מגיל 14 ומעלה.</div>;
  if (!formats.length) return <div dir="rtl" className="max-w-2xl mx-auto p-4 text-sm">לענף שלך ({sportLabel(cls.mode)}) אין עדיין מגרש וירטואלי. <Link to="/community" className="underline">לקהילה</Link></div>;

  const banner = <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">שלב 6.7, תצוגה מקדימה בלבד: המגרש הווירטואלי — הגוף שלך מזיז את השחקן. תצוגה פשוטה; העיצוב יגיע בסוף. המתג כבוי באתר.</div>;
  const camera = stage !== 'setup' && stage !== 'done' && (
    <div className="relative rounded-lg bg-black" style={{ width: 160, aspectRatio: '16 / 9' }}>
      <video ref={myVideo} muted playsInline className="rounded-lg" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      <canvas ref={myCanvas} width={640} height={360} className="absolute inset-0 w-full h-full" />
    </div>
  );

  if (stage === 'setup') {
    return (
      <div dir="rtl" className="max-w-2xl mx-auto p-4 space-y-4 text-gray-900">
        {banner}
        <h1 className="text-xl font-bold">המגרש הווירטואלי · {sportLabel(cls.mode)}</h1>
        {note && <div className="rounded-lg border p-3 text-sm">{note}</div>}
        {blocked ? <div className="rounded-lg border p-3 text-sm">{blocked}</div> : (
          <>
            {invites.map(r => (
              <div key={r.code} className="rounded-lg border p-3 text-sm space-y-2">
                <div>📨 {friends.find(f => f.uid === r.host)?.name || 'חבר'} הזמין אותך למשחק {r.format} · {r.members.length} בחדר</div>
                <button type="button" onClick={() => join(r)} className="rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white">הצטרף</button>
              </div>
            ))}
            <div className="rounded-lg border p-3 text-sm space-y-2">
              <label htmlFor="pitch-kind" className="block">משחק
                <select id="pitch-kind" value={kind} onChange={e => setKind(e.target.value)} className="mt-1 w-full rounded border px-2 py-1.5">
                  <option value="bot">1 על 1 מול בוט</option>
                  {formats.some(f => f !== '1v1') || friends.length ? <option value="friends">עם חברים</option> : null}
                </select>
              </label>
              {kind === 'friends' && (
                <>
                  <label htmlFor="pitch-format" className="block">פורמט
                    <select id="pitch-format" value={format} onChange={e => { setFormat(e.target.value); setPick([]); }} className="mt-1 w-full rounded border px-2 py-1.5">
                      {formats.map(f => <option key={f} value={f}>{f.replace('v', ' על ')}</option>)}
                    </select>
                  </label>
                  <div className="text-gray-600">עד {maxInvited(format)} חברים מהענף; קבוצה שחסרים בה שחקנים מתמלאת בבוטים. כולם חברים של כולם.</div>
                  {invitable.map(f => (
                    <label key={f.uid} htmlFor={`pf-${f.uid}`} className="block">
                      <input id={`pf-${f.uid}`} type="checkbox" checked={pick.includes(f.uid)} onChange={e => setPick(p => (e.target.checked ? [...p, f.uid] : p.filter(x => x !== f.uid)))} /> {f.name}
                    </label>
                  ))}
                </>
              )}
              <div className="text-gray-600">לפני כל משחק: חימום של דקה (זה גם המדידה שלך — הכל יחסית ליכולת שלך). משחק מוגבל ל-{MATCH_SEC / 60} דקות. תפקידים בענף: {rolesFor(cls.mode).join(' · ')}.</div>
              {kind === 'bot'
                ? <button type="button" onClick={startVsBot} className="rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white">חימום ומשחק מול בוט</button>
                : <button type="button" disabled={!pick.length || pick.length > maxInvited(format)} onClick={createRoom} className="rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white">פתח משחק והזמן</button>}
            </div>
          </>
        )}
        <Link to="/community" className="text-sm underline">← חזרה לקהילה</Link>
      </div>
    );
  }

  if (stage === 'warmup') {
    return (
      <div dir="rtl" className="max-w-2xl mx-auto p-4 space-y-3 text-gray-900">
        {banner}
        <h1 className="text-xl font-bold">חימום לפני המשחק · {warmLeft ?? ''} ש׳</h1>
        <div className="rounded-lg border p-3 text-sm">{seated ? 'דחוף את הכיסא במקום, וכמה תנועות זריקה חזקות.' : 'רוץ במקום, ובעט כמה בעיטות חזקות.'} המדידה הזו קובעת מה זה "המקסימום שלך" במשחק.</div>
        {camera}
        <button type="button" onClick={leave} className="rounded border px-4 py-2 text-sm">יציאה</button>
      </div>
    );
  }

  if (stage === 'lobby') {
    const ms = room?.members || [];
    const problems = ms.map(u => ({ u, p: startProblem({ warm: u === uid ? warm : states[u]?.warm, present: u === uid || isPresent(states[u], now) }) }));
    return (
      <div dir="rtl" className="max-w-2xl mx-auto p-4 space-y-3 text-gray-900">
        {banner}
        <h1 className="text-xl font-bold">משחק {room?.format?.replace('v', ' על ')} · חדר {code}</h1>
        <div className="text-sm">{presenceHe(room, states, now)}</div>
        {warmOk === false && <div className="rounded-lg border p-3 text-sm">לא זוהתה מספיק תנועה בחימום — אפשר לשחק עם הכפתורים, או לחזור ולהתחמם.</div>}
        <div className="rounded-lg border p-3 text-sm space-y-2">{problems.map(({ u, p }) => <div key={u}>{nameOf(u)}{u === room?.host ? ' (מארח, שופט)' : ''}: {p || 'מוכן ✓'}</div>)}
          {room?.format && <div className="text-gray-600">קבוצות: {(() => { const t = teamsFor(ms, room.format); return `כחולים: ${t.A.map(nameOf).join(', ')} · אדומים: ${t.B.map(nameOf).join(', ')}`; })()}</div>}
        </div>
        {isHost ? <button type="button" disabled={ms.length < 2 || problems.some(x => x.p)} onClick={startMatch} className="rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white">שריקת פתיחה</button> : <div className="text-sm">ממתין לשריקת הפתיחה של המארח…</div>}
        {camera}
        <button type="button" onClick={leave} className="rounded border px-4 py-2 text-sm">יציאה</button>
      </div>
    );
  }

  if (stage === 'done' || snap?.phase === 'end') {
    return (
      <div dir="rtl" className="max-w-2xl mx-auto p-4 space-y-3 text-gray-900">
        <h1 className="text-xl font-bold">סיום המשחק</h1>
        {snap && <div className="rounded-lg border p-3 text-sm">כחולים {snap.score.A} : {snap.score.B} אדומים</div>}
        <Link to="/community" className="text-sm underline">← חזרה לקהילה</Link>
      </div>
    );
  }

  const myTeam = snap?.players?.[uid]?.[2];
  const myEffort = snap?.players?.[uid]?.[5] ?? 0;
  return (
    <div dir="rtl" className="max-w-2xl mx-auto p-2 space-y-2 text-gray-900">
      <div className="text-sm font-bold">כחולים {snap?.score.A ?? 0} : {snap?.score.B ?? 0} אדומים · ⏱ {clockHe(snap?.clock ?? 0)}{snap?.phase === 'goal' ? ' · ⚽ גול!' : ''}{myTeam ? ` · אתה ב${myTeam === 'A' ? 'כחולים' : 'אדומים'}` : ''}{snap?.players?.[uid]?.[3] ? ' · על הספסל' : ''}</div>
      <Pitch3D snap={snap} me={uid} sport={room?.sport || cls.mode} seated={seated} slowRef={slowRef} />
      <div className="rounded-lg border p-3 text-sm">
        <div>המאמץ שלך (יחסית למקסימום שלך): <span className="rounded bg-gray-900 px-2 py-1 text-xs text-white" style={{ display: 'inline-block', width: `${Math.round(myEffort * 100)}%`, minWidth: 28 }}>{Math.round(myEffort * 100)}%</span></div>
        <div className="text-gray-600">{seated ? 'דחוף במקום כדי לנוע · תנועת זריקה רכה = מסירה, חזקה = בעיטה לשער · הטה את הגוף לכוון' : 'רוץ במקום כדי לנוע · נגיעה רכה = מסירה, בעיטה חזקה = לשער · הטה את הגוף לכוון'}</div>
      </div>
      {note && <div className="rounded-lg border p-3 text-sm">{note}</div>}
      <div className="flex gap-2">
        <button type="button" onClick={hurts} className="rounded border px-4 py-2 text-sm">🚦 כואב לי</button>
        <button type="button" onClick={leave} className="rounded border px-4 py-2 text-sm">יציאה</button>
      </div>
      {camera}
    </div>
  );
}
