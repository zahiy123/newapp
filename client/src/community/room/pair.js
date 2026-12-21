// ============================================================
// COMMUNITY 6.6 v3 — PAIR TRAINING (owner 2026-12-21): two trainees do the SAME workout, in sync, at the same time —
// and in a passing exercise a VIRTUAL BALL goes between them. Pure.
//
// ⛔ IRON LAW: community only (CO_TRAINING off). The catalog is read AS IS (each one's own workout from goalWorkout.js).
//   • THE SAME EXERCISE: an exercise is the catalog's movement PATTERN (catalogId = 'pattern|tempo|range|side|dose'); the
//     host offers the patterns of his workout, the partner's device answers which of THOSE his own workout has (only a
//     subset of the host's list goes back — nothing else about his body), the host fixes the shared list in his order.
//     Each one then does that pattern in HIS body's version (side / tempo / dose — his own analyzer + coach)
//   • IN SYNC: one shared schedule (the host's start + each step's length) — both are always on the same exercise
//   • THE VIRTUAL BALL (a passing exercise, no shared physical ball): only the one HOLDING it may pass; a pass flies for a
//     moment, then the other RECEIVES it and it is his turn. Over the pair's own live link (the data channel)
//   • SEPARATE counts: each one's own reps, passes and receptions — no combined counter
// ============================================================

export const PASS_PATTERNS = Object.freeze(['shadowPass']);       // the catalog's passing pattern(s)
export const FLIGHT_MS = 1200;                                    // the ball in the air
export const MIN_SHARED = 3;                                      // fewer shared exercises → not a pair workout

export const patternOf = (step) => String(step?.catalogId || '').split('|')[0] || null;
export const isPassStep = (step) => PASS_PATTERNS.includes(patternOf(step));

/** The host's offer: the patterns of his workout, in order, each once. */
export function offerOf(plan) {
  const out = [];
  for (const s of plan?.steps || []) { const p = patternOf(s); if (p && !out.includes(p)) out.push(p); }
  return out;
}
/** The partner's answer: which of the OFFERED patterns his own workout has (a subset of the offer — nothing else). */
export const canDoOf = (offer = [], myPlan) => { const mine = offerOf(myPlan); return offer.filter(p => mine.includes(p)); };

/** The shared workout (the host fixes it): the offered patterns both can do, in the host's order, with the host's lengths. */
export function sharedFrom(hostPlan, canDo = [], { stepSeconds = null } = {}) {
  const steps = [];
  for (const p of offerOf(hostPlan)) {
    if (!canDo.includes(p)) continue;
    const s = hostPlan.steps.find(x => patternOf(x) === p);
    steps.push({ pattern: p, seconds: stepSeconds || Math.min(240, Math.max(45, s.seconds)) });   // (stepSeconds: the preview test's fast run only)
  }
  if (steps.length < MIN_SHARED) return { ok: false, reason: 'אין מספיק תרגילים ששניכם יכולים לעשות סביב המטרה הזו — בחר מטרה אחרת' };
  return { ok: true, shared: { patterns: steps.map(s => s.pattern), seconds: steps.map(s => s.seconds) } };
}

/** MY version of a shared pattern: the step of MY workout with that pattern (my side / tempo / dose / analyzer). */
export const myStepFor = (myPlan, pattern) => (myPlan?.steps || []).find(s => patternOf(s) === pattern) || null;

/** Where the shared schedule is at `now`: { index, stepAt, left (s), done }. Both devices compute the same. */
export function scheduleAt(shared, startAt, now) {
  if (!shared || startAt == null || now < startAt) return { index: -1, stepAt: null, left: null, done: false };
  let t = startAt;
  for (let i = 0; i < shared.seconds.length; i++) {
    const end = t + shared.seconds[i] * 1000;
    if (now < end) return { index: i, stepAt: t, left: Math.ceil((end - now) / 1000), done: false };
    t = end;
  }
  return { index: shared.seconds.length, stepAt: null, left: 0, done: true };
}

// ---------- the virtual ball ----------
/** A new ball for a passing step: the host holds it first. */
export const newBall = (step, holder) => ({ step, holder, flight: null, n: 0, passes: {}, received: {} });

/** One ball event (the same reducer on both devices): { type: 'pass', from, to, at, n } | { type: 'land', n }. */
export function reduceBall(b, ev) {
  if (!b) return b;
  if (ev.type === 'pass') {
    if (b.flight || ev.from !== b.holder || ev.n !== b.n + 1) return b;           // only the holder, one at a time, in order
    return { ...b, n: ev.n, holder: null, flight: { from: ev.from, to: ev.to, at: ev.at }, passes: { ...b.passes, [ev.from]: (b.passes[ev.from] || 0) + 1 } };
  }
  if (ev.type === 'land') {
    if (!b.flight || ev.n !== b.n) return b;
    const to = b.flight.to;
    return { ...b, holder: to, flight: null, received: { ...b.received, [to]: (b.received[to] || 0) + 1 } };
  }
  return b;
}
/** Has the ball in the air arrived by `now`? → the 'land' event, or null. */
export const landing = (b, now) => (b?.flight && now - b.flight.at >= FLIGHT_MS ? { type: 'land', n: b.n } : null);

/** Where to draw the ball: 0 = the first window, 1 = the second; in the air — the share of the way. */
export function ballPos(b, order, now) {
  if (!b) return null;
  const idx = (u) => Math.max(0, order.indexOf(u));
  if (!b.flight) return idx(b.holder);
  const t = Math.min(1, (now - b.flight.at) / FLIGHT_MS);
  return idx(b.flight.from) + (idx(b.flight.to) - idx(b.flight.from)) * t;
}
/** The ball line for me: my turn / the partner's / in the air. */
export function ballHe(b, me, partnerName) {
  if (!b) return '';
  if (b.flight) return b.flight.to === me ? '⚽ הכדור בדרך אליך — קבל אותו' : `⚽ מסרת ל${partnerName}`;
  return b.holder === me ? '⚽ הכדור אצלך — מסור!' : `⚽ הכדור אצל ${partnerName}`;
}

/**
 * The coach's line in the CENTRE of the windows, by the room's kind and moment (v3 fix: the lobby said "each one his own
 * workout" in a PAIR too). { pair, status, goalHe, hasPartner, shared, firstHe, stepHe, reps, target, done, stopped, ballLine }
 */
export function centerLine({ pair, status, goalHe = '', hasPartner, shared, firstHe, stepHe, reps, target, done, stopped, ballLine }) {
  if (stopped) return 'האימון נעצר בשבילך';
  if (status === 'live') {
    if (done) return pair ? 'סיימתם את האימון הזוגי — כל הכבוד' : 'סיימת — כל הכבוד';
    if (!stepHe) return pair && firstHe ? `מתחילים יחד: ${firstHe}` : '';
    if (pair && ballLine) return `${stepHe} · ${ballLine}`;
    return `${stepHe}${target ? ` · ${reps}/${target}` : ''}${pair ? ' · אותו תרגיל לשניכם' : ''}`;
  }
  if (!goalHe) return '';
  if (!pair) return `${goalHe} · כל אחד באימון שלו`;
  if (!hasPartner) return `${goalHe} · אימון זוגי — ממתין לחבר`;
  if (!shared) return `${goalHe} · בונים אימון משותף לשניכם…`;
  return `${goalHe} · אותו תרגיל לשניכם${firstHe ? ` — מתחילים ב${firstHe}` : ''}`;
}
