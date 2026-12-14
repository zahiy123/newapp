import { useRef, useState, useCallback, useEffect } from 'react';
import { rfdetrInput, decodeRfdetr } from '../engine/detection/rfdetrDecode';
import { createBallTracker } from '../engine/detection/ballTracker';
import { createDetectorSession, runExclusive, nowMs } from './detectorSession';

// THE BALL for the assistant referee (owner 2026-12-03) — the RF-DETR ball model (Apache 2.0) trained on the
// owner's own labelled game frames + his broadcast ball set, at 640 (the ball in a wide shot is ~9 px).
// The fair test on a game it never saw (game 3, threshold 0.6): ~90 % of its balls are real, ~2 of 3 balls found
// (the old soccer YOLO: ~1 of 8). It runs in its OWN loop (one frame at a time, on WebGPU only — detectorSession.js — never blocking the
// pose) through the smart tracker (engine/detection/ballTracker.js): the whole frame until the ball is found, then
// a window around where the ball should be; the referee's pitch filter drops every "ball" off the pitch.
// getBallData() keeps the old hook's shape ({ detected, x, y, w, h, confidence }) so the referee code is unchanged.
// the 8-bit-weights file through the WebGPU build of onnxruntime (detectorSession.js) — no WebGPU → it does not run
const MODEL = 'ball_rfdetr_gpu.onnx';      // under MODEL_BASE (detectorSession.js) — local, kept on the device
const SIZE = 640;
// THE FAST TRACK MODEL (owner 2026-12-13, ball step 1): the same weights exported at 384, used on a SMALL crop (≤ 0.4 of the
// frame) around the tracked ball — the ball is enlarged ~2× like the 640 model sees it on a 0.6 crop. On the owner's 145
// labelled balls: 65 % found at 98 % precision (the 640 on a 0.45 crop: 68 % at 93 %) in ~40 % of the time — the ball runs
// ~2.5× as often while tracked (less lag, a lighter GPU: phones too). A bigger window / the search → the 640 model.
const MODEL_FAST = 'ball_rfdetr_384_gpu.onnx';
const SIZE_FAST = 384;
const FAST_MAX_REGION = 0.4;
const THRESHOLD_FAST = 0.3;
const THRESHOLD_TILE = 0.7;
const THRESHOLD = 0.6;

let ortModule = null;

