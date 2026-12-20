import { describe, it, expect } from 'vitest';
import { createSession, reduce, bothReady, myNextStep, secondsLeft, stepOf, PHASE } from '../coTraining/session.js';
import { workoutsFromPlan, planFromWorkout, storedPlanAllowed } from '../coTraining/workouts.js';
import { createCoCoach, captionFor, captionText, MIN_GAP_MS } from '../coTraining/coCoach.js';
import { createQualityGovernor, LADDER, POSE_MIN_FPS, CALM_MS } from '../coTraining/quality.js';
import { getAnalyzer, analyzeGenericReps } from '../../utils/exerciseAnalysis.js';

// a stored plan as the dashboard keeps it (the fields the catalog writes)
const PLAN = { weeks: [{ days: [
  { focus: 'שיווי משקל וליבה', exercises: [{ name: 'פלאנק', analyzerName: 'פלאנק', sets: 3, reps: '20', timed: true }, { name: 'רוטציות גו', analyzerName: 'סיבובי גו', sets: 3, reps: '10' }] },
  { goalName: 'כוח', exercises: [{ name: 'סקוואט', analyzerName: 'סקוואט', sets: 2, reps: '8' }] },
] }] };
const P1 = planFromWorkout(workoutsFromPlan(PLAN)[0]);
const P2 = planFromWorkout(workoutsFromPlan(PLAN)[1]);

describe('6.5 v2 — the trainee\'s OWN workouts, from his own stored plan', () => {
  it('each day of the plan is a workout; each exercise a step (sets × reps; a timed one by seconds)', () => {
    const ws = workoutsFromPlan(PLAN);
    expect(ws.map(w => w.he)).toEqual(['שבוע 1 · אימון 1 · שיווי משקל וליבה', 'שבוע 1 · אימון 2 · כוח']);
    expect(P1.steps[0]).toMatchObject({ he: 'פלאנק', reps: null, seconds: 65 });
    expect(workoutsFromPlan({ weeks: [{ days: [{ focus: { he: 'ליבה', en: 'Core' }, exercises: [{ name: 'פלאנק' }] }] }] })[0].he).toBe('שבוע 1 · אימון 1 · ליבה');   // the catalog's { he, en }
    expect(P1.steps[1]).toMatchObject({ he: 'רוטציות גו', analyzerName: 'סיבובי גו', reps: 30 });
  });
  it('each step uses EXACTLY the analyzer the solo workout uses for that exercise (getAnalyzer(analyzerName || name), as is)', () => {
    const ex = PLAN.weeks[0].days[0].exercises;
    expect(P1.steps.map(s => s.analyzerName)).toEqual(ex.map(e => e.analyzerName || e.name));
    expect(getAnalyzer(P1.steps[0].analyzerName).cueKey).toBe('plank');
    expect(getAnalyzer(P2.steps[0].analyzerName).cueKey).toBe('squat');
    expect(typeof getAnalyzer(P1.steps[1].analyzerName).analyze).toBe('function');   // (the solo app's generic counter for this one — the same here)
    expect(getAnalyzer('סקוואט', { seated: true }).analyze).not.toBe(analyzeGenericReps);
  });
  it('v2 safety: the stored day only with no physio limits / plan and no recent pain', () => {
    expect(storedPlanAllowed({}).ok).toBe(true);
    expect(storedPlanAllowed({ clinicalDocs: 1 }).ok).toBe(false);
    expect(storedPlanAllowed({ recentPain: 2 }).reason).toContain('כאב');
  });
});

