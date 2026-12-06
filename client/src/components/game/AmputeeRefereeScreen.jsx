// THE AMPUTEE-FOOTBALL ASSISTANT REFEREE (Stage 5, owner 2026-11-04) — a phone on a tripod films the game:
//   setup (teams, the half length, the ends) → calibration (4 taps on the pitch) → the teams' shirt colours (a tap on
//   a player of each team) → LIVE: the scoreboard + the clock, the system's SUGGESTIONS (the referee confirms /
//   rejects / asks the VAR), the referee's own buttons, the event log → the full match report (+ the AI's VAR on
//   every flagged incident, the "deep analysis" right after the game — no cloud GPU).
// The camera / pose / ball models only feed engine/game/amputeeReferee.js (pitch metres); the score changes ONLY
// when the referee confirms.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useCamera } from '../../hooks/useCamera';
import { useBallTracker } from '../../hooks/useBallTracker';
import { loadProgress, nowMs, setMediaClock, gpuDiagnosis } from '../../hooks/detectorSession';
import { useCrutchDetection } from '../../hooks/useCrutchDetection';
import { usePlayerDetection } from '../../hooks/usePlayerDetection';
import { boxesToPlayers } from '../../engine/game/playerBoxes';
import { createReadiness } from '../../engine/game/readiness';
import { createMatchStats } from '../../engine/game/matchStats';
import { useWhistle } from '../../hooks/useWhistle';
import { apiUrl, authFetch } from '../../utils/api';
import { db } from '../../services/firebase';
import { collection, addDoc, serverTimestamp } from 'firebase/firestore';
import { useAuth } from '../../context/AuthContext';
import { createMatch, applyEvent, undoLast } from '../../engine/game/matchEngine';
import { createAmputeeReferee } from '../../engine/game/amputeeReferee';
import { homography, toPitch, calibrationTargets, AMPUTEE_PITCH, inGoalArea } from '../../engine/game/pitch';
import { createPlayerTracker } from '../../engine/game/playerTracker';
import { lineMask, clearBoxes, distanceTransform, modelPoints, refineCorners } from '../../engine/game/pitchLines';
import { OFFENCES, RESTARTS, WAFF } from '../../engine/game/amputeeRules';

const fmtClock = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// the video's displayed rect (object-contain) → a tap / an overlay point in the video's normalized coordinates
function videoBox(video) {
  const r = video.getBoundingClientRect();
  const vw = video.videoWidth || 16; const vh = video.videoHeight || 9;
  const s = Math.min(r.width / vw, r.height / vh);
  const w = vw * s; const h = vh * s;
  return { left: r.left + (r.width - w) / 2, top: r.top + (r.height - h) / 2, w, h };
}

function sampleColor(video, nx, ny, ctxRef) {
  if (!video?.videoWidth) return null;
  if (!ctxRef.current) { const c = document.createElement('canvas'); c.width = 9; c.height = 9; ctxRef.current = c.getContext('2d', { willReadFrequently: true }); }
  const ctx = ctxRef.current;
  try {
    ctx.drawImage(video, Math.max(0, nx * video.videoWidth - 4), Math.max(0, ny * video.videoHeight - 4), 9, 9, 0, 0, 9, 9);
    const d = ctx.getImageData(0, 0, 9, 9).data;
    let r = 0; let g = 0; let b = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
    const n = d.length / 4;
    return { r: r / n, g: g / n, b: b / n };
  } catch { return null; }
}

// the shirt samples of one person box: a 3 × 2 grid on the upper body, read from ONE small copy of the frame
// (several points → an arm across the shirt, a stripe, a shadow are outvoted — engine/game/playerTracker.js)
function shirtSamples(img, W, H, b) {
  const out = [];
  const top = b.y - b.h / 2;
  for (const fy of [0.22, 0.38]) for (const fx of [-0.22, 0, 0.22]) {
    const x = Math.min(W - 1, Math.max(0, Math.round((b.x + fx * b.w) * W))); const y = Math.min(H - 1, Math.max(0, Math.round((top + fy * b.h) * H)));
    const i = (y * W + x) * 4; out.push({ r: img[i], g: img[i + 1], b: img[i + 2] });
  }
  return out;
}

// INSTANT REPLAY of the last seconds (the VAR's frames) — the referee flips through a fast play
function ReplayStrip({ frames, isHe }) {
  const [i, setI] = useState(frames.length - 1);
  const [play, setPlay] = useState(true);
  useEffect(() => {
    if (!play) return undefined;
    const id = setInterval(() => setI(k => (k + 1) % frames.length), 350);
    return () => clearInterval(id);
  }, [play, frames.length]);
  if (!frames.length) return null;
  return (
    <div className="space-y-1">
      <img src={`data:image/jpeg;base64,${frames[i]}`} alt="" className="w-full rounded-lg" />
      <div className="flex items-center gap-2 text-sm">
        <button onClick={() => { setPlay(false); setI(k => Math.max(0, k - 1)); }} className="px-2 py-1 rounded border">{'⏮'}</button>
        <button onClick={() => setPlay(p => !p)} className="px-3 py-1 rounded border font-bold">{play ? '⏸' : '▶'}</button>
        <button onClick={() => { setPlay(false); setI(k => Math.min(frames.length - 1, k + 1)); }} className="px-2 py-1 rounded border">{'⏭'}</button>
        <span className="text-xs text-gray-500 tabular-nums">{i + 1}/{frames.length}{isHe ? ' · הילוך חוזר' : ' · replay'}</span>
      </div>
    </div>
  );
}

function snapshot(video, width = 480) {
  try {
    const c = document.createElement('canvas');
    const k = width / (video.videoWidth || width);
    c.width = Math.round((video.videoWidth || width) * k); c.height = Math.round((video.videoHeight || width * 0.56) * k);
    c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.6).split(',')[1];
  } catch { return null; }
}

// the wall clock (the time-out / half-time countdowns — called from the handlers and the countdown's interval)
const wallClock = () => Date.now();

function invert3(H) {
  const [a, b, c, d, e, f, g, h, i] = H;
  const A = e * i - f * h; const B = -(d * i - f * g); const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return null;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}

// WHY there is no WebGPU here, in the owner's words + what to do (gpuDiagnosis() codes)
const GPU_REASON = {
  forced_cpu: { he: 'הוכרח מסלול המעבד (?cpu=1 בכתובת)', fix: 'הסר ?cpu=1 מהכתובת כדי לחזור ל-WebGPU.' },
  insecure: { he: 'הדף לא נפתח בחיבור מאובטח (https)', fix: 'פתח את האפליקציה בכתובת https.' },
  no_api: { he: 'הדפדפן הזה לא תומך ב-WebGPU (למשל Firefox, Safari ישן או דפדפן מוטמע בתוך אפליקציה)', fix: 'פתח ב-Chrome או Edge עדכניים (במחשב או באנדרואיד), או Safari 26 ומעלה באייפון.' },
  no_adapter: { he: 'הדפדפן תומך ב-WebGPU אבל לא קיבל כרטיס גרפי — ההאצה כבויה, הכרטיס חסום, מנהל ההתקן ישן או חיבור שולחן עבודה מרוחק', fix: 'ב-Chrome: הגדרות ← מערכת ← "השתמש בהאצת חומרה" — להפעיל ולהפעיל מחדש; לעדכן את מנהל ההתקן של הכרטיס הגרפי; לבדוק ב-chrome://gpu ש-WebGPU מסומן "Hardware accelerated".' },
  error: { he: 'שגיאה בפתיחת הכרטיס הגרפי', fix: 'הפעל מחדש את הדפדפן; אם זה חוזר — עדכן את מנהל ההתקן של הכרטיס הגרפי.' },
};

// the lock: which model is still loading (the big crutch / ball files take a while the first time)
function modelsHint(readiness, crutchReady, ballReady, isHe, noGpu) {
  if (readiness?.items?.models?.ok) return null;
  if (noGpu) return <div className="text-xs text-amber-800 bg-amber-50 rounded px-2 py-1">{isHe ? 'מודלי הכדור והקביים לא נטענו במכשיר הזה (גם לא במסלול המעבד), לכן הכיול לא יושלם לבד: לחץ "התחל בכל זאת".' : 'The detectors did not load — press "Start anyway".'}</div>;
  const waiting = [!crutchReady && (isHe ? 'מודל הקביים' : 'the crutch model'), !ballReady && (isHe ? 'מודל הכדור' : 'the ball model')].filter(Boolean);
  if (!waiting.length) return null;
  return <div className="text-xs text-amber-800 bg-amber-50 rounded px-2 py-1">{isHe ? `עדיין נטען: ${waiting.join(', ')} (בפעם הראשונה זה לוקח זמן; אם הוא לא נטען במכשיר הזה — "התחל בכל זאת")` : `Still loading: ${waiting.join(', ')}`}</div>;
}

const KIND_TEXT = {
  goal: (s, t) => `⚽ גול ל${t[s.to]}?`,
  kick_in: (s, t) => `↔️ חוץ — בעיטה רגלית ל${s.to ? t[s.to] : '?'}`,
  corner: (s, t) => `🚩 קרן ל${t[s.to]}`,
  goal_kick: (s, t) => `🥅 בעיטת שער ל${t[s.to]} (מהרחבה)`,
  offence: (s, t) => `🟨 ${OFFENCES[s.offence]?.he} — ${t[s.against]}`,
  penalty: (s, t) => `🔴 פנדל ל${t[s.to]}! (${OFFENCES[s.offence]?.he} של ${t[s.against]} ברחבה)`,
  manual: () => '🎥 בדיקת VAR — בקשת השופט (השניות האחרונות)',
};

