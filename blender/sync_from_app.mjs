// Copies the app's Ghost angles (exerciseProfiles.js → ghost) into blender/trainer_exercises.py (the
// APP_GHOSTS block), so the Blender clips are the SAME motion the app's Ghost draws. Read-only on the app.
// Run from the repo root:  node blender/sync_from_app.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const { EXPERT_PROFILES } = await import(pathToFileURL(join(here, '..', 'client', 'src', 'engine', 'exercise', 'exerciseProfiles.js')).href);
const ghosts = {}, kinds = {};
for (const [k, p] of Object.entries(EXPERT_PROFILES)) if (p.ghost) { ghosts[k] = p.ghost; kinds[k] = p.kind; }
const file = join(here, 'trainer_exercises.py');
const py = readFileSync(file, 'utf8');
const a = py.indexOf('# >>> APP_GHOSTS BEGIN'), b = py.indexOf('# >>> APP_GHOSTS END');
if (a < 0 || b < 0) throw new Error('APP_GHOSTS markers not found');
const block = `# >>> APP_GHOSTS BEGIN\n# synced ${new Date().toISOString().slice(0, 10)} from client/src/engine/exercise/exerciseProfiles.js — ${Object.keys(ghosts).length} profiles\n`
  + `APP_GHOSTS = json.loads(r'''${JSON.stringify(ghosts)}''')\nAPP_KIND_SYNC = json.loads(r'''${JSON.stringify(kinds)}''')\n`;
writeFileSync(file, py.slice(0, a) + block + py.slice(b));
console.log('APP_GHOSTS synced:', Object.keys(ghosts).length, 'profiles');
