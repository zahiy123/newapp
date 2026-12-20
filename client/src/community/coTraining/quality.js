// CO-TRAINING (Stage 6.5) — the VIDEO QUALITY ladder: the trainee's own movement detection comes FIRST. One camera
// stream (~360p, 15 fps) feeds both the detector and the video; when the detector slows down (or the link reports
// loss), the outgoing video steps DOWN (a lower bitrate, then a smaller picture, then fewer frames); it steps back UP
// only after a calm while. Pure — the screen applies the step to the WebRTC sender.
export const LADDER = Object.freeze([
  { level: 0, he: 'רגיל', maxBitrate: 500000, scaleResolutionDownBy: 1, maxFramerate: 15 },
  { level: 1, he: 'מופחת', maxBitrate: 300000, scaleResolutionDownBy: 1, maxFramerate: 15 },
  { level: 2, he: 'נמוך', maxBitrate: 180000, scaleResolutionDownBy: 1.5, maxFramerate: 12 },
  { level: 3, he: 'מינימלי', maxBitrate: 100000, scaleResolutionDownBy: 2, maxFramerate: 8 },
]);
export const POSE_MIN_FPS = 12;       // below this the detector is starving → the video gives way
export const CALM_MS = 10000;         // this long fine → one step back up

export function createQualityGovernor() {
  let level = 0; let calmSince = null;
  return {
    /** One measure: { poseFps, lossPct } at `now` → the level (0–3) to apply. */
    update({ poseFps, lossPct = 0 }, now) {
      const strained = (poseFps != null && poseFps < POSE_MIN_FPS) || lossPct > 8;
      if (strained) { if (level < LADDER.length - 1) level += 1; calmSince = null; return level; }
      if (calmSince == null) calmSince = now;
      if (level > 0 && now - calmSince >= CALM_MS) { level -= 1; calmSince = now; }
      return level;
    },
    level: () => level,
    params: () => LADDER[level],
  };
}
