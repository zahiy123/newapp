// THE CPU FALLBACK of the referee's detectors (owner 2026-12-06: "no WebGPU here — I can't check the ball and the
// crutches at all"). The same RF-DETR models run on the CPU (onnxruntime WASM) in THIS WORKER, off the main thread, so
// the screen never freezes — only slower (~1 s a frame instead of ~0.1 s, measured in detectorSession.js).
import * as ort from 'onnxruntime-web/wasm';

ort.env.logLevel = 'error';
ort.env.wasm.proxy = false;
// several threads only where the page is cross-origin isolated; one thread elsewhere (still off the main thread)
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)) : 1;

const sessions = new Map();

self.onmessage = async ({ data: m }) => {
  try {
    if (m.op === 'create') {
      const s = await ort.InferenceSession.create(m.bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
      sessions.set(m.id, s);
      self.postMessage({ rid: m.rid, ok: true, inputNames: s.inputNames, threads: ort.env.wasm.numThreads });
    } else if (m.op === 'run') {
      const s = sessions.get(m.id);
      if (!s) throw new Error('no session');
      const feeds = {};
      for (const [k, v] of Object.entries(m.feeds)) feeds[k] = new ort.Tensor(v.type, v.data, v.dims);
      const out = await s.run(feeds);
      const res = {};
      for (const [k, t] of Object.entries(out)) res[k] = { data: t.data, dims: t.dims };
      self.postMessage({ rid: m.rid, ok: true, res });
    } else if (m.op === 'release') {
      await sessions.get(m.id)?.release();
      sessions.delete(m.id);
    }
  } catch (e) {
    self.postMessage({ rid: m.rid, ok: false, error: String(e?.message || e) });
  }
};
