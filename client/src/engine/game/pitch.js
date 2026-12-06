// ============================================================
// pitch — the camera ↔ the pitch (Stage 5, Game Mode)
//
// PURE. The referee taps 4 known points of the pitch on the video once (a calibration); a homography then maps
// any point ON THE GROUND (a foot, a crutch tip, the ball's contact point) from the image to pitch metres.
// Amputee football (WAFF Law 1): 60 × 40 m; the goal 5 m wide; the goal area 10 m wide × 8 m deep (the goalkeeper
// must stay inside it); the penalty mark 8 m out. x = along the pitch (0 = the left goal line), y = across (0 = the
// far touch line as filmed).
// ============================================================

export const AMPUTEE_PITCH = { length: 60, width: 40, goalWidth: 5, goalAreaWidth: 10, goalAreaDepth: 8, penaltyMark: 8, centreCircle: 6 };

/** The calibration presets — which 4 pitch points the referee taps (in this order on the screen). */
export function calibrationTargets(preset, P = AMPUTEE_PITCH) {
  const L = P.length; const W = P.width; const h = L / 2;
  switch (preset) {
    case 'leftHalf': return [[0, 0], [h, 0], [h, W], [0, W]];
    case 'rightHalf': return [[h, 0], [L, 0], [L, W], [h, W]];
    default: return [[0, 0], [L, 0], [L, W], [0, W]];        // the whole pitch: the 4 corners
  }
}

/**
 * THE PITCH'S LANDMARKS (owner 2026-12-06: "99% of the time the whole pitch is not in the frame"): any 4 of these
 * that the camera sees calibrate the pitch — a goal-area corner, a post, the penalty mark, the halfway line's end,
 * the centre… (y = 0 is the FAR touch line, x = 0 the LEFT goal line, as the camera sees them).
 */
export function pitchLandmarks(P = AMPUTEE_PITCH) {
  const L = P.length; const W = P.width; const c = W / 2; const a = P.goalAreaWidth / 2; const d = P.goalAreaDepth; const g = P.goalWidth / 2;
  const m = P.penaltyMark; const r = P.centreCircle || 6;
  return [
    { id: 'corner_fl', he: 'פינה שמאלית רחוקה', x: 0, y: 0 }, { id: 'corner_fr', he: 'פינה ימנית רחוקה', x: L, y: 0 },
    { id: 'corner_nr', he: 'פינה ימנית קרובה', x: L, y: W }, { id: 'corner_nl', he: 'פינה שמאלית קרובה', x: 0, y: W },
    { id: 'half_far', he: 'קו האמצע — בקו הצד הרחוק', x: L / 2, y: 0 }, { id: 'half_near', he: 'קו האמצע — בקו הצד הקרוב', x: L / 2, y: W },
    { id: 'centre', he: 'נקודת האמצע', x: L / 2, y: c },
    { id: 'circle_far', he: 'עיגול האמצע — הנקודה הרחוקה', x: L / 2, y: c - r }, { id: 'circle_near', he: 'עיגול האמצע — הנקודה הקרובה', x: L / 2, y: c + r },
    { id: 'gl_l_far', he: 'רחבה שמאלית — פגישת הרחבה בקו השער (רחוק)', x: 0, y: c - a }, { id: 'gl_l_near', he: 'רחבה שמאלית — פגישת הרחבה בקו השער (קרוב)', x: 0, y: c + a },
    { id: 'ga_l_far', he: 'רחבה שמאלית — פינה רחוקה', x: d, y: c - a }, { id: 'ga_l_near', he: 'רחבה שמאלית — פינה קרובה', x: d, y: c + a },
    { id: 'post_l_far', he: 'שער שמאלי — הקורה הרחוקה', x: 0, y: c - g }, { id: 'post_l_near', he: 'שער שמאלי — הקורה הקרובה', x: 0, y: c + g },
    { id: 'pen_l', he: 'נקודת הפנדל השמאלית', x: m, y: c },
    { id: 'gl_r_far', he: 'רחבה ימנית — פגישת הרחבה בקו השער (רחוק)', x: L, y: c - a }, { id: 'gl_r_near', he: 'רחבה ימנית — פגישת הרחבה בקו השער (קרוב)', x: L, y: c + a },
    { id: 'ga_r_far', he: 'רחבה ימנית — פינה רחוקה', x: L - d, y: c - a }, { id: 'ga_r_near', he: 'רחבה ימנית — פינה קרובה', x: L - d, y: c + a },
    { id: 'post_r_far', he: 'שער ימני — הקורה הרחוקה', x: L, y: c - g }, { id: 'post_r_near', he: 'שער ימני — הקורה הקרובה', x: L, y: c + g },
    { id: 'pen_r', he: 'נקודת הפנדל הימנית', x: L - m, y: c },
  ];
}

