// THE REFEREE'S RF-DETR MODELS NEED WebGPU (measured 2026-12-03 on the owner's laptop, the end-to-end harness):
//   • WebGPU (a recent Chrome on a computer / Android): the 8-bit-WEIGHTS file (MatMulNBits) through the WebGPU
//     build of onnxruntime ('onnxruntime-web/webgpu' — the default build's WebGPU kernel takes only 4-bit weights)
//     — fully on the GPU, ~0.1 s a frame for the ball @640, the same detections as full precision
//   • no WebGPU: the models do NOT run — on the CPU a ball frame takes ~4 s on the MAIN thread (the background
//     worker does not start in the app's bundle) and the whole screen would freeze. The referee then works on the
//     pose + its own buttons, and the screen says why.
// → { session, backend: 'webgpu' } | { unsupported: true } | null (no file / a load error).

let ortPromise = null;
/** The WebGPU build of onnxruntime, loaded once for both detectors. */
export function loadOrt() {
  if (!ortPromise) {
    ortPromise = import('onnxruntime-web/webgpu').then((ort) => { ort.env.logLevel = 'error'; return ort; });
  }
  return ortPromise;
}

async function exists(path) {
  try {
    const r = await fetch(path, { method: 'HEAD' });
    return r.ok && !(r.headers.get('content-type') || '').includes('text/html');
  } catch { return false; }
}

export async function hasWebGpu() {
  try { return !!(navigator.gpu && await navigator.gpu.requestAdapter()); } catch { return false; }
}

// onnxruntime-web is not re-entrant: two sessions RUNNING at the same moment (the ball loop + the crutch loop)
// crashed it ("memory access out of bounds", the end-to-end harness 2026-12-03) — every run goes through one queue
let runQueue = Promise.resolve();
export function runExclusive(fn) {
  const job = runQueue.then(fn);
  runQueue = job.catch(() => null);
  return job;
}

// onnxruntime's WebGPU refuses two sessions being CREATED at the same time ("another WebGPU EP inference session
// is being created") — the ball and the crutch detectors load in turn
let queue = Promise.resolve();

export function createDetectorSession(gpuPath) {
  const job = queue.then(async () => {
    if (!(await hasWebGpu())) return { unsupported: true };
    if (!(await exists(gpuPath))) return null;
    try {
      const ort = await loadOrt();
      const session = await ort.InferenceSession.create(gpuPath, { executionProviders: ['webgpu'] });
      return { session, backend: 'webgpu', ort };
    } catch (e) {
      console.warn('[Detector] WebGPU session failed:', gpuPath, e?.message || e);
      return null;
    }
  });
  queue = job.catch(() => null);
  return job;
}
