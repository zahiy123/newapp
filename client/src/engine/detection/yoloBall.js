// ============================================================
// yoloBall — the BALL from a YOLO ONNX output (the old models in useBallDetection), with the two bugs fixed
// (found on the owner's games, 2026-12-01):
//   1. the class: the old code took the best score over ALL classes, so with the stock COCO model (80 classes)
//      "the ball" was a PERSON in 288 of 290 frames. Now only the ball class counts: COCO → 32 ('sports ball'),
//      a soccer model with 3 classes (Player / Ball / Referee) → 1, a one-class model → 0.
//   2. the coordinates: some exports give the boxes already NORMALISED (0–1); the old code divided them by the
//      input size again → the ball always at the top-left corner. Now the scale is detected from the output.
// PURE (tested). → { x, y, w, h (the box centre + size, 0–1 of the frame), score } | null — the best ball.
// ============================================================

/** The ball's class index for a YOLO head with this many classes; null = unknown (no ball class). */
export function ballClassFor(numClasses) {
  if (numClasses === 80) return 32;     // COCO: 'sports ball'
  if (numClasses === 3) return 1;       // Player / Ball / Referee
  if (numClasses === 1) return 0;       // a ball-only model
  return null;
}

const iou = (a, b) => {
  const x1 = Math.max(a.x - a.w / 2, b.x - b.w / 2); const y1 = Math.max(a.y - a.h / 2, b.y - b.h / 2);
  const x2 = Math.min(a.x + a.w / 2, b.x + b.w / 2); const y2 = Math.min(a.y + a.h / 2, b.y + b.h / 2);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  return inter / (a.w * a.h + b.w * b.h - inter + 1e-9);
};

/**
 * data = the flat output, dims = [1, 4 + C, N] (or [1, N, 4 + C]), inputSize = the square input in px.
 * → the best ball (after NMS) or null.
 */
export function decodeYoloBall(data, dims, inputSize, threshold = 0.4) {
  if (!dims || dims.length !== 3) return null;
  // [1, 4 + C, N] (the usual export) or [1, N, 4 + C]: a known head size (1 / 3 / 80 classes) decides, else the
  // shorter axis is the values axis
  const HEADS = [5, 7, 84];
  const transposed = HEADS.includes(dims[1]) ? true : HEADS.includes(dims[2]) ? false : dims[1] < dims[2];
  const values = transposed ? dims[1] : dims[2];
  const n = transposed ? dims[2] : dims[1];
  const numClasses = values - 4;
  const cls = numClasses === 1 ? 0 : ballClassFor(numClasses);
  if (cls === null) return null;
  const at = (i, v) => (transposed ? data[v * n + i] : data[i * values + v]);
  // the scale: an export with normalised boxes has every coordinate ≤ ~1
  let maxCoord = 0;
  for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 512))) maxCoord = Math.max(maxCoord, at(i, 0), at(i, 1));
  const scale = maxCoord <= 1.5 ? 1 : inputSize;
  const cands = [];
  for (let i = 0; i < n; i++) {
    const s = at(i, 4 + cls);
    if (s > threshold) cands.push({ x: at(i, 0) / scale, y: at(i, 1) / scale, w: at(i, 2) / scale, h: at(i, 3) / scale, score: s });
  }
  if (!cands.length) return null;
  cands.sort((a, b) => b.score - a.score);
  const kept = [];
  for (const c of cands) if (!kept.some(k => iou(k, c) > 0.5)) kept.push(c);
  return kept[0];
}
