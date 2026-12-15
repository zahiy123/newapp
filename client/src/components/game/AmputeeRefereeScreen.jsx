// THE AMPUTEE-FOOTBALL ASSISTANT REFEREE (Stage 5, owner 2026-11-04) — a phone on a tripod films the game:
//   setup (teams, the half length, the ends) → calibration (4 taps on the pitch) → the teams' shirt colours (a tap on
//   a player of each team) → LIVE: the scoreboard + the clock, the system's SUGGESTIONS (the referee confirms /
//   rejects / asks the VAR), the referee's own buttons, the event log → the full match report (+ the AI's VAR on
//   every flagged incident, the "deep analysis" right after the game — no cloud GPU).
// The camera / pose / ball models only feed engine/game/amputeeReferee.js (pitch metres); the score changes ONLY
// when the referee confirms.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCamera } from '../../hooks/useCamera';
import { useBallTracker } from '../../hooks/useBallTracker';
import { loadProgress, nowMs, setMediaClock, gpuDiagnosis } from '../../hooks/detectorSession';
import { useCrutchDetection } from '../../hooks/useCrutchDetection';
import { usePlayerDetection } from '../../hooks/usePlayerDetection';
import { usePitchLandmarks } from '../../hooks/usePitchLandmarks';
import { poseFromLandmarks } from '../../engine/game/landmarkPose';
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
import { homography, toPitch, calibrationTargets, AMPUTEE_PITCH, inGoalArea, pitchLandmarks, landmarkTargets, calibrationUsable } from '../../engine/game/pitch';
import { MARK_TYPES, compareMarks, suggestionFamily } from '../../engine/game/markCompare';
import { createPlayerTracker, colourDist } from '../../engine/game/playerTracker';
import { lineMask, clearBoxes, distanceTransform, modelPoints, refineCorners, toGray, globalShift, pitchTop, lineRidges, maskToPitch, fitScore } from '../../engine/game/pitchLines';
import { createGroundScale } from '../../engine/game/groundScale';
import { splitTeams, medianColour } from '../../engine/game/teamColors';
import { OFFENCES, RESTARTS, WAFF, touchLineDecision } from '../../engine/game/amputeeRules';
import { createFarKickIn } from '../../engine/game/farKickIn';
import { createFollowCam } from '../../engine/game/followCam';
import { createSceneFilter } from '../../engine/game/sceneFilter';
import { useRoleNet } from '../../hooks/useRoleNet';
import { createTrackRecorder, CAMERA_MODES, LOCK } from '../../engine/game/cameraTrack';
import { PLACEMENTS } from '../../engine/game/cameraFusion';
import { usePhoneLink, newLinkCode } from '../../hooks/usePhoneLink';
import { encodeFrame, decodeFrame, createClockSync, createLiveFusion } from '../../engine/game/liveLink';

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
// the SHIRT: a tight 3 × 3 grid at the middle of the torso (owner 2026-12-06 — a wide grid on a small, far player
// caught the grass / the boards); a sample of the GRASS's own colour is dropped (it is not the shirt)
let grassColour = null;
function shirtSamples(img, W, H, b, kits = null) {
  const out = [];
  const top = b.y - b.h / 2;
  const px = (fx, fy) => { const x = Math.min(W - 1, Math.max(0, Math.round(fx * W))); const y = Math.min(H - 1, Math.max(0, Math.round(fy * H))); const i = (y * W + x) * 4; return { r: img[i], g: img[i + 1], b: img[i + 2] }; };
  // the BACKGROUND beside the player at the torso's height (12-08 audit: a small far player's torso grid caught the white
  // boards / the building behind him — a third, pale "colour" that pulled the learned kit grey and sent the green players
  // to the wrong team); a torso sample of the background's own colour is not the shirt
  const bg = [];
  for (const fy of [0.26, 0.36]) for (const side of [-1, 1]) bg.push(px(b.x + side * (0.5 * b.w + Math.max(0.006, 0.25 * b.w)), top + fy * b.h));
  const isKit = (c) => kits?.A && kits?.B && Math.min(colourDist(c, kits.A), colourDist(c, kits.B)) < 0.06;
  // (12-10 benchmark: from the FULL frame, a denser 4 × 3 grid — on the 320 × 180 copy a far player's torso was a few pixels
  // and one look's colour was right only 71 % of the time in game 3)
  for (const fy of [0.22, 0.28, 0.34, 0.40]) for (const fx of [-0.14, 0, 0.14]) {
    const x = Math.min(W - 1, Math.max(0, Math.round((b.x + fx * b.w) * W))); const y = Math.min(H - 1, Math.max(0, Math.round((top + fy * b.h) * H)));
    const i = (y * W + x) * 4; const c = { r: img[i], g: img[i + 1], b: img[i + 2] };
    // a grass-coloured sample is dropped — unless it is a team's own kit (12-08 audit: a GREEN kit near the grass's colour
    // lost its shirt pixels, only the dark ones were left, and the green players voted for the dark team)
    if (grassColour && colourDist(c, grassColour) < 0.035 && !isKit(c)) continue;
    if (bg.some(q => colourDist(c, q) < 0.03) && !isKit(c)) continue;
    out.push(c);
  }
  return out;
}
/** The grass's colour: the median of the pitch area's pixels (a sparse sample below the pitch's top). */
function measureGrass(img, W, H, top) {
  const rs = []; const gs = []; const bs = [];
  for (let x = 4; x < W; x += 8) for (let y = Math.max(top?.[x] ?? H * 0.5, 0) + 4; y < H; y += 6) {
    const i = (y * W + x) * 4; rs.push(img[i]); gs.push(img[i + 1]); bs.push(img[i + 2]);
  }
  if (rs.length < 20) return null;
  const med = (a) => a.sort((p, q) => p - q)[a.length >> 1];
  return { r: med(rs), g: med(gs), b: med(bs) };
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

// the local-metres mode: an OPEN pitch far around the origin (no exits, no goal areas — they need the lines)
// THE EXPERIMENTAL AUTOMATIC LINE RULES — OFF (owner 2026-12-08, the joint check on game 1's first half: 0 of 28
// line events found, every automatic line call false — the far-side kick-in 0 right / 2 false, the automatic pitch lock
// → "the keeper outside his area" 2 false). Off: the far-side kick-in, the landmark model + the automatic lock (and so
// every rule that needs the pitch's lines), the AUTOMATIC VAR (the referee's own VAR button stays). The line decisions
// are the referee's buttons; a manual lines calibration (advanced) still turns the line rules on for a fixed camera.
const LAG_FIX = false;                // the boxes / the ball moved by the camera's measured motion since detection (12-13)
const AUTO_LINE_RULES = false;
// THE AUTOMATIC PITCH LOCK ON A TRIPOD (owner 2026-12-15: "full automatic detection, no manual 4-point calibration"):
// back ON for a STILL phone (one phone on a tripod / two phones) — the 12-08 failures were on a panning, zooming broadcast;
// a still camera keeps its lock. Off for the 'broadcast' filming mode (= exactly as before). Under an automatic lock the
// keeper-outside-his-area call stays off (keeperArea — the 2 false calls of 12-08); the far-side kick-in and the
// automatic VAR stay off.
const TRIPOD_AUTO_LOCK = true;
const AUTO_VAR = false;
// STEP 3 (owner 2026-12-08): the landmark model runs ONLY for its GOALS (found in 32 / 32 frames of game 3) — the keeper
// is a player without crutches, in a third kit, by a goal it sees; no lock, no line rule comes from it
const USE_GOAL_MODEL = true;

const OPEN_OFFSET = 50000;
const OPEN_PITCH = { ...AMPUTEE_PITCH, length: 2 * OPEN_OFFSET, width: 2 * OPEN_OFFSET };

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
  const followRef = useRef(null);                        // the follow-cam's canvas
  const lastSeenRef = useRef([]);                        // the last tracked players (with their team)
  const lastSeenAtRef = useRef(-1e9);
  const [followOn, setFollowOn] = useState(true);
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
  const landmarksDet = usePitchLandmarks({ enabled: AUTO_LINE_RULES || USE_GOAL_MODEL });
  // the ball: the RF-DETR ball model (the owner's data) through the smart tracker + the pitch filter (below)
  const ballTracker = useBallTracker({ windowFrac: 0.3 });    // (12-13 ball benchmark: a 0.3 crop around the tracked ball → the fast 384 model, useBallTracker.js)
  // OFF (12-10, measured on game 1 10:00–15:00): in the browser the classifier was far less sure than offline (the real
  // keepers ~0.5–0.75, the yellow keeper often "referee") — as a new source of keepers it added none, as a veto it removed
  // the referee / the wall but also most real keepers (27 % → 9–13 % of the frames). Kept for a better-trained version.
  const USE_ROLE_NET = false;
  const roleNet = useRoleNet({ enabled: USE_ROLE_NET });
  const { getBallData, stopLoop: stopBall, setValidator: setBallValidator, setContextSource: setBallContext } = ballTracker;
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
  // a PARTIAL pitch is the normal case (owner 2026-12-06) — the default calibration = any 4 visible landmarks
  const [preset, setPreset] = useState('landmarks');
  const [lmIds, setLmIds] = useState([]);                  // the landmark of each calibration tap
  const [lmPick, setLmPick] = useState(null);              // the landmark the next tap will be
  const [marks, setMarks] = useState([]);                  // 🧪 the owner's test marks: { type, vt, clock }
  const allSugRef = useRef([]);                            // every suggestion the system made (for the comparison)
  const autoVarRef = useRef({ last: -1e9, n: 0 });
  const askVarRef = useRef(null);                          // (the engine tick calls the latest askVar)
  const [aSide, setASide] = useState('left');
  // THE FILMING MODE (owner 2026-12-15): one wide / high camera, or two phones at once (each video runs here once; its
  // CAMERA TRACK — the pitch frames in metres — is saved for the two-phone analysis)
  const [camMode, setCamMode] = useState('single');
  const tripod = camMode !== 'broadcast';
  // the automatic crutch / stump hand-pass + crutch-strike suggestions (off since 12-08: 15 false calls on game 1) —
  // a switch for the owner's own test on his footage
  const [autoLimb, setAutoLimb] = useState(true);
  const [phoneNo, setPhoneNo] = useState(1);
  const [placement, setPlacement] = useState('near_centre');
  // TWO PHONES LIVE (owner 2026-12-15): the PRIMARY merges the two sides + runs the referee; the SECONDARY sends its
  // pitch frames over a direct phone-to-phone channel (hooks/usePhoneLink.js, engine/game/liveLink.js)
  const live = camMode === 'dual_live';
  const [linkRole, setLinkRole] = useState('primary');
  const [linkCode] = useState(() => newLinkCode());
  const [joinCode, setJoinCode] = useState('');
  const [remotePlacement, setRemotePlacement] = useState('far_centre');
  const link = usePhoneLink({ enabled: live && step !== 'setup', role: linkRole, code: linkRole === 'primary' ? linkCode : joinCode, uid: user?.uid });
  const linkClockRef = useRef(null); if (!linkClockRef.current) linkClockRef.current = createClockSync();
  const liveRef = useRef(null);                            // the primary's live fusion
  const track2Ref = useRef(null);                          // the primary's recording of what the secondary sent
  const [linkInfo, setLinkInfo] = useState(null);          // the panel (refreshed every second)
  const liveCfgRef = useRef({});
  liveCfgRef.current = { live, linkRole, send: link.send, transport: link.transport };
  const sentRef = useRef(0);                                // the secondary's frames sent (the monitor)
  const trackRef = useRef(null);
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
  const targets = useMemo(() => (preset === 'landmarks' ? landmarkTargets(lmIds, pitch) : calibrationTargets(preset, pitch)), [preset, pitch, lmIds]);
  const landmarks = useMemo(() => pitchLandmarks(pitch), [pitch]);
  const Hinv = useMemo(() => (H ? invert3(H) : null), [H]);

  // the camera + the models
  useEffect(() => { if (!initialFile) startCam(); return () => { playersDet.stopLoop(); landmarksDet.stopLoop(); stopBall(); crutch.stopLoop(); stopCam(); }; }, []);   // eslint-disable-line react-hooks/exhaustive-deps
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
        // the video's REAL end = the end of the game. Found 2026-12-07 (game 1, the joint check): Chromium fired
        // 'ended' in the MIDDLE of the file (after 30 s – 17 min of play), which threw the referee into the report.
        // An 'ended' far from the duration → resume from the same point (logged), never a finished game.
        v.onended = () => {
          const early = Number.isFinite(v.duration) && v.currentTime < v.duration - 2;
          if (typeof window !== 'undefined') (window.__VIDEO_ENDED ||= []).push({ at: Math.round(v.currentTime * 10) / 10, duration: v.duration, early, error: v.error?.code ?? null });
          if (early) { const at = v.currentTime; v.currentTime = at + 0.05; v.play().catch(() => {}); return; }
          finishRef.current?.();
        };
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
  // THE PITCH AREA, automatically (owner 2026-12-06 — no taps): the grass up to the advertising boards, ~2× a second;
  // the ball / the players outside it (the stands, the trees, the sky) are dropped. + the local metres + the teams.
  const topRef = useRef(null);
  const groundRef = useRef(createGroundScale());
  const teamSamplesRef = useRef([]);
  const [autoTeams, setAutoTeams] = useState(null);           // { A, B, distinct, n } — the shirts of the crutch carriers
  const [groundOk, setGroundOk] = useState(false);
  const autoOnPitch = useCallback((x, y) => {
    const top = topRef.current; if (!top) return true;
    const col = top[Math.max(0, Math.min(top.length - 1, Math.round(x * (top.length - 1))))];
    return y * 180 >= col - 3;
  }, []);
  const [byTap, setByTap] = useState(false);              // the referee tapped the kits himself
  // the teams' kits: tapped by the referee, else the ones found automatically
  const kits = useMemo(() => (colors.A && colors.B ? colors : autoTeams?.distinct && !byTap ? { ...colors, A: autoTeams.A, B: autoTeams.B } : colors), [colors, autoTeams, byTap]);
  const onPitch = useMemo(() => {
    if (!H) return autoOnPitch;
    const M = 3;
    return (x, y) => {
      const q = toPitch(H, x, y);
      return !!q && q.x >= -M && q.x <= pitch.length + M && q.y >= -M && q.y <= pitch.width + M;
    };
  }, [H, pitch, autoOnPitch]);
  const onPitchRef = useRef(null);
  // THE CALIBRATION'S SELF-CHECK (owner 2026-12-06): the people the detector is sure of should stand ON the pitch —
  // when most of them fall "outside", the calibration does not fit the frame (a wrong point, a camera cut): the screen
  // says so, and the pitch filter steps aside meanwhile, so the ball / the players are never silently thrown away
  const modelPtsLock = useMemo(() => modelPoints(pitch), [pitch]);
  const farKickRef = useRef(createFarKickIn());              // the far-side kick-in from the grass edge (no lock)
  const [autoLock, setAutoLock] = useState(null);           // { at, error, n, end, how } — the last automatic lock
  const autoLockOn = !!autoLock;
  const [lockPct, setLockPct] = useState(0);                // the share of the recorded moments with a pitch lock
  const lastLookRef = useRef(0);                            // the landmark look last used
  const pendingRef = useRef(null);                          // { corners, lookT } — a pose waiting for a 2nd look
  const camAccRef = useRef({ x: 0, y: 0, cut: 0 });       // the camera's accumulated motion (frame fractions) + cuts
  // THE LAG FIX (owner 2026-12-13): the camera's accumulated motion over time (~4 measurements a second) → a detection made
  // at time t is moved by how much the PICTURE moved since t (measured, not guessed). A cut / an unknown motion between t
  // and now → no shift (nothing is known). The shirt colour is still read at the detection's own place in its own frame.
  const camHistRef = useRef([]);
  const camShiftSince = (t) => {
    const h = camHistRef.current; const cur = camAccRef.current;
    if (!h.length || t == null) return null;
    let a = null; let b = null;
    for (let i = h.length - 1; i >= 0; i--) { if (h[i].t <= t) { a = h[i]; b = h[i + 1] || null; break; } }
    if (!a) return null;
    if ((a.cut || 0) !== (cur.cut || 0)) return null;
    let x = a.x; let y = a.y;
    if (b && (b.cut || 0) === (a.cut || 0) && b.t > a.t) { const k = (t - a.t) / (b.t - a.t); x += k * (b.x - a.x); y += k * (b.y - a.y); }
    return { dx: cur.x - x, dy: cur.y - y };
  };
  const sceneFilterRef = useRef(createSceneFilter());     // flags / bystanders out of the players (step 2)
  const autoLockRef = useRef(null);
  useEffect(() => { autoLockRef.current = autoLock; }, [autoLock]);
  const [calibBad, setCalibBad] = useState(false);
  const fitEmaRef = useRef(1);
  useEffect(() => { fitEmaRef.current = 1; }, [H == null]);                                         // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!H || !onPitch || !['colors', 'ready', 'live'].includes(step)) return undefined;
    const id = setInterval(() => {
      const now = nowMs();
      const sure = playersDet.getPlayers().filter(b => now - b.t < freshMs && (b.score ?? 1) >= 0.6);
      if (sure.length < 3) return;
      const inside = sure.filter(b => onPitch(b.x, b.y + b.h / 2)).length / sure.length;
      fitEmaRef.current = 0.7 * fitEmaRef.current + 0.3 * inside;
      // (hysteresis: bad below 50%, good again only above 70% — no flicker)
      setCalibBad(prev => (prev ? fitEmaRef.current < 0.7 : fitEmaRef.current < 0.5));
      if (fitEmaRef.current < 0.4 && autoLockRef.current) { setH(null); setAutoLock(null); }   // a wrong automatic lock
    }, 1000);
    return () => clearInterval(id);
  }, [onPitch, step, freshMs]);                                                                     // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const f = calibBad ? null : onPitch; onPitchRef.current = f; setBallValidator(f); }, [onPitch, calibBad, setBallValidator]);
  // the players now: the fresh person boxes (≤ 0.6 s) on the pitch + their crutches
  const currentPlayers = () => {
    const now = nowMs();
    // FRESH detections only for the tracking / the team votes (the 12-08 audit: keeping stale boxes 1.5 s made the boxes
    // jump at each refresh → identities swapped between near players → the team votes moved with them); the short gaps
    // are bridged in trackedPlayers() by the last tracked players, as they were
    const persons = playersDet.getPlayers().filter(b => now - b.t < freshMs);
    const crutches = crutch.getCrutches().filter(b => now - b.t < freshMs);
    // STEP 2 (owner 12-08): a corner flag / a pole is not a person; a bystander still at the frame's edge (a
    // photographer, a coach, a spectator by the line) is not a player — not for the engine, the follow-cam or a touch
    const ps = boxesToPlayers(persons, crutches, onPitchRef.current);
    const { keep } = sceneFilterRef.current.filter(ps.map(p => ({ ...p.box, crutch: p.crutchTips.length > 0, p })), now, camAccRef.current);
    // (age = how old the detection is: a stale box keeps the identity, but its colour is not sampled — 12-08 audit)
    return keep.map(b => {
      const p = b.p; const age = now - (p.box.t ?? now);
      const d = LAG_FIX ? camShiftSince(p.box.t) : null;
      if (!d || (!d.dx && !d.dy)) return { ...p, age };
      const mv = (q) => ({ ...q, x: q.x + d.dx, y: q.y + d.dy });
      return { ...p, age, box: { ...mv(p.box), orig: p.box }, foot: mv(p.foot), crutchTips: p.crutchTips.map(mv), torso: p.torso ? mv(p.torso) : p.torso };
    });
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
  // the landmark model too (~1 look a second, low priority)
  useEffect(() => {
    const v = videoRef.current;
    // (not while the teams are being learned — that step needs the player boxes fresh)
    if (!(AUTO_LINE_RULES || USE_GOAL_MODEL) || !srcOn || !v || !landmarksDet.ready || !['ready', 'live'].includes(step)) return;
    const go = () => landmarksDet.startLoop(v);
    if (v.readyState >= 2) go(); else v.addEventListener('loadeddata', go, { once: true });
  }, [srcOn, landmarksDet.ready, step === 'ready' || step === 'live']);                                                                                    // eslint-disable-line react-hooks/exhaustive-deps

  // the ACTIVE ball first (step 2): before each ball look, the players in the play + the camera's motion
  useEffect(() => {
    setBallContext(() => ({ players: (lastSeenRef.current || []).filter(p => p.box && p.role !== 'ref').map(p => ({ x: p.box.x, y: p.box.y + p.box.h / 2, h: p.box.h })), cam: camAccRef.current }));
  }, [setBallContext]);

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
  // (no pitch lines yet → the LOCAL metres from the players' heights, on an open "pitch": the touches, the crutch,
  // the fouls work; the exits / the goal areas need the lines and stay off)
  const linesMode = H != null;
  useEffect(() => {
    // (autoCrutch off — owner 12-08: 15 false crutch calls in 13 min of game 1, each an automatic VAR; the referee
    // marks a crutch hand-pass with the 🦯 buttons, and asks the VAR himself)
    refRef.current = createAmputeeReferee({ pitch: linesMode ? pitch : OPEN_PITCH, sides: { A: aSide, B: aSide === 'left' ? 'right' : 'left' }, autoCrutch: autoLimb, lines: linesMode, keeperArea: linesMode && !autoLockOn });
  }, [aSide, pitch, linesMode, autoLimb, autoLockOn]);
  // the camera track starts again at a (re)calibration — frames in the lines' metres never mix with the local metres
  useEffect(() => {
    // ONE recording for the whole game — each moment carries its own lock (none / automatic / manual); a (re)lock
    // never restarts it (an automatic lock refines itself several times a second)
    trackRef.current = createTrackRecorder({ mode: camMode, phone: camMode === 'dual' ? phoneNo : 1, placement, sides: { A: aSide, B: aSide === 'left' ? 'right' : 'left' }, teams, pitch: { length: pitch.length, width: pitch.width } });
  }, [camMode, phoneNo, placement, aSide, pitch]);                                    // eslint-disable-line react-hooks/exhaustive-deps
  // THE LIVE LINK — the primary's fusion (remade when the other phone says where it stands) + its recording
  useEffect(() => {
    if (!live || linkRole !== 'primary') { liveRef.current = null; track2Ref.current = null; return; }
    liveRef.current = createLiveFusion({ placement: remotePlacement, primaryPlacement: placement, P: pitch });
    track2Ref.current = createTrackRecorder({ mode: 'dual_live', phone: 2, placement: remotePlacement, received: true, sides: { A: aSide, B: aSide === 'left' ? 'right' : 'left' }, teams, pitch: { length: pitch.length, width: pitch.width } });
  }, [live, linkRole, remotePlacement, placement, pitch]);                                         // eslint-disable-line react-hooks/exhaustive-deps
  // the messages: the secondary answers the clock pings; the primary takes 'hello' (where the other stands), the
  // pongs (the clock) and the frames (onto its own clock → the fusion + the recording)
  useEffect(() => {
    link.onMessage.current = (m) => {
      if (!m?.k) return;
      if (linkRole === 'secondary') { if (m.k === 'ping') link.send({ k: 'pong', t0: m.t0, t1: nowMs() }); return; }
      if (m.k === 'hello' && PLACEMENTS[m.placement]) { if (m.placement !== remotePlacement) setRemotePlacement(m.placement); }
      else if (m.k === 'pong') linkClockRef.current.add(m.t0, m.t1, nowMs());
      else if (m.k === 'f' && liveRef.current && t0.current && (m.w || linkClockRef.current.ready())) {
        // the remote moment on this device's clock: the pings' offset on the direct link; through the RELAY (round trips
        // of ~1 s spoil the pings) the two devices' own wall clocks (phones / computers keep them to the network time)
        const useWall = m.w && (link.transport === 'relay' || !linkClockRef.current.ready());
        const tl = (useWall ? m.w - Date.now() + nowMs() : linkClockRef.current.toLocal(m.t)) - t0.current; const fr = decodeFrame(m);
        liveRef.current.push(fr, tl, nowMs() - t0.current);
        track2Ref.current?.push(tl, fr, fr.lock);
      }
    };
  });
  // the primary pings every second (the clock); the secondary says where it stands every 3 s
  useEffect(() => {
    if (!live || link.status !== 'connected') return undefined;
    const hello = () => link.send({ k: 'hello', role: 'secondary', placement });
    if (linkRole === 'secondary') hello();
    const id = setInterval(() => (linkRole === 'primary' ? link.send({ k: 'ping', t0: nowMs() }) : hello()), linkRole === 'primary' ? 1000 : 3000);
    return () => clearInterval(id);
  }, [live, link.status, linkRole, placement]);                                                 // eslint-disable-line react-hooks/exhaustive-deps
  // the panel
  useEffect(() => {
    if (!live || step === 'setup') return undefined;
    const id = setInterval(() => {
      const lf = liveRef.current; const tn = nowMs() - t0.current;
      const relay = liveCfgRef.current.transport === 'relay';
      setLinkInfo(lf ? { state: lf.state(tn, relay ? 4000 : 1500), remoteLock: lf.remoteLock(), rtt: linkClockRef.current.rtt(), teams: lf.teams(), stats: lf.stats() } : { state: 'none', sent: sentRef.current });
    }, 1000);
    return () => clearInterval(id);
  }, [live, step]);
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

  // THE MARKINGS ON THE VIDEO (owner 2026-12-06: "which player belongs to which team"): a thin box in the TEAM'S
  // colour around each player (+ א / ב, a goalkeeper ש, the referee), a ring on the ball, the pitch's lines when known
  // DISPLAY ONLY (12-08): a detection is up to ~0.6 s old when drawn — the box moved forward by its track's velocity
  // (≤ 0.6 s, a still / unknown track stays put). The engine keeps the raw boxes (its ball is as old as its players).
  const shown = (p, now) => {
    const bx = p.box; if (!bx) return null;
    const age = Math.min(600, Math.max(0, now - (bx.t ?? now)));
    const vx = Number.isFinite(p.vx) ? p.vx : 0; const vy = Number.isFinite(p.vy) ? p.vy : 0;
    if (Math.hypot(vx, vy) * 1000 > 0.6) return bx;                              // (an absurd velocity — an ID swap)
    return { ...bx, x: bx.x + vx * age, y: bx.y + vy * age };
  };
  function drawOverlay(seen, ball) {
    const cv = overlayRef.current; const v = videoRef.current;
    if (!cv || !v?.videoWidth) return;
    const box = videoBox(v); const host = cv.parentElement.getBoundingClientRect();
    cv.width = host.width; cv.height = host.height;
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, cv.width, cv.height);
    const X = (u) => box.left - host.left + u * box.w; const Y = (y) => box.top - host.top + y * box.h;
    if (Hinv) {
      const toScreen = (pt) => { const q = toPitch(Hinv, pt.x, pt.y); return q ? [X(q.x), Y(q.y)] : null; };
      const P = pitch; const W = P.width;
      const line = (pts, color) => { ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.beginPath(); pts.map(toScreen).forEach((p, i) => p && (i ? ctx.lineTo(...p) : ctx.moveTo(...p))); ctx.stroke(); };
      line([{ x: 0, y: 0 }, { x: P.length, y: 0 }, { x: P.length, y: W }, { x: 0, y: W }, { x: 0, y: 0 }], 'rgba(255,255,255,0.45)');
      line([{ x: P.length / 2, y: 0 }, { x: P.length / 2, y: W }], 'rgba(255,255,255,0.35)');
      for (const [x0, x1] of [[0, P.goalAreaDepth], [P.length, P.length - P.goalAreaDepth]]) line([{ x: x0, y: W / 2 - 5 }, { x: x1, y: W / 2 - 5 }, { x: x1, y: W / 2 + 5 }, { x: x0, y: W / 2 + 5 }], 'rgba(255,230,0,0.55)');
    }
    // the grass's edge (the far kick-in's line), faint — only without a pitch lock
    if (AUTO_LINE_RULES && !Hinv && topRef.current) {
      const top = topRef.current; ctx.strokeStyle = 'rgba(103,232,249,0.55)'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]); ctx.beginPath();
      for (let x = 0; x < top.length; x += 4) { if (top[x] >= 178) continue; const px = X(x / (top.length - 1)); const py = Y(top[x] / 180); if (x === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
      ctx.stroke(); ctx.setLineDash([]);
    }
    const hex = (c, fb) => (c ? `rgb(${c.r},${c.g},${c.b})` : fb);
    ctx.font = 'bold 11px sans-serif';
    const nowD = nowMs();
    for (const p of seen || []) {
      const bx = shown(p, nowD); if (!bx) continue;
      const col = p.role === 'ref' ? '#facc15' : p.team === 'A' ? hex(kits.A, '#2563eb') : p.team === 'B' ? hex(kits.B, '#dc2626') : 'rgba(255,255,255,0.6)';
      ctx.strokeStyle = col; ctx.lineWidth = p.role === 'gk' ? 3 : 2;
      ctx.strokeRect(X(bx.x - bx.w / 2), Y(bx.y - bx.h / 2), bx.w * box.w, bx.h * box.h);
      const tag = p.role === 'ref' ? 'שופט' : p.role === 'gk' ? (p.team === 'A' ? 'ש·א' : p.team === 'B' ? 'ש·ב' : 'ש') : p.team === 'A' ? 'א' : p.team === 'B' ? 'ב' : '?';
      const tx = X(bx.x - bx.w / 2); const ty = Y(bx.y - bx.h / 2) - 2;
      const tw = ctx.measureText(tag).width + 6;
      ctx.fillStyle = col; ctx.fillRect(tx, ty - 12, tw, 13);
      ctx.fillStyle = '#000'; ctx.fillText(tag, tx + 3, ty - 2);
    }
    if (ball) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(X(ball.x), Y(ball.y), Math.max(7, ball.w * box.w * 0.9), 0, Math.PI * 2); ctx.stroke(); }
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
  // the FULL-resolution frame (≤ 640 wide) for the shirt colours (12-10 benchmark)
  const fullCanvas = useRef(null); const fullSize = useRef([640, 360]);
  const readFull = () => {
    const v = videoRef.current;
    if (!v?.videoWidth) return null;
    const W = Math.min(640, v.videoWidth); const H = Math.round(W * v.videoHeight / v.videoWidth);
    if (!fullCanvas.current || fullSize.current[0] !== W || fullSize.current[1] !== H) { const c = document.createElement('canvas'); c.width = W; c.height = H; fullCanvas.current = c.getContext('2d', { willReadFrequently: true }); fullSize.current = [W, H]; }
    try { fullCanvas.current.drawImage(v, 0, 0, W, H); return fullCanvas.current.getImageData(0, 0, W, H).data; } catch { return null; }
  };
  const readFrame = () => {
    const v = videoRef.current;
    if (!v?.videoWidth) return null;
    if (!frameCanvas.current) { const c = document.createElement('canvas'); c.width = 320; c.height = 180; frameCanvas.current = c.getContext('2d', { willReadFrequently: true }); }
    try { frameCanvas.current.drawImage(v, 0, 0, 320, 180); return frameCanvas.current.getImageData(0, 0, 320, 180).data; } catch { return null; }
  };
  // the players with their TRACK (a stable id), team and role (field / gk / ref) — by votes over time
  const trackedPlayers = () => {
    const ps = currentPlayers();
    // a GAP in the person model's output (the shared GPU queue, ≤ 1.5 s — 17 % of the ticks had NO players in the 12-08
    // audit): the last tracked players, as they were (no new tracking, no new votes)
    if (!ps.length) return nowMs() - lastSeenAtRef.current <= 1500 ? lastSeenRef.current : [];
    const img = readFull(); const [FW, FH] = fullSize.current;
    // the goals the model sees now (step 3): a player's feet in front of one = "by a goal"
    const tg = nowMs();
    const goals = landmarksDet.ready ? landmarksDet.getLandmarks().filter(g => g.cls === 'goal' && (g.score ?? 1) >= 0.45 && tg - g.t < 4500) : [];
    const byGoal = (f) => goals.some(g => { const gy = g.y + g.h / 2; return Math.abs(f.x - g.x) <= Math.max(1.0 * g.w, 0.06) && f.y >= gy - 0.5 * g.h && f.y <= gy + 1.5 * g.h; });   // (tighter: the referee passing in front of a goal is not "by it" — 12-08 audit)
    const boxes = ps.map(p => {
      const foot = H ? toPitch(H, p.foot.x, p.foot.y) : null;
      return { ...p.box, samples: (p.box.orig || p.box).frame ? shirtSamples((p.box.orig || p.box).frame.data, (p.box.orig || p.box).frame.W, (p.box.orig || p.box).frame.H, p.box.orig || p.box, kits) : img && (p.age ?? 0) < 500 ? shirtSamples(img, FW, FH, p.box.orig || p.box, kits) : [], crutch: p.crutchTips.length > 0,
        inArea: !!foot && (inGoalArea(foot, 'left', pitch, 0.5) || inGoalArea(foot, 'right', pitch, 0.5)), nearGoal: byGoal(p.foot) };
    });
    const who = trackerRef.current.update(boxes, kits.A && kits.B ? kits : {}, nowMs());
    lastSeenAtRef.current = nowMs();
    return ps.map((p, i) => ({ ...p, ...who[i], med: medianColour(boxes[i].samples) }));
  };

  useEffect(() => {
    if (step === 'setup' || !srcOn) return undefined;
    let n = 0;
    const id = setInterval(() => {
      const img = readFrame(); if (!img) return;
      topRef.current = pitchTop(img, 320, 180);
      grassColour = measureGrass(img, 320, 180, topRef.current) || grassColour;
      const now = nowMs();
      const persons = playersDet.getPlayers().filter(b => now - b.t < freshMs && autoOnPitch(b.x, b.y + b.h / 2));
      const v = videoRef.current;
      if (v?.videoWidth && n === 0) groundRef.current = createGroundScale({ aspect: v.videoWidth / v.videoHeight });
      const ok = groundRef.current.add(persons);
      setGroundOk(prev => (prev === ok ? prev : ok));
      // the TEAMS: the shirts of the players carrying crutches (the field players)
      for (const p of currentPlayers()) {
        if (!p.crutchTips.length || p.box.h < 0.07 || (p.age ?? 0) >= 500) continue;   // a field player, big enough, a FRESH box
        const ob = p.box.orig || p.box;
        const c = medianColour(ob.frame ? shirtSamples(ob.frame.data, ob.frame.W, ob.frame.H, ob) : shirtSamples(img, 320, 180, ob)); if (c) teamSamplesRef.current.push(c);
      }
      if (teamSamplesRef.current.length > 400) teamSamplesRef.current.splice(0, teamSamplesRef.current.length - 400);
      n += 1;
      // the kits: kept once found (a later unclear sample never drops them); a clear update keeps A as A (nearest)
      if (n % 4 === 0) {
        const t = splitTeams(teamSamplesRef.current);
        if (t) setAutoTeams(prev => {
          if (prev?.distinct && prev.locked) return prev;
          const n2 = t.nA + t.nB;
          if (!t.distinct) return prev?.distinct ? { ...prev, n: n2 } : { ...(prev || {}), distinct: false, n: n2 };
          // SHOWN (offered for "continue") only when STABLE (owner 2026-12-13, game 3: a pair offered after 8 looks — both pale,
          // the blue kit missed — was confirmed and frozen): ≥ 60 looks AND this clear split agrees with the previous one
          const c = prev?.cand || (prev?.distinct ? prev : null);
          const agreeOf = (a, b) => { const same = colourDist(a.A, b.A) + colourDist(a.B, b.B) <= colourDist(a.A, b.B) + colourDist(a.B, b.A); return { same, ok: same ? colourDist(a.A, b.A) < 0.03 && colourDist(a.B, b.B) < 0.03 : colourDist(a.A, b.B) < 0.03 && colourDist(a.B, b.A) < 0.03 }; };
          const ag = c ? agreeOf(t, c) : { same: true, ok: false };
          const pair = ag.same ? { A: t.A, B: t.B } : { A: t.B, B: t.A };
          if (!(n2 >= 60 && ag.ok)) return prev?.distinct ? { ...prev, n: n2, cand: pair } : { distinct: false, n: n2, cand: pair };
          // (locked when shown from ≥ 80 looks; the owner's "continue" locks what he saw)
          return { ...pair, distinct: true, n: n2, locked: n2 >= 80, cand: pair };
        });
      }
    }, 500);
    return () => clearInterval(id);
  }, [step, srcOn, freshMs]);                                                                       // eslint-disable-line react-hooks/exhaustive-deps
  // THE FOLLOW-CAM (owner 2026-12-08, "like Veo Cam 3"): a broadcast-style crop of the frame that follows the ball and
  // the players around it — steady (a dead zone, a smooth ease, a slow zoom) — drawn ~60× a second with the markings,
  // all in the browser. The full frame keeps running underneath (the detectors read it).
  useEffect(() => {
    if (!followOn || !['ready', 'live'].includes(step)) return undefined;
    const cam = createFollowCam(); let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const v = videoRef.current; const cv = followRef.current;
      if (!v?.videoWidth || !cv) return;
      const host = cv.parentElement.getBoundingClientRect();
      if (cv.width !== Math.round(host.width)) { cv.width = Math.round(host.width); cv.height = Math.round(host.height); }
      const b = getBallData();
      const seen = lastSeenRef.current || [];
      const r = cam.update({ t: performance.now(), ball: b?.detected ? { x: b.x, y: b.y } : null, players: seen.filter(p => p.box && p.role !== 'ref').map(p => ({ x: p.box.x, y: p.box.y })) });
      if (typeof window !== 'undefined' && window.__FOLLOW && performance.now() - (window.__FOLLOW.at || 0) > 100) { window.__FOLLOW.at = performance.now(); window.__FOLLOW.s.push([Math.round(performance.now()), +r.cx.toFixed(4), +r.cy.toFixed(4), +r.zoom.toFixed(3)]); }
      const ctx = cv.getContext('2d'); const vw = v.videoWidth; const vh = v.videoHeight;
      ctx.drawImage(v, r.x0 * vw, r.y0 * vh, r.w * vw, r.h * vh, 0, 0, cv.width, cv.height);
      const X = (u) => ((u - r.x0) / r.w) * cv.width; const Y = (y) => ((y - r.y0) / r.h) * cv.height;
      ctx.font = 'bold 11px sans-serif';
      const nowF = nowMs();
      for (const p of seen) {
        const bx = shown(p, nowF); if (!bx) continue;
        const col = p.role === 'ref' ? '#facc15' : p.team === 'A' ? (kits.A ? `rgb(${kits.A.r},${kits.A.g},${kits.A.b})` : '#2563eb') : p.team === 'B' ? (kits.B ? `rgb(${kits.B.r},${kits.B.g},${kits.B.b})` : '#dc2626') : 'rgba(255,255,255,0.5)';
        ctx.strokeStyle = col; ctx.lineWidth = p.role === 'gk' ? 3 : 2;
        ctx.strokeRect(X(bx.x - bx.w / 2), Y(bx.y - bx.h / 2), (bx.w / r.w) * cv.width, (bx.h / r.h) * cv.height);
        // the role / team tag (step 3: the keeper ש, the referee — seen in the follow view too)
        const tag = p.role === 'ref' ? 'שופט' : p.role === 'gk' ? (p.team === 'A' ? 'ש·א' : p.team === 'B' ? 'ש·ב' : 'ש') : p.team === 'A' ? 'א' : p.team === 'B' ? 'ב' : '';
        if (tag) { const tx = X(bx.x - bx.w / 2); const ty = Y(bx.y - bx.h / 2) - 2; const tw = ctx.measureText(tag).width + 6; ctx.fillStyle = col; ctx.fillRect(tx, ty - 12, tw, 13); ctx.fillStyle = '#000'; ctx.fillText(tag, tx + 3, ty - 2); }
      }
      if (b?.detected) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(X(b.x), Y(b.y), Math.max(8, (b.w / r.w) * cv.width * 0.9), 0, Math.PI * 2); ctx.stroke(); }
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [followOn, step, kits]);                                                                       // eslint-disable-line react-hooks/exhaustive-deps

  // THE ENGINE, 10 times a second, from the latest detections (players, crutches, ball) → suggestions
  useEffect(() => {
    if (step !== 'live' || !refRef.current || !running) return undefined;
    // where a point is, in metres: the pitch's lines (a line calibration) or the local metres (the players' heights)
    const toM = (x, y) => {
      if (H) return toPitch(H, x, y);
      const g = groundRef.current.toGround(x, y);
      return g ? { x: g.x + OPEN_OFFSET, y: g.y + OPEN_OFFSET } : null;
    };
    let tick = 0;
    const id = setInterval(() => {
      const v = videoRef.current;
      tick += 1;
      // the VAR's memory: a small frame every ~0.3 s, the last ~4 s
      if (tick % 3 === 0) { const f = snapshot(v, 400); if (f) { ringRef.current.push(f); if (ringRef.current.length > 14) ringRef.current.shift(); } }
      const players = []; const refs = [];
      const seen = trackedPlayers();
      for (const p of seen) {
        const foot = toM(p.foot.x, p.foot.y);
        if (!foot) continue;
        if (p.role === 'ref') { refs.push(foot); continue; }         // the referee: never a player
        players.push({ foot, crutchTips: p.crutchTips.map(t => toM(t.x, t.y)).filter(Boolean), lying: p.lying, team: p.team, role: p.role === 'gk' ? 'gk' : undefined });
      }
      const b0 = getBallData();
      const bd = LAG_FIX && b0?.detected ? camShiftSince(nowMs() - (b0.age || 0)) : null;
      const b = bd ? { ...b0, x: b0.x + bd.dx, y: b0.y + bd.dy } : b0;      // (the lag fix — as old as the players' boxes)
      const ball = b?.detected ? toM(b.x, b.y + b.h / 2) : null;
      const now = nowMs() - t0.current;
      if (typeof window !== 'undefined' && window.__REF_DEBUG) {
        // the test harness only: the video time, the ball in the image + the grass edge under it, every suggestion
        const top = topRef.current; const col = b?.detected && top ? top[Math.max(0, Math.min(top.length - 1, Math.round(b.x * (top.length - 1))))] : null;
        window.__REF_DEBUG.push({ t: Math.round(now), vt: fileUrl && v ? Math.round(v.currentTime * 10) / 10 : null, ball, bi: b?.detected ? [+b.x.toFixed(3), +(b.y + b.h / 2).toFixed(3)] : null, edge: col != null ? +(col / 180).toFixed(3) : null, n: players.length, teamed: seen.filter(q => q.team).length, gk: seen.filter(q => q.role === 'gk').length, rf: seen.filter(q => q.role === 'ref').length, lt: refRef.current.lastTouch()?.team || null, bm: ballTracker.getStats?.().mode || null, bfps: +(ballTracker.getStats?.().fps || 0).toFixed(2), bms: Math.round(ballTracker.getStats?.().ms || 0), pms: Math.round(playersDet.lastMs?.() || 0), b0: b0?.detected ? [+b0.x.toFixed(4), +(b0.y + b0.h / 2).toFixed(4), Math.round(b0.age || 0), +((b0.vx || 0) * 1000).toFixed(4), +((b0.vy || 0) * 1000).toFixed(4), +b0.h.toFixed(4)] : null, cam: [+camAccRef.current.x.toFixed(4), +camAccRef.current.y.toFixed(4), camAccRef.current.cut || 0], pt: Math.round(Math.max(0, ...playersDet.getPlayers().map(q => q.t || 0))), kits: tick % 20 === 0 ? [kits.A ? [kits.A.r, kits.A.g, kits.A.b].map(Math.round) : null, kits.B ? [kits.B.r, kits.B.g, kits.B.b].map(Math.round) : null, autoTeams?.locked ? 1 : 0] : undefined, tA: seen.filter(q => q.team === 'A').length, tB: seen.filter(q => q.team === 'B').length, bx: tick % 2 === 0 ? seen.filter(q => q.box).map(q => { const s2 = shown(q, nowMs()) || q.box; return [+q.box.x.toFixed(3), +q.box.y.toFixed(3), +q.box.w.toFixed(3), +q.box.h.toFixed(3), q.team || '-', q.role || 'field', q.id ?? -1, +s2.x.toFixed(3), +s2.y.toFixed(3), q.med ? [q.med.r, q.med.g, q.med.b].map(Math.round) : null, Math.round(q.age ?? -1), q.box.orig ? +q.box.orig.x.toFixed(4) : null, q.box.orig ? +q.box.orig.y.toFixed(4) : null]; }) : undefined });
        window.__REF_SUG = allSugRef.current;
      }
      const lockNow = H ? (autoLockRef.current ? LOCK.auto : LOCK.manual) : LOCK.none;
      const lc = liveCfgRef.current;
      // (live two phones: both recordings on the primary's engine clock — re-analysed later with no lag)
      trackRef.current?.push(fileUrl && v && !lc.live ? v.currentTime * 1000 : now, { ball, players }, lockNow);
      if (tick % 10 === 0) setLockPct(trackRef.current?.lockPct() ?? 0);
      // TWO PHONES LIVE: the secondary sends this frame (its own clock + its lock); the primary judges the MERGED frame
      if (lc.live && lc.linkRole === 'secondary' && lc.send({ ...encodeFrame(nowMs(), { ball, players }, lockNow), w: Date.now() })) sentRef.current += 1;
      let fresh;
      if (lc.live && lc.linkRole === 'primary' && liveRef.current) {
        // through the RELAY the other side's frames arrive ~1 s late: this device's frame waits 1.5 s, then both merge
        if (lc.transport === 'relay') { fresh = []; for (const r of liveRef.current.fuseDelayed({ t: now, ball, players }, now, !!H, 1500)) fresh.push(...refRef.current.update(r.frame)); }
        else fresh = refRef.current.update(liveRef.current.fuse({ t: now, ball, players }, now, !!H).frame);
      } else fresh = refRef.current.update({ t: now, ball, players });
      // THE FAR-SIDE KICK-IN from the GRASS EDGE (owner 12-07, option 1) — only without a pitch lock (a lock's own
      // exits take over): the ball clearly beyond the edge ≥ 1 s, not at a goal, not in someone's hands
      if (AUTO_LINE_RULES && !H && b?.detected) {
        const goals = landmarksDet.ready ? landmarksDet.getLandmarks().filter(g => g.cls === 'goal' && (g.score ?? 1) >= 0.45 && nowMs() - g.t < 3500).map(g => ({ x0: g.x - g.w / 2, x1: g.x + g.w / 2 })) : [];
        const out = farKickRef.current.update({ t: nowMs(), ball: { x: b.x, y: b.y + b.h / 2 }, top: topRef.current, goals, people: seen.map(p => p.box).filter(Boolean) });
        if (out) {
          const lt = refRef.current.lastTouch();
          const recent = lt && now - lt.t < 6000 ? lt : null;
          const d = touchLineDecision({ lastTouchTeam: recent?.team || null });
          fresh.push({ id: `fk${Math.round(now)}`, t: now, kind: 'kick_in', to: d.to, confidence: recent?.team ? 0.7 : 0.45,
            note: `חוץ בצד הרחוק — הכדור עבר את קצה הדשא (ניסיוני)${recent?.team ? '' : ' · לא ברור מי נגע אחרון'}` });
        }
      }
      statsRef.current?.update({ t: now, ball, lastTouch: refRef.current.lastTouch(), players: players.length, period: periodRef.current, metric: !!H });
      if (fresh.length) {
        shortWhistle?.();
        const snap = snapshot(v);
        const frames = ringRef.current.slice(-8);
        const vt = fileUrl ? v.currentTime : clockRef.current;
        const made = fresh.map(sg => ({ ...sg, frame: snap, frames, clock: clockRef.current, vt }));
        allSugRef.current.push(...made.map(sg => ({ id: sg.id, kind: sg.kind, offence: sg.offence || null, to: sg.to || null, against: sg.against || null, confidence: sg.confidence, vt })));
        setSuggestions(prev => [...made, ...prev].slice(0, 12));
        // THE AUTOMATIC VAR — only on an UNCLEAR play (confidence < 65%), ≥ 15 s apart, ≤ 20 a game: the server is
        // used for the plays that need a second look, never for the whole game (the cost)
        const av = autoVarRef.current; const wall = performance.now();
        for (const sg of made) {
          if (AUTO_VAR && (sg.confidence ?? 1) < 0.65 && wall - av.last > 15000 && av.n < 20) { av.last = wall; av.n += 1; sg.autoVar = true; askVarRef.current?.(sg); break; }
        }
      }
      lastSeenRef.current = seen;
      drawOverlay(seen, b?.detected ? b : null);
    }, 100);
    return () => clearInterval(id);
  }, [step, H, running, kits]);                                                                   // eslint-disable-line react-hooks/exhaustive-deps
  // THE KEEPER BY HIS LOOK (owner 2026-12-10): twice a second the role classifier looks at the people WITHOUT crutches in
  // fresh boxes (a field player has crutches — he is never asked) → its keeper probability goes onto the track (the
  // tracker needs ≥ 3 sure looks; nothing positional is decided from it)
  useEffect(() => {
    if (!roleNet.ready || !['colors', 'ready', 'live'].includes(step)) return undefined;
    const id = setInterval(async () => {
      const v = videoRef.current; if (!v || v.paused) return;
      // ≤ 3 crops a look (the classifier runs on the main thread — 8 a look slowed the detectors), the least-looked-at first;
      // a track with 8 looks is decided
      const tk = trackerRef.current;
      const cand = (lastSeenRef.current || []).filter(p => p.box && p.id != null && !(p.crutchTips?.length) && (p.age ?? 0) < 500 && p.box.h >= 0.04 && tk.roleLooks(p.id) < 8)
        .sort((a, b) => tk.roleLooks(a.id) - tk.roleLooks(b.id)).slice(0, 3);
      if (!cand.length) return;
      const t0 = performance.now();
      const ps = await roleNet.keeperProbs(v, cand.map(p => p.box));
      const ms = Math.round(performance.now() - t0);
      if (ps) cand.forEach((p, k) => trackerRef.current.noteRole(p.id, ps[k].gk, ps[k].ref));
      if (ps && window.__ROLE_DEBUG) window.__ROLE_DEBUG.push({ vt: +v.currentTime.toFixed(1), ms, r: cand.map((p, k) => [p.id, +ps[k].gk.toFixed(2), +ps[k].ref.toFixed(2), p.role || 'field', +p.box.x.toFixed(3), +p.box.y.toFixed(3), +p.box.h.toFixed(3)]) });
    }, 500);
    return () => clearInterval(id);
  }, [roleNet.ready, step]);                                                                     // eslint-disable-line react-hooks/exhaustive-deps
  // before the whistle the markings show too (the teams / the players found — checked by eye)
  useEffect(() => {
    if (!['colors', 'ready'].includes(step)) return undefined;
    const id = setInterval(() => { const b = getBallData(); const seen = trackedPlayers(); lastSeenRef.current = seen; drawOverlay(seen, b?.detected ? b : null); }, 250);
    return () => clearInterval(id);
  }, [step, kits, H]);                                                                           // eslint-disable-line react-hooks/exhaustive-deps

  // THE AUTOMATIC PITCH LOCK (owner 2026-12-06 — EXPERIMENTAL): ~once a second the landmarks the model sees (≥ 4
  // anchor points: the circle = 4, a goal, the goal-area corners, the corners, the penalty mark…) → the homography
  // (landmarkPose.js — the end left / right from the geometry). Locked → the line rules turn on; between two looks the
  // anchoring below carries it (the camera's motion + the lines); a new good look corrects it. No lock for a while
  // (the camera on the crowd / a replay) or the players falling "outside" → back to the local metres.
  useEffect(() => {
    if (!(AUTO_LINE_RULES || (TRIPOD_AUTO_LOCK && tripod)) || !['colors', 'ready', 'live'].includes(step) || !landmarksDet.ready) return undefined;
    const id = setInterval(() => {
      const now = nowMs();
      const dets = landmarksDet.getLandmarks().filter(b => now - b.t < 3500);      // (one look every ~3 s; each look is used once — lookT)
      if (typeof window !== 'undefined' && window.__LOCK_DEBUG) { const D = window.__LOCK_DEBUG; D.ticks = (D.ticks || 0) + 1; D.ms = landmarksDet.lastMs(); D.running = landmarksDet.isRunning(); D.raw = landmarksDet.getLandmarks().length; D.rawT = Math.round(now - (landmarksDet.getLandmarks()[0]?.t ?? now)); }
      // a NEW look only (the model looks every ~3 s; the same look is not a second opinion)
      const lookT = dets.reduce((m, b) => Math.max(m, b.t), 0);
      if (!lookT || lookT === lastLookRef.current) return;
      lastLookRef.current = lookT;
      const dbg = typeof window !== 'undefined' ? window.__LOCK_DEBUG : null;
      const mark = (k, v) => { if (dbg) { dbg[k] = (dbg[k] || 0) + 1; if (v != null) (dbg[k + '_v'] = dbg[k + '_v'] || []).push(v); } };
      mark('looks', dets.map(d => d.cls).join('+'));
      let pose = poseFromLandmarks(dets, pitch, { minScore: 0.45, maxError: 0.6 });
      // AN AMBIGUOUS VIEW ON A TRIPOD (owner 2026-12-15, a still frame of game 3: 8 / 8 looks "ambiguous" — two assignments
      // of the same points fit as well): the pitch each one draws is laid over the frame's own white lines — one clearly
      // on them (≤ 3 px) and the other clearly not (≥ 1.5 px worse) → that one; else no lock (a wrong lock is worse)
      if (pose?.ambiguous && tripod && pose.rivals?.length > 1) {
        const img0 = readFrame();
        if (img0) {
          const dt0 = distanceTransform(clearBoxes(maskToPitch(lineRidges(img0, 320, 180), 320, 180, pitchTop(img0, 320, 180)), 320, 180, playersDet.getPlayers().filter(b => now - b.t < freshMs + 200)), 320, 180);
          const quad0 = [[0, 0], [pitch.length, 0], [pitch.length, pitch.width], [0, pitch.width]];
          const scored = pose.rivals.map(r => {
            const iv = invert3(r.H); if (!iv) return null;
            const cs = quad0.map(([X, Y]) => { const q = toPitch(iv, X, Y); return q ? [q.x, q.y] : null; });
            if (cs.some(c => !c)) return null;
            // each option first NUDGED onto the frame's lines (the same refinement that keeps a lock when the camera moves)
            const rc = refineCorners(cs, quad0, modelPtsLock, dt0, 320, 180);
            const cr = rc?.corners || cs;
            const hr = homography(cr, quad0); if (!hr) return null;
            return { r: { ...r, H: hr, corners: cr }, fit: fitScore(cr, quad0, modelPtsLock, dt0, 320, 180).score };
          }).filter(Boolean).sort((x, y) => x.fit - y.fit);
          if (scored.length && scored[0].fit <= 3.0 && (scored.length === 1 || scored[1].fit >= scored[0].fit + 1.5)) { pose = scored[0].r; mark('ambiguousByLines', Math.round(scored[0].fit * 10) / 10); }
          else mark('ambiguous', scored.map(x => Math.round(x.fit * 10) / 10).join('/'));
          if (dbg) dbg.ambCorners = scored.map(x => x.r.corners.map(c => c.map(v => Math.round(v * 1000) / 1000)));
        }
      }
      if (!pose) mark('noPose'); else if (pose.rejected) mark('rejected', Math.round(pose.error * 10) / 10); else if (pose.n < 5) mark('few', pose.n);
      // ≥ 5 points (an OVER-determined fit): 4 points always fit exactly, and two looks of a still camera repeat the same
      // wrong 4-point assignment — "confirmed" a wrong end on game 1 (12-07), so 4-point poses never lock
      if (!pose || pose.rejected || pose.n < 5) return;
      const others = dets.filter(d => (d.score ?? 1) >= 0.45 && d.cls !== 'centre_circle').length;
      // … and the players the detector is sure of must stand ON the pitch this lock draws
      const sure = playersDet.getPlayers().filter(b => now - b.t < freshMs && (b.score ?? 1) >= 0.6);
      if (sure.length >= 3) {
        const onIt = sure.filter(b => { const q = toPitch(pose.H, b.x, b.y + b.h / 2); return q && q.x >= -3 && q.x <= pitch.length + 3 && q.y >= -3 && q.y <= pitch.width + 3; }).length;
        if (onIt / sure.length < 0.75) { mark('playersOut', Math.round((100 * onIt) / sure.length)); return; }
      }
      const inv = invert3(pose.H); if (!inv) return;
      const quad = [[0, 0], [pitch.length, 0], [pitch.length, pitch.width], [0, pitch.width]];
      const corners = quad.map(([X, Y]) => { const q = toPitch(inv, X, Y); return q ? [q.x, q.y] : null; });
      if (corners.some(c => !c)) return;
      const h = homography(corners, quad); if (!h) return;
      // … and the pitch's lines it draws over the WHOLE frame must lie on the frame's own white lines (landmarks bunched
      // at one far goal fit themselves but can tilt the rest of the pitch wrongly: measured 2.7 px right / 3.4–3.8 wrong)
      const img = readFrame(); if (!img) return;
      const mask = clearBoxes(maskToPitch(lineRidges(img, 320, 180), 320, 180, pitchTop(img, 320, 180)), 320, 180, playersDet.getPlayers().filter(b => now - b.t < freshMs + 200));
      const fit = fitScore(corners, quad, modelPtsLock, distanceTransform(mask, 320, 180), 320, 180);
      mark('fit', Math.round(fit.score * 10) / 10);
      // TWO WAYS TO LOCK (a wrong lock is worse than none):
      //   • at once — ≥ 2 landmarks besides the circle AND the drawn lines on the frame's own lines (≤ 3 px)
      //   • CONFIRMED (owner 12-07) — two separate looks (~3 s apart) agree on where the pitch is, after the camera's
      //     measured motion between them (≤ 1.5 m apart over the frame), and the lines are not against it (≤ 4.5 px):
      //     a stray wrong pose does not repeat itself, a right one does
      let how = null;
      if (pose.n >= 5 && others >= 2 && fit.score <= 3.0) how = 'landmarks';
      else {
        const pend = pendingRef.current;
        if (pend && lookT - pend.lookT <= 9000 && fit.score <= 4.5) {
          const Hp = homography(pend.corners, quad);
          const grid = [[0.25, 0.55], [0.5, 0.55], [0.75, 0.55], [0.25, 0.75], [0.5, 0.75], [0.75, 0.75], [0.25, 0.92], [0.5, 0.92], [0.75, 0.92]];
          const ds = Hp ? grid.map(([x, y]) => { const a = toPitch(Hp, x, y); const b = toPitch(h, x, y); return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 99; }).sort((a, b) => a - b) : [99];
          if (ds[ds.length >> 1] <= 1.5) how = 'confirmed';
        }
        if (!how) { mark('pending'); pendingRef.current = { corners, lookT }; return; }
      }
      pendingRef.current = null;
      setPreset('full'); cornersRef.current = corners; setH(h);
      setCalibBad(false);
      setAutoLock({ at: now, error: pose.error, n: pose.n, end: pose.end, how });
      setAnchor({ state: 'landmarks', score: pose.error });
    }, 1000);
    return () => clearInterval(id);
  }, [step, landmarksDet.ready, pitch, freshMs, tripod]);                                           // eslint-disable-line react-hooks/exhaustive-deps

  // the PENDING pose (waiting for a second look) moves with the camera: the frame's global shift ~4× a second
  useEffect(() => {
    if (!['colors', 'ready', 'live'].includes(step)) return undefined;
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    ctx.canvas.width = 80; ctx.canvas.height = 45;
    let prev = null;
    const id = setInterval(() => {
      const v = videoRef.current; if (!v?.videoWidth) return;
      let g; try { ctx.drawImage(v, 0, 0, 80, 45); g = toGray(ctx.getImageData(0, 0, 80, 45).data, 80, 45); } catch { return; }
      const pend = pendingRef.current;
      if (prev) {
        const m = globalShift(prev, g, 80, 45, 8);
        // the camera's motion, accumulated (frame fractions): the ball's "spare spots" and the bystanders move with it
        if (m.conf > 0.15) { camAccRef.current = { x: camAccRef.current.x + m.dx / 80, y: camAccRef.current.y + m.dy / 45, cut: camAccRef.current.cut }; }
        else camAccRef.current = { ...camAccRef.current, cut: (camAccRef.current.cut || 0) + 1 };   // unknown motion (a cut)
        const th = nowMs(); camHistRef.current.push({ t: th, ...camAccRef.current });
        while (camHistRef.current.length && th - camHistRef.current[0].t > 3000) camHistRef.current.shift();
        if (pend) {
          if (m.conf > 0.15) pend.corners = pend.corners.map(([x, y]) => [x + m.dx / 80, y + m.dy / 45]);
          else pendingRef.current = null;                    // the motion is unknown (a cut / a flat frame) — start over
        }
      }
      prev = g;
    }, 250);
    return () => clearInterval(id);
  }, [step]);                                                                                       // eslint-disable-line react-hooks/exhaustive-deps

  // THE PITCH STAYS ANCHORED when the camera moves (engine/game/pitchLines.js): ~4× a second the white lines of
  // the frame are found and the 4 calibration points are nudged until the pitch's lines lie on them. A bad fit for
  // a while = the pitch is lost (the camera moved too much / looks away) → the referee calibrates again.
  const lineCanvas = useRef(null);
  const modelPts = useMemo(() => modelPoints(pitch), [pitch]);
  useEffect(() => {
    if (!H || !['colors', 'ready', 'live'].includes(step)) return undefined;
    let bad = 0; let prevGray = null;
    const motionCtx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    motionCtx.canvas.width = 80; motionCtx.canvas.height = 45;
    const id = setInterval(() => {
      const v = videoRef.current; let corners = cornersRef.current;
      if (!v?.videoWidth || !corners) return;
      // 1 — THE CAMERA'S MOTION since the last look (a pan / a tilt): the pitch moves with it
      let motion = null;
      try {
        motionCtx.drawImage(v, 0, 0, 80, 45);
        const g = toGray(motionCtx.getImageData(0, 0, 80, 45).data, 80, 45);
        if (prevGray) motion = globalShift(prevGray, g, 80, 45, 8);
        prevGray = g;
      } catch { /* a frame not ready */ }
      if (motion && motion.conf > 0.15 && (motion.dx || motion.dy)) {
        corners = corners.map(([x, y]) => [x + motion.dx / 80, y + motion.dy / 45]);
      }
      // 2 — THE LINES that are in the frame (any part of the pitch) refine it
      const W = 320; const Hh = 180;                          // (320: a faint line in a wide shot still shows)
      if (!lineCanvas.current) { const c = document.createElement('canvas'); c.width = W; c.height = Hh; lineCanvas.current = c.getContext('2d', { willReadFrequently: true }); }
      let img;
      try { lineCanvas.current.drawImage(v, 0, 0, W, Hh); img = lineCanvas.current.getImageData(0, 0, W, Hh).data; } catch { return; }
      const now = nowMs();
      const mask = clearBoxes(lineMask(img, W, Hh), W, Hh, playersDet.getPlayers().filter(b => now - b.t < freshMs + 200));
      const dt = distanceTransform(mask, W, Hh);
      const r = refineCorners(corners, targets, modelPts, dt, W, Hh, { maxMove: 0.03 });
      // (a partial view: a few lines are enough — fitScore needs ≥ 20 line points in the frame; was 12% of the pitch)
      const good = r.score < 2 && r.coverage >= 0.03;
      const base = cornersRef.current;
      const use = (next, state, score) => {
        const moved = Math.max(...next.map((c, k) => Math.hypot(c[0] - base[k][0], c[1] - base[k][1])));
        if (moved > 0.0015) { const h = homography(next, targets); if (h) { cornersRef.current = next; setH(h); } }
        setAnchor({ state, score });
      };
      if (good) {
        bad = 0;
        use(r.corners, motion && (motion.dx || motion.dy) ? 'tracking' : 'locked', r.score);
      } else if (motion && motion.conf > 0.15) {
        // no usable lines in this frame (the middle of the pitch, the crowd) — the camera's motion carries the pitch
        bad = 0;
        use(corners, 'motion', r.before);
      } else {
        bad += 1;
        setAnchor({ state: bad >= 8 ? 'lost' : 'tracking', score: r.before });
        if (bad >= 8 && autoLockRef.current) { setH(null); setAutoLock(null); }       // the automatic lock lets go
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
      let tg = targets; let ids = lmIds;
      if (preset === 'landmarks') {
        if (!lmPick) { setMsg(isHe ? 'קודם בחר מהרשימה איזו נקודה אתה מסמן' : 'First choose which landmark'); return; }
        ids = taps.length === 0 ? [lmPick] : [...lmIds, lmPick];
        setLmIds(ids); setLmPick(null); setMsg('');
        tg = landmarkTargets(ids, pitch);
        if (ids.length === 4 && !calibrationUsable(tg)) {
          setTaps([]); setLmIds([]); setMarkers([]);
          setMsg(isHe ? '3 מהנקודות על אותו קו (למשל כולן על קו השער) — בחר 4 נקודות מפוזרות: גם רחוק וגם קרוב, גם קו וגם רחבה' : 'Three points on one line — choose spread-out points');
          return;
        }
      }
      const next = [...taps, [nx, ny]];
      const host = v.parentElement.getBoundingClientRect();
      setMarkers([...markers, { left: e.clientX - host.left, top: e.clientY - host.top }]);
      setTaps(next);
      if (next.length === 4) {
        const h = homography(next, tg);
        if (h) { cornersRef.current = next; setH(h); setStep(resumeStepRef.current || 'colors'); resumeStepRef.current = null; setMsg(''); setMarkers([]); } else { setTaps([]); setMarkers([]); setMsg('הנקודות לא יוצרות מגרש — נסה שוב'); }
      }
    } else if (step === 'colors') {
      const c = sampleColor(v, nx, ny, colorCtx);
      if (!c) return;
      // the kits were found automatically → a tap marks the REFEREE (the kits are tapped only on "by hand")
      if (!byTap && kits.A && kits.B) { setColors({ ...colors, ref: c }); setMsg(isHe ? 'השופט סומן' : 'The referee marked'); return; }
      if (!colors.A) { setByTap(true); setColors({ ...colors, A: c }); } else if (!colors.B) setColors({ ...colors, B: c });
      else { setColors({ ...colors, ref: c }); setMsg(isHe ? 'השופט סומן' : 'The referee marked'); }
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
  // the kits the owner SAW and CONFIRMED in the colours step are LOCKED for the game (the 12-10 benchmark: after "continue" the
  // re-learning drifted the dark kit to a pale grey for the whole of game 1's segment — 68 % of the team letters right)
  const goReady = () => { setAutoTeams(prev => (prev?.distinct ? { ...prev, locked: true } : prev)); trackerRef.current.reset(); readinessRef.current.reset(); setReadiness(null); setStep('ready'); };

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
    // the server only where a second look is still missing: an UNCLEAR flagged play without a VAR yet (≤ 8)
    let asked = 0;
    for (const d of flagged.slice(0, 15)) {
      const have = d.var || d.s.var;
      const need = !have && (d.s.confidence ?? 1) < 0.65 && asked < 8;
      if (need) asked += 1;
      deep.push({ ...d, var: have || (need ? await runVar(d.s) : null) });
    }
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
      test: marks.length ? { marks, suggestions: allSugRef.current, compare: (() => { const c = compareMarks(marks, allSugRef.current); return { score: c.score, matched: c.matched.map(x => ({ type: x.mark.type, vt: x.mark.vt, dt: x.dt })), missed: c.missed, extra: c.extra.map(x => ({ family: suggestionFamily(x), kind: x.kind, offence: x.offence, vt: x.vt })) }; })() } : null,
      suggestions: { confirmed: decided.filter(d => d.verdict === 'confirmed').length, rejected: decided.filter(d => d.verdict === 'rejected').length },
      deep: deep.map(d => ({ kind: d.s.kind, offence: d.s.offence || null, team: d.s.against || d.s.to, clock: d.s.clock, verdict: d.verdict, confidence: d.s.confidence, var: d.var ? { isFoul: d.var.isFoul ?? null, reason: d.var.reason || '' } : null })),
      log: match.log.map(e => ({ type: e.type, team: e.team, offence: e.offence || null, color: e.color || null, clock: e.clock ?? null, source: e.source, rejected: e.rejected || null })),
    };
    setReport(r);
    if (user) addDoc(collection(db, 'users', user.uid, 'games'), { ...r, date: serverTimestamp(), mode: 'assistant_referee' }).catch(() => {});
  }

  // the video's end = the end of the game (the latest finish(), set after each render)
  useEffect(() => { finishRef.current = finish; });
  useEffect(() => { askVarRef.current = askVar; });

  // ---------------- the UI ----------------
  const tapHint = step === 'calibrate' && preset === 'landmarks'
    ? (lmPick ? `הקש בתמונה על: ${landmarks.find(l => l.id === lmPick)?.he}` : `נקודה ${taps.length + 1} מתוך 4: בחר מהרשימה למטה נקודה שרואים בתמונה`)
    : step === 'calibrate'
    ? (isHe ? `הקש על נקודה ${taps.length + 1} מתוך 4: ${['השמאלית הרחוקה', 'הימנית הרחוקה', 'הימנית הקרובה', 'השמאלית הקרובה'][taps.length]} של ${preset === 'full' ? 'המגרש' : 'חצי המגרש'}` : `Tap point ${taps.length + 1} of 4`)
    : step === 'colors' && byTap && !colors.B ? (isHe ? `הקש על החולצה של שחקן מ${colors.A ? teams.B : teams.A}` : 'Tap a player’s shirt') : null;

  // the camera track → a JSON file on the device (for the two-phone analysis)
  function saveTrack() {
    const rec = trackRef.current; if (!rec) return;
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    const download = (obj, name) => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(obj)], { type: 'application/json' }));
      const a = document.createElement('a'); a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
    };
    // the system's suggestions + the referee's verdicts (no pictures) — what worked and what did not
    const pick = (x) => ({ id: x.id, t: x.t, vt: x.vt, kind: x.kind, offence: x.offence, restart: x.restart, to: x.to, against: x.against, card: x.card, confidence: x.confidence, note: x.note });
    const events = { suggestions: (allSugRef.current || []).map(pick), decided: decided.map(d => ({ id: d.s?.id, kind: d.s?.kind, offence: d.s?.offence, verdict: d.verdict })), live: live ? { role: linkRole, link: link.status, ...(liveRef.current ? { fusion: liveRef.current.stats(), teams: liveRef.current.teams() } : {}) } : null };
    const base = { savedAt: new Date().toISOString(), teams, video: fileUrl ? { name: initialFile?.name || null } : { live: true } };
    const tag = camMode === 'dual' ? `-phone${phoneNo}` : live ? (linkRole === 'primary' ? '-live-primary' : '-live-secondary') : '';
    download({ ...rec.toJSON(), ...base, events }, `camera-track${tag}-${stamp}.json`);
    // the primary also keeps what the SECONDARY sent (on the primary's clock — the two files re-analyse with no lag)
    if (live && linkRole === 'primary' && track2Ref.current?.size()) setTimeout(() => download({ ...track2Ref.current.toJSON(), ...base }, `camera-track-live-secondary-received-${stamp}.json`), 400);
  }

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
        {report.test && (
          <div className="bg-white rounded-xl shadow p-4 space-y-2 text-sm">
            <div className="font-bold">{'🧪'} {isHe ? 'השוואה לסימוני הבדיקה שלך' : 'Your test marks vs the system'}</div>
            <div>{isHe ? `המערכת זיהתה ${report.test.compare.matched.length} מתוך ${report.test.compare.matched.length + report.test.compare.missed.length} האירועים שסימנת (עד 4 ש׳ מהסימון) · ${report.test.compare.extra.length} הצעות של המערכת בלי סימון שלך` : ''}</div>
            {report.test.compare.missed.length > 0 && <div className="text-xs text-red-800">{isHe ? 'פוספסו: ' : 'Missed: '}{report.test.compare.missed.map(m => `${MARK_TYPES.find(x => x.id === m.type)?.he} ${fmtClock(m.vt)}`).join(' · ')}</div>}
            {report.test.compare.extra.length > 0 && <div className="text-xs text-amber-800">{isHe ? 'המערכת הציעה בלי סימון: ' : 'Extra: '}{report.test.compare.extra.map(x => `${MARK_TYPES.find(m => m.id === x.family)?.he || x.kind} ${fmtClock(x.vt ?? 0)}`).join(' · ')}</div>}
            {report.test.compare.matched.length > 0 && <div className="text-xs text-emerald-800">{isHe ? 'תואמו: ' : 'Matched: '}{report.test.compare.matched.map(x => `${MARK_TYPES.find(m => m.id === x.type)?.he} ${fmtClock(x.vt)} (${x.dt > 0 ? '+' : ''}${x.dt} ש׳)`).join(' · ')}</div>}
            <button onClick={() => { try { navigator.clipboard.writeText(JSON.stringify(report.test)); } catch { /* no clipboard */ } }} className="text-xs underline">{isHe ? '📋 העתק את הסימונים וההצעות (לשליחה לניתוח)' : 'Copy the marks + suggestions'}</button>
          </div>
        )}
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
        <div className="bg-white rounded-xl shadow p-4 space-y-2 text-sm">
          <div className="font-bold">{'🎥'} {isHe ? `מסלול המצלמה${camMode === 'dual' ? ` — טלפון ${phoneNo}` : ''}` : 'The camera track'}</div>
          <div className="text-xs text-gray-600">{isHe ? `${trackRef.current?.size() || 0} רגעים נשמרו · נעול על המגרש ${trackRef.current?.lockPct() ?? 0}% מהזמן (רק רגעים נעולים מאוחדים בין שני טלפונים). הקובץ משמש ל"ניתוח שני טלפונים" במסך מצב המשחק.` : ''}</div>
          <button onClick={saveTrack} className="w-full py-2 rounded-lg bg-indigo-700 text-white font-bold">{isHe ? '💾 שמור מסלול מצלמה' : 'Save the camera track'}</button>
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
            <div className="font-semibold">{isHe ? 'מצב צילום' : 'Filming'}</div>
            <div className="grid grid-cols-2 gap-2">
              {Object.entries(CAMERA_MODES).map(([id, m]) => (
                <button key={id} type="button" onClick={() => setCamMode(id)} className={`rounded-lg border px-2 py-1.5 text-xs font-semibold ${camMode === id ? 'border-emerald-700 bg-emerald-50 text-emerald-800' : 'bg-white'}`}>{m.he}</button>
              ))}
            </div>
            {camMode === 'dual' && (
              <div className="grid grid-cols-2 gap-2">
                <label htmlFor="ref-phone" className="text-xs">{isHe ? 'הסרטון הזה צולם ב' : 'This video is'}
                  <select id="ref-phone" value={phoneNo} onChange={e => { const n = Number(e.target.value); setPhoneNo(n); setPlacement(n === 1 ? 'near_centre' : 'far_centre'); }} className="w-full border rounded-lg px-2 py-1.5">
                    <option value={1}>{isHe ? 'טלפון 1' : 'Phone 1'}</option><option value={2}>{isHe ? 'טלפון 2' : 'Phone 2'}</option>
                  </select>
                </label>
                <label htmlFor="ref-place" className="text-xs">{isHe ? 'איפה הוא עמד' : 'Where it stood'}
                  <select id="ref-place" value={placement} onChange={e => setPlacement(e.target.value)} className="w-full border rounded-lg px-2 py-1.5">
                    {Object.entries(PLACEMENTS).filter(([id]) => (phoneNo === 1 ? id.startsWith('near') : true)).map(([id, pl]) => <option key={id} value={id}>{pl.he}</option>)}
                  </select>
                </label>
              </div>
            )}
            {live && (
              <div className="space-y-2 rounded-lg border border-indigo-200 bg-indigo-50 p-2">
                <div className="grid grid-cols-2 gap-2">
                  {[['primary', isHe ? 'טלפון ראשי — מאחד ושופט' : 'Primary'], ['secondary', isHe ? 'טלפון משני — שולח לראשי' : 'Secondary']].map(([r, l]) => (
                    <button key={r} type="button" onClick={() => { setLinkRole(r); setPlacement(r === 'primary' ? 'near_centre' : 'far_centre'); }} className={`rounded-lg border px-2 py-1.5 text-xs font-semibold ${linkRole === r ? 'border-indigo-700 bg-white text-indigo-800' : 'bg-white/60'}`}>{l}</button>
                  ))}
                </div>
                {linkRole === 'primary'
                  ? <div className="text-xs">{isHe ? 'קוד החיבור: ' : 'The code: '}<b className="text-lg tabular-nums tracking-widest">{linkCode}</b>{isHe ? ' — בטלפון השני: אותו חשבון → מצב משחק → "שני טלפונים בזמן אמת" → "טלפון משני" → הקוד הזה' : ''}</div>
                  : <label htmlFor="ref-join" className="text-xs block">{isHe ? 'הקוד מהטלפון הראשי (6 ספרות)' : 'The primary\'s code'}<input id="ref-join" inputMode="numeric" maxLength={6} value={joinCode} onChange={e => setJoinCode(e.target.value.replace(/\D/g, '').slice(0, 6))} className="w-full border rounded-lg px-2 py-1.5 text-lg tabular-nums tracking-widest" /></label>}
                <label htmlFor="ref-live-place" className="text-xs block">{isHe ? 'איפה הטלפון הזה עומד' : 'Where this phone stands'}
                  <select id="ref-live-place" value={placement} onChange={e => setPlacement(e.target.value)} className="w-full border rounded-lg px-2 py-1.5">
                    {Object.entries(PLACEMENTS).filter(([id]) => (linkRole === 'primary' ? id.startsWith('near') : true)).map(([id, pl]) => <option key={id} value={id}>{pl.he}</option>)}
                  </select>
                </label>
              </div>
            )}
            <ul className="text-xs text-gray-600 list-disc ps-4">{CAMERA_MODES[camMode].tips.map(t => <li key={t}>{t}</li>)}</ul>
            <div className="text-xs text-gray-600">{tripod ? (isHe ? '🔒 נעילת מגרש אוטומטית: בלי לסמן נקודות — המערכת מוצאת את השערים, הרחבות ועיגול האמצע ונועלת לבד; תראה במסך מתי נעול ומתי לא.' : 'Automatic pitch lock — no taps') : (isHe ? 'מצלמה שזזה: בלי נעילה אוטומטית (כמו קודם) — החלטות קו בכפתורים שלך או בכיול ידני.' : 'A moving camera: no automatic lock')}</div>
            <label htmlFor="ref-autolimb" className="flex items-center gap-2 text-xs">
              <input id="ref-autolimb" type="checkbox" checked={autoLimb} onChange={e => setAutoLimb(e.target.checked)} />
              {isHe ? 'הצעות אוטומטיות ליד בקב / בגדם ולמכת קב (ניסיוני — לבדיקה על הצילומים שלך)' : 'Automatic crutch / stump hand-pass and crutch-strike suggestions (experimental)'}
            </label>
          </div>
          <div className="rounded-lg bg-gray-50 p-2 text-sm space-y-1">
            <div className="font-semibold">{isHe ? 'מקור הווידאו' : 'The video source'}</div>
            <div className="text-xs text-gray-600">{fileUrl ? (isHe ? '🎞️ סרטון משחק נבחר — ינותח בדיוק כמו משחק חי, והדוח ייווצר בסוף הסרטון' : 'A game video') : (isHe ? '📷 המצלמה (משחק חי) — או בחר סרטון משחק מהמכשיר:' : 'The camera — or choose a game video:')}</div>
            <input id="ref-file" type="file" accept="video/*" onChange={e => { const f = e.target.files?.[0]; if (f) { stopCam(); setFileOn(false); setFileUrl(URL.createObjectURL(f)); } }} className="text-xs" />
          </div>
          <div className="flex gap-2">
            <button disabled={live && linkRole === 'secondary' && joinCode.length !== 6} onClick={() => setStep('colors')} className="flex-1 py-2.5 rounded-xl bg-emerald-700 text-white font-bold disabled:opacity-40">{isHe ? 'המשך' : 'Next'}</button>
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
            <canvas ref={overlayRef} className="absolute inset-0 w-full h-full pointer-events-none" style={{ visibility: followOn && ['ready', 'live'].includes(step) ? 'hidden' : 'visible' }} />
            {followOn && ['ready', 'live'].includes(step) && <canvas ref={followRef} className="absolute inset-0 w-full h-full pointer-events-none bg-black" />}
            {['ready', 'live'].includes(step) && (
              <button onClick={(e) => { e.stopPropagation(); setFollowOn(f => !f); }} onPointerDown={(e) => e.stopPropagation()} className="absolute bottom-2 left-2 text-xs font-bold rounded-full px-3 py-1 bg-black/70 text-white">{followOn ? (isHe ? '🎥 מעקב אוטומטי · פועל' : '🎥 Follow · on') : (isHe ? '🖼️ כל הפריים' : '🖼️ Full frame')}</button>
            )}
            {tapHint && <div className="absolute top-2 inset-x-2 text-center"><span className="bg-black/75 text-white text-sm font-semibold rounded-lg px-3 py-1.5 inline-block">{tapHint}</span></div>}
            {step === 'calibrate' && markers.map((m, i) => (
              <span key={i} className="absolute w-4 h-4 -ml-2 -mt-2 rounded-full bg-yellow-400 border-2 border-black pointer-events-none" style={{ left: m.left, top: m.top }} />
            ))}
          </div>
          {step === 'calibrate' && preset === 'landmarks' && (
            <div className="bg-white rounded-xl shadow p-3 space-y-2 text-sm">
              <div className="font-semibold">{isHe ? `נקודה ${taps.length + 1} מתוך 4 — מה רואים בתמונה? (בחר, ואז הקש עליה בווידאו)` : `Point ${taps.length + 1} of 4`}</div>
              <div className="text-xs text-gray-600">{isHe ? 'לא צריך לראות את כל המגרש: מספיקות 4 נקודות מפוזרות — למשל 2 פינות רחבה + נקודת הפנדל + פגישת הרחבה בקו השער. אחר כך המערכת עוקבת אחרי תנועת המצלמה והקווים לבד.' : ''}</div>
              <div className="flex flex-wrap gap-1.5">
                {landmarks.filter(l => !(taps.length ? lmIds : []).includes(l.id)).map(l => (
                  <button key={l.id} onClick={() => setLmPick(l.id)} className={`text-xs rounded-full px-2.5 py-1 border ${lmPick === l.id ? 'bg-emerald-700 text-white border-emerald-700' : 'bg-white'}`}>{l.he}</button>
                ))}
              </div>
            </div>
          )}
          {fileUrl && step !== 'setup' && vid.dur > 0 && (
            <div className="bg-white rounded-xl shadow px-3 py-2">
              <div className="text-xs text-gray-500 mb-1">{isHe ? 'ציר הזמן — אירועי המערכת (🤖), ההחלטות שלך (✓ / ✕) וסימוני הבדיקה (📍). לחיצה = קפיצה 5 שניות לפני.' : 'The timeline — click = jump 5 s before'}</div>
              <div className="relative h-7 bg-gray-100 rounded" dir="ltr">
                <div className="absolute top-0 bottom-0 w-0.5 bg-gray-900" style={{ left: `${(100 * vid.t) / vid.dur}%` }} />
                {[
                  ...decided.filter(d => d.s.vt != null).map(d => ({ vt: d.s.vt, kind: d.s.kind, label: `${KIND_TEXT[d.s.kind]?.(d.s, teams) || d.s.kind} — ${d.verdict === 'confirmed' ? '✓' : '✕'}`, color: d.verdict === 'confirmed' ? '#059669' : '#9ca3af', row: 0 })),
                  ...suggestions.filter(x => x.vt != null && x.kind !== 'manual').map(x => ({ vt: x.vt, label: `🤖 ${KIND_TEXT[x.kind]?.(x, teams) || x.kind}`, color: '#d97706', row: 0 })),
                  ...marks.map(m => ({ vt: m.vt, label: `📍 ${MARK_TYPES.find(t => t.id === m.type)?.he || m.type}`, color: '#7c3aed', row: 1 })),
                ].map((e, i) => (
                  <button key={i} title={`${fmtClock(e.vt)} · ${e.label}`} onClick={() => { const v = videoRef.current; if (v) v.currentTime = Math.max(0, e.vt - 5); }}
                    className="absolute w-2 h-3 rounded-sm -ml-1" style={{ left: `${(100 * e.vt) / vid.dur}%`, top: e.row ? 15 : 2, background: e.color }} />
                ))}
              </div>
            </div>
          )}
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
          {step === 'colors' && (
            <div className="bg-white rounded-xl shadow p-3 space-y-2 text-sm">
              {kits.A && kits.B ? (
                <>
                  <div className="flex items-center gap-3 flex-wrap">
                    <span className="font-semibold">{isHe ? 'הקבוצות שזוהו:' : 'The teams found:'}</span>
                    {['A', 'B'].map(t => <span key={t} className="flex items-center gap-1.5"><span className="w-5 h-5 rounded border" style={{ background: `rgb(${kits[t].r},${kits[t].g},${kits[t].b})` }} />{teams[t]}</span>)}
                    <button onClick={() => { setByTap(true); setColors(c => ({ ...c, A: kits.B, B: kits.A })); }} className="text-xs underline">{isHe ? '⇄ החלף' : 'Swap'}</button>
                  </div>
                  <div className="text-xs text-gray-500">{isHe ? 'בדוק בווידאו שהמסגרות בצבע הנכון. השופט לא חייב: אם הוא בתמונה — הקש עליו (רשות).' : 'Check the boxes on the video; tap the referee (optional).'}</div>
                  <button onClick={goReady} className="w-full py-2 rounded-xl bg-emerald-700 text-white font-bold">{isHe ? 'המשך' : 'Continue'}</button>
                </>
              ) : (
                <div className="text-gray-700">{isHe ? `🎨 מזהה את שתי הקבוצות לפי החולצות של שחקני השדה… (${autoTeams?.n || 0} דגימות) — הפעל את הווידאו על מהלך עם כמה שחקנים` : 'Finding the two teams…'}</div>
              )}
              <details className="text-xs text-gray-500">
                <summary className="cursor-pointer">{isHe ? 'אפשרויות מתקדמות (רשות)' : 'Advanced (optional)'}</summary>
                <div className="mt-1.5 space-y-1">
                  <button onClick={() => { setByTap(true); setColors({ A: null, B: null, ref: null }); }} className="underline">{isHe ? 'לסמן את צבעי הקבוצות ידנית (הקשה על חולצה)' : 'Tap the kits by hand'}</button>
                  <div><button onClick={() => { resumeStepRef.current = 'colors'; setPreset('landmarks'); setTaps([]); setLmIds([]); setLmPick(null); setMarkers([]); setStep('calibrate'); }} className="underline">{isHe ? 'כיול קווי מגרש (מפעיל חוץ / קרן / בעיטת שער / גול) — 4 נקודות שרואים' : 'A lines calibration (turns on the out / corner / goal rules)'}</button></div>
                </div>
              </details>
            </div>
          )}
          {calibBad && step !== 'setup' && step !== 'calibrate' && (
            <div className="text-xs rounded-lg px-3 py-1.5 bg-red-50 text-red-800">
              {isHe ? '🧭 הכיול לא מתאים לתמונה — רוב השחקנים יוצאים "מחוץ למגרש". בינתיים הזיהוי ממשיך בלי סינון המגרש (החלטות חוץ/קרן לא אמינות). כייל שוב על 4 נקודות שרואים בבירור.' : 'The calibration does not fit the frame — calibrate again.'}
              <button onClick={() => { resumeStepRef.current = step; setTaps([]); setLmIds([]); setLmPick(null); setMarkers([]); setAnchor(null); setCalibBad(false); setStep('calibrate'); }} className="mr-2 underline font-bold">{isHe ? 'כייל שוב' : 'Recalibrate'}</button>
            </div>
          )}
          {H && step !== 'setup' && step !== 'calibrate' && anchor && (
            <div className={`text-xs rounded-lg px-3 py-1.5 ${anchor.state === 'lost' ? 'bg-red-50 text-red-800' : 'text-gray-500'}`}>
              {anchor.state === 'lost'
                ? (isHe ? '🧭 המגרש אבד — המצלמה קפצה (חיתוך / הילוך חוזר) או שאין בתמונה קווים ותנועה. כייל שוב על 4 נקודות שרואים.' : '🧭 The pitch is lost — calibrate again.')
                : (isHe ? `🧭 עיגון המגרש: ${anchor.state === 'landmarks' ? 'ננעל עכשיו לפי נקודות העוגן' : anchor.state === 'locked' ? 'נעול על הקווים' : anchor.state === 'motion' ? 'עוקב אחרי תנועת המצלמה (אין קווים בפריים)' : 'עוקב אחרי תנועת המצלמה + הקווים'}${Number.isFinite(anchor.score) ? ` (סטייה ${anchor.score.toFixed(1)} פיקס׳)` : ''}` : `🧭 Pitch anchor: ${anchor.state} (${anchor.score.toFixed(1)} px)`)}
              {anchor.state === 'lost' && <button onClick={() => { resumeStepRef.current = step; setTaps([]); setLmIds([]); setLmPick(null); setMarkers([]); setAnchor(null); setStep('calibrate'); }} className="mr-2 underline font-bold">{isHe ? 'כייל שוב' : 'Recalibrate'}</button>}
            </div>
          )}
          {['ready', 'live'].includes(step) && (
            <div className="text-xs text-gray-600">{H
              ? (autoLock
                ? (isHe ? `🔒 המגרש נעול אוטומטית${autoLock.how === 'confirmed' ? ' (אושר בשני מבטים)' : ''} לפי ${autoLock.n} נקודות עוגן (השער ה${autoLock.end === 'left' ? 'שמאלי' : 'ימני'} בצד הזה, סטייה ${autoLock.error.toFixed(1)} מ׳) — חוץ / קרן / בעיטת שער / גול פעילים · שוער מחוץ לרחבה: רק בכיול ידני · נעול ${lockPct}% מהזמן` : 'Pitch locked automatically')
                : (isHe ? '📐 קווי המגרש מכוילים — כל ההחלטות פעילות (כולל חוץ, קרן, בעיטת שער וגול)' : 'Pitch lines calibrated — all the rules on'))
              : tripod
                ? (isHe ? `🔓 אין נעילת מגרש כרגע — מחפש שערים, רחבות ועיגול אמצע (צריך לראות לפחות 5 נקודות עוגן). עד הנעילה: נגיעות ועבירות בלבד; חוץ / קרן / בעיטת שער / גול נדלקים לבד כשהמגרש ננעל.${lockPct ? ` נעול ${lockPct}% מהזמן עד עכשיו.` : ''}` : 'No pitch lock yet — searching; the line rules turn on when it locks')
              : (isHe ? `📐 אוטומטי: נגיעות ושליטה בכדור, עבירות${groundOk ? '' : ' (לומד את קנה המידה מהשחקנים…)'} · חוץ / קרן / בעיטת שער / גול / יד בקב — בכפתורים שלך (ההחלטות האוטומטיות על קווים כבויות: לא אמינות בצילום שזז) · VAR — רק כשאתה מבקש` : 'Automatic: touches, fouls · the line calls and the crutch hand-pass: your buttons · the VAR: on request')}</div>
          )}
          {live && step !== 'setup' && (
            <div className={`rounded-lg border px-3 py-2 text-xs space-y-1 ${link.status === 'connected' && linkInfo?.state !== 'stale' ? 'bg-emerald-50 border-emerald-200' : ['disconnected', 'failed'].includes(link.status) ? 'bg-red-50 border-red-200' : 'bg-amber-50 border-amber-200'}`}>
              <div className="font-bold">{'📡'} {isHe ? `שני טלפונים בזמן אמת — ${linkRole === 'primary' ? 'הטלפון הראשי (מאחד ושופט)' : 'הטלפון המשני (שולח לראשי)'}` : 'Two phones live'}</div>
              {linkRole === 'primary' && ['waiting', 'idle'].includes(link.status) && <div>{isHe ? 'קוד החיבור: ' : 'Code: '}<b className="text-base tabular-nums tracking-widest">{linkCode}</b>{isHe ? ' — הקלד אותו בטלפון השני' : ''}</div>}
              <div>{isHe ? ({ idle: '⏳ מתחיל…', waiting: '⏳ ממתין לטלפון השני…', connecting: '🔄 מתחבר…', connected: linkRole === 'secondary' ? '✅ מחובר לטלפון הראשי — שולח אליו' : linkInfo?.state === 'stale' ? '⚠️ לא מגיעים נתונים מהטלפון השני (נסגר / נתקע / עוד לא בשלב המשחק) — ממשיך עם הטלפון הזה בלבד' : (linkInfo?.state === 'none' ? '✅ מחובר — ממתין לנתונים הראשונים…' : '✅ הטלפון השני מחובר ושולח'), disconnected: '❌ הטלפון השני מנותק — ממשיך עם הטלפון הזה בלבד', failed: '❌ החיבור נכשל' }[link.status] || link.status) : link.status}</div>
              {linkRole === 'primary' && linkInfo && (
                <div>{isHe ? `צד 1 (הטלפון הזה): ${H ? '🔒 נעול' : '🔓 לא נעול'} · צד 2: ${linkInfo.remoteLock == null ? '—' : linkInfo.remoteLock ? '🔒 נעול' : '🔓 לא נעול'} · שעון: ${linkInfo.rtt != null ? `מסונכרן (±${Math.round(linkInfo.rtt / 2)} מ״ש)` : 'מסתנכרן…'} · קבוצות: ${linkInfo.teams?.n ? `${linkInfo.teams.swapped ? 'האותיות של צד 2 הוחלפו' : 'מיושרות'} (${linkInfo.teams.agree}% התאמה)` : 'עוד לא נבדק'}${linkInfo.stats ? ` · ${linkInfo.stats.fused} רגעים אוחדו, הכדור הגיע רק מצד 2 ב-${linkInfo.stats.remoteOnlyBall}` : ''}${!H ? ' · האיחוד מחכה לנעילה של הטלפון הזה' : ''}` : ''}</div>
              )}
              {linkRole === 'secondary' && <div>{isHe ? `הצד הזה: ${H ? '🔒 נעול' : '🔓 לא נעול'} · ההחלטות מוצגות בטלפון הראשי` : ''}</div>}
              {link.transport && <div>{link.transport === 'direct' ? (isHe ? '🔗 חיבור ישיר בין המכשירים' : 'Direct link') : (isHe ? '🛰️ חיבור דרך השרת של האפליקציה (החיבור הישיר נחסם) — ההחלטות מתעכבות ~1.5 ש׳ כדי לאחד את שני הצדדים' : 'Through the app\'s server')}</div>}
              {link.reason && <div className="text-amber-900">{isHe ? `סיבת הכשל של החיבור הישיר: ${link.reason}` : link.reason}</div>}
              {linkRole === 'primary' && linkInfo?.stats && (
                <div className="text-gray-700">{isHe ? `📥 העברת נתונים: התקבלו ${linkInfo.stats.received} מסגרות${linkInfo.stats.latencyMs != null ? ` · עיכוב ~${linkInfo.stats.latencyMs} מ״ש` : ''} · במסגרת האחרונה: ${linkInfo.stats.lastPlayers} שחקנים, כדור ${linkInfo.stats.lastBall ? 'כן' : 'לא'}, ${linkInfo.stats.lastLock ? '🔒' : '🔓'} (ההעברה נבדקת גם בלי נעילה; האיחוד להחלטות — רק כששני הצדדים 🔒; לבדיקת איחוד כשהנעילה האוטומטית לא תופסת: "כיול קווי מגרש" ידני בכל מכשיר)` : ''}</div>
              )}
              {linkRole === 'secondary' && link.status === 'connected' && <div className="text-gray-700">{isHe ? `📤 נשלחו ${sentRef.current} מסגרות לטלפון הראשי (ההעברה עובדת גם בלי נעילה וגם על מעבד)` : ''}</div>}
              {link.error && <div className="text-red-700">{link.error}</div>}
              <div className="flex flex-wrap gap-3">
                {link.transport !== 'relay' && link.status !== 'idle' && <button onClick={link.useRelay} className="underline font-bold">{isHe ? '🛰️ חבר דרך השרת' : 'Use the relay'}</button>}
                {['disconnected', 'failed'].includes(link.status) && <button onClick={link.reconnect} className="underline font-bold">{isHe ? 'התחבר מחדש' : 'Reconnect'}</button>}
              </div>
              {link.diag?.steps?.length > 0 && (
                <details><summary className="cursor-pointer text-gray-500">{isHe ? 'פרטי החיבור (לאבחון)' : 'Connection details'}</summary>
                  <div className="font-mono text-[11px] text-gray-600" dir="rtl">{link.diag.steps.map((x, i) => <div key={i}>{x}</div>)}</div>
                </details>
              )}
            </div>
          )}
          {step !== 'setup' && (
            <details className="text-xs text-gray-500">
              <summary className="cursor-pointer">{isHe ? 'ⓘ מצב הזיהוי' : 'Detection status'}</summary>
            <div className="text-xs text-gray-500">
              {ballInfo
                ? (isHe
                  ? `⚽ כדור: ${ballInfo.mode === 'track' ? 'עוקב (חלון סביב הכדור)' : 'מחפש בכל התמונה'} · ${ballInfo.ms ? Math.round(ballInfo.ms) : '…'} מ״ש לזיהוי · ${ballInfo.fps.toFixed(1)} זיהויים בשנייה · ${ballInfo.backend === 'webgpu' ? 'WebGPU' : 'מעבד (איטי)'}`
                  : `⚽ Ball: ${ballInfo.mode} · ${ballInfo.ms ? Math.round(ballInfo.ms) : '…'} ms · ${ballInfo.fps.toFixed(1)} / s · ${ballInfo.backend}`)
                : ballTracker.unsupported
                  ? (isHe ? '⚽ זיהוי הכדור כבוי — המודל לא נטען במכשיר הזה' : '⚽ Ball detection off — the model did not load')
                  : (isHe ? '⚽ מודל הכדור נטען…' : '⚽ Ball model loading…')}
            </div>
            {crutchInfo && <div>{isHe ? `🦯 זיהוי קביים פעיל (${crutchInfo.ms ? Math.round(crutchInfo.ms) : '…'} מ״ש לפריים)` : `🦯 Crutch detector on`}</div>}
            </details>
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
                      {s.autoVar && <div className="text-xs text-indigo-700">{isHe ? '🎥 מהלך לא ברור — נשלח לבדיקת VAR אוטומטית' : 'Unclear — sent to the VAR automatically'}</div>}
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
            {/* 🦯 a crutch hand-pass — the referee's own call (the automatic crutch suggestions are off) */}
            <div className="grid grid-cols-2 gap-1.5 text-sm">
              {['A', 'B'].map(t => (
                <div key={`ch${t}`} className="flex gap-1">
                  <button onClick={() => manual({ type: 'foul', team: t, offence: 'crutch_handball', restart: 'DFK' })} className="flex-1 px-2 py-1.5 rounded-lg border border-amber-500 bg-amber-50 font-semibold">{'🦯'} {isHe ? `יד בקב — ${teams[t]}` : `Crutch hand-pass ${teams[t]}`}</button>
                  <button onClick={() => { manual({ type: 'foul', team: t, offence: 'crutch_handball', restart: 'PK' }); manual({ type: 'penalty', team: t === 'A' ? 'B' : 'A' }); }} className="px-2 py-1.5 rounded-lg border border-red-500 bg-red-50 text-xs font-semibold" title={isHe ? 'ברחבה שלהם → פנדל' : 'In their area → penalty'}>{isHe ? 'ברחבה' : 'in area'}</button>
                </div>
              ))}
            </div>
            <button onClick={manualVar} className="w-full py-2.5 rounded-lg bg-indigo-700 text-white font-bold">{'🎥'} {isHe ? 'VAR — הילוך חוזר + בדיקה של 4 השניות האחרונות' : 'VAR — replay + review the last 4 s'}</button>
            {/* 🧪 THE TEST MARKS (owner 2026-12-06): what REALLY happened, marked while the video plays — compared with
                the system's suggestions in the report; they never change the match */}
            <div className="rounded-lg border border-dashed border-violet-400 bg-violet-50 p-2 space-y-1.5">
              <div className="text-xs font-bold text-violet-900">{isHe ? '🧪 סימוני בדיקה — מה באמת קרה כאן (לא משנה את המשחק; משווה בדוח למה שהמערכת זיהתה)' : '🧪 Test marks — what really happened (compared in the report)'}</div>
              <div className="flex flex-wrap gap-1.5">
                {MARK_TYPES.map(mt => (
                  <button key={mt.id} onClick={() => { const v = videoRef.current; setMarks(m => [...m, { type: mt.id, vt: fileUrl && v ? Math.round(v.currentTime * 10) / 10 : clockRef.current, clock: clockRef.current }]); }}
                    className="text-xs rounded-full px-2.5 py-1 border border-violet-300 bg-white">{'📍'} {mt.he}</button>
                ))}
                {marks.length > 0 && <button onClick={() => setMarks(m => m.slice(0, -1))} className="text-xs underline text-violet-800">{isHe ? `בטל סימון אחרון (${marks.length})` : 'Undo mark'}</button>}
              </div>
            </div>
            <details className="rounded-lg border border-dashed border-gray-300 p-2">
              <summary className="text-xs font-bold text-gray-600 cursor-pointer">{isHe ? '🧪 כלי בדיקה ולמידה — החלטות ידניות (לא חלק מהשיפוט האוטומטי)' : '🧪 Test tools — manual decisions (not part of the automatic referee)'}</summary>
              <div className="text-xs text-gray-500 my-1.5">{isHe ? 'המערכת מזהה ומציעה את האירועים לבד. הכפתורים כאן נועדו לבדיקות שלנו ולתיקון ידני — לא להחליף את השיפוט האוטומטי.' : ''}</div>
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
            </details>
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
