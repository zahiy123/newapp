// ============================================================
// CO-TRAINING (Stage 6.5, owner 2026-12-20) — the SHARED SESSION of two trainees, as a pure state machine.
//
// ⛔ IRON LAW: community only. Each device runs it; the LEADER (who opened the session) decides the transitions and
// sends them; the other applies them at the same moment (the clocks synced over the link). Phases:
//   lobby → (both "I'm ready") → warmup (a synced countdown) → exercise 1 … N (each counts his own reps; the next
//   exercise when both reached the target, or the time is up, or the leader moves on) → done
// A PAUSE (a pain stop / a hidden camera) is per trainee: the partner only sees "pause" — never why.
// ============================================================

export const PHASE = Object.freeze({ LOBBY: 'lobby', WARMUP: 'warmup', EXERCISE: 'exercise', DONE: 'done' });

export function createSession({ me, partner, leader, plan }) {
  return {
    me, partner, leader, plan,
    phase: PHASE.LOBBY, index: -1, phaseAt: null,
    ready: { [me]: false, [partner]: false },
    reps: { [me]: 0, [partner]: 0 },
    paused: { [me]: null, [partner]: null },      // null | 'pain' | 'hidden'
    stopped: { [me]: false, [partner]: false },   // a pain STOP ends the co-training for that trainee
  };
}

const step = (s) => (s.index >= 0 ? s.plan.steps[s.index] : null);
export const currentStep = step;
export const isLeader = (s) => s.leader === s.me;

/** Apply one event (mine or the partner's — the same reducer on both devices). Returns the new state. */
export function reduce(s, ev) {
  const n = { ...s, ready: { ...s.ready }, reps: { ...s.reps }, paused: { ...s.paused }, stopped: { ...s.stopped } };
  switch (ev.type) {
    case 'ready': if (n.phase === PHASE.LOBBY) n.ready[ev.who] = !!ev.value; return n;
    case 'start':                                      // (the leader) both ready → the warm-up at a common moment
      if (n.phase !== PHASE.LOBBY) return s;
      n.phase = PHASE.WARMUP; n.index = 0; n.phaseAt = ev.at; n.reps = { [n.me]: 0, [n.partner]: 0 }; return n;
    case 'goto':                                       // (the leader) the step `index` at `at`; past the last → done
      if (ev.index >= n.plan.steps.length) { n.phase = PHASE.DONE; n.index = n.plan.steps.length; n.phaseAt = ev.at; return n; }
      n.index = ev.index; n.phase = n.plan.steps[ev.index].kind === 'warmup' ? PHASE.WARMUP : PHASE.EXERCISE; n.phaseAt = ev.at;
      n.reps = { [n.me]: 0, [n.partner]: 0 }; return n;
    case 'rep': if (ev.index === n.index) n.reps[ev.who] = Math.max(n.reps[ev.who] || 0, ev.count); return n;
    case 'pause': n.paused[ev.who] = ev.reason || 'pain'; if (ev.reason === 'pain') n.stopped[ev.who] = true; return n;
    case 'resume': if (!n.stopped[ev.who]) n.paused[ev.who] = null; return n;
    case 'finish': n.phase = PHASE.DONE; n.index = n.plan.steps.length; n.phaseAt = ev.at; return n;
    default: return s;
  }
}

/** Both pressed "I'm ready" (the leader then sends 'start'). */
export const bothReady = (s) => s.phase === PHASE.LOBBY && s.ready[s.me] && s.ready[s.partner];

/** The seconds left in the current step at `now` (its duration from the plan), or null. */
export function secondsLeft(s, now) {
  const st = step(s);
  if (!st || s.phaseAt == null) return null;
  return Math.max(0, Math.ceil((st.seconds * 1000 - (now - s.phaseAt)) / 1000));
}

/**
 * (The leader, every tick) should the session move on? → the next event or null: the time is up, or every trainee
 * still training reached the step's target reps (a stopped trainee no longer holds the other back).
 */
export function nextEvent(s, now) {
  if (!isLeader(s) || ![PHASE.WARMUP, PHASE.EXERCISE].includes(s.phase)) return null;
  const st = step(s);
  const left = secondsLeft(s, now);
  const active = [s.me, s.partner].filter(u => !s.stopped[u]);
  if (!active.length) return { type: 'finish', at: now };
  const allDone = st.reps && active.every(u => (s.reps[u] || 0) >= st.reps);
  if (left === 0 || allDone) return { type: 'goto', index: s.index + 1, at: now };
  return null;
}