describe('6.5 v2 — the shared session: each trains HIS OWN workout, together', () => {
  const mk = (me) => createSession({ me, partner: me === 'dani' ? 'yossi' : 'dani', leader: 'dani', plans: { [me]: me === 'dani' ? P1 : P2 } });
  it('the partner\'s workout arrives; both ready (with a workout) → the common start on both devices', () => {
    let a = mk('dani'); let b = mk('yossi');
    for (const e of [{ type: 'plan', who: 'yossi', plan: P2 }, { type: 'plan', who: 'dani', plan: P1 }, { type: 'ready', who: 'dani', value: true }, { type: 'ready', who: 'yossi', value: true }]) { a = reduce(a, e); b = reduce(b, e); }
    expect(bothReady(a)).toBe(true); expect(bothReady(b)).toBe(true);
    a = reduce(a, { type: 'start', at: 1000 }); b = reduce(b, { type: 'start', at: 1000 });
    expect(stepOf(a, 'dani').he).toBe('פלאנק'); expect(stepOf(a, 'yossi').he).toBe('סקוואט');
    expect(stepOf(b, 'dani').he).toBe('פלאנק');
  });
  it('each moves on at his own pace (his time / his target); the session ends when both finished', () => {
    let s = mk('yossi');
    for (const e of [{ type: 'plan', who: 'dani', plan: P1 }, { type: 'ready', who: 'dani', value: true }, { type: 'ready', who: 'yossi', value: true }, { type: 'start', at: 0 }]) s = reduce(s, e);
    expect(myNextStep(s, 1000)).toBeNull();
    s = reduce(s, { type: 'rep', who: 'yossi', index: 0, count: 16 });
    expect(myNextStep(s, 2000)).toEqual({ type: 'step', who: 'yossi', index: 1, at: 2000 });
    s = reduce(s, myNextStep(s, 2000));
    expect(s.p.yossi.done).toBe(true); expect(s.phase).toBe(PHASE.TRAINING);       // the partner is still training
    expect(secondsLeft(s, 'dani', 30000)).toBe(35);
    s = reduce(s, { type: 'step', who: 'dani', index: 1, at: 65000 });
    s = reduce(s, { type: 'step', who: 'dani', index: 2, at: 90000 });
    expect(s.phase).toBe(PHASE.DONE);
  });
  it('a PAIN stop ends it for that trainee only; a hidden camera can be lifted', () => {
    let s = mk('dani');
    for (const e of [{ type: 'plan', who: 'yossi', plan: P2 }, { type: 'ready', who: 'dani', value: true }, { type: 'ready', who: 'yossi', value: true }, { type: 'start', at: 0 }]) s = reduce(s, e);
    s = reduce(s, { type: 'pause', who: 'yossi', reason: 'hidden' }); s = reduce(s, { type: 'resume', who: 'yossi' }); expect(s.p.yossi.paused).toBeNull();
    s = reduce(s, { type: 'pause', who: 'yossi', reason: 'pain' }); s = reduce(s, { type: 'resume', who: 'yossi' });
    expect(s.p.yossi.stopped).toBe(true); expect(s.phase).toBe(PHASE.TRAINING);
    s = reduce(s, { type: 'pause', who: 'dani', reason: 'pain' }); expect(s.phase).toBe(PHASE.DONE);
  });
});

describe('6.5 v2 — the app\'s coach for two: good + to improve, by name', () => {
  it('a correction first (my name, my measured error), then — after a quiet while — a praise (the existing praise mode)', () => {
    const c = createCoCoach({ myName: 'דני', partnerName: 'יוסי' });
    const fix = c.myLine({ type: 'warning', text: 'הירכיים שוקעות! הרם אותן' }, { exercise: 'פלאנק', rep: 2, now: 10000 });
    expect(fix).toMatchObject({ kind: 'fix', facts: { name: 'דני', error: { what: 'הירכיים שוקעות! הרם אותן' } } });
    expect(c.myLine({ type: 'good', text: 'גב ישר' }, { exercise: 'פלאנק', rep: 3, now: 10000 + MIN_GAP_MS })).toBeNull();   // quiet after a fix
    const good = c.myLine({ type: 'good', text: 'גב ישר, מעולה' }, { exercise: 'פלאנק', rep: 4, now: 20000 });
    expect(good).toMatchObject({ kind: 'good', facts: { name: 'דני', mode: 'praise' } });
    const ms = c.myLine(null, { exercise: 'פלאנק', rep: 10, now: 30000 });
    expect(ms.kind).toBe('good'); expect(ms.facts.error.what).toContain('10');
    expect(c.myLine(null, { exercise: 'פלאנק', rep: 10, now: 40000 })).toBeNull();                                      // that milestone was said
  });
  it('the silent caption carries MY name + good / to improve — never a pain line', () => {
    const c = createCoCoach({ myName: 'דני', partnerName: 'יוסי' });
    const line = c.myLine({ type: 'warning', text: 'x' }, { exercise: 'e', rep: 1, now: 9999 });
    expect(captionFor('דני', line, 'הורד את הירכיים')).toEqual({ k: 'cap', name: 'דני', kind: 'fix', text: 'הורד את הירכיים' });
    expect(captionText({ name: 'דני', kind: 'good', text: 'יפה' })).toBe('דני: ✓ יפה');
    expect(captionText({ name: 'דני', kind: 'fix', text: 'ישר' })).toBe('דני: ↺ ישר');
    expect(captionFor('דני', { kind: 'pain' }, 'כואב')).toBeNull();
  });
  it('JOINT lines carry BOTH names (ready / motivate); my pain → the pain mode, action stop', () => {
    const c = createCoCoach({ myName: 'דני', partnerName: 'יוסי' });
    expect(c.joint('start')).toMatchObject({ name: 'דני ויוסי', mode: 'ready' });
    expect(c.joint('finish').mode).toBe('motivate');
    expect(c.pain()).toMatchObject({ name: 'דני', mode: 'pain', action: 'stop' });
  });
});

describe('6.5 — the video gives way to the movement detection', () => {
  it('a slow detector steps the video down; a calm while steps it back up; no person = no signal', () => {
    const g = createQualityGovernor();
    expect(g.update({ poseFps: null }, 0)).toBe(0);
    expect(g.update({ poseFps: POSE_MIN_FPS - 1 }, 1000)).toBe(1);
    expect(g.update({ poseFps: 8 }, 2000)).toBe(2);
    expect(g.update({ poseFps: 25 }, 3000)).toBe(2);
    expect(g.update({ poseFps: 25 }, 3000 + CALM_MS)).toBe(1);
    expect(LADDER[0]).toMatchObject({ maxFramerate: 15 });
  });
});