export default function AmputeeRefereeScreen({ isHe = true, onExit, initialFile = null }) {
  const { user } = useAuth();
  const overlayRef = useRef(null);
  const { videoRef, active: camOn, start: startCam, stop: stopCam } = useCamera();
  // A GAME VIDEO instead of the camera (owner 2026-12-03: analyse a whole recorded game exactly like live) — the same
  // calibration, lock, detectors, engine, suggestions, VAR and report; the video's end = the end of the game
  // an uploaded game from the Game Mode page → the video from the start (no camera)
  const [fileUrl, setFileUrl] = useState(() => (initialFile ? URL.createObjectURL(initialFile) : null));
  const [fileOn, setFileOn] = useState(false);
  const [vid, setVid] = useState({ t: 0, dur: 0, paused: true, rate: 1 });
  const srcOn = camOn || fileOn;
  // WebGPU here? (why not, for the screen) — without it the detectors run on the CPU, slower
  const [gpu, setGpu] = useState(null);
  useEffect(() => { let on = true; gpuDiagnosis().then(d => { if (on) setGpu(d); }); return () => { on = false; }; }, []);
  const cpuMode = gpu && !gpu.webgpu;
  // a GAME VIDEO: the analysis follows the video's own time (paused = stopped, slow motion = slow), monotonic
  useEffect(() => {
    if (!fileUrl) { setMediaClock(null); return undefined; }
    const st = { acc: performance.now(), last: null };
    setMediaClock(() => {
      const v = videoRef.current; if (!v) return st.acc;
      const ct = v.currentTime;
      if (st.last != null) { const d = ct - st.last; if (d > 0 && d < 2) st.acc += d * 1000; }   // a seek = no time
      st.last = ct;
      return st.acc;
    });
    return () => setMediaClock(null);
  }, [fileUrl]);                                                                                    // eslint-disable-line react-hooks/exhaustive-deps
  // the CPU fallback on a video: slow motion by default, so each game second gets enough detections
  // (the <video> element is replaced between the steps — each new one gets the slow motion once; the user's own choice
  // on the bar is kept)
  const slowedRef = useRef(new WeakSet());
  useEffect(() => {
    const v = videoRef.current;
    if (fileUrl && fileOn && cpuMode && v && !slowedRef.current.has(v)) { slowedRef.current.add(v); v.defaultPlaybackRate = 0.1; v.playbackRate = 0.1; }
  });
  // how long a detection stays "now": on the CPU a result is late (~0.5 s of video in slow motion)
  const freshMs = cpuMode ? 2000 : 600;
  const finishRef = useRef(null);                        // the latest finish() — the video's end calls it
  // the PLAYERS: RF-DETR (COCO 'person', Apache 2.0) — MediaPipe pose found almost no player in a wide shot
  const playersDet = usePlayerDetection();
  // the ball: the RF-DETR ball model (the owner's data) through the smart tracker + the pitch filter (below)
  const ballTracker = useBallTracker({ windowFrac: 0.6 });
  const { getBallData, stopLoop: stopBall, setValidator: setBallValidator } = ballTracker;
  const [ballInfo, setBallInfo] = useState(null);           // { ms, fps, mode, backend } — shown live
  // the PRE-GAME LOCK (owner 2026-12-03): after the colours, the refereeing starts only when players, crutches and
  // the ball are seen in a stable run (each model loaded and running) — or when the referee presses "start anyway"
  const readinessRef = useRef(createReadiness());
  const trackerRef = useRef(createPlayerTracker());     // track IDs + team / role votes (the shirt colours)
  const resumeStepRef = useRef(null);                   // a recalibration mid-game returns to where it was (colours kept)
  const cornersRef = useRef(null);                       // the 4 calibration points in the image (refined live)
  const ringRef = useRef([]);                            // the last ~4 s of small frames (the VAR / the replay)
  const [anchor, setAnchor] = useState(null);
  const [dl, setDl] = useState(null);                    // the models' first download: { done, total, frac }           // the pitch anchoring: { state: 'locked' | 'tracking' | 'lost', score }
  const [readiness, setReadiness] = useState(null);        // { items, ready }
  const { shortWhistle, longWhistle, goalHorn } = useWhistle();
  // the crutch detector (the owner's own model) confirms WHO is on crutches; the pose gives the tips between detections
  const crutch = useCrutchDetection();
  const [crutchInfo, setCrutchInfo] = useState(null);       // { ms } — the detector is running (shown live)

  const [step, setStep] = useState('setup');             // setup → calibrate → colors → live → report
  const [teams, setTeams] = useState({ A: 'קבוצה א׳', B: 'קבוצה ב׳' });
  const [preset, setPreset] = useState('full');
  const [aSide, setASide] = useState('left');
  const [taps, setTaps] = useState([]);
  const [markers, setMarkers] = useState([]);              // the tapped points on screen (for the yellow dots)
  const [H, setH] = useState(null);
  const [colors, setColors] = useState({ A: null, B: null, ref: null });   // ref = the referee's outfit (optional)
  const [match, setMatch] = useState(() => createMatch('footballAmputee'));
  const [suggestions, setSuggestions] = useState([]);       // pending — the referee decides
  const [decided, setDecided] = useState([]);               // { s, verdict: 'confirmed' | 'rejected', var }
  const [clock, setClock] = useState(0);
  const [running, setRunning] = useState(false);
  const [picker, setPicker] = useState(null);               // the referee's manual offence picker
  const [msg, setMsg] = useState('');
  const [breakTimer, setBreakTimer] = useState(null);   // { kind: 'timeout' | 'half', team?, until }
  const [now, setNow] = useState(0);                     // (set by the countdown's own ticks)
  const refRef = useRef(null);
  const colorCtx = useRef(null);
  const t0 = useRef(0);
  const clockRef = useRef(0);                                  // the engine's clock origin (set when the camera starts)

  // WAFF Law 1 — the pitch is 60 × 40 m ± 5 (the venue's own size, set at the setup)
  const [dims, setDims] = useState({ length: 60, width: 40 });
  const pitch = useMemo(() => ({ ...AMPUTEE_PITCH, length: dims.length, width: dims.width }), [dims]);
  const targets = useMemo(() => calibrationTargets(preset, pitch), [preset, pitch]);
  const Hinv = useMemo(() => (H ? invert3(H) : null), [H]);

  // the camera + the models
  useEffect(() => { if (!initialFile) startCam(); return () => { playersDet.stopLoop(); stopBall(); crutch.stopLoop(); stopCam(); }; }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  // THE VIDEO ELEMENT appears only after the setup step — the camera opened on mount had no element to attach to
  // (a black video: no pose, no ball, no crutches — found by the end-to-end harness, 2026-12-03). When the video
  // element appears without the stream, the camera is reopened ONTO it (→ camOn → the pose / ball / crutch loops).
  useEffect(() => {
    const v = videoRef.current;
    if (step === 'setup' || !v) return;
    if (fileUrl) {
      if (v.getAttribute('src') !== fileUrl) {
        v.srcObject = null; v.src = fileUrl; v.muted = true;
        v.onloadeddata = () => setFileOn(true);
        v.onended = () => finishRef.current?.();
      }
    } else if (!v.srcObject) { stopCam(); startCam(); }
  }, [step, fileUrl]);                                                                              // eslint-disable-line react-hooks/exhaustive-deps
  // the crutch model is big (~35 MB): it starts whenever it has loaded, the referee does not wait for it
  useEffect(() => {
    const v = videoRef.current;
    if (!srcOn || !v || !crutch.ready) return;
    const go = () => crutch.startLoop(v);
    if (v.readyState >= 2) go(); else v.addEventListener('loadeddata', go, { once: true });
  }, [srcOn, crutch.ready]);                                                                        // eslint-disable-line react-hooks/exhaustive-deps
  // the ball model (~30 MB) starts whenever it has loaded
  useEffect(() => {
    const v = videoRef.current;
    if (!srcOn || !v || !ballTracker.ready) return;
    const go = () => ballTracker.startLoop(v);
    if (v.readyState >= 2) go(); else v.addEventListener('loadeddata', go, { once: true });
  }, [srcOn, ballTracker.ready]);                                                                   // eslint-disable-line react-hooks/exhaustive-deps
  // the PITCH FILTER: a "ball" counts only on the calibrated pitch (+ 3 m: a ball just out for a kick-in / corner)
  // — never in the trees, the sky or the stands. Before the calibration: no filter.
  const onPitch = useMemo(() => {
    if (!H) return null;
    const M = 3;
    return (x, y) => {
      const q = toPitch(H, x, y);
      return !!q && q.x >= -M && q.x <= pitch.length + M && q.y >= -M && q.y <= pitch.width + M;
    };
  }, [H, pitch]);
  const onPitchRef = useRef(null);
  useEffect(() => { onPitchRef.current = onPitch; setBallValidator(onPitch); }, [onPitch, setBallValidator]);
  // the players now: the fresh person boxes (≤ 0.6 s) on the pitch + their crutches
  const currentPlayers = () => {
    const now = nowMs();
    const persons = playersDet.getPlayers().filter(b => now - b.t < freshMs);
    const crutches = crutch.getCrutches().filter(b => now - b.t < freshMs);
    return boxesToPlayers(persons, crutches, onPitchRef.current);
  };
  useEffect(() => {
    if (!ballTracker.ready) return undefined;
    const id = setInterval(() => setBallInfo(ballTracker.getStats()), 1000);
    return () => clearInterval(id);
  }, [ballTracker.ready]);                                                                          // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!crutch.ready) return undefined;
    const id = setInterval(() => setCrutchInfo(crutch.isRunning() ? { ms: crutch.lastMs() } : null), 2000);
    return () => clearInterval(id);
  }, [crutch.ready]);                                                                               // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (srcOn) t0.current = nowMs(); }, [srcOn]);
  // the player model starts whenever it has loaded
  useEffect(() => {
    const v = videoRef.current;
    if (!srcOn || !v || !playersDet.ready) return;
    const go = () => playersDet.startLoop(v);
    if (v.readyState >= 2) go(); else v.addEventListener('loadeddata', go, { once: true });
  }, [srcOn, playersDet.ready]);                                                                                      // eslint-disable-line react-hooks/exhaustive-deps

  // the models' first download (then they are kept on the device — the next game starts offline)
  useEffect(() => {
    const id = setInterval(() => { const p = loadProgress(); setDl(p); if (p && p.done === p.total && p.total >= 3) clearInterval(id); }, 500);
    return () => clearInterval(id);
  }, []);

  // the referee engine, with the ends the referee chose
  useEffect(() => { refRef.current = createAmputeeReferee({ pitch, sides: { A: aSide, B: aSide === 'left' ? 'right' : 'left' } }); }, [aSide, pitch]);
  const statsRef = useRef(null);
  const periodRef = useRef(1);
  useEffect(() => { statsRef.current = createMatchStats({ pitchLength: pitch.length, sides: { A: aSide, B: aSide === 'left' ? 'right' : 'left' } }); }, [aSide, pitch]);
  useEffect(() => { periodRef.current = match.period; }, [match.period]);

  // the clock (stoppages: the referee pauses it)
  useEffect(() => {
    if (!running) return undefined;
    let last = nowMs(); let acc = 0;
    const id = setInterval(() => {
      const n = nowMs(); acc += Math.max(0, n - last); last = n;
      if (acc >= 1000) { const k = Math.floor(acc / 1000); acc -= k * 1000; setClock(c => { clockRef.current = c + k; return c + k; }); }
    }, 200);
    return () => clearInterval(id);
  }, [running]);
  // the time-out / half-time countdown (a whistle when it ends)
  useEffect(() => {
    if (!breakTimer) return undefined;
    const id = setInterval(() => {
      setNow(wallClock());
      if (wallClock() >= breakTimer.until) { shortWhistle?.(); setBreakTimer(null); }
    }, 500);
    return () => clearInterval(id);
  }, [breakTimer]);                                                                                 // eslint-disable-line react-hooks/exhaustive-deps
  // the half's time is up → a long whistle (the referee ends the half — stoppage time is theirs)
  const halfOver = clock >= match.periodMin * 60;
  useEffect(() => { if (running && clock === match.periodMin * 60) longWhistle?.(); }, [clock, running]);   // eslint-disable-line react-hooks/exhaustive-deps

  function drawOverlay(players, ball, refs = []) {
    const cv = overlayRef.current; const v = videoRef.current;
    if (!cv || !v || !Hinv) return;
    const box = videoBox(v); const host = cv.parentElement.getBoundingClientRect();
    cv.width = host.width; cv.height = host.height;
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, cv.width, cv.height);
    const toScreen = (pt) => { const q = toPitch(Hinv, pt.x, pt.y); return q ? [box.left - host.left + q.x * box.w, box.top - host.top + q.y * box.h] : null; };
    const P = pitch; const W = P.width;
    const line = (pts, color) => { ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath(); pts.map(toScreen).forEach((p, i) => p && (i ? ctx.lineTo(...p) : ctx.moveTo(...p))); ctx.stroke(); };
    line([{ x: 0, y: 0 }, { x: P.length, y: 0 }, { x: P.length, y: W }, { x: 0, y: W }, { x: 0, y: 0 }], 'rgba(255,255,255,0.7)');
    line([{ x: P.length / 2, y: 0 }, { x: P.length / 2, y: W }], 'rgba(255,255,255,0.5)');
    for (const [x0, x1] of [[0, P.goalAreaDepth], [P.length, P.length - P.goalAreaDepth]]) {
      line([{ x: x0, y: W / 2 - 5 }, { x: x1, y: W / 2 - 5 }, { x: x1, y: W / 2 + 5 }, { x: x0, y: W / 2 + 5 }], 'rgba(255,230,0,0.8)');
      line([{ x: x0, y: W / 2 - P.goalWidth / 2 }, { x: x0, y: W / 2 + P.goalWidth / 2 }], 'rgba(255,60,60,0.95)');
    }
    for (const r of refRef.current.rolesAndTeams()) {
      const s = toScreen(r.foot); if (!s) continue;
      ctx.fillStyle = r.team === 'A' ? '#2563eb' : r.team === 'B' ? '#dc2626' : '#9ca3af';
      ctx.beginPath(); ctx.arc(s[0], s[1], r.role === 'gk' ? 9 : 6, 0, Math.PI * 2); ctx.fill();
      if (r.role === 'gk') { ctx.strokeStyle = '#facc15'; ctx.lineWidth = 3; ctx.stroke(); }
    }
    if (ball) { const s = toScreen(ball); if (s) { ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(s[0], s[1], 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); } }
    for (const r of refs) { const s2 = toScreen(r); if (!s2) continue; ctx.strokeStyle = '#facc15'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(s2[0], s2[1], 7, 0, Math.PI * 2); ctx.stroke(); ctx.fillStyle = '#111'; ctx.font = 'bold 10px sans-serif'; ctx.fillText('שופט', s2[0] + 9, s2[1] + 3); }
    void players;
  }

  // the lock: a sample every 0.5 s (no extra model runs — it only reads what the three loops already produce)
  const startLive = () => { setStep('live'); setRunning(true); };
  useEffect(() => {
    if (step !== 'ready') return undefined;
    const id = setInterval(() => {
      const now = nowMs();
      const bs = ballTracker.getStats();
      const sample = {
        models: {
          pose: playersDet.isRunning() && playersDet.lastMs() != null,   // (the player model — 'pose' in readiness.js)
          crutch: crutch.isRunning() && crutch.lastMs() != null,
          ball: bs.ms != null,                                   // (a ref-based stat: the model loaded AND has run)
        },
        players: currentPlayers().length,
        crutches: crutch.getCrutches().filter(b => now - b.t < 1500).length,
        ball: !!getBallData()?.detected,
      };
      const s = readinessRef.current.update(sample);
      setReadiness(s);
      if (s.ready) startLive();
    }, 500);
    return () => clearInterval(id);
  }, [step]);                                                                                       // eslint-disable-line react-hooks/exhaustive-deps

  // the small frame copy the tracker reads the shirt colours from (one read per tick for every player)
  const frameCanvas = useRef(null);
  const readFrame = () => {
    const v = videoRef.current;
    if (!v?.videoWidth) return null;
    if (!frameCanvas.current) { const c = document.createElement('canvas'); c.width = 320; c.height = 180; frameCanvas.current = c.getContext('2d', { willReadFrequently: true }); }
    try { frameCanvas.current.drawImage(v, 0, 0, 320, 180); return frameCanvas.current.getImageData(0, 0, 320, 180).data; } catch { return null; }
  };
  // the players with their TRACK (a stable id), team and role (field / gk / ref) — by votes over time
  const trackedPlayers = () => {
    const ps = currentPlayers();
    if (!ps.length) return [];
    const img = readFrame();
    const boxes = ps.map(p => {
      const foot = H ? toPitch(H, p.foot.x, p.foot.y) : null;
      return { ...p.box, samples: img ? shirtSamples(img, 320, 180, p.box) : [], crutch: p.crutchTips.length > 0,
        inArea: !!foot && (inGoalArea(foot, 'left', pitch, 0.5) || inGoalArea(foot, 'right', pitch, 0.5)) };
    });
    const who = trackerRef.current.update(boxes, colors.A && colors.B ? colors : {}, nowMs());
    return ps.map((p, i) => ({ ...p, ...who[i] }));
  };

  // THE ENGINE, 10 times a second, from the latest detections (players, crutches, ball) → suggestions
  useEffect(() => {
    if (step !== 'live' || !H || !refRef.current || !running) return undefined;
    let tick = 0;
    const id = setInterval(() => {
      const v = videoRef.current;
      tick += 1;
      // the VAR's memory: a small frame every ~0.3 s, the last ~4 s
      if (tick % 3 === 0) { const f = snapshot(v, 400); if (f) { ringRef.current.push(f); if (ringRef.current.length > 14) ringRef.current.shift(); } }
      const players = []; const refs = [];
      for (const p of trackedPlayers()) {
        const foot = toPitch(H, p.foot.x, p.foot.y);
        if (!foot) continue;
        if (p.role === 'ref') { refs.push(foot); continue; }         // the referee: never a player
        players.push({ foot, crutchTips: p.crutchTips.map(t => toPitch(H, t.x, t.y)).filter(Boolean), lying: p.lying, team: p.team, role: p.role === 'gk' ? 'gk' : undefined });
      }
      const b = getBallData();
      const ball = b?.detected ? toPitch(H, b.x, b.y + b.h / 2) : null;
      const now = nowMs() - t0.current;
      const fresh = refRef.current.update({ t: now, ball, players });
      statsRef.current?.update({ t: now, ball, lastTouch: refRef.current.lastTouch(), players: players.length, period: periodRef.current });
      if (fresh.length) {
        shortWhistle?.();
        const snap = snapshot(v);
        const frames = ringRef.current.slice(-8);
        setSuggestions(prev => [...fresh.map(sg => ({ ...sg, frame: snap, frames, clock: clockRef.current })), ...prev].slice(0, 12));
      }
      drawOverlay(players, ball, refs);
    }, 100);
    return () => clearInterval(id);
  }, [step, H, running, colors]);                                                                   // eslint-disable-line react-hooks/exhaustive-deps

  // THE PITCH STAYS ANCHORED when the camera moves (engine/game/pitchLines.js): ~4× a second the white lines of
  // the frame are found and the 4 calibration points are nudged until the pitch's lines lie on them. A bad fit for
  // a while = the pitch is lost (the camera moved too much / looks away) → the referee calibrates again.
  const lineCanvas = useRef(null);
  const modelPts = useMemo(() => modelPoints(pitch), [pitch]);
  useEffect(() => {
    if (!H || !['colors', 'ready', 'live'].includes(step)) return undefined;
    let bad = 0;
    const id = setInterval(() => {
      const v = videoRef.current; const corners = cornersRef.current;
      if (!v?.videoWidth || !corners) return;
      const W = 320; const Hh = 180;                          // (320: a faint line in a wide shot still shows)
      if (!lineCanvas.current) { const c = document.createElement('canvas'); c.width = W; c.height = Hh; lineCanvas.current = c.getContext('2d', { willReadFrequently: true }); }
      let img;
      try { lineCanvas.current.drawImage(v, 0, 0, W, Hh); img = lineCanvas.current.getImageData(0, 0, W, Hh).data; } catch { return; }
      const now = nowMs();
      const mask = clearBoxes(lineMask(img, W, Hh), W, Hh, playersDet.getPlayers().filter(b => now - b.t < freshMs + 200));
      const dt = distanceTransform(mask, W, Hh);
      const r = refineCorners(corners, targets, modelPts, dt, W, Hh, { maxMove: 0.03 });
      const good = r.score < 2 && r.coverage >= 0.12;
      if (good) {
        bad = 0;
        const moved = Math.max(...r.corners.map((c, k) => Math.hypot(c[0] - corners[k][0], c[1] - corners[k][1])));
        if (moved > 0.0015) {
          const h = homography(r.corners, targets);
          if (h) { cornersRef.current = r.corners; setH(h); }
        }
        setAnchor({ state: moved > 0.004 ? 'tracking' : 'locked', score: r.score });
      } else {
        bad += 1;
        setAnchor({ state: bad >= 8 ? 'lost' : 'tracking', score: r.before });
      }
    }, 250);
    return () => clearInterval(id);
  }, [step, H != null, targets]);                                                                   // eslint-disable-line react-hooks/exhaustive-deps


  // the referee taps on the video: the calibration points / the team colours
  function onTap(e) {
    const v = videoRef.current; if (!v) return;
    const box = videoBox(v);
    const nx = (e.clientX - box.left) / box.w; const ny = (e.clientY - box.top) / box.h;
    if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return;
    if (step === 'calibrate') {
      const next = [...taps, [nx, ny]];
      const host = v.parentElement.getBoundingClientRect();
      setMarkers([...markers, { left: e.clientX - host.left, top: e.clientY - host.top }]);
      setTaps(next);
      if (next.length === 4) {
        const h = homography(next, targets);
        if (h) { cornersRef.current = next; setH(h); setStep(resumeStepRef.current || 'colors'); resumeStepRef.current = null; setMsg(''); setMarkers([]); } else { setTaps([]); setMarkers([]); setMsg('הנקודות לא יוצרות מגרש — נסה שוב'); }
      }
    } else if (step === 'colors') {
      const c = sampleColor(v, nx, ny, colorCtx);
      if (!c) return;
      if (!colors.A) setColors({ ...colors, A: c });
      else if (!colors.B) setColors({ ...colors, B: c });
      else { setColors({ ...colors, ref: c }); goReady(); }
    }
  }

  // the video file: the time, play / pause (= the game clock), skip, speed
  useEffect(() => {
    if (!fileUrl) return undefined;
    const id = setInterval(() => { const v = videoRef.current; if (v) setVid({ t: v.currentTime || 0, dur: v.duration || 0, paused: v.paused, rate: v.playbackRate }); }, 500);
    return () => clearInterval(id);
  }, [fileUrl]);                                                                                    // eslint-disable-line react-hooks/exhaustive-deps
  const playVideo = (on) => {
    const v = videoRef.current; if (!v || !fileUrl) return;
    if (on) { v.play().catch(() => {}); if (step === 'live') setRunning(true); } else { v.pause(); if (step === 'live') setRunning(false); }
  };
  const skip = (sec) => { const v = videoRef.current; if (v) v.currentTime = Math.max(0, Math.min((v.duration || 0) - 0.5, v.currentTime + sec)); };
  // the lock and the live game need the video playing
  useEffect(() => { if (fileUrl && fileOn && (step === 'ready' || step === 'live')) videoRef.current?.play().catch(() => {}); }, [step, fileOn]);   // eslint-disable-line react-hooks/exhaustive-deps
  const goReady = () => { trackerRef.current.reset(); readinessRef.current.reset(); setReadiness(null); setStep('ready'); };

  // ---------------- the referee's decisions ----------------
  const eventsOf = (s) => {
    switch (s.kind) {
      case 'goal': return [{ type: 'goal', team: s.to }];
      case 'kick_in': case 'corner': case 'goal_kick': return [{ type: s.kind, team: s.to }];
      default: return [
        { type: 'foul', team: s.against, offence: s.offence, restart: s.restart },
        ...(s.card ? [{ type: 'card', team: s.against, color: s.card }] : []),
        ...(s.restart === 'PK' ? [{ type: 'penalty', team: s.to }] : []),
      ];
    }
  };
  function confirm(s) {
    let m = match;
    for (const ev of eventsOf(s)) m = applyEvent(m, { ...ev, source: 'suggested', clock: s.clock });
    setMatch(m);
    refRef.current?.confirm(s);
    if (s.kind === 'goal_kick') refRef.current?.goalKick(s.to);
    if (s.keeperSentOff) setMsg(isHe ? `🟥 השוער של ${teams[s.against]} הורחק: הוא ושחקן שדה נוסף לבחירת הקבוצה יוצאים, השוער המחליף נכנס (חוק 10)` : 'Keeper sent off: he and a nominated field player leave (Law 10)');
    if (['goal', 'kick_in', 'corner', 'goal_kick'].includes(s.kind)) refRef.current?.restart();
    if (s.kind === 'goal') goalHorn?.();
    setSuggestions(prev => prev.filter(x => x.id !== s.id));
    setDecided(prev => [...prev, { s, verdict: 'confirmed' }]);
  }
  function reject(s) {
    if (['goal', 'kick_in', 'corner', 'goal_kick'].includes(s.kind)) refRef.current?.restart();
    setSuggestions(prev => prev.filter(x => x.id !== s.id));
    setDecided(prev => [...prev, { s, verdict: 'rejected' }]);
  }
  async function askVar(s) {
    setSuggestions(prev => prev.map(x => (x.id === s.id ? { ...x, varPending: true } : x)));
    const v = await runVar(s);
    setSuggestions(prev => prev.map(x => (x.id === s.id ? { ...x, varPending: false, var: v } : x)));
  }
  async function runVar(s) {
    if (!s.frame && !s.frames?.length) return { reason: 'אין תמונה' };
    const t = performance.now();
    try {
      const r = await authFetch(apiUrl('/api/coach/analyze-var'), { method: 'POST', body: JSON.stringify({ frame: s.frame || s.frames.at(-1), frames: s.frames || [], sport: 'footballAmputee', triggerReason: KIND_TEXT[s.kind]?.(s, teams) || s.kind, incident: s.kind, offence: s.offence || null }) });
      if (!r.ok) return { reason: r.status === 401 ? 'ה-VAR דורש התחברות' : `ה-VAR לא זמין כרגע (${r.status})` };
      return { ...(await r.json()), secs: Math.round((performance.now() - t) / 100) / 10 };
    } catch { return { reason: 'ה-VAR לא זמין כרגע (אין חיבור)' }; }
  }
  // the referee's own VAR on a fast play the system did not flag: the last ~4 s, replay + the AI's view
  function manualVar() {
    const frames = ringRef.current.slice(-12);
    if (!frames.length) return;
    const s = { id: `m${Date.now()}`, kind: 'manual', frames, frame: frames.at(-1), clock: clockRef.current, confidence: 1, replay: true };
    setSuggestions(prev => [s, ...prev].slice(0, 12));
    askVar(s);
  }
  const dismiss = (s) => setSuggestions(prev => prev.filter(x => x.id !== s.id));
  const manual = (ev) => setMatch(m => applyEvent(m, { ...ev, source: 'referee', clock }));
  function endPeriod() {
    setRunning(false);
    const wasLast = match.period >= match.periods;
    manual({ type: 'period_end' });
    refRef.current?.swapSides();
    statsRef.current?.swapSides();
    setClock(0);
    longWhistle?.();
    if (!wasLast) setBreakTimer({ kind: 'half', until: wallClock() + WAFF.halfTimeMaxMin * 60000 });   // ≤ 10 min (Law 6)
  }
  // WAFF Law 6 — extra time 2 × 10 (a time-out per team per period; the ends change)
  function startExtraTime() {
    manual({ type: 'extra_time' });
    setClock(0);
    shortWhistle?.();
  }
  // the time-out: ≤ 1 minute, a whistle at the end
  function timeOut(t) {
    const used = match.timeouts?.[`${match.period}:${t}`] >= 1;
    manual({ type: 'timeout', team: t });
    setRunning(false);
    if (!used) setBreakTimer({ kind: 'timeout', team: t, until: wallClock() + WAFF.timeoutSec * 1000 });
  }
  // 3.6.3 — a substitution only at a stoppage (the clock stopped)
  function substitution(t) {
    manual({ type: 'substitution', team: t, count: 1, duringPlay: running });
    if (running) setMsg(isHe ? 'חילוף רק בעצירת משחק (חוק 3.6.3) — עצור את השעון' : 'Substitutions only at a stoppage');
  }

  // ---------------- the report (+ the AI VAR on every flagged incident) ----------------
  const [report, setReport] = useState(null);
  async function finish() {
    setRunning(false);
    setStep('report');
    const flagged = decided.filter(d => d.s.kind === 'offence' || d.s.kind === 'penalty' || d.s.kind === 'goal');
    const deep = [];
    for (const d of flagged.slice(0, 15)) deep.push({ ...d, var: d.var || await runVar(d.s) });
    const byTeam = (team) => ({
      goals: match.score[team],
      fouls: match.log.filter(e => e.type === 'foul' && e.team === team).length,
      cards: match.log.filter(e => e.type === 'card' && e.team === team).map(e => e.color),
      corners: match.log.filter(e => e.type === 'corner' && e.team === team).length,
      kickIns: match.log.filter(e => e.type === 'kick_in' && e.team === team).length,
    });
    const byKind = {};
    for (const d of decided) { const k = d.s.kind === 'offence' || d.s.kind === 'penalty' ? (d.s.offence || d.s.kind) : d.s.kind; byKind[k] = byKind[k] || { confirmed: 0, rejected: 0 }; byKind[k][d.verdict] += 1; }
    const r = {
      sport: 'footballAmputee', teams, score: match.score, A: byTeam('A'), B: byTeam('B'),
      analytics: statsRef.current?.summary() || null, byKind, source: fileUrl ? 'video' : 'camera',
      suggestions: { confirmed: decided.filter(d => d.verdict === 'confirmed').length, rejected: decided.filter(d => d.verdict === 'rejected').length },
      deep: deep.map(d => ({ kind: d.s.kind, offence: d.s.offence || null, team: d.s.against || d.s.to, clock: d.s.clock, verdict: d.verdict, confidence: d.s.confidence, var: d.var ? { isFoul: d.var.isFoul ?? null, reason: d.var.reason || '' } : null })),
      log: match.log.map(e => ({ type: e.type, team: e.team, offence: e.offence || null, color: e.color || null, clock: e.clock ?? null, source: e.source, rejected: e.rejected || null })),
    };
    setReport(r);
    if (user) addDoc(collection(db, 'users', user.uid, 'games'), { ...r, date: serverTimestamp(), mode: 'assistant_referee' }).catch(() => {});
  }

  // the video's end = the end of the game (the latest finish(), set after each render)
  useEffect(() => { finishRef.current = finish; });

  // ---------------- the UI ----------------
  const tapHint = step === 'calibrate'
    ? (isHe ? `הקש על נקודה ${taps.length + 1} מתוך 4: ${['השמאלית הרחוקה', 'הימנית הרחוקה', 'הימנית הקרובה', 'השמאלית הקרובה'][taps.length]} של ${preset === 'full' ? 'המגרש' : 'חצי המגרש'}` : `Tap point ${taps.length + 1} of 4`)
    : step === 'colors' ? (!colors.B ? (isHe ? `הקש על החולצה של שחקן מ${colors.A ? teams.B : teams.A}` : 'Tap a player’s shirt') : (isHe ? 'הקש על התלבושת של השופט (או "אין שופט בתמונה")' : 'Tap the referee (or "no referee")')) : null;

  if (step === 'report' && report) {
    return (
      <div dir={isHe ? 'rtl' : 'ltr'} className="max-w-2xl mx-auto space-y-4 p-4">
        <h2 className="text-2xl font-extrabold text-gray-900">{'📋'} {isHe ? 'דוח המשחק' : 'Match report'}</h2>
        <div className="bg-white rounded-xl shadow p-4 text-center text-3xl font-extrabold tabular-nums">{teams.A} {report.score.A} – {report.score.B} {teams.B}</div>
        <div className="grid grid-cols-2 gap-3">
          {['A', 'B'].map(t => (
            <div key={t} className="bg-white rounded-xl shadow p-3 text-sm space-y-1">
              <div className="font-bold">{teams[t]}</div>
              <div>{isHe ? 'עבירות' : 'Fouls'}: {report[t].fouls} · {isHe ? 'קרנות' : 'Corners'}: {report[t].corners} · {isHe ? 'חוצים' : 'Kick-ins'}: {report[t].kickIns}</div>
              <div>{isHe ? 'כרטיסים' : 'Cards'}: {report[t].cards.map(c => (c === 'red' ? '🟥' : '🟨')).join(' ') || '—'}</div>
            </div>
          ))}
        </div>
        {report.analytics && (
          <div className="bg-white rounded-xl shadow p-4 space-y-3 text-sm">
            <div className="font-bold">{'📊'} {isHe ? `ניתוח המשחק (${report.analytics.minutes} דק׳ משחק${report.source === 'video' ? ', מסרטון' : ''})` : 'Game analytics'}</div>
            {report.analytics.possession.A != null && (
              <div>
                <div className="flex justify-between text-xs"><span>{teams.A} {report.analytics.possession.A}%</span><span>{isHe ? 'החזקת כדור' : 'Possession'}</span><span>{report.analytics.possession.B}% {teams.B}</span></div>
                <div className="flex h-3 rounded overflow-hidden"><div className="bg-blue-600" style={{ width: `${report.analytics.possession.A}%` }} /><div className="bg-red-600 flex-1" /></div>
              </div>
            )}
            {report.analytics.thirdsForA.middle != null && (
              <div className="text-xs">{isHe ? `איפה היה הכדור (מבט של ${teams.A}): שליש הגנה ${report.analytics.thirdsForA.defensive}% · אמצע ${report.analytics.thirdsForA.middle}% · שליש התקפה ${report.analytics.thirdsForA.attacking}%` : ''}</div>
            )}
            <div className="text-xs">{isHe ? `נגיעות בכדור: ${teams.A} ${report.analytics.touches.A} · ${teams.B} ${report.analytics.touches.B}${report.analytics.topSpeedKmh ? ` · מהירות כדור מרבית ~${report.analytics.topSpeedKmh} קמ״ש` : ''}` : ''}</div>
            {Object.keys(report.analytics.halves).length > 1 && (
              <div className="text-xs">{isHe ? 'החזקה לפי מחצית: ' : ''}{Object.entries(report.analytics.halves).map(([k, v]) => `${Number(k) > 2 ? `הארכה ${k - 2}` : `מחצית ${k}`}: ${v.A ?? '—'}%–${v.B ?? '—'}%`).join(' · ')}</div>
            )}
            {Object.keys(report.byKind || {}).length > 0 && (
              <div className="text-xs">{isHe ? 'הצעות המערכת לפי סוג: ' : ''}{Object.entries(report.byKind).map(([k, v]) => `${(OFFENCES[k]?.he) || { goal: 'גול', kick_in: 'חוץ', corner: 'קרן', goal_kick: 'בעיטת שער' }[k] || k} ${v.confirmed}✓/${v.rejected}✕`).join(' · ')}</div>
            )}
            <div className="text-xs text-gray-500">{isHe ? `אמינות הניתוח: הכדור זוהה ב-${report.analytics.coverage.ball ?? 0}% מזמן המשחק, שחקנים ב-${report.analytics.coverage.players ?? 0}%. החזקה = הזמן מאז הנגיעה האחרונה של כל קבוצה.` : ''}</div>
          </div>
        )}
        <div className="bg-white rounded-xl shadow p-4 space-y-2">
          <div className="font-bold">{'🔎'} {isHe ? 'ניתוח עמוק — כל אירוע שסומן, עם בדיקת VAR' : 'Deep analysis — every flagged incident, with the VAR'}</div>
          <div className="text-xs text-gray-500">{isHe ? `הצעות המערכת: ${report.suggestions.confirmed} אושרו · ${report.suggestions.rejected} נדחו` : ''}</div>
          {report.deep.map((d, i) => (
            <div key={i} className="text-sm border-t pt-2">
              <span className="tabular-nums text-gray-500">{d.clock != null ? fmtClock(d.clock) : ''}</span> · {d.kind === 'goal' ? '⚽ גול' : OFFENCES[d.offence]?.he} · {teams[d.team]} · {d.verdict === 'confirmed' ? '✓ אושר' : '✕ נדחה'}
              {d.var && <div className="text-xs text-gray-700">VAR: {d.var.isFoul === true ? 'עבירה' : d.var.isFoul === false ? 'לא עבירה' : ''} — {d.var.reason}</div>}
            </div>
          ))}
          {!report.deep.length && <div className="text-sm text-gray-500">{isHe ? 'לא היו אירועים שסומנו.' : 'No flagged incidents.'}</div>}
        </div>
        <button onClick={onExit} className="w-full py-3 rounded-xl bg-gray-900 text-white font-bold">{isHe ? 'סיום' : 'Done'}</button>
      </div>
    );
  }

  return (
    <div dir={isHe ? 'rtl' : 'ltr'} className="space-y-3">
      {step === 'setup' && (
        <div className="bg-white rounded-xl shadow p-4 space-y-3">
          <h2 className="text-lg font-bold">{'🧑‍⚖️'} {isHe ? 'שופט עזר חכם — כדורגל קטועים' : 'Assistant referee — amputee football'}</h2>
          <p className="text-sm text-gray-600">{isHe ? 'הטלפון על חצובה בצד המגרש. המערכת מציעה החלטות לפי חוקי WAFF, ואתה מאשר. התוצאה משתנה רק באישור שלך.' : 'The phone on a tripod by the pitch. The system suggests decisions by the WAFF laws; you confirm.'}</p>
          <div className="grid grid-cols-2 gap-2">
            {['A', 'B'].map(t => (
              <div key={t}>
                <label htmlFor={`team-${t}`} className="block text-xs text-gray-500">{isHe ? `שם ${t === 'A' ? 'קבוצה א׳' : 'קבוצה ב׳'}` : `Team ${t}`}</label>
                <input id={`team-${t}`} value={teams[t]} maxLength={20} onChange={e => setTeams({ ...teams, [t]: e.target.value })} className="w-full border rounded-lg px-2 py-1.5" />
              </div>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <label htmlFor="ref-preset">{isHe ? 'מה המצלמה רואה' : 'The camera sees'}
              <select id="ref-preset" value={preset} onChange={e => setPreset(e.target.value)} className="w-full border rounded-lg px-2 py-1.5">
                <option value="full">{isHe ? 'את כל המגרש' : 'The whole pitch'}</option>
                <option value="leftHalf">{isHe ? 'את החצי השמאלי' : 'The left half'}</option>
                <option value="rightHalf">{isHe ? 'את החצי הימני' : 'The right half'}</option>
              </select>
            </label>
            <label htmlFor="ref-side">{isHe ? `${teams.A} מגנה על השער` : `${teams.A} defends`}
              <select id="ref-side" value={aSide} onChange={e => setASide(e.target.value)} className="w-full border rounded-lg px-2 py-1.5">
                <option value="left">{isHe ? 'השמאלי (במסך)' : 'Left (on screen)'}</option>
                <option value="right">{isHe ? 'הימני (במסך)' : 'Right (on screen)'}</option>
              </select>
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <label htmlFor="ref-len">{isHe ? 'אורך המגרש (מ׳, 55–65)' : 'Pitch length (m, 55–65)'}
              <input id="ref-len" type="number" min={WAFF.pitchRange.length[0]} max={WAFF.pitchRange.length[1]} value={dims.length} onChange={e => setDims({ ...dims, length: Math.min(WAFF.pitchRange.length[1], Math.max(WAFF.pitchRange.length[0], Number(e.target.value) || 60)) })} className="w-full border rounded-lg px-2 py-1.5" />
            </label>
            <label htmlFor="ref-wid">{isHe ? 'רוחב המגרש (מ׳, 35–45)' : 'Pitch width (m, 35–45)'}
              <input id="ref-wid" type="number" min={WAFF.pitchRange.width[0]} max={WAFF.pitchRange.width[1]} value={dims.width} onChange={e => setDims({ ...dims, width: Math.min(WAFF.pitchRange.width[1], Math.max(WAFF.pitchRange.width[0], Number(e.target.value) || 40)) })} className="w-full border rounded-lg px-2 py-1.5" />
            </label>
          </div>
          <div className="text-xs text-gray-500">{isHe ? `חוקים: ${WAFF.players} מול ${WAFF.players} · 2×${WAFF.halfMin} דק׳ · אין נבדל · חוץ בבעיטה · קב = יד · אסור תיקול גלישה · השוער לא יוצא מהרחבה (10×8 מ׳) · פסק זמן אחד לקבוצה במחצית (דקה) · עד 2 חילופים בבת אחת, רק בעצירה · בעיטה חופשית: 6 מ׳ · הארכה 2×10 · שוער שהורחק — יוצא גם שחקן שדה (חוק 10)` : ''}</div>
          <div className="rounded-lg bg-gray-50 p-2 text-sm space-y-1">
            <div className="font-semibold">{isHe ? 'מקור הווידאו' : 'The video source'}</div>
            <div className="text-xs text-gray-600">{fileUrl ? (isHe ? '🎞️ סרטון משחק נבחר — ינותח בדיוק כמו משחק חי, והדוח ייווצר בסוף הסרטון' : 'A game video') : (isHe ? '📷 המצלמה (משחק חי) — או בחר סרטון משחק מהמכשיר:' : 'The camera — or choose a game video:')}</div>
            <input id="ref-file" type="file" accept="video/*" onChange={e => { const f = e.target.files?.[0]; if (f) { stopCam(); setFileOn(false); setFileUrl(URL.createObjectURL(f)); } }} className="text-xs" />
          </div>
          <div className="flex gap-2">
            <button onClick={() => { setTaps([]); setMarkers([]); setStep('calibrate'); }} className="flex-1 py-2.5 rounded-xl bg-emerald-700 text-white font-bold">{isHe ? 'המשך — כיול המגרש' : 'Next — calibrate'}</button>
            <button onClick={onExit} className="px-4 py-2.5 rounded-xl border">{isHe ? 'חזרה' : 'Back'}</button>
          </div>
        </div>
      )}

      {step !== 'setup' && (
        <>
          {step === 'live' && (
            <div className="bg-gray-900 text-white rounded-xl px-4 py-2 flex items-center justify-between gap-2">
              <span className="font-bold">{teams.A}</span>
              <span className="text-2xl font-extrabold tabular-nums">{match.score.A} – {match.score.B}</span>
              <span className="font-bold">{teams.B}</span>
              <span className="tabular-nums text-sm bg-white/10 rounded px-2">{isHe ? (match.period > 2 ? `הארכה ${match.period - 2}` : `מחצית ${match.period}`) : `H${match.period}`} · {fmtClock(clock)}</span>
              {match.onField && (match.onField.A < WAFF.players || match.onField.B < WAFF.players) && <span className="tabular-nums text-xs bg-red-700 rounded px-2">{isHe ? `על המגרש ${match.onField.A}–${match.onField.B}` : `${match.onField.A}–${match.onField.B} on`}</span>}
              <button onClick={() => { if (fileUrl) playVideo(!running); else setRunning(r => !r); }} className={`text-sm font-bold rounded px-3 py-1 ${running ? 'bg-amber-500' : 'bg-emerald-600'}`}>{running ? (isHe ? '⏸ עצירה' : '⏸') : (isHe ? '▶ משחק' : '▶')}</button>
            </div>
          )}
          <div className="relative bg-black rounded-xl overflow-hidden" style={{ aspectRatio: '16/9' }} onPointerDown={onTap}>
            <video ref={videoRef} className="w-full h-full object-contain" playsInline muted />
            <canvas ref={overlayRef} className="absolute inset-0 w-full h-full pointer-events-none" />
            {tapHint && <div className="absolute top-2 inset-x-2 text-center"><span className="bg-black/75 text-white text-sm font-semibold rounded-lg px-3 py-1.5 inline-block">{tapHint}</span></div>}
            {step === 'calibrate' && markers.map((m, i) => (
              <span key={i} className="absolute w-4 h-4 -ml-2 -mt-2 rounded-full bg-yellow-400 border-2 border-black pointer-events-none" style={{ left: m.left, top: m.top }} />
            ))}
          </div>
          {fileUrl && step !== 'setup' && (
            <div className="flex items-center gap-2 text-sm bg-white rounded-xl shadow px-3 py-2">
              <button onClick={() => playVideo(vid.paused)} className="px-3 py-1 rounded-lg bg-gray-900 text-white font-bold">{vid.paused ? '▶' : '⏸'}</button>
              <button onClick={() => skip(-10)} className="px-2 py-1 rounded border">{'−10'}</button>
              <button onClick={() => skip(10)} className="px-2 py-1 rounded border">{'+10'}</button>
              <input id="ref-seek" type="range" min={0} max={Math.max(1, Math.floor(vid.dur))} value={Math.floor(vid.t)} onChange={e => { const v = videoRef.current; if (v) v.currentTime = Number(e.target.value); }} className="flex-1" />
              <span className="tabular-nums text-xs text-gray-600">{fmtClock(vid.t)} / {fmtClock(vid.dur)}</span>
              <select id="ref-rate" value={vid.rate} onChange={e => { const v = videoRef.current; if (v) v.playbackRate = Number(e.target.value); }} className="text-xs border rounded px-1 py-0.5">
                <option value={0.1}>0.1×</option><option value={0.25}>0.25×</option><option value={0.5}>0.5×</option><option value={1}>1×</option>
              </select>
            </div>
          )}
          {msg && <div className="text-sm bg-amber-50 text-amber-900 rounded-lg px-3 py-2">{msg}</div>}
          {dl && dl.done < dl.total && (
            <div className="text-xs bg-sky-50 text-sky-900 rounded-lg px-3 py-1.5">{isHe ? `📥 טוען את מודלי הזיהוי: ${Math.round(dl.frac * 100)}% (${dl.done}/${dl.total}) — בפעם הראשונה בלבד, אחר כך הם שמורים במכשיר` : `📥 Loading the models: ${Math.round(dl.frac * 100)}%`}</div>
          )}
          {step === 'colors' && colors.B && (
            <button onClick={goReady} className="w-full py-2 rounded-xl border-2 border-gray-400 font-bold">{isHe ? 'אין שופט בתמונה — המשך' : 'No referee in view — continue'}</button>
          )}
          {H && step !== 'setup' && step !== 'calibrate' && anchor && (
            <div className={`text-xs rounded-lg px-3 py-1.5 ${anchor.state === 'lost' ? 'bg-red-50 text-red-800' : 'text-gray-500'}`}>
              {anchor.state === 'lost'
                ? (isHe ? '🧭 המגרש אבד — המצלמה זזה מדי או לא רואה את הקווים. כייל שוב (4 נגיעות).' : '🧭 The pitch is lost — calibrate again.')
                : (isHe ? `🧭 עיגון המגרש: ${anchor.state === 'locked' ? 'נעול על הקווים' : 'עוקב אחרי תנועת המצלמה'} (סטייה ${anchor.score.toFixed(1)} פיקס׳)` : `🧭 Pitch anchor: ${anchor.state} (${anchor.score.toFixed(1)} px)`)}
              {anchor.state === 'lost' && <button onClick={() => { resumeStepRef.current = step; setTaps([]); setMarkers([]); setAnchor(null); setStep('calibrate'); }} className="mr-2 underline font-bold">{isHe ? 'כייל שוב' : 'Recalibrate'}</button>}
            </div>
          )}
          {step !== 'setup' && (
            <div className="text-xs text-gray-500">
              {ballInfo
                ? (isHe
                  ? `⚽ כדור: ${ballInfo.mode === 'track' ? 'עוקב (חלון סביב הכדור)' : 'מחפש בכל התמונה'} · ${ballInfo.ms ? Math.round(ballInfo.ms) : '…'} מ״ש לזיהוי · ${ballInfo.fps.toFixed(1)} זיהויים בשנייה · ${ballInfo.backend === 'webgpu' ? 'WebGPU' : 'מעבד (איטי)'}`
                  : `⚽ Ball: ${ballInfo.mode} · ${ballInfo.ms ? Math.round(ballInfo.ms) : '…'} ms · ${ballInfo.fps.toFixed(1)} / s · ${ballInfo.backend}`)
                : ballTracker.unsupported
                  ? (isHe ? '⚽ זיהוי הכדור כבוי — המודל לא נטען במכשיר הזה' : '⚽ Ball detection off — the model did not load')
                  : (isHe ? '⚽ מודל הכדור נטען…' : '⚽ Ball model loading…')}
            </div>
          )}
          {step !== 'setup' && cpuMode && (
            <div className="text-xs bg-amber-50 text-amber-900 rounded-lg px-3 py-2 space-y-1">
              <div className="font-bold">{isHe ? '🐢 אין WebGPU — הזיהוי רץ על המעבד (איטי יותר)' : '🐢 No WebGPU — the detectors run on the CPU (slower)'}</div>
              <div>{isHe ? `הסיבה: ${GPU_REASON[gpu.reason]?.he || gpu.reason}${gpu.detail ? ` (${gpu.detail})` : ''} · WebGL: ${gpu.webgl ? 'זמין' : 'לא זמין'}` : `Reason: ${gpu.reason} (${gpu.detail}) · WebGL: ${gpu.webgl || 'none'}`}</div>
              <div>{isHe ? (fileUrl ? 'בסרטון: הניתוח עוקב אחרי זמן הסרטון, והסרטון מתנגן בהילוך איטי (0.1×) כדי שכל שנייה במשחק תקבל מספיק זיהויים — ההחלטות נשארות נכונות. אפשר לשנות מהירות בסרגל.' : 'במצלמה חיה: כזיהוי אחד ב-3–4 שניות — מספיק לבדוק שהזיהוי עובד, לא לשיפוט מהיר. לשיפוט מלא — סרטון (בהילוך איטי) או מכשיר עם WebGPU.') : ''}</div>
              <div className="text-amber-800">{isHe ? `איך להפעיל WebGPU: ${GPU_REASON[gpu.reason]?.fix || ''}` : ''}</div>
            </div>
          )}
          {step !== 'setup' && (ballTracker.unsupported || crutch.unsupported) && (
            <div className="text-xs bg-red-50 text-red-900 rounded-lg px-3 py-2">
              {isHe ? '⚠️ מודלי הזיהוי לא נטענו גם במסלול המעבד (ייתכן שאין מספיק זיכרון במכשיר). השיפוט ממשיך לפי הכפתורים שלך.' : '⚠️ The detectors could not load even on the CPU (memory?). The referee works on your buttons.'}
            </div>
          )}
          {step === 'live' && (
            <div className="text-xs text-gray-500">
              {crutchInfo
                ? (isHe ? `🦯 זיהוי קביים פעיל (${crutchInfo.ms ? Math.round(crutchInfo.ms) : '…'} מ״ש לפריים)` : `🦯 Crutch detector on (${crutchInfo.ms ? Math.round(crutchInfo.ms) : '…'} ms / frame)`)
                : (isHe ? '🦯 זיהוי קביים נטען… (בינתיים הערכה לפי תנוחת הגוף)' : '🦯 Crutch detector loading… (the pose estimate meanwhile)')}
            </div>
          )}
          {step === 'ready' && (
            <div className="bg-white rounded-xl shadow p-3 space-y-2">
              <div className="font-bold">{isHe ? '🔒 כיול לפני השריקה — מחכה שהמערכת תראה את המשחק' : '🔒 Pre-game lock — waiting to see the game'}</div>
              <div className="text-xs text-gray-500">{isHe ? 'כל פריט צריך להיראות ברצף יציב (לא פריים בודד). כשהכול ירוק — השיפוט מתחיל לבד.' : 'Each item must be seen in a stable run. All green → the refereeing starts by itself.'}</div>
              {[
                ['models', isHe ? 'המודלים נטענו ורצים (שחקנים, קביים, כדור)' : 'Models loaded and running'],
                ['players', isHe ? 'שחקנים (לפחות 2 בתמונה)' : 'Players (at least 2)'],
                ['crutches', isHe ? 'קביים' : 'Crutches'],
                ['ball', isHe ? 'כדור (בתוך המגרש)' : 'Ball (on the pitch)'],
              ].map(([k, label]) => {
                const it = readiness?.items?.[k];
                return (
                  <div key={k} className="flex items-center gap-2 text-sm">
                    <span className={`w-3 h-3 rounded-full ${it?.ok ? 'bg-emerald-500' : it?.seen ? 'bg-amber-400' : 'bg-gray-300'}`} />
                    <span className="flex-1">{label}</span>
                    <span className="tabular-nums text-xs text-gray-500">{it ? `${it.seen}/${it.of}` : '…'}</span>
                  </div>
                );
              })}
              {modelsHint(readiness, crutch.ready, ballTracker.ready, isHe, ballTracker.unsupported || crutch.unsupported)}
              <button onClick={startLive} className="w-full py-2 rounded-xl border-2 border-emerald-700 text-emerald-800 font-bold">{isHe ? '▶ התחל בכל זאת' : '▶ Start anyway'}</button>
            </div>
          )}
          {breakTimer && (
            <div className="text-sm bg-sky-50 text-sky-900 rounded-lg px-3 py-2 tabular-nums">{breakTimer.kind === 'timeout'
              ? (isHe ? `⏸ פסק זמן ${teams[breakTimer.team]}: ${fmtClock(Math.max(0, (breakTimer.until - now) / 1000))} (עד דקה)` : `Time-out ${fmtClock(Math.max(0, (breakTimer.until - now) / 1000))}`)
              : (isHe ? `☕ הפסקת מחצית: ${fmtClock(Math.max(0, (breakTimer.until - now) / 1000))} (עד 10 דק׳) — הקבוצות מחליפות צד` : `Half-time ${fmtClock(Math.max(0, (breakTimer.until - now) / 1000))}`)}
              <button onClick={() => setBreakTimer(null)} className="mr-2 underline text-xs">{isHe ? 'סיום' : 'End'}</button>
            </div>
          )}
          {step === 'live' && halfOver && <div className="text-sm bg-amber-50 text-amber-900 rounded-lg px-3 py-2">{'⏱️'} {isHe ? `${match.periodMin} דקות — סוף המחצית? (לחץ "סיום מחצית" כשתחליט)` : 'Time — end of the half?'}</div>}
        </>
      )}

      {step === 'live' && (
        <>
          {/* the system's suggestions — the referee decides */}
          {suggestions.length > 0 && (
            <div className="space-y-2">
              {suggestions.map(s => (
                <div key={s.id} className={`rounded-xl border-2 p-3 bg-white ${s.kind === 'penalty' ? 'border-red-600' : s.kind === 'goal' ? 'border-emerald-600' : 'border-amber-400'}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-gray-900">{KIND_TEXT[s.kind]?.(s, teams)}</div>
                      <div className="text-xs text-gray-600">
                        {s.restart && RESTARTS[s.restart] ? `${RESTARTS[s.restart].he}${s.card ? ` · ${s.card === 'red' ? '🟥 אדום' : '🟨 צהוב'}` : ''} · ` : ''}
                        {isHe ? `ביטחון ${Math.round((s.confidence || 0) * 100)}%` : `${Math.round((s.confidence || 0) * 100)}%`} · {fmtClock(s.clock || 0)}
                      </div>
                      {s.onAreaLine && <div className="text-xs text-gray-700">{isHe ? '📍 הבעיטה מקו הרחבה, מול מקום העבירה (7.5)' : 'From the goal-area line (7.5)'}</div>}
                      {s.spot === 'halfway' && <div className="text-xs text-gray-700">{isHe ? '📍 מקו האמצע (7.3 — החוק לא קובע חידוש; נהוג: עקיפה ליריבה)' : 'From the halfway line'}</div>}
                      {s.fromGoalArea && <div className="text-xs text-gray-700">{isHe ? '📍 בעיטה ישירה מכל מקום ברחבה (9.1.3)' : 'DFK from anywhere in the goal area'}</div>}
                      {s.note && <div className="text-xs text-gray-700">{s.note}</div>}
                      {s.var && <div className="text-xs text-indigo-800">VAR{s.var.frames > 1 ? ` (${s.var.frames} פריימים${s.var.secs ? `, ${s.var.secs} ש׳` : ''})` : ''}: {s.var.isFoul === true ? 'עבירה' : s.var.isFoul === false ? 'לא עבירה' : ''} — {s.var.reason}</div>}
                    </div>
                    {s.frame && !s.replay && <img src={`data:image/jpeg;base64,${s.frame}`} alt="" className="w-20 rounded" />}
                  </div>
                  {s.replay && s.frames?.length > 0 && <div className="mt-2"><ReplayStrip frames={s.frames} isHe={isHe} /></div>}
                  <div className="flex gap-2 mt-2">
                    {s.kind === 'manual'
                      ? <button onClick={() => dismiss(s)} className="flex-1 py-2 rounded-lg border font-bold text-sm">{isHe ? 'סגור' : 'Close'}</button>
                      : <>
                        <button onClick={() => confirm(s)} className="flex-1 py-2 rounded-lg bg-emerald-700 text-white font-bold text-sm">{'✓'} {isHe ? 'אשר' : 'Confirm'}</button>
                        <button onClick={() => reject(s)} className="flex-1 py-2 rounded-lg border font-bold text-sm">{'✕'} {isHe ? 'דחה' : 'Reject'}</button>
                      </>}
                    {s.frames?.length > 1 && !s.replay && <button onClick={() => setSuggestions(prev => prev.map(x => (x.id === s.id ? { ...x, replay: true } : x)))} className="px-3 py-2 rounded-lg border font-bold text-sm">{'⏪'}</button>}
                    <button disabled={s.varPending} onClick={() => askVar(s)} className="px-3 py-2 rounded-lg bg-indigo-700 text-white font-bold text-sm disabled:opacity-50">{s.varPending ? '…' : '🎥 VAR'}</button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* the referee's own decisions */}
          <div className="bg-white rounded-xl shadow p-3 space-y-2">
            <button onClick={manualVar} className="w-full py-2.5 rounded-lg bg-indigo-700 text-white font-bold">{'🎥'} {isHe ? 'VAR — הילוך חוזר + בדיקה של 4 השניות האחרונות' : 'VAR — replay + review the last 4 s'}</button>
            <div className="grid grid-cols-2 gap-2">
              {['A', 'B'].map(t => (
                <button key={t} onClick={() => { manual({ type: 'goal', team: t }); refRef.current?.restart(); goalHorn?.(); }} className={`py-2.5 rounded-lg font-bold text-white ${t === 'A' ? 'bg-blue-600' : 'bg-red-600'}`}>{'⚽'} {isHe ? `גול ל${teams[t]}` : `Goal ${teams[t]}`}</button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5 text-sm">
              <button onClick={() => setPicker({ team: 'A' })} className="px-3 py-1.5 rounded-lg border">{'🟨'} {isHe ? `עבירה של ${teams.A}` : `Foul ${teams.A}`}</button>
              <button onClick={() => setPicker({ team: 'B' })} className="px-3 py-1.5 rounded-lg border">{'🟨'} {isHe ? `עבירה של ${teams.B}` : `Foul ${teams.B}`}</button>
              {['A', 'B'].map(t => <button key={`ki${t}`} onClick={() => { manual({ type: 'kick_in', team: t }); refRef.current?.restart(); }} className="px-3 py-1.5 rounded-lg border">{'↔️'} {isHe ? `חוץ ל${teams[t]}` : `Kick-in ${teams[t]}`}</button>)}
              {['A', 'B'].map(t => <button key={`c${t}`} onClick={() => { manual({ type: 'corner', team: t }); refRef.current?.restart(); }} className="px-3 py-1.5 rounded-lg border">{'🚩'} {isHe ? `קרן ל${teams[t]}` : `Corner ${teams[t]}`}</button>)}
              {['A', 'B'].map(t => <button key={`gk${t}`} onClick={() => { manual({ type: 'goal_kick', team: t }); refRef.current?.restart(); refRef.current?.goalKick(t); }} className="px-3 py-1.5 rounded-lg border">{'🥅'} {isHe ? `בעיטת שער ל${teams[t]}` : `Goal kick ${teams[t]}`}</button>)}
              {['A', 'B'].map(t => <button key={`to${t}`} onClick={() => timeOut(t)} className="px-3 py-1.5 rounded-lg border">{'⏸'} {isHe ? `פסק זמן ${teams[t]}` : `Time-out ${teams[t]}`}</button>)}
              {['A', 'B'].map(t => <button key={`s${t}`} onClick={() => substitution(t)} className="px-3 py-1.5 rounded-lg border">{'🔁'} {isHe ? `חילוף ${teams[t]}` : `Sub ${teams[t]}`}</button>)}
              <button onClick={() => setMatch(m => undoLast(m))} className="px-3 py-1.5 rounded-lg border text-rose-700">{'↶'} {isHe ? 'בטל אחרון' : 'Undo'}</button>
            </div>
            {picker && (
              <div className="rounded-lg bg-amber-50 p-2 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-semibold">{isHe ? `עבירה של ${teams[picker.team]}:` : `Offence by ${teams[picker.team]}:`}</div>
                  <label className="text-xs flex items-center gap-1">
                    <input type="checkbox" checked={!!picker.inArea} onChange={e => setPicker({ ...picker, inArea: e.target.checked })} />
                    {isHe ? 'בתוך הרחבה שלהם (→ פנדל)' : 'Inside their own area (→ penalty)'}
                  </label>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(OFFENCES).map(([id, o]) => (
                    <button key={id} onClick={() => {
                      const pk = !!picker.inArea && o.penaltyInOwnArea && o.restart === 'DFK';
                      manual({ type: 'foul', team: picker.team, offence: id, restart: pk ? 'PK' : o.restart });
                      if (o.card) manual({ type: 'card', team: picker.team, color: o.card });
                      if (pk) manual({ type: 'penalty', team: picker.team === 'A' ? 'B' : 'A' });
                      setPicker(null);
                    }} className="text-xs rounded-full px-2.5 py-1 border bg-white">{o.he}</button>
                  ))}
                  <button onClick={() => { manual({ type: 'penalty', team: picker.team === 'A' ? 'B' : 'A' }); setPicker(null); }} className="text-xs rounded-full px-2.5 py-1 bg-red-600 text-white">{isHe ? 'פנדל נגדם' : 'Penalty against'}</button>
                  <button onClick={() => setPicker(null)} className="text-xs underline">{isHe ? 'ביטול' : 'Cancel'}</button>
                </div>
              </div>
            )}
            <div className="flex gap-2">
              {match.finished && match.period >= 2 && match.periods === 2
                ? <button onClick={startExtraTime} className="flex-1 py-2 rounded-lg bg-amber-600 text-white font-bold text-sm">{isHe ? 'הארכה 2×10 (חוק 6)' : 'Extra time 2×10'}</button>
                : <button onClick={endPeriod} className="flex-1 py-2 rounded-lg bg-gray-800 text-white font-bold text-sm">{isHe ? (match.period >= match.periods ? 'סיום מחצית אחרונה' : 'סיום מחצית') : 'End of half'}</button>}
              <button onClick={finish} className="flex-1 py-2 rounded-lg bg-emerald-700 text-white font-bold text-sm">{isHe ? 'סיום המשחק ודוח' : 'End + report'}</button>
            </div>
          </div>

          {/* the event log */}
          <div className="bg-white rounded-xl shadow p-3 text-sm max-h-48 overflow-y-auto">
            {[...match.log].reverse().map((e, i) => (
              <div key={i} className="flex gap-2 border-b last:border-0 py-1">
                <span className="tabular-nums text-gray-500 w-12">{e.clock != null ? fmtClock(e.clock) : ''}</span>
                <span className="flex-1">{e.type === 'foul' ? `${OFFENCES[e.offence]?.he || 'עבירה'} (${e.restart === 'PK' ? 'פנדל' : RESTARTS[e.restart]?.he || ''})` : e.type === 'card' ? (e.color === 'red' ? '🟥' : '🟨') : { goal: '⚽ גול', kick_in: '↔️ חוץ', corner: '🚩 קרן', goal_kick: '🥅 בעיטת שער', penalty: '🔴 פנדל', timeout: '⏸ פסק זמן', substitution: '🔁 חילוף', period_end: '🔔 סוף מחצית', extra_time: '⏱️ הארכה' }[e.type] || e.type} · {teams[e.team]}{e.source === 'suggested' ? ' · 🤖' : ''}{e.rejected ? ` · ⛔ ${{ timeout_used: 'כבר נוצל פסק זמן במחצית', max_two_at_once: 'עד 2 חילופים בבת אחת', only_at_stoppage: 'חילוף רק בעצירה' }[e.rejected] || e.rejected}` : ''}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
