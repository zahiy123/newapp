import { useBoxDetector } from './useBoxDetector';

// THE CRUTCH DETECTOR (owner, 2026-12-01) — an RF-DETR Nano (Apache 2.0) trained on the owner's own data: his
// crutch dataset (completed by hand in makesense) + 400 frames of his amputee-football games (8-bit weights).
// The fair test on a game it never saw (384 input, threshold 0.5): ~94 % of its boxes are real crutches, it finds
// about half the crutches per frame. WebGPU only (~70 ms a frame on the owner's laptop — detectorSession.js).
// The referee joins each crutch to the player it overlaps (engine/game/playerBoxes.js).
export function useCrutchDetection() {
  const d = useBoxDetector({ model: 'crutch_rfdetr_gpu.onnx', size: 384, classId: 0, threshold: 0.5, name: 'Crutch', priority: 'low' });
  return { ...d, getCrutches: d.getBoxes };
}
