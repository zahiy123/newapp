import { useRef, useState, useCallback, useEffect } from 'react';
import { rfdetrInput, decodeRfdetr } from '../engine/detection/rfdetrDecode';

// THE CRUTCH DETECTOR (owner, 2026-12-01) — an RF-DETR Nano (Apache 2.0) trained on the owner's own data: his
// crutch dataset (completed by hand in makesense) + 400 frames of his amputee-football games, int8.
// The fair test on a game it never saw (384 input, threshold 0.5): ~96 % of its boxes are real crutches, it finds
// about half the crutches per frame. It is slow in a browser (~0.4 s / frame on one CPU thread; WebGPU much faster),
// so it runs in its OWN loop — one frame at a time, never blocking the pose — and the referee uses it to CONFIRM who
// is on crutches (engine/game/crutchFusion.js), not to track every frame.
const MODEL_PATH = '/models/crutch_rfdetr_q.onnx';
const SIZE = 384;
const THRESHOLD = 0.5;
const MIN_INTERVAL_MS = 250;     // at most ~4 detections a second, even on a fast device

let ortModule = null;

export function useCrutchDetection() {
  const sessionRef = useRef(null);
  const canvasRef = useRef(null);
  const boxesRef = useRef([]);                 // [{ x, y, w, h, score, t }] — the latest detection (the box centre, normalized)
  const runningRef = useRef(false);
  const timerRef = useRef(null);
  const [ready, setReady] = useState(false);
  const msRef = useRef(null);                  // the last inference time (ms) — shown in the diagnostics

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (!ortModule) {
          ortModule = await import('onnxruntime-web');
          ortModule.env.logLevel = 'error';
        }
        const probe = await fetch(MODEL_PATH, { method: 'HEAD' });
        if (!probe.ok || (probe.headers.get('content-type') || '').includes('text/html')) return;
        const session = await ortModule.InferenceSession.create(MODEL_PATH, { executionProviders: ['webgpu', 'wasm'] });
        if (cancelled) { session.release(); return; }
        canvasRef.current = document.createElement('canvas');
        canvasRef.current.width = SIZE; canvasRef.current.height = SIZE;
        sessionRef.current = session;
        console.log('[Crutch] ready:', MODEL_PATH);
        setReady(true);
      } catch (e) {
        console.warn('[Crutch] no crutch model on this device — the pose estimate only', e?.message || e);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const detectOnce = useCallback(async (video) => {
    const session = sessionRef.current; const canvas = canvasRef.current;
    if (!session || !canvas || !video || video.readyState < 2) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(video, 0, 0, SIZE, SIZE);
    const { data } = ctx.getImageData(0, 0, SIZE, SIZE);
    const t = performance.now();
    const res = await session.run({ [session.inputNames[0]]: new ortModule.Tensor('float32', rfdetrInput(data, SIZE), [1, 3, SIZE, SIZE]) });
    msRef.current = performance.now() - t;
    const dets = res.dets; const labels = res.labels;
    boxesRef.current = decodeRfdetr(dets.data, labels.data, { queries: dets.dims[1], numClasses: 1, threshold: THRESHOLD })
      .map(d => ({ x: d.x, y: d.y, w: d.w, h: d.h, score: d.score, t: performance.now() }));
  }, []);

  // its own loop: the next detection starts only after the previous one ended (never a queue of frames)
  const startLoop = useCallback((video) => {
    if (!sessionRef.current || runningRef.current) return;
    runningRef.current = true;
    const tick = async () => {
      if (!runningRef.current) return;
      const t0 = performance.now();
      try { await detectOnce(video); } catch { /* a dropped frame */ }
      if (!runningRef.current) return;
      timerRef.current = setTimeout(tick, Math.max(0, MIN_INTERVAL_MS - (performance.now() - t0)));
    };
    tick();
  }, [detectOnce]);

  const stopLoop = useCallback(() => {
    runningRef.current = false;
    if (timerRef.current) clearTimeout(timerRef.current);
    boxesRef.current = [];
  }, []);

  useEffect(() => () => { runningRef.current = false; if (timerRef.current) clearTimeout(timerRef.current); sessionRef.current?.release(); }, []);

  const getCrutches = useCallback(() => boxesRef.current, []);
  const isRunning = useCallback(() => runningRef.current && !!sessionRef.current, []);
  const lastMs = useCallback(() => msRef.current, []);

  return { ready, startLoop, stopLoop, getCrutches, isRunning, lastMs };
}
