import { describe, it, expect } from 'vitest';
import { createSession, reduce, bothReady, goalAgreed, myNextStep, secondsLeft, stepOf, PHASE } from '../coTraining/session.js';
import { coGoals, jointGoals, buildGoalWorkout, coTrainingAllowed, goalName } from '../coTraining/goalWorkout.js';
import { createCoCoach, captionFor, captionText, lineKind, myTraineeData, MIN_GAP_MS } from '../coTraining/coCoach.js';
import { createQualityGovernor, LADDER, POSE_MIN_FPS, CALM_MS } from '../coTraining/quality.js';
import { getAnalyzer } from '../../utils/exerciseAnalysis.js';
import { DEMO_PROFILE } from '../../../harness/ui/demoData.js';

// two real trainees: an amputee-football player (the demo) and a 16-year-old able-bodied footballer
const DANI = DEMO_PROFILE;
const YOSSI = { ...DEMO_PROFILE, age: 16, sport: 'football', amputationSide: null, amputationLevel: null, mobilityAid: 'none', disability: null };
const GA = coGoals(DANI, 'dani'); const GB = coGoals(YOSSI, 'yossi');
const JOINT = jointGoals(GA, GB);

describe('6.5 v3 — ONE shared goal, a full workout around it from the app\'s own catalog', () => {
  it('each trainee gets the goals the catalog builds for HIS body (his own first); the joint list = the goals both can train', () => {
    expect(GA.filter(g => g.mine).map(g => g.id)).toEqual(['balanceCore', 'upperBody']);
    expect(GB.filter(g => g.mine).map(g => g.id)).toEqual(['speed', 'agility']);
    expect(JOINT.length).toBeGreaterThan(2);
    for (const g of JOINT) { expect(GA.some(x => x.id === g.id)).toBe(true); expect(GB.some(x => x.id === g.id)).toBe(true); }
    expect(JOINT[0].mineA || JOINT[0].mineB).toBe(true);                    // someone's own goal first
    expect(goalName('strength')).toBe('כוח');
  });
  it('the workout around the goal is the catalog\'s full session for each body: warm-up → main → … → finish', () => {
    const a = buildGoalWorkout(DANI, 'dani', 'strength', '123456');
    const b = buildGoalWorkout(YOSSI, 'yossi', 'strength', '123456');
    for (const w of [a, b]) {
      const blocks = w.steps.map(x => x.block);
      expect(blocks[0]).toBe('prep'); expect(blocks).toContain('main');
      expect(blocks.indexOf('main')).toBeGreaterThan(blocks.lastIndexOf('prep'));
      expect(w.steps.length).toBeGreaterThan(4);
    }
    expect(a.steps.map(x => x.he)).not.toEqual(b.steps.map(x => x.he));     // each body its own exercises
    expect(buildGoalWorkout(DANI, 'dani', 'strength', '123456')).toEqual(a); // the same on every build (the session seed)
  });
  it('each exercise uses EXACTLY the analyzer the solo workout uses (getAnalyzer(analyzerName || name), as is)', () => {
    const w = buildGoalWorkout(YOSSI, 'yossi', 'strength', '1');
    for (const st of w.steps) expect(typeof getAnalyzer(st.analyzerName).analyze).toBe('function');
    expect(w.steps.every(st => st.reps === null ? st.seconds > 0 : st.reps > 0)).toBe(true);
  });
  it('safety (until option A): no co-training with physio limits / plan or recent pain', () => {
    expect(coTrainingAllowed({}).ok).toBe(true);
    expect(coTrainingAllowed({ clinicalDocs: 1 }).ok).toBe(false);
    expect(coTrainingAllowed({ recentPain: 2 }).reason).toContain('כאב');
  });
});