export function useBallTracker({ windowFrac = 0.6 } = {}) {
  const sessionRef = useRef(null);
  const canvasRef = useRef(null);
  const fastRef = useRef(null);              // { session, canvas } — the 384 track model (optional)
  const trackerRef = useRef(createBallTracker({ windowFrac, threshold: THRESHOLD }));
  const validRef = useRef(null);             // the pitch filter: (x, yGround) → boolean (set by the referee)
  const ctxRef = useRef(null);               // () → { players, cam } — the scene for the active-ball priority
  const runningRef = useRef(false);
  const timerRef = useRef(null);
  const statsRef = useRef({ ms: null, runs: 0, since: 0, mode: 'search', backend: null });
  const [ready, setReady] = useState(false);
  const [unsupported, setUnsupported] = useState(false);   // no WebGPU on this device → the model does not run

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const got = await createDetectorSession(MODEL);
        if (!got) return;
        if (got.unsupported) { if (!cancelled) setUnsupported(true); return; }
        ortModule = got.ort;
        const { session, backend } = got;
        if (cancelled) { session.release(); return; }
        canvasRef.current = document.createElement('canvas');
        canvasRef.current.width = SIZE; canvasRef.current.height = SIZE;
        sessionRef.current = session;
        statsRef.current.backend = backend;
        // the CPU fallback: a result arrives ~0.5 s of video after its frame (slow motion) — keep it reported longer
        if (backend === 'cpu') trackerRef.current = createBallTracker({ windowFrac, threshold: THRESHOLD, staleMs: 1500 });
        console.log(`[Ball] ready (${backend})`);
        setReady(true);
        // the fast track model — WebGPU only (on the CPU fallback one model is enough); missing → the 640 does it all
        if (backend === 'webgpu') {
          const f = await createDetectorSession(MODEL_FAST);
          if (f?.session && !cancelled) { const c = document.createElement('canvas'); c.width = SIZE_FAST; c.height = SIZE_FAST; fastRef.current = { session: f.session, canvas: c }; console.log('[Ball] fast track model ready'); }
        }
      } catch (e) {
        console.warn('[Ball] no ball model on this device', e?.message || e);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const runOnce = useCallback(async (video) => {
    const session = sessionRef.current; const canvas = canvasRef.current;
    if (!session || !canvas || !video || video.readyState < 2 || !video.videoWidth) return;
    const vw = video.videoWidth; const vh = video.videoHeight;
    let fast = false;
    // the frame is taken WHEN THE BALL'S TURN COMES in the shared GPU queue (12-13 benchmark: taken before the wait, every
    // detection was hundreds of ms old when used)
    let t = 0; let region = null; let t0 = 0;
    const res = await runExclusive(() => {
      t = nowMs();                                           // the frame's time (captured now — stamped with it)
      region = trackerRef.current.nextRegion(t);
      fast = !!fastRef.current && region.mode === 'track' && region.w <= FAST_MAX_REGION;
      const sess = fast ? fastRef.current.session : session; const cv = fast ? fastRef.current.canvas : canvas; const R = fast ? SIZE_FAST : SIZE;
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      // the region of the video → the model's square input (the whole frame is squeezed exactly like in training)
      ctx.drawImage(video, region.x * vw, region.y * vh, region.w * vw, region.h * vh, 0, 0, R, R);
      const { data } = ctx.getImageData(0, 0, R, R);
      t0 = performance.now();
      const input = new ortModule.Tensor('float32', rfdetrInput(data, R), [1, 3, R, R]);
      return sess.run({ [sess.inputNames[0]]: input });
    });
    const s = statsRef.current;
    s.ms = performance.now() - t0; s.runs += 1;
    // (decoded from 0.3 for the diagnostics — the tracker itself keeps only ≥ its threshold)
    const dets = decodeRfdetr(res.dets.data, res.labels.data, { queries: res.dets.dims[1], numClasses: 1, threshold: typeof window !== 'undefined' && window.__BALL_DEBUG ? 0.25 : (fast ? THRESHOLD_FAST : region.tile ? THRESHOLD_TILE : THRESHOLD) })
      .map(d => ({ x: d.x, y: d.y, w: d.w, h: d.h, score: d.score }));
    if (ctxRef.current) trackerRef.current.setContext(ctxRef.current());
    // (a search TILE: 0.7 — the benchmark's 92 % precision point)
    trackerRef.current.update(region, dets, t, validRef.current, { threshold: fast ? THRESHOLD_FAST : region.tile ? THRESHOLD_TILE : THRESHOLD, strong: !fast });
    s.fast = fast;
    if (typeof window !== 'undefined' && window.__BALL_DEBUG) { const w = trackerRef.current.lastWhy(); if (w) window.__BALL_DEBUG.push({ t: Math.round(w.t), m: w.mode, reg: [w.region.x, w.region.y, w.region.w].map(v => +v.toFixed(3)), f: fast ? 1 : 0, c: w.why.map(q => [+q.x.toFixed(4), +q.y.toFixed(4), +q.s.toFixed(2), q.r]) }); }
    s.mode = trackerRef.current.mode();
  }, []);

  const startLoop = useCallback((video) => {
    if (!sessionRef.current || runningRef.current) return;
    runningRef.current = true;
    statsRef.current.runs = 0; statsRef.current.since = performance.now();
    trackerRef.current.reset();
    const tick = async () => {
      if (!runningRef.current) return;
      try { await runOnce(video); } catch { /* a dropped frame */ }
      if (runningRef.current) timerRef.current = setTimeout(tick, 0);    // the next frame right away — one at a time
    };
    tick();
  }, [runOnce]);

  const stopLoop = useCallback(() => {
    runningRef.current = false;
    if (timerRef.current) clearTimeout(timerRef.current);
    trackerRef.current.reset();
  }, []);

  useEffect(() => () => { runningRef.current = false; if (timerRef.current) clearTimeout(timerRef.current); sessionRef.current?.release(); fastRef.current?.session?.release(); }, []);

  /** The ball now, in the old hook's shape (x, y = the box centre, normalized). */
  const getBallData = useCallback(() => {
    const b = trackerRef.current.current(nowMs());
    return b ? { detected: true, x: b.x, y: b.y, w: b.w, h: b.h, confidence: b.score, age: b.age, vx: b.vx, vy: b.vy } : { detected: false };
  }, []);
  /** The pitch filter: fn(x, yGround) → true when the point is on (or just off) the calibrated pitch. */
  const setValidator = useCallback((fn) => { validRef.current = fn; }, []);
  /** The scene source for the ACTIVE ball's priority (step 2): fn() → { players: [{ x, y (feet), h }], cam }. */
  const setContextSource = useCallback((fn) => { ctxRef.current = fn; }, []);
  /** For the live diagnostics: ms per run, runs per second, the mode, the backend. */
  const getStats = useCallback(() => {
    const s = statsRef.current;
    const secs = (performance.now() - s.since) / 1000;
    return { ms: s.ms, fps: secs > 0 ? s.runs / secs : 0, mode: s.mode, backend: s.backend };
  }, []);

  return { ready, unsupported, startLoop, stopLoop, getBallData, setValidator, setContextSource, getStats };
}
