import { useRef, useState, useCallback, useEffect } from 'react';
import { rfdetrInput, decodeRfdetr } from '../engine/detection/rfdetrDecode';
import { createDetectorSession, runExclusive, queueLoad, nowMs } from './detectorSession';

// ONE RF-DETR BOX DETECTOR on the whole frame, in its OWN loop (one frame at a time, through the shared run queue
// of detectorSession.js — never two inferences at once, never blocking the page). WebGPU only (detectorSession.js);
// no WebGPU → `unsupported`. getBoxes() → [{ x, y, w, h, score, t }] (the box centre + size, 0–1 of the frame).
//   model     — the model file's name under MODEL_BASE (8-bit weights; local, kept on the device)
//   size      — its square input
//   classId   — the class to keep (the logit column: 0 for a one-class model, 1 = 'person' in the COCO model), or a
//               LIST of classes (a multi-class model — each box carries its classId)
//   threshold — the score
//   priority  — 'normal' | 'low': the ADAPTIVE CADENCE — when runs wait for their turn (a weak GPU), a normal
//               detector pauses ~1× the wait between its runs, a low one ~3× (the ball, its own loop, keeps its rate)
export function useBoxDetector({ model, size, classId = 0, threshold = 0.5, minIntervalMs = 0, priority = 'normal', name = 'Detector', enabled = true }) {
  const sessionRef = useRef(null);
  const ortRef = useRef(null);
  const canvasRef = useRef(null);
  const boxesRef = useRef([]);
  const runningRef = useRef(false);
  const timerRef = useRef(null);
  const msRef = useRef(null);
  const cpuRef = useRef(false);        // the CPU fallback: the ball gets the processor first (see the loop)
  const [ready, setReady] = useState(false);
  const [unsupported, setUnsupported] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!enabled) return;                          // (a model the screen does not use is not even downloaded)
      const got = await createDetectorSession(model);
      if (!got || cancelled) { got?.session?.release(); return; }
      if (got.unsupported) { setUnsupported(true); return; }
      ortRef.current = got.ort;
      canvasRef.current = document.createElement('canvas');
      canvasRef.current.width = size; canvasRef.current.height = size;
      sessionRef.current = got.session;
      cpuRef.current = got.backend === 'cpu';
      console.log(`[${name}] ready (${got.backend})`);
      setReady(true);
    })();
    return () => { cancelled = true; };
  }, [model, size, name, enabled]);

  const detectOnce = useCallback(async (video) => {
    const session = sessionRef.current; const canvas = canvasRef.current; const ort = ortRef.current;
    if (!session || !canvas || !ort || !video || video.readyState < 2) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const tFrame = nowMs();                                  // the frame's time (the analysis clock)
    ctx.drawImage(video, 0, 0, size, size);
    const input = new ort.Tensor('float32', rfdetrInput(ctx.getImageData(0, 0, size, size).data, size), [1, 3, size, size]);
    const t = performance.now();
    const res = await runExclusive(() => session.run({ [session.inputNames[0]]: input }));
    msRef.current = performance.now() - t;
    boxesRef.current = decodeRfdetr(res.dets.data, res.labels.data, { queries: res.dets.dims[1], numClasses: 1e6, threshold })
      .filter(d => (Array.isArray(classId) ? classId.includes(d.classId) : d.classId === classId))
      .map(d => ({ x: d.x, y: d.y, w: d.w, h: d.h, score: d.score, t: tFrame, classId: d.classId }));
  }, [size, classId, threshold]);

  const startLoop = useCallback((video) => {
    if (!sessionRef.current || runningRef.current) return;
    runningRef.current = true;
    const tick = async () => {
      if (!runningRef.current) return;
      const t0 = performance.now();
      try { await detectOnce(video); } catch { /* a dropped frame */ }
      const back = queueLoad().waitMs * (priority === 'low' ? 3 : 1);           // the adaptive cadence
      // on the CPU (one slow worker for all the models) the players / crutches run every ~6 s — the ball keeps most turns
      const floor = cpuRef.current ? Math.max(minIntervalMs, 6000) : minIntervalMs;
      if (runningRef.current) timerRef.current = setTimeout(tick, Math.max(0, Math.max(floor, back) - (performance.now() - t0)));
    };
    tick();
  }, [detectOnce, minIntervalMs, priority]);

  const stopLoop = useCallback(() => {
    runningRef.current = false;
    if (timerRef.current) clearTimeout(timerRef.current);
    boxesRef.current = [];
  }, []);

  useEffect(() => () => { runningRef.current = false; if (timerRef.current) clearTimeout(timerRef.current); sessionRef.current?.release(); }, []);

  const getBoxes = useCallback(() => boxesRef.current, []);
  const isRunning = useCallback(() => runningRef.current && !!sessionRef.current, []);
  const lastMs = useCallback(() => msRef.current, []);

  return { ready, unsupported, startLoop, stopLoop, getBoxes, isRunning, lastMs };
}