describe('6.5 v3 — the shared session: choose a goal together, each trains his own workout around it', () => {
  const PA = buildGoalWorkout(DANI, 'dani', 'strength', '1');
  const PB = buildGoalWorkout(YOSSI, 'yossi', 'strength', '1');
  const lobby = (me) => {
    let s = createSession({ me, partner: me === 'dani' ? 'yossi' : 'dani', leader: 'dani' });
    for (const e of [{ type: 'goals', who: 'dani', list: GA.map(g => g.id) }, { type: 'goals', who: 'yossi', list: GB.map(g => g.id) }]) s = reduce(s, e);
    return s;
  };
  it('one proposes, the other agrees; a new proposal resets the agreement, the workouts and "ready"', () => {
    let s = lobby('dani');
    s = reduce(s, { type: 'propose', who: 'dani', goal: 'power', at: 1 }); expect(goalAgreed(s)).toBe(false);
    s = reduce(s, { type: 'agree', who: 'yossi', goal: 'strength' }); expect(goalAgreed(s)).toBe(false);   // not the proposed one
    s = reduce(s, { type: 'propose', who: 'yossi', goal: 'strength', at: 2 });
    s = reduce(s, { type: 'agree', who: 'dani', goal: 'strength' }); expect(goalAgreed(s)).toBe(true);
    s = reduce(s, { type: 'plan', who: 'dani', plan: PA }); s = reduce(s, { type: 'ready', who: 'dani', value: true });
    s = reduce(s, { type: 'propose', who: 'dani', goal: 'power', at: 3 });
    expect(goalAgreed(s)).toBe(false); expect(s.p.dani.plan).toBeNull(); expect(s.p.dani.ready).toBe(false);
  });
  it('the start needs the agreed goal + both workouts + both ready; then each moves at his own pace', () => {
    let s = lobby('yossi');
    for (const e of [{ type: 'propose', who: 'dani', goal: 'strength', at: 1 }, { type: 'plan', who: 'dani', plan: PA }, { type: 'ready', who: 'dani', value: true }, { type: 'ready', who: 'yossi', value: true }]) s = reduce(s, e);
    expect(bothReady(s)).toBe(false);                                                    // yossi did not agree yet
    s = reduce(s, { type: 'agree', who: 'yossi', goal: 'strength' }); s = reduce(s, { type: 'plan', who: 'yossi', plan: PB });
    expect(bothReady(s)).toBe(true);
    s = reduce(s, { type: 'start', at: 0 });
    expect(stepOf(s, 'yossi').block).toBe('prep'); expect(stepOf(s, 'dani').he).toBe(PA.steps[0].he);
    const first = PB.steps[0];
    expect(myNextStep(s, 1000)).toBeNull();
    expect(myNextStep(s, first.seconds * 1000)).toEqual({ type: 'step', who: 'yossi', index: 1, at: first.seconds * 1000 });
    expect(secondsLeft(s, 'dani', 0)).toBe(PA.steps[0].seconds);
  });
  it('a PAIN stop ends it for that trainee only; a hidden camera can be lifted; both stopped = the end', () => {
    let s = lobby('dani');
    for (const e of [{ type: 'propose', who: 'dani', goal: 'strength', at: 1 }, { type: 'agree', who: 'yossi', goal: 'strength' }, { type: 'plan', who: 'dani', plan: PA }, { type: 'plan', who: 'yossi', plan: PB }, { type: 'ready', who: 'dani', value: true }, { type: 'ready', who: 'yossi', value: true }, { type: 'start', at: 0 }]) s = reduce(s, e);
    s = reduce(s, { type: 'pause', who: 'yossi', reason: 'hidden' }); s = reduce(s, { type: 'resume', who: 'yossi' }); expect(s.p.yossi.paused).toBeNull();
    s = reduce(s, { type: 'pause', who: 'yossi', reason: 'pain' }); s = reduce(s, { type: 'resume', who: 'yossi' });
    expect(s.p.yossi.stopped).toBe(true); expect(s.phase).toBe(PHASE.TRAINING);
    s = reduce(s, { type: 'pause', who: 'dani', reason: 'pain' }); expect(s.phase).toBe(PHASE.DONE);
  });
});

describe('6.5 v3 — the professional coach for two: each device its own trainee', () => {
  it('the expert coach\'s line kinds → the caption: correction / stop = to improve, praise = good, positioning = mine only', () => {
    expect(lineKind({ kind: 'correction' })).toBe('fix');
    expect(lineKind({ kind: 'stop' })).toBe('fix');
    expect(lineKind({ kind: 'praise' })).toBe('good');
    expect(lineKind({ rate: 1.1 })).toBeNull();
    expect(captionFor('דני', { kind: lineKind({ kind: 'praise' }) }, 'הברך יציבה')).toEqual({ k: 'cap', name: 'דני', kind: 'good', text: 'הברך יציבה' });
  });
  it('MY trainee data (level, classification, standing / seated) goes into MY coach\'s facts only', () => {
    const d = myTraineeData({ skillLevel: 'advanced' }, { he: 'כדורגל קטועים · עומד' }, { wheelchair: false, crutches: true });
    expect(d).toMatchObject({ level: 'מתקדם', stance: 'עומד עם קביים', seated: false });
    expect(myTraineeData({}, {}, { wheelchair: true }).seated).toBe(true);
    const c = createCoCoach({ myName: 'דני', partnerName: 'יוסי', body: d.body });
    expect(c.myLine({ type: 'warning', text: 'x' }, { exercise: 'e', rep: 1, now: 9999 }).facts.body).toContain('מתקדם');
  });
});

describe('6.5 — the analyzer-based lines (an exercise the expert coach has no profile for): good + to improve, by name', () => {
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
