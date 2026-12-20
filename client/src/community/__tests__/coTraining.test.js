import { describe, it, expect } from 'vitest';
import { createSession, reduce, bothReady, nextEvent, secondsLeft, PHASE, currentStep } from '../coTraining/session.js';
import { CO_PLAN_V1 } from '../coTraining/plan.js';
import { createCoCoach, route, MIN_GAP_MS } from '../coTraining/coCoach.js';
import { createQualityGovernor, LADDER, POSE_MIN_FPS, CALM_MS } from '../coTraining/quality.js';
import * as analyzers from '../../utils/exerciseAnalysis.js';

const mk = (me = 'dani', leader = 'dani') => createSession({ me, partner: me === 'dani' ? 'yossi' : 'dani', leader, plan: CO_PLAN_V1 });

describe('6.5 — the plan uses the app\'s EXISTING analyzers (as is)', () => {
  it('every step names an analyzer that exists in utils/exerciseAnalysis.js', () => {
    for (const s of CO_PLAN_V1.steps) expect(typeof analyzers[s.analyzer], s.analyzer).toBe('function');
    expect(CO_PLAN_V1.steps[0].kind).toBe('warmup');
  });
});

describe('6.5 — the shared session', () => {
  it('"I\'m ready" from both → the leader starts the warm-up; the same events give the same state on both devices', () => {
    let a = mk('dani', 'dani'); let b = mk('yossi', 'dani');
    const evs = [{ type: 'ready', who: 'dani', value: true }, { type: 'ready', who: 'yossi', value: true }];
    for (const e of evs) { a = reduce(a, e); b = reduce(b, e); }
    expect(bothReady(a)).toBe(true); expect(bothReady(b)).toBe(true);
    const start = { type: 'start', at: 1000 };
    a = reduce(a, start); b = reduce(b, start);
    expect(a.phase).toBe(PHASE.WARMUP); expect(b.phase).toBe(PHASE.WARMUP);
    expect(secondsLeft(a, 1000 + 20000)).toBe(25); expect(secondsLeft(b, 1000 + 20000)).toBe(25);   // the synced countdown
  });
  it('the leader moves on when the time is up, or when every active trainee reached the target; only the leader decides', () => {
    let s = reduce(reduce(reduce(mk(), { type: 'ready', who: 'dani', value: true }), { type: 'ready', who: 'yossi', value: true }), { type: 'start', at: 0 });
    expect(nextEvent(s, 30000)).toBeNull();
    expect(nextEvent(s, 45000)).toEqual({ type: 'goto', index: 1, at: 45000 });       // the warm-up's 45 s
    s = reduce(s, { type: 'goto', index: 1, at: 45000 });
    expect(currentStep(s).id).toBe('armPunches');
    s = reduce(s, { type: 'rep', who: 'dani', index: 1, count: 16 });
    expect(nextEvent(s, 50000)).toBeNull();                                           // the partner not yet
    s = reduce(s, { type: 'rep', who: 'yossi', index: 1, count: 16 });
    expect(nextEvent(s, 51000)).toMatchObject({ type: 'goto', index: 2 });
    expect(nextEvent({ ...s, me: 'yossi' }, 51000)).toBeNull();                       // not the leader
  });
  it('a PAIN stop ends the co-training for that trainee only — he no longer holds the other back; both stopped → finish', () => {
    let s = reduce(reduce(reduce(mk(), { type: 'ready', who: 'dani', value: true }), { type: 'ready', who: 'yossi', value: true }), { type: 'start', at: 0 });
    s = reduce(s, { type: 'goto', index: 1, at: 45000 });
    s = reduce(s, { type: 'pause', who: 'yossi', reason: 'pain' });
    expect(s.stopped.yossi).toBe(true);
    s = reduce(s, { type: 'resume', who: 'yossi' });
    expect(s.paused.yossi).toBe('pain');                                              // a pain stop is not resumed
    s = reduce(s, { type: 'rep', who: 'dani', index: 1, count: 16 });
    expect(nextEvent(s, 50000)).toMatchObject({ type: 'goto', index: 2 });
    s = reduce(s, { type: 'pause', who: 'dani', reason: 'pain' });
    expect(nextEvent(s, 52000)).toEqual({ type: 'finish', at: 52000 });
  });
  it('a hidden camera is a pause that can be lifted; the last step → done', () => {
    let s = mk();
    s = reduce(s, { type: 'pause', who: 'dani', reason: 'hidden' }); expect(s.paused.dani).toBe('hidden');
    s = reduce(s, { type: 'resume', who: 'dani' }); expect(s.paused.dani).toBeNull();
    s = reduce(s, { type: 'goto', index: CO_PLAN_V1.steps.length, at: 9 }); expect(s.phase).toBe(PHASE.DONE);
  });
});

