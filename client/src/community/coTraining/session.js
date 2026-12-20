// ============================================================
// CO-TRAINING (Stage 6.5 v2, owner 2026-12-20) — the SHARED SESSION of two trainees, a pure reducer.
//
// ⛔ IRON LAW: community only. v2 (the owner: "a real workout like in the app, not one fixed plan"): EACH trainee does
// HIS OWN workout (a day of his own plan — built for his body), side by side, both on the screen. Shared: "I'm ready",
// the common start (the leader sends it at a common moment), the joint moments, the finish. Each one moves through his
// own exercises at his own pace (his own analyzer counts his own reps); the session ends when both finished / stopped.
// A PAUSE (a pain stop / a hidden camera) is per trainee — the partner only sees "pause", never why.
// ============================================================

export const PHASE = Object.freeze({ LOBBY: 'lobby', TRAINING: 'training', DONE: 'done' });

const person = (plan) => ({ plan, index: -1, stepAt: null, reps: 0, done: false, paused: null, stopped: false, ready: false });

/** plans: { [uid]: { id, he, steps:[{ id, he, analyzerName, reps (target) | null, seconds }] } } — each trainee's own. */
export function createSession({ me, partner, leader, plans }) {
  return { me, partner, leader, phase: PHASE.LOBBY, startAt: null, p: { [me]: person(plans[me] || null), [partner]: person(plans[partner] || null) } };
}
const clone = (s) => ({ ...s, p: Object.fromEntries(Object.entries(s.p).map(([k, v]) => [k, { ...v }])) });
export const stepOf = (s, who) => { const x = s.p[who]; return x?.plan && x.index >= 0 ? x.plan.steps[x.index] || null : null; };
export const isLeader = (s) => s.leader === s.me;

/** Apply one event (the same reducer on both devices). */
export function reduce(s, ev) {
  const n = clone(s); const x = ev.who ? n.p[ev.who] : null;
  switch (ev.type) {
    case 'plan': if (x && n.phase === PHASE.LOBBY) x.plan = ev.plan; return n;           // the partner's own workout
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

export const bothReady = (s) => s.phase === PHASE.LOBBY && Object.values(s.p).every(x => x.ready && x.plan);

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
