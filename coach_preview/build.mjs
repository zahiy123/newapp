// THE 3D COACH PREVIEW — builds coach_preview/index.html from page.html + the app's own data:
//   the catalog (patterns.js: names, cues, body needs, the fit rule patternFitsBody), the analyzer table
//   (utils/exerciseAnalysis.js: 147 exercise names → cueKeys), the instructions (exerciseInstructions.js),
//   the sports (sportLibrary.js: names + tempo) and the clips' events (coach.events.json from blender/).
// Preview only: nothing in client/ changes. Run: node coach_preview/build.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const src = (p) => pathToFileURL(join(here, '..', 'client', 'src', p)).href;
const { PATTERNS, patternFitsBody } = await import(src('engine/catalog/patterns.js'));
const { getExerciseInstruction } = await import(src('utils/exerciseInstructions.js'));
const { SPORT_LIBRARY } = await import(src('engine/sports/sportLibrary.js'));
const ev = JSON.parse(readFileSync(join(here, 'coach.events.json'), 'utf8'));

// ---- the app's analyzer table (every exercise NAME the app recognises)
const table = readFileSync(join(here, '..', 'client', 'src', 'utils', 'exerciseAnalysis.js'), 'utf8').split('\n')
  .map(l => l.match(/keywords: \[(.*?)\],\s*analyze: (\w+),\s*type: '(\w+)',\s*cueKey: '(\w+)'(?:,\s*orientation: O\.(\w+))?/)).filter(Boolean)
  .map(m => ({ name: (m[1].match(/'([^']+)'/) || m[1].match(/"([^"]+)"/) || [])[1], cue: m[4], type: m[3], ori: m[5] || '' }))
  .filter(r => r.cue !== 'default');

// a cueKey whose clip is a catalog clip
const CUE_ALIAS = { running: 'runInPlace', wallsit: 'wallSit', lateral: 'lateralRaise', shoulder: 'shoulderPress', bicep: 'bicepCurl', push: 'pushUp',
  bridge: 'gluteBridge', rehabMiniSquat: 'miniSquat', kick: 'shadowKick', pass: 'shadowPass', stroke: 'shadowStroke', chestPass: 'shadowChestPass',
  gkPositioning: 'gkStance', jump: 'jump_jack' };
// names that share a cueKey but move differently → their own clip
const NAME_CLIP = { 'כפיפות פטיש': 'bicep_hammer', 'משיכה זקופה': 'row_upright', 'גובלט': 'squat_goblet', 'סקוואט סומו': 'squat_sumo', 'סטפ-אפ': 'stepUp',
  'לחיצת ארנולד': 'arnoldPress', 'קפיצות מחליק': 'jump_skater', 'קפיצות טאק': 'jump_tuck', 'קפיצות כוכב': 'jump_star', 'זחילת דוב': 'bearCrawl', 'תולעת': 'inchworm',
  'גוד מורנינג': 'goodMorning', 'כפיפות אופניים': 'crunch_bicycle', 'כפיפות בטן הפוכות': 'crunch_reverse', 'סופרמן-בננה': 'superman_banana',
  'פלאנק עם נגיעת כתף': 'plankTap', 'פלאנק לשכיבות': 'pushUp', 'דריבל מאחורי הגב': 'dribble_behind', 'זריקת קפיצה': 'shooting_jump', 'דרופ שוט': 'stroke_drop',
  'סלייס': 'stroke_slice', 'עמדת קבלה': 'footwork_ready', 'גישה לרשת': 'footwork_net', 'עבודת רגליים שוער': 'gkFootwork', 'מסירה חיצונית': 'pass_outside',
  'בעיטת גב כף רגל': 'kick_instep', 'בעיטת דריבל בקביים': 'amputeeKick_dribble', 'פנייה מהירה בקביים': 'crutchTurn', 'לייאפ כיסא': 'wcLayup',
  'חסימת ריבאונד כיסא': 'wcRebound', 'הגנה כיסא': 'wcDefense', 'ווליי כיסא': 'wcVolley', 'קבלה כיסא': 'wcReturn', 'דרופ שוט כיסא': 'wcDropShot',
  'הוק שוט כיסא': 'wcHookShot', 'עצירה ביד אחת': 'gkDive_one', 'עצירה נמוכה': 'gkDive_low', 'תפיסה גבוהה': 'gkCatchHigh', 'שחרור מהיר': 'gkQuickRelease',
  'חסימה בקביים': 'crutchBlock', 'פיק אנד רול כיסא': 'wcPickRoll', 'מהיר כיסא': 'wcFast', 'ספליט סטפ כיסא': 'wcSplitStep', 'התאוששות דחיפה כיסא': 'wcRecovery',
  'חזרה מספרינט': 'runInPlace', "לאנג' הפוך": 'lunge', 'ספליט סקוואט בולגרי': 'lunge', 'הרמת ירכיים': 'gluteBridge', 'הרחבת טריצפס מעל': 'tricep' };
// the catalog's sport families → the app's sport keys
const FAMILY = { all: ['fitness'], field: ['football', 'footballAmputee'], court: ['basketball', 'basketballWheelchair'], racket: ['tennis', 'tennisWheelchair'],
  seated: ['basketballWheelchair', 'tennisWheelchair'] };
const RUNNING = new Set(['runInPlace', 'highKnees', 'buttKicks', 'aSkip', 'accelMarch', 'lateralShuffle']);
const REHAB_CAT = new Set(['miniSquat', 'gluteBridge', 'wallSit', 'kneeUpBalance', 'plank', 'lateralRaise', 'kneeLiftMarch']);
// not catalog patterns and not analyzer motions: the idle stance + the NEW stretches
const EXTRA = {
  idle: { needs: [], sports: ['fitness'] },
  hamstringReach: { needs: ['standing', 'bilateralStance'], cue: 'גב ארוך, הידיים יורדות לאורך הרגליים', sports: ['fitness', 'rehab'], isNew: true },
  quadStretch: { needs: ['standing'], cue: 'הברכיים צמודות, העקב לכיוון הישבן', sports: ['fitness', 'rehab'], isNew: true },
  sideBend: { needs: ['standing'], cue: 'היד נמתחת מעל הראש, האגן נשאר במקום', sports: ['fitness', 'rehab'], isNew: true },
  overheadReach: { needs: ['standing', 'bilateralStance'], cue: 'נמתחים למעלה ועולים על הבהונות', sports: ['fitness'], isNew: true },
};
const PROP = { wallSit: 'wall' };

const exercises = {}, clips = {};
for (const [name, m] of Object.entries(ev.actions)) {
  clips[name] = { kind: m.kind, frames: m.frames, events: m.events, support: m.support || null, crutch: !!m.crutch, seated: !!m.seated, stump: m.stump || null };
  if (name.includes('__')) continue;
  const p = PATTERNS[m.key], x = EXTRA[m.key] || {};
  const cueKey = m.cue_key || (Object.entries(CUE_ALIAS).find(([, v]) => v === m.key) || [])[0] || m.key;
  const ins = getExerciseInstruction('', cueKey);
  let sports = m.sports || x.sports || (p ? (p.sports === 'all' ? FAMILY.all : p.sports.flatMap(f => FAMILY[f] || [])) : ['fitness']);
  if (RUNNING.has(m.key)) sports = [...new Set([...sports, 'running'])];
  if (REHAB_CAT.has(m.key) || (p && p.qualities?.includes('rehab'))) sports = [...new Set([...sports, 'rehab'])];
  exercises[m.key] = {
    he: p?.name?.he || m.he, cue: p?.cue?.he || x.cue || ins?.steps?.[0] || '', needs: p?.needs || m.needs || x.needs || [],
    group: m.group, sports, isNew: !!x.isNew || !!m.new, catalog: !!p, warmup: !!m.warmup, prop: m.prop || PROP[m.key] || null,
    steps: ins?.steps || [], safety: ins?.safety || '', crutch: !!m.crutch, seated: !!m.seated,
  };
}
// coverage: every app name → its clip
const names = table.map(r => {
  const clip = NAME_CLIP[r.name] || (exercises[r.cue] ? r.cue : CUE_ALIAS[r.cue]);
  return { name: r.name, cue: r.cue, clip: exercises[clip] ? clip : null };
});
const missing = names.filter(n => !n.clip);
const sports = Object.values(SPORT_LIBRARY).map(s => ({ id: s.id, he: s.name.he, tempo: s.tempoScale || 1, family: s.family }));
const data = { fps: ev.fps, sides: ev.sides, axes: ev.axes, crutchLen: ev.crutch_len || 0.78, exercises, clips, names, sports };
const page = readFileSync(join(here, 'page.html'), 'utf8')
  .replace('__DATA__', () => JSON.stringify(data))
  .replace('__FITS__', () => patternFitsBody.toString());
writeFileSync(join(here, 'index.html'), page);
// the model as base64 text — artifact pages serve no .glb (the page decodes it)
writeFileSync(join(here, 'coach.glb.txt'), readFileSync(join(here, 'coach.glb')).toString('base64'));
// the app's clip index (coach3d branch): which clip each exercise / name / warm-up move plays — written next to the app's code
if (process.env.COACH_INDEX_OUT) {
  const MOVES = { arm_circles: 'armCircles', single_arm_circle: 'singleArmCircle', twist: 'trunkRotation', side_steps: 'lateralShuffle', single_knee: 'kneeLiftMarch',
    high_knees: 'highKnees', kick: 'shadowKick', punches: 'punches', chest_pass: 'shadowChestPass', idle: 'idle' };
  const PROFILE = { footballKick: 'shadowKick' };
  const idx = { fps: ev.fps, sides: ev.sides, axes: ev.axes, crutchLen: ev.crutch_len || 0.78, clips: Object.fromEntries(Object.entries(clips).map(([k, c]) => [k, { kind: c.kind, frames: c.frames, events: c.events, support: c.support, crutch: c.crutch, seated: c.seated, stump: c.stump }])),
    exercises: Object.fromEntries(Object.entries(exercises).map(([k, e]) => [k, { sports: e.sports, needs: e.needs, seated: e.seated, crutch: e.crutch, prop: e.prop }])),
    nameClip: NAME_CLIP, cueAlias: CUE_ALIAS, moves: MOVES, profiles: PROFILE };
  writeFileSync(process.env.COACH_INDEX_OUT, JSON.stringify(idx));
  console.log('clip index →', process.env.COACH_INDEX_OUT);
}
console.log('coach preview:', Object.keys(exercises).length, 'exercises,', Object.keys(clips).length, 'clips,', names.length, 'app names,', missing.length, 'without a clip', missing.map(n => n.name + '/' + n.cue).join(', '));
