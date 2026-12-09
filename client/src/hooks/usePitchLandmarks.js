import { useBoxDetector } from './useBoxDetector';
import { KP_CLASSES } from '../engine/game/landmarkPose';

// THE PITCH-LANDMARK DETECTOR (owner 2026-12-06) — RF-DETR Nano trained on the owner's own labels (Dataset\pitch_kp:
// goals, the centre circle / spot, corners, goal-area corners, the goal-area / goal-line meetings, penalty marks, the
// halfway line / touch line meetings), 8-bit weights, 640. Slow and low priority: ONE look every 6 s (12-08: only its goals are used — they barely move; the time goes to the players / the ball) (a 640 model: more slowed the ball / the players by a third — measured 12-06) — the
// camera's motion carries the pitch between the looks (AmputeeRefereeScreen: the automatic pitch lock).
const ALL = KP_CLASSES.map((_, i) => i);          // (one stable list — the detector's callbacks depend on it)

export function usePitchLandmarks({ enabled = true } = {}) {
  const d = useBoxDetector({ model: 'pitch_kp_gpu.onnx', size: 640, classId: ALL, threshold: 0.4, minIntervalMs: 6000, priority: 'low', name: 'Landmarks', enabled });
  return { ...d, getLandmarks: () => d.getBoxes().map(b => ({ ...b, cls: KP_CLASSES[b.classId] })) };
}
