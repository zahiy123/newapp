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
export function useBoxDetector({ model, size, classId = 0, threshold = 0.5, minIntervalMs = 0, priority = 'normal', name = 'Detector', enabled = true, keepFrame = false }) {
  const frameCanvasRef = useRef(null);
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
    // THE FRAME IS TAKEN WHEN THIS MODEL'S TURN COMES (owner 2026-12-13, the benchmark): taken before the wait in the shared GPU
    // queue, a box was ~400 ms old when used (the players moved, 15 points of coverage lost) — now only its own run's age
    let tFrame = 0; let frame = null; let t = 0;
    const res = await runExclusive(() => {
      tFrame = nowMs();                                       // the frame's time (the analysis clock)
      ctx.drawImage(video, 0, 0, size, size);
      // keepFrame (12-10 benchmark): the SAME frame the model sees, at ≤ 640 wide, kept with its boxes — the shirt colours are
      // read from it (from the current frame the boxes were 150–500 ms old: the camera pans, the sample points hit the grass)
      if (keepFrame) {
        const FW = Math.min(640, video.videoWidth || 640); const FH = Math.round(FW * (video.videoHeight || 360) / (video.videoWidth || 640));
        if (!frameCanvasRef.current) frameCanvasRef.current = document.createElement('canvas');
        const fc = frameCanvasRef.current; if (fc.width !== FW || fc.height !== FH) { fc.width = FW; fc.height = FH; }
        const fctx = fc.getContext('2d', { willReadFrequently: true }); fctx.drawImage(video, 0, 0, FW, FH);
        frame = { data: fctx.getImageData(0, 0, FW, FH).data, W: FW, H: FH };
      }
      const input = new ort.Tensor('float32', rfdetrInput(ctx.getImageData(0, 0, size, size).data, size), [1, 3, size, size]);
      t = performance.now();
      return session.run({ [session.inputNames[0]]: input });
    });
    msRef.current = performance.now() - t;
    boxesRef.current = decodeRfdetr(res.dets.data, res.labels.data, { queries: res.dets.dims[1], numClasses: 1e6, threshold })
      .filter(d => (Array.isArray(classId) ? classId.includes(d.classId) : d.classId === classId))
      .map(d => ({ x: d.x, y: d.y, w: d.w, h: d.h, score: d.score, t: tFrame, classId: d.classId, ...(frame ? { frame } : {}) }));
  }, [size, classId, threshold, keepFrame]);

  const startLoop = useCallback((video) => {
    if (!sessionRef.current || runningRef.current) return;
    runningRef.current = true;
    const tick = async () => {
      if (!runningRef.current) return;
      const t0 = performance.now();
      try { await detectOnce(video); } catch { /* a dropped frame */ }
      // the adaptive cadence: only the LOW-priority models step back (12-13: the players waited the queue's load again after
      // each run — their boxes were older still); the queue itself already shares the GPU
      const back = priority === 'low' ? queueLoad().waitMs * 3 : 0;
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
