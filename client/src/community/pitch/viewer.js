// ============================================================
// COMMUNITY 6.7 v2 — the VIEWER: where the eyes are. Pure. Today: the phone — FIRST PERSON, at my player's eye height,
// turning smoothly towards the ball (or straight ahead when the ball is at my feet); on the bench — a spectator's seat
// behind my goal. Tomorrow (VR): a WebXR session gives each eye its own { proj, view } and the SAME renderer draws them —
// the scene and the match do not change (COMMUNITY_PLAN §7.4, layer 5).
// ============================================================
import { perspective, lookAt } from './three/math';
import { FIELD } from './sim';

export const EYE_H = { standing: 1.65, seated: 1.25 };
export const FOV = (70 * Math.PI) / 180;
export const SPECTATOR_H = 9;

/** The camera { eye, target } for me — smoothed from the previous one (dt seconds). */
export function firstPerson(snap, me, prev = null, dt = 0.1, { seated = false } = {}) {
  const ball = snap?.ball || { x: FIELD.w / 2, y: FIELD.h / 2 };
  const p = snap?.players?.[me];
  let eye; let want;
  if (!p || p[3]) {                                          // not on the pitch → a spectator behind my goal, up high
    const myGoal = p?.[2] === 'B' ? FIELD.w : 0; const back = myGoal === 0 ? -2 : 2;   // above my goal (over its net + the stand)
    eye = [myGoal + back, SPECTATOR_H, FIELD.h / 2]; want = [ball.x, 0, ball.y];
  } else {
    const [x, y, team] = p;
    eye = [x, seated ? EYE_H.seated : EYE_H.standing, y];
    const d = Math.hypot(ball.x - x, ball.y - y);
    const ahead = [x + (team === 'A' ? 8 : -8), 0.6, y];
    want = d < 1.5 ? ahead : [ball.x, 0.3, ball.y];
  }
  const k = prev ? 1 - Math.exp(-dt * 5) : 1;                // turn the head smoothly, never snap
  const target = prev ? prev.target.map((v, i) => v + (want[i] - v) * k) : want;
  return { eye, target };
}

/** The matrices for one screen (or, later, one eye). */
export const viewOf = (cam, aspect) => ({ proj: perspective(FOV, aspect, 0.1, 200), view: lookAt(cam.eye, cam.target) });
