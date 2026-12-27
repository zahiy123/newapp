// THE 3D COACH PREVIEW — builds coach_preview/index.html from page.html + the app's catalog (names, cues, body needs,
// and the app's own fit rule patternFitsBody) + the clips' events (coach.events.json from blender/trainer_exercises.py).
// Preview only: nothing in client/ changes. Run: node coach_preview/build.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const { PATTERNS, patternFitsBody } = await import(pathToFileURL(join(here, '..', 'client', 'src', 'engine', 'catalog', 'patterns.js')).href);
const ev = JSON.parse(readFileSync(join(here, 'coach.events.json'), 'utf8'));

// exercises that are not catalog patterns (the idle stance + the NEW stretches): their body needs, written here
const EXTRA = {
  idle: { needs: [] },
  hamstringReach: { needs: ['standing', 'bilateralStance'], cue: 'גב ארוך, הידיים יורדות לאורך הרגליים' },
  quadStretch: { needs: ['standing'], cue: 'הברכיים צמודות, העקב לכיוון הישבן' },
  sideBend: { needs: ['standing'], cue: 'היד נמתחת מעל הראש, האגן נשאר במקום' },
  overheadReach: { needs: ['standing', 'bilateralStance'], cue: 'נמתחים למעלה ועולים על הבהונות' },
};
const exercises = {}, clips = {};
for (const [name, m] of Object.entries(ev.actions)) {
  clips[name] = { kind: m.kind, frames: m.frames, events: m.events, support: m.support || null };
  if (name.includes('__')) continue;
  const p = PATTERNS[m.key], x = EXTRA[m.key] || {};
  exercises[m.key] = { he: p?.name?.he || m.he, cue: p?.cue?.he || x.cue || '', needs: p?.needs || x.needs || [], group: m.group, inApp: m.in_app && !!p };
}
const data = { fps: ev.fps, sides: ev.sides, axes: ev.axes, exercises, clips };
const page = readFileSync(join(here, 'page.html'), 'utf8')
  .replace('__DATA__', () => JSON.stringify(data))
  .replace('__FITS__', () => patternFitsBody.toString());
writeFileSync(join(here, 'index.html'), page);
// the model as base64 text — artifact pages serve no .glb (the page decodes it)
writeFileSync(join(here, 'coach.glb.txt'), readFileSync(join(here, 'coach.glb')).toString('base64'));
console.log('coach preview:', Object.keys(exercises).length, 'exercises,', Object.keys(clips).length, 'clips');