/** The pitch points (metres) of the chosen landmarks, in order. */
export function landmarkTargets(ids, P = AMPUTEE_PITCH) {
  const all = Object.fromEntries(pitchLandmarks(P).map(l => [l.id, [l.x, l.y]]));
  return ids.map(id => all[id]).filter(Boolean);
}

/**
 * Are 4 pitch points a usable calibration? No 3 of them (nearly) on one line — every triangle ≥ minArea m².
 * (4 points along one line — e.g. the goal line's posts and corners — cannot fix the pitch.)
 */
export function calibrationUsable(pts, minArea = 4) {
  if (!pts || pts.length !== 4) return false;
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) for (let k = j + 1; k < 4; k++) {
    const [a, b, c] = [pts[i], pts[j], pts[k]];
    if (Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2 < minArea) return false;
  }
  return true;
}

// Solve the 8×8 linear system for the homography (DLT with h33 = 1), Gaussian elimination
function solve(A, b) {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}

/** The homography from 4 image points (any units) to 4 pitch points (metres). Null when degenerate. */
export function homography(imagePts, pitchPts) {
  if (imagePts?.length !== 4 || pitchPts?.length !== 4) return null;
  const A = []; const b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = imagePts[i]; const [u, v] = pitchPts[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const h = solve(A, b);
  return h ? [...h, 1] : null;
}

/** An image point → pitch metres { x, y } (null when the point is behind the camera's horizon). */
export function toPitch(H, x, y) {
  if (!H || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const w = H[6] * x + H[7] * y + H[8];
  if (Math.abs(w) < 1e-9) return null;
  return { x: (H[0] * x + H[1] * y + H[2]) / w, y: (H[3] * x + H[4] * y + H[5]) / w };
}

/** Which goal a team defends: 'left' (x = 0) or 'right' (x = length). The sides swap at half time. */
export const defendedSide = (sides, team) => sides?.[team] || (team === 'A' ? 'left' : 'right');
export const goalLineX = (side, P = AMPUTEE_PITCH) => (side === 'left' ? 0 : P.length);

/** Is a pitch point inside the goal area of `side`? (margin in metres — positive = a little tolerance) */
export function inGoalArea(pt, side, P = AMPUTEE_PITCH, margin = 0) {
  if (!pt) return false;
  const halfW = P.goalAreaWidth / 2 + margin;
  const inY = Math.abs(pt.y - P.width / 2) <= halfW;
  const inX = side === 'left' ? pt.x >= -margin && pt.x <= P.goalAreaDepth + margin : pt.x <= P.length + margin && pt.x >= P.length - P.goalAreaDepth - margin;
  return inX && inY;
}

/** Between the posts (across the pitch)? */
export const betweenPosts = (y, P = AMPUTEE_PITCH) => Math.abs(y - P.width / 2) <= P.goalWidth / 2;

/** Where a ball that left the pitch crossed: 'goal_line_left' | 'goal_line_right' | 'touch_line' | null (inside). */
export function exitOf(pt, P = AMPUTEE_PITCH, margin = 0.3) {
  if (!pt) return null;
  if (pt.x < -margin) return 'goal_line_left';
  if (pt.x > P.length + margin) return 'goal_line_right';
  if (pt.y < -margin || pt.y > P.width + margin) return 'touch_line';
  return null;
}

export const dist = (a, b) => (a && b ? Math.hypot(a.x - b.x, a.y - b.y) : Infinity);
