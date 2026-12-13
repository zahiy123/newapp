import { useBoxDetector } from './useBoxDetector';

// THE PLAYER DETECTOR (stage 3 of the owner's A–Z plan, 2026-12-03) — RF-DETR Nano pretrained on COCO, the 'person'
// class (Apache 2.0, no training of ours), 8-bit weights, 384 input. On the owner's wide 640×360 game frames it
// finds 9–15 people a frame (MediaPipe pose: almost none), ~70 ms a frame on WebGPU. It replaces MediaPipe in the
// assistant referee: the players' ground points, who is down, the shirt colours (engine/game/playerBoxes.js).
export function usePlayerDetection() {
  const d = useBoxDetector({ model: 'person_rfdetr_gpu.onnx', size: 384, classId: 1, threshold: 0.35, name: 'Players', priority: 'normal', keepFrame: true });
  return { ...d, getPlayers: d.getBoxes };
}
