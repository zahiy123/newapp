import { useRef, useState, useEffect, useCallback } from 'react';
import { fetchModel, modelUrl, createCpuSession, cpuOrt } from './detectorSession';

// THE ROLE CLASSIFIER (owner 2026-12-10): a small CNN (1.6 MB, trained on the owner's labelled keepers / referees, batch_01 +
// batch_02) that looks at ONE person's crop → field / keeper / referee. Only its KEEPER output is used: on game 3 (never
// trained on) 91 % of its keepers were keepers and it found 72 % of them; its REFEREE output is not used (0 of game 3's
// black-kit referee — it learned "yellow"). Runs on the CPU (wasm) in the detectors' WORKER — off the main thread (on the
// main thread its ~56 ms a look slowed the detectors: the ball 49 → 42 %) and not in their GPU queue.
// The crop is made exactly like in training (training/…/roles/make_role_crops.py): the box widened to ≥ 0.45 × its height
// then × 1.3, its height × 1.15, → 64 × 128, BGR / 255 (no ImageNet normalisation).
const MODEL = 'role_cls_v1.onnx';
const W = 64; const H = 128;

export function useRoleNet({ enabled = true } = {}) {
  const sessRef = useRef(null); const ortRef = useRef(null); const canvasRef = useRef(null);
  const busyRef = useRef(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!enabled) return undefined;
    (async () => {
      try {
        const bytes = await fetchModel(modelUrl(MODEL));
        if (!bytes || cancelled) return;
        const session = await createCpuSession(bytes);
        if (cancelled) { session.release?.(); return; }
        ortRef.current = cpuOrt; sessRef.current = session;
        canvasRef.current = document.createElement('canvas'); canvasRef.current.width = W; canvasRef.current.height = H;
        setReady(true);
      } catch (e) { console.warn('[RoleNet] not available', e?.message || e); }
    })();
    return () => { cancelled = true; };
  }, [enabled]);

  /** boxes [{ x, y, w, h }] (frame 0–1, the centre) → { gk, ref } probabilities of each (0–1), or null (busy / not ready). */
  const keeperProbs = useCallback(async (video, boxes) => {
    const s = sessRef.current; const c = canvasRef.current;
    if (!s || !c || busyRef.current || !video?.videoWidth || !boxes.length) return null;
    busyRef.current = true;
    try {
      const vw = video.videoWidth; const vh = video.videoHeight; const ctx = c.getContext('2d', { willReadFrequently: true });
      const n = boxes.length; const data = new Float32Array(n * 3 * W * H); const area = W * H;
      boxes.forEach((b, k) => {
        const w2 = Math.max(b.w, b.h * 0.45) * 1.3; const h2 = b.h * 1.15;
        ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
        ctx.drawImage(video, (b.x - w2 / 2) * vw, (b.y - h2 / 2) * vh, w2 * vw, h2 * vh, 0, 0, W, H);
        const px = ctx.getImageData(0, 0, W, H).data; const o = k * 3 * area;
        for (let i = 0; i < area; i++) {
          data[o + i] = px[i * 4 + 2] / 255; data[o + area + i] = px[i * 4 + 1] / 255; data[o + 2 * area + i] = px[i * 4] / 255;
        }
      });
      const out = await s.run({ [s.inputNames[0]]: new ortRef.current.Tensor('float32', data, [n, 3, H, W]) });
      const l = Object.values(out)[0].data;
      return boxes.map((_, k) => {
        const a = l[k * 3]; const g = l[k * 3 + 1]; const r = l[k * 3 + 2]; const m = Math.max(a, g, r);
        const ea = Math.exp(a - m); const eg = Math.exp(g - m); const er = Math.exp(r - m);
        return { gk: eg / (ea + eg + er), ref: er / (ea + eg + er) };
      });
    } catch { return null; } finally { busyRef.current = false; }
  }, []);

  return { ready, keeperProbs };
}
