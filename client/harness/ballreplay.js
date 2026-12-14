// THE DETERMINISTIC BALL REPLAY (owner 2026-12-14): the REAL ball tracker (engine/detection/ballTracker.js) + the REAL ball
// and person models (WebGPU), but the video SEEKED in fixed steps (default 230 ms) instead of real time — the same input every
// run → no timing noise, so tracker variants can be compared. Each step: the person model (the players' context for the
// active ball) → the ball model on the tracker's region (the fast 384 model on a track crop ≤ 0.4, the 640 otherwise — as
// useBallTracker.js) → tracker.update → the tracker's ball recorded. Config by the URL: ?t0=&t1=&step=&cfg=<json>.
import { createBallTracker } from '../src/engine/detection/ballTracker.js';
import { rfdetrInput, decodeRfdetr } from '../src/engine/detection/rfdetrDecode.js';
import { createDetectorSession } from '../src/hooks/detectorSession.js';
const q = new URLSearchParams(location.search);
const T0 = Number(q.get('t0')); const T1 = Number(q.get('t1')); const STEP = Number(q.get('step') || 230) / 1000;
const CFG = JSON.parse(q.get('cfg') || '{}');
const FAST = CFG.fast !== false; const TH = CFG.th ?? 0.6; const TH_FAST = CFG.thFast ?? 0.3; const TH_TILE = CFG.thTile ?? 0.7;
const log = (s) => { document.getElementById('log').textContent += s + '\n'; };
const v = document.getElementById('v');
const seek = (t) => new Promise(res => { v.onseeked = () => res(); v.currentTime = t; });
const canvases = {};
function input(R, reg) {
  const c = canvases[R] || (canvases[R] = Object.assign(document.createElement('canvas'), { width: R, height: R }));
  const ctx = c.getContext('2d', { willReadFrequently: true }); const vw = v.videoWidth; const vh = v.videoHeight;
  ctx.drawImage(v, reg.x * vw, reg.y * vh, reg.w * vw, reg.h * vh, 0, 0, R, R);
  return rfdetrInput(ctx.getImageData(0, 0, R, R).data, R);
}
async function run(sess, ort, R, reg) {
  const res = await sess.run({ [sess.inputNames[0]]: new ort.Tensor('float32', input(R, reg), [1, 3, R, R]) });
  return { dets: res.dets.data, labels: res.labels.data, queries: res.dets.dims[1] };
}
document.getElementById('f').onchange = async (e) => {
  v.src = URL.createObjectURL(e.target.files[0]);
  await new Promise(r => { v.onloadeddata = r; });
  const b640 = await createDetectorSession('ball_rfdetr_gpu.onnx'); const b384 = FAST ? await createDetectorSession('ball_rfdetr_384_gpu.onnx') : null;
  const per = await createDetectorSession('person_rfdetr_gpu.onnx'); const ort = b640.ort;
  log('models ' + b640.backend);
  const tr = createBallTracker({ windowFrac: 0.3, threshold: TH, ...(CFG.tracker || {}) });
  const out = []; let n = 0;
  for (let t = T0; t <= T1; t += STEP) {
    await seek(t); const tm = Math.round(t * 1000);
    // the players' context (the feet, the box height) — the person model on the whole frame
    const p = await run(per.session, ort, 384, { x: 0, y: 0, w: 1, h: 1 });
    const players = decodeRfdetr(p.dets, p.labels, { queries: p.queries, numClasses: 1e6, threshold: 0.35 }).filter(d => d.classId === 1).map(d => ({ x: d.x, y: d.y + d.h / 2, h: d.h }));
    tr.setContext({ players, cam: null });
    const reg = tr.nextRegion(tm);
    const fast = FAST && b384?.session && reg.mode === 'track' && reg.w <= 0.4;
    const r = await run(fast ? b384.session : b640.session, ort, fast ? 384 : 640, reg);
    const th = fast ? TH_FAST : reg.tile ? TH_TILE : TH;
    const dets = decodeRfdetr(r.dets, r.labels, { queries: r.queries, numClasses: 1, threshold: th }).map(d => ({ x: d.x, y: d.y, w: d.w, h: d.h, score: d.score }));
    tr.update(reg, dets, tm, null, { threshold: th, strong: !fast });
    const c = tr.current(tm);
    out.push({ t: tm, m: reg.mode, f: fast ? 1 : 0, b: c ? [+c.rawX.toFixed(4), +c.rawY.toFixed(4), +(c.h).toFixed(4), Math.round(c.age), +((c.vx || 0) * 1000).toFixed(4), +((c.vy || 0) * 1000).toFixed(4)] : null });
    if (++n % 100 === 0) log(`${t.toFixed(1)}`);
  }
  window.__RES = { T0, T1, STEP, CFG, out }; window.__DONE = true; log('done');
};
