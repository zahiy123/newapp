// ============================================================
// CO-TRAINING v3 (owner 2026-12-20) — a SHARED GOAL, and a full workout built around it from the app's own catalog.
//
// ⛔ IRON LAW: the app's catalog is used AS IS (engine/catalog — planContext / rebuildPlanFromCatalog / GOALS), the
// limb profile AS IS (engine/limbProfile), the exercise → analyzer mapping AS IS (utils/exerciseAnalysis getAnalyzer).
// Nothing of the solo workout is edited or copied.
//   • each trainee's ALLOWED goals = the catalog's own choice for HIS profile + body (planContext(...).allowed)
//   • the two choose together ONE goal both are allowed (one proposes, the other agrees)
//   • EACH device builds the full session around that goal for ITS OWN trainee's body — the catalog's own session:
//     prep (the warm-up) → main → support / sport → cooldown (the finish) — one step per exercise
// ⚠ the solo workout ADAPTS a day further (Training.jsx: the equipment fit, the pain-history protection, the difficulty
// step, the physiotherapist's plan + limits — inside Training.jsx, option A pending) → still gated (coTrainingAllowed).
// ============================================================

import { planContext, rebuildPlanFromCatalog } from '../../engine/catalog/planBuilder';
import { GOALS } from '../../engine/catalog/sessionPlanner';
import { getLimbProfile, trainingLimbs } from '../../engine/limbProfile';

const num = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : null; };
export const goalName = (id) => GOALS[id]?.name?.he || id;
export const BLOCK_HE = Object.freeze({ prep: 'חימום', main: 'עיקרי', support: 'משלים', sport: 'ענף', cooldown: 'סיום' });

/** The trainee's limbs as the workout plans for them (the app's own view). */
export const limbsOf = (profile) => trainingLimbs(getLimbProfile(profile || {}), profile?.todayMobility || null);

/** The goals the catalog allows THIS trainee (his profile + body). */
export function allowedGoals(profile, uid) {
  const ctx = planContext({ ...(profile || {}), uid }, limbsOf(profile), uid);
  return (ctx.allowed || []).filter(g => GOALS[g]);
}

/** The goals BOTH may train (in the first trainee's order). */
export const sharedGoals = (a = [], b = []) => a.filter(g => b.includes(g));

// a goal fits a track: rehab tracks build rehab goals only; a sport / fitness track never a rehab goal
const fitsTrack = (g, track) => (track === 'rehab_only' ? g.startsWith('rehab') && g !== 'rehabSport'
  : track === 'rehab_sport' ? g.startsWith('rehab') : !g.startsWith('rehab'));

/**
 * The goals a CO-TRAINING can be built around for this trainee: every catalog goal of HIS track the catalog really
 * builds for HIS body (a session with a main block) — his own chosen goals first (personal goals often differ between
 * two trainees; a joint session may train any goal both can do). Returns [{ id, he, mine }].
 */
export function coGoals(profile, uid) {
  const lp = limbsOf(profile);
  const ctx = planContext({ ...(profile || {}), uid }, lp, uid);
  const mine = (ctx.allowed || []).filter(g => GOALS[g]);
  const all = Object.keys(GOALS).filter(g => fitsTrack(g, ctx.track)).filter(g => buildGoalWorkout(profile, uid, g, 'probe').steps.some(s => s.block === 'main'));
  const ordered = [...mine.filter(g => all.includes(g)), ...all.filter(g => !mine.includes(g))];
  return ordered.map(g => ({ id: g, he: goalName(g), mine: mine.includes(g) }));
}

/** The joint choice: the goals BOTH can train, each marked whose personal goal it is. */
export function jointGoals(a = [], b = []) {
  const bm = new Map(b.map(x => [x.id, x]));
  return a.filter(x => bm.has(x.id)).map(x => ({ id: x.id, he: x.he, mineA: x.mine, mineB: bm.get(x.id).mine }))
    .sort((x, y) => (y.mineA + y.mineB) - (x.mineA + x.mineB));
}

/**
 * The full workout around `goal` for THIS trainee — the catalog's own session for his body (the same seed on both
 * devices: a session code), as co-training steps: { id, he, goal, steps:[{ id, he, block, analyzerName, catalogId, reps | null, seconds }] }.
 */
export function buildGoalWorkout(profile, uid, goal, seed) {
  const lp = limbsOf(profile);
  const ctx = { ...planContext({ ...(profile || {}), uid }, lp, `${seed}|${uid}`), allowed: [goal] };
  const day = rebuildPlanFromCatalog({ weeks: [{ days: [{ goal }] }] }, ctx, true)?.weeks?.[0]?.days?.[0];
  const steps = (day?.exercises || []).map((e, i) => {
    const sets = num(e.sets) || 1; const reps = num(e.reps) || 10;
    const timed = !!e.timed || e.unit === 'seconds' || e.block === 'prep' || e.block === 'cooldown';
    const secs = num(e.reps) || 30;
    return {
      id: `${i}-${e.catalogId || e.name}`, he: e.name, block: e.block || 'main', analyzerName: e.analyzerName || e.name, catalogId: e.catalogId || null,
      reps: timed ? null : sets * reps,
      seconds: timed ? Math.min(240, sets * secs + 5) : Math.max(60, sets * reps * 4),
    };
  });
  return { id: `${goal}-${seed}`, goal, he: goalName(goal), steps };
}

/** v2 / v3 safety (until option A): co-training only with no physiotherapist limits / plan / lock and no pain in 14 days. */
export function coTrainingAllowed({ clinicalDocs = 0, recentPain = 0 }) {
  if (clinicalDocs > 0) return { ok: false, reason: 'יש לך מגבלות או תוכנית מהפיזיותרפיסט — כרגע הן מותאמות רק באימון האישי. האימון המשותף ייפתח לך אחרי חיבור מנוע האימון (אופציה A).' };
  if (recentPain > 0) return { ok: false, reason: 'דיווחת על כאב לאחרונה — באימון האישי האימון מותאם לזה. האימון המשותף ייפתח לך אחרי חיבור מנוע האימון (אופציה A).' };
  return { ok: true, reason: null };
}
