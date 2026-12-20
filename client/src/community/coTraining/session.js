// ============================================================
// CO-TRAINING (Stage 6.5 v3, owner 2026-12-20) — the SHARED SESSION of two trainees, a pure reducer.
//
// ⛔ IRON LAW: community only. v3 (the owner): the two CHOOSE ONE GOAL together; EACH device builds the full workout
// around it for its own trainee's body (the catalog — goalWorkout.js), side by side, both on the screen. Shared: "I'm ready",
// the common start (the leader sends it at a common moment), the joint moments, the finish. Each one moves through his
// own exercises at his own pace (his own analyzer counts his own reps); the session ends when both finished / stopped.
// A PAUSE (a pain stop / a hidden camera) is per trainee — the partner only sees "pause", never why.
// ============================================================

export const PHASE = Object.freeze({ LOBBY: 'lobby', TRAINING: 'training', DONE: 'done' });

const person = (plan) => ({ plan, goals: null, index: -1, stepAt: null, reps: 0, done: false, paused: null, stopped: false, ready: false });

/** plans: { [uid]: { id, he, steps:[{ id, he, analyzerName, reps (target) | null, seconds }] } } — each trainee's own. */
export function createSession({ me, partner, leader, plans }) {
  return { me, partner, leader, phase: PHASE.LOBBY, startAt: null, goal: null, p: { [me]: person(plans?.[me] || null), [partner]: person(plans?.[partner] || null) } };
}
const clone = (s) => ({ ...s, goal: s.goal ? { ...s.goal, agreed: { ...s.goal.agreed } } : null, p: Object.fromEntries(Object.entries(s.p).map(([k, v]) => [k, { ...v }])) });
export const stepOf = (s, who) => { const x = s.p[who]; return x?.plan && x.index >= 0 ? x.plan.steps[x.index] || null : null; };
export const isLeader = (s) => s.leader === s.me;

/** Apply one event (the same reducer on both devices). */
export function reduce(s, ev) {
  const n = clone(s); const x = ev.who ? n.p[ev.who] : null;
  switch (ev.type) {
    // (v3) THE SHARED GOAL: each sends the goals the catalog can build for him; one PROPOSES, the other AGREES
    case 'goals': if (x && n.phase === PHASE.LOBBY) x.goals = ev.list; return n;
    case 'propose': if (x && n.phase === PHASE.LOBBY) { n.goal = { goal: ev.goal, by: ev.who, at: ev.at ?? null, agreed: { [ev.who]: true } }; for (const k of Object.keys(n.p)) { n.p[k].plan = null; n.p[k].ready = false; } } return n;
    case 'agree': if (x && n.phase === PHASE.LOBBY && n.goal?.goal === ev.goal) n.goal.agreed[ev.who] = true; return n;
    case 'plan': if (x && n.phase === PHASE.LOBBY) x.plan = ev.plan; return n;           // each one's own workout around the goal
    case 'ready': if (x && n.phase === PHASE.LOBBY) x.ready = !!ev.value; return n;
    case 'start':                                                                       // (the leader) a common moment
      if (n.phase !== PHASE.LOBBY) return s;
      n.phase = PHASE.TRAINING; n.startAt = ev.at;
      for (const k of Object.keys(n.p)) Object.assign(n.p[k], { index: 0, stepAt: ev.at, reps: 0 });
      return n;
    case 'step':                                                                        // (each trainee's own device) his next step
      if (!x) return s;
      if (!x.plan || ev.index >= x.plan.steps.length) { x.done = true; x.index = x.plan ? x.plan.steps.length : 0; } else { x.index = ev.index; x.stepAt = ev.at; x.reps = 0; }
      return finishIfAll(n, ev.at);
    case 'rep': if (x && ev.index === x.index) x.reps = Math.max(x.reps, ev.count); return n;
    case 'pause': if (!x) return s; x.paused = ev.reason || 'pain'; if (ev.reason === 'pain') x.stopped = true; return finishIfAll(n, ev.at);
    case 'resume': if (x && !x.stopped) x.paused = null; return n;
    case 'finish': n.phase = PHASE.DONE; return n;
    default: return s;
  }
}
function finishIfAll(n, at) {
  if (n.phase === PHASE.TRAINING && Object.values(n.p).every(x => x.done || x.stopped)) { n.phase = PHASE.DONE; n.doneAt = at ?? null; }
  return n;
}

/** Both agreed on the same goal. */
export const goalAgreed = (s) => !!s.goal && Object.keys(s.p).every(k => s.goal.agreed[k]);
export const bothReady = (s) => s.phase === PHASE.LOBBY && goalAgreed(s) && Object.values(s.p).every(x => x.ready && x.plan);

/** The seconds left in a trainee's current step at `now`, or null. */
export function secondsLeft(s, who, now) {
  const x = s.p[who]; const st = stepOf(s, who);
  if (!st || x.stepAt == null) return null;
  return Math.max(0, Math.ceil((st.seconds * 1000 - (now - x.stepAt)) / 1000));
}

/** (MY device, every tick) should MY workout move on? → my next 'step' event, or null (the time is up / the target reached). */
export function myNextStep(s, now) {
  const x = s.p[s.me];
  if (s.phase !== PHASE.TRAINING || x.done || x.stopped || now < (x.stepAt ?? 0)) return null;
  const st = stepOf(s, s.me); if (!st) return null;
  if (secondsLeft(s, s.me, now) === 0 || (st.reps && x.reps >= st.reps)) return { type: 'step', who: s.me, index: x.index + 1, at: now };
  return null;
}
