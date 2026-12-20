// CO-TRAINING (Stage 6.5 v2) — the trainee's OWN workouts, read from his own stored plan (users/{uid}.trainingPlan —
// read-only, as the dashboard stored it: each day's exercises with their analyzer name, sets, reps / seconds), turned
// into the co-training's steps. Each exercise's analyzer is found at run time with the app's OWN getAnalyzer (as is).
//
// ⚠ v2 LIMIT (the owner decides — COMMUNITY_PLAN §4): the solo workout ADAPTS a day before it is trained
// (Training.jsx buildTodayExercises / finalizeToday: today's catalog build, the equipment fit, the pain-history
// protection, the difficulty step, the physiotherapist's plan + limits). Those functions live INSIDE Training.jsx;
// using them here needs a change to an existing file (moving them to a module) or a copy — the owner's decision.
// Until then the STORED day is used, and ONLY for a trainee with no physiotherapist limits / plan and no recent pain.

// a day's label may be a string or the catalog's { he, en }
const label = (v) => (typeof v === 'string' ? v : v?.he || v?.en || '');
const num = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : null; };

/** The workouts a trainee can pick: each day of his plan (the week shown + the day's goal / focus). */
export function workoutsFromPlan(plan) {
  const out = [];
  (plan?.weeks || []).forEach((w, wi) => (w.days || []).forEach((d, di) => {
    if (!d?.exercises?.length) return;
    out.push({ id: `w${wi + 1}d${di + 1}`, week: wi + 1, day: di + 1, he: `שבוע ${wi + 1} · אימון ${di + 1}${label(d.focus) || label(d.goalName) ? ` · ${label(d.focus) || label(d.goalName)}` : ''}`, exercises: d.exercises });
  }));
  return out;
}

/** A workout → the co-training plan: one step per exercise (a reps target = sets × reps; a timed one = sets × seconds). */
export function planFromWorkout(w) {
  const steps = (w?.exercises || []).map((e, i) => {
    const sets = num(e.sets) || 1; const reps = num(e.reps) || 10;
    const timed = !!e.timed || e.unit === 'seconds';
    return {
      id: `${i}-${e.catalogId || e.name}`, he: e.name, analyzerName: e.analyzerName || e.name,
      reps: timed ? null : sets * reps,
      seconds: timed ? sets * reps + 5 : Math.max(60, sets * reps * 4),
    };
  });
  return { id: w?.id || 'none', he: w?.he || '', steps };
}

/** Can this trainee use his stored day in co-training (v2)? { ok, reason } — no physio limits / plan, no pain in 14 days. */
export function storedPlanAllowed({ clinicalDocs = 0, recentPain = 0 }) {
  if (clinicalDocs > 0) return { ok: false, reason: 'יש לך מגבלות או תוכנית מהפיזיותרפיסט — כרגע הן מותאמות רק באימון האישי. האימון המשותף ייפתח לך אחרי ההחלטה על חיבור מנוע האימון.' };
  if (recentPain > 0) return { ok: false, reason: 'דיווחת על כאב לאחרונה — באימון האישי האימון מותאם לזה. האימון המשותף ייפתח לך אחרי ההחלטה על חיבור מנוע האימון.' };
  return { ok: true, reason: null };
}
