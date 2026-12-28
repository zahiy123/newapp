// Which clip of the 3D coach demonstrates this exercise for THIS trainee — pure, no three.js.
// The same rules as the preview (coach_preview/page.html pickClip), on the app's own data:
//   the exercise → a clip key: the catalog pattern (catalogId "pattern|tempo|range|side|dose"), a warm-up move,
//   an exercise name that has its own clip, or the analyzer cueKey
//   the trainee (limbProfile) → wheelchair: the seated clip · crutches: the dedicated crutch drill / the on-crutches
//   clip / seated / the floor (never standing on one leg without support) · prosthesis: the working leg carries
//   the body · arm amputation: one-arm drills on the sound arm
// Returns null when the coach has no fitting clip → the caller keeps the Ghost.
import IDX from './clipIndex.json';

// on crutches, the app's football drills with a ball → the dedicated crutch drill (as in the preview)
export const CRUTCH_ALIAS = {
  shadowKick: 'amputeeKick', kick_instep: 'amputeeKick', shadowPass: 'crutchPass', pass_outside: 'crutchPass', dribbling: 'crutchDribble',
  headers: 'crutchHeader', chestControl: 'crutchChestControl', shieldBall: 'crutchShield', coneDrill: 'crutchAgility', quickTurns: 'crutchTurn',
  runInPlace: 'amputeeSprint', footwork: 'crutchAgility', gkStance: 'crutchBlock', highKnees: 'amputeeSprint',
};
const has = (n) => !!IDX.clips[n];
const other = (s) => (s === 'L' ? 'R' : 'L');

/** The trainee as the coach needs it: who + the amputated side (anatomical L / R). */
export function traineeOf(lp = {}) {
  if (lp.wheelchair) return { who: 'wheelchair', side: null };
  const legs = [['L', lp.left_leg], ['R', lp.right_leg]];
  const absent = legs.find(([, l]) => l?.state === 'absent');
  const prost = legs.find(([, l]) => l?.state === 'prosthetic');
  if (lp.crutches || absent) return { who: 'crutches', side: (absent || prost || ['L'])[0] };
  if (prost) return { who: 'prosthesis', side: prost[0] };
  const arms = [['L', lp.left_arm], ['R', lp.right_arm]].find(([, a]) => a?.state === 'absent' || a?.state === 'prosthetic');
  if (arms) return { who: 'arm', side: arms[0] };
  return { who: 'regular', side: null };
}

/** The exercise → the coach's exercise key (or null). */
export function exerciseKey({ catalogId = null, cueKey = null, name = '', move = null } = {}) {
  if (catalogId) {
    const pattern = String(catalogId).split('|')[0];
    if (IDX.exercises[pattern]) return pattern;
  }
  if (move) return IDX.moves[move] || null;
  const nm = String(name || '');
  for (const [kw, key] of Object.entries(IDX.nameClip)) if (kw && nm.includes(kw) && IDX.exercises[key]) return key;
  if (cueKey && IDX.exercises[cueKey]) return cueKey;
  if (cueKey && IDX.cueAlias[cueKey] && IDX.exercises[IDX.cueAlias[cueKey]]) return IDX.cueAlias[cueKey];
  return null;
}

/**
 * @returns {{ clip: string, key: string, who: string, side: string|null, crutch: boolean, seated: boolean } | null}
 */
export function clipFor(input = {}, limbProfile = {}) {
  const key = exerciseKey(input);
  if (!key) return null;
  const ex = IDX.exercises[key], t = traineeOf(limbProfile);
  const base = 'EX_' + key;
  const range = String(input.catalogId || '').split('|')[2];
  const out = (clip) => (has(clip) ? { clip, key, who: t.who, side: t.side, crutch: !!IDX.clips[clip].crutch, seated: !!IDX.clips[clip].seated } : null);
  if (t.who === 'wheelchair') {
    if (ex.seated) return out(base);
    return has(base + '__seated') ? out(base + '__seated') : null;
  }
  if (t.who === 'crutches') {
    const k2 = ex.crutch ? key : CRUTCH_ALIAS[key];
    if (k2 && has('EX_' + k2)) { const b2 = 'EX_' + k2; return out(IDX.clips[b2].stump !== t.side && has(b2 + '__mirror') ? b2 + '__mirror' : b2); }
    if (has(base + '__crutch' + t.side)) return out(base + '__crutch' + t.side);
    if ((ex.needs || []).includes('floor')) return out(base);
    if (ex.seated) return out(base);
    if (has(base + '__seated')) return out(base + '__seated');
    return null;   // standing without support — no fitting clip → the Ghost
  }
  if ((ex.needs || []).includes('seated') || ex.crutch) return null;   // made for a wheelchair / crutches
  let name = range === 'partial' && has(base + '__partial') ? base + '__partial' : base;
  const sup = IDX.clips[name]?.support;
  if (t.who === 'prosthesis' && sup) {
    const strike = IDX.clips[name].kind === 'strike';
    const wrong = strike ? sup !== t.side : sup === t.side;
    if (wrong && has(base + '__mirror')) name = base + '__mirror';
  }
  if (t.who === 'arm' && t.side === 'R' && !sup && has(base + '__mirror')) name = base + '__mirror';
  const side = String(input.catalogId || '').split('|')[3];
  if (t.who === 'regular' && (side === 'left' || side === 'right') && sup && has(base + '__mirror')) {
    const want = side === 'left' ? 'L' : 'R';            // the catalog names the working side
    if (sup === want) name = base + '__mirror';
  }
  return out(name);
}

export const COACH_FPS = IDX.fps;
export { other as otherSide };