describe('6.5 — the app\'s coach for two (a separate layer; the facts for the existing aiCue)', () => {
  it('MY correction: my name, my error (the analyzer\'s measured text), paced (3.5 s, one per rep, not repeated)', () => {
    const c = createCoCoach({ myName: 'דני', partnerName: 'יוסי', sport: 'footballAmputee' });
    const fb = { type: 'warning', text: 'הגב נוטה קדימה! שמור על חזה זקוף' };
    const f = c.myCorrection(fb, { exercise: 'הרמות צד', rep: 3, now: 10000 });
    expect(f).toMatchObject({ name: 'דני', exercise: 'הרמות צד', rep: 3, error: { what: fb.text } });
    expect(f.mode).toBeUndefined();                                                   // a normal live cue
    expect(c.myCorrection({ ...fb, text: 'אחר' }, { exercise: 'x', rep: 4, now: 10000 + MIN_GAP_MS - 1 })).toBeNull();
    expect(c.myCorrection({ ...fb, text: 'אחר' }, { exercise: 'x', rep: 3, now: 20000 })).toBeNull();   // the same rep
    expect(c.myCorrection({ type: 'good', text: 'מעולה' }, { exercise: 'x', rep: 5, now: 30000 })).toBeNull();
    expect(c.myCorrection({ ...fb, text: 'אחר' }, { exercise: 'x', rep: 5, now: 30000 })).not.toBeNull();
  });
  it('JOINT lines carry BOTH names and use the existing modes (ready / motivate); my pain → the existing pain mode, action stop', () => {
    const c = createCoCoach({ myName: 'דני', partnerName: 'יוסי' });
    expect(c.joint('start')).toMatchObject({ name: 'דני ויוסי', mode: 'ready' });
    expect(c.joint('together', { exercise: 'סיבובי גו' })).toMatchObject({ mode: 'motivate' });
    expect(c.joint('finish').mode).toBe('motivate');
    expect(c.joint('nope')).toBeNull();
    expect(c.pain()).toMatchObject({ name: 'דני', mode: 'pain', action: 'stop' });
  });
  it('the routing: mine → spoken here + a caption there; the partner\'s → a SILENT caption; joint → spoken on both', () => {
    expect(route({ kind: 'mine' })).toEqual({ speakHere: true, sendAsCaption: true });
    expect(route({ kind: 'partner' })).toEqual({ speakHere: false, caption: true });
    expect(route({ kind: 'joint' })).toEqual({ speakHere: true, sendAsJoint: true });
  });
});

describe('6.5 — the video gives way to the movement detection', () => {
  it('a slow detector steps the video down; a calm while steps it back up', () => {
    const g = createQualityGovernor();
    expect(g.update({ poseFps: 25 }, 0)).toBe(0);
    expect(g.update({ poseFps: POSE_MIN_FPS - 1 }, 1000)).toBe(1);
    expect(g.update({ poseFps: 8 }, 2000)).toBe(2);
    expect(g.update({ poseFps: 8 }, 3000)).toBe(3); expect(g.update({ poseFps: 8 }, 4000)).toBe(3);
    expect(g.update({ poseFps: 25 }, 5000)).toBe(3);
    expect(g.update({ poseFps: 25 }, 5000 + CALM_MS)).toBe(2);
    expect(g.params()).toEqual(LADDER[2]);
    expect(LADDER[0]).toMatchObject({ maxFramerate: 15 });
  });
});
