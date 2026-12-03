// THE REFEREE'S RF-DETR MODELS (measured 2026-12-03 on the owner's laptop, the end-to-end harness):
//   • WebGPU (a recent Chrome on a computer / Android, Safari 26 on iOS): the 8-bit-WEIGHTS files (MatMulNBits)
//     through the WebGPU build of onnxruntime ('onnxruntime-web/webgpu' — the default build's WebGPU kernel takes
//     only 4-bit weights) — fully on the GPU, ~0.1 s a frame for the ball @640, the same detections as full precision
//   • no WebGPU: the models do NOT run — on the CPU a ball frame takes ~4 s on the MAIN thread and the whole screen
//     would freeze. The referee then works on its buttons, and the screen says why.
// THE FILES ARE LOCAL (owner 2026-12-03 — the mobile app ships them inside the installation): the path is
// MODEL_BASE + the name — '/models/' = the app's own files (the web build AND a Capacitor app, whose web assets are
// inside the installation); VITE_MODEL_BASE overrides it. A downloaded model is KEPT on the device (Cache Storage) —
// the next game starts offline, and the progress of the first download is reported.
// → { session, backend: 'webgpu', ort } | { unsupported: true } | null (no file / a load error).

export const MODEL_BASE = import.meta.env?.VITE_MODEL_BASE || '/models/';
export const modelUrl = (name) => `${MODEL_BASE}${name}`;
const CACHE = 'referee-models-v1';

let ortPromise = null;
/** The WebGPU build of onnxruntime, loaded once for all the detectors. */
export function loadOrt() {
  if (!ortPromise) {
    ortPromise = import('onnxruntime-web/webgpu').then((ort) => {
      ort.env.logLevel = 'error';
      // a test of a WEAK GPU on a strong machine: ?gpu=low → the low-power adapter (an integrated GPU)
      try { if (new URLSearchParams(location.search).get('gpu') === 'low') ort.env.webgpu.powerPreference = 'low-power'; } catch { /* no window */ }
      return ort;
    });
  }
  return ortPromise;
}

// the download progress of every model (0–1), for the screen
const progress = new Map();
export const loadProgress = () => {
  const v = [...progress.values()];
  return v.length ? { done: v.filter(x => x >= 1).length, total: v.length, frac: v.reduce((a, b) => a + b, 0) / v.length } : null;
};

/** The model's bytes: the device's copy (Cache Storage) if it has one, else a download (kept for next time). */
export async function fetchModel(url) {
  progress.set(url, 0);
  let cache = null;
  try { cache = await caches.open(CACHE); } catch { /* no Cache Storage (a private window) */ }
  try {
    const hit = cache && await cache.match(url);
    if (hit) { const buf = await hit.arrayBuffer(); progress.set(url, 1); return buf; }
  } catch { /* → the network */ }
  const r = await fetch(url);
  if (!r.ok || (r.headers.get('content-type') || '').includes('text/html')) { progress.delete(url); return null; }
  const total = Number(r.headers.get('content-length')) || 0;
  let buf;
  if (r.body && total) {
    const reader = r.body.getReader(); const parts = []; let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); got += value.length; progress.set(url, Math.min(0.99, got / total));
    }
    const all = new Uint8Array(got); let o = 0;
    for (const p of parts) { all.set(p, o); o += p.length; }
    buf = all.buffer;
  } else {
    buf = await r.arrayBuffer();
  }
  progress.set(url, 1);
  try { await cache?.put(url, new Response(buf.slice(0), { headers: { 'content-type': 'application/octet-stream' } })); } catch { /* the quota — next time from the network */ }
  return buf;
}

export async function hasWebGpu() {
  try { return !!(navigator.gpu && await navigator.gpu.requestAdapter()); } catch { return false; }
}

// onnxruntime-web is not re-entrant: two sessions RUNNING at the same moment (the ball loop + the crutch loop)
// crashed it ("memory access out of bounds", the end-to-end harness 2026-12-03) — every run goes through ONE queue.
// The queue's LOAD (how long a run waits for its turn) drives the adaptive cadence: on a weak GPU the players and the
// crutches step back so the ball keeps its rate (useBoxDetector.js).
let runQueue = Promise.resolve();
let waiting = 0;
let loadEma = 0;
export function runExclusive(fn) {
  const asked = performance.now(); waiting += 1;
  const job = runQueue.then(async () => {
    loadEma = 0.8 * loadEma + 0.2 * (performance.now() - asked);
    try { return await fn(); } finally { waiting -= 1; }
  });
  runQueue = job.catch(() => null);
  return job;
}
/** The detectors' queue load: the average wait for a turn (ms) and how many runs are waiting now. */
export const queueLoad = () => ({ waitMs: loadEma, waiting });

// onnxruntime's WebGPU refuses two sessions being CREATED at the same time ("another WebGPU EP inference session
// is being created") — the detectors load in turn
let queue = Promise.resolve();

export function createDetectorSession(name) {
  const job = queue.then(async () => {
    if (!(await hasWebGpu())) return { unsupported: true };
    const url = modelUrl(name);
    try {
      const bytes = await fetchModel(url);
      if (!bytes) return null;
      const ort = await loadOrt();
      const session = await ort.InferenceSession.create(bytes, { executionProviders: ['webgpu'] });
      return { session, backend: 'webgpu', ort };
    } catch (e) {
      console.warn('[Detector] WebGPU session failed:', url, e?.message || e);
      return null;
    }
  });
  queue = job.catch(() => null);
  return job;
}
