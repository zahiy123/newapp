// THE PROGRESS CARD (Stage 6.2) — built from the trainee's OWN finished workouts (read-only, as they are stored:
// totalDuration in seconds, technicalQuality 0–10, date) into the card's whitelisted counts only. Nothing medical, no
// pain, no exercise details beyond names (and none for rehab — sports.js).
import { shareableFor } from './sports.js';

const ms = (d) => (d?.toMillis ? d.toMillis() : d?.toDate ? d.toDate().getTime() : d instanceof Date ? d.getTime() : typeof d === 'number' ? d : null);

/** { minutes, workouts, streakWeeks, accuracyPct, periodDays } over the last `days` days (finished workouts only). */
export function progressFromWorkouts(workouts, { days = 28, now = Date.now() } = {}) {
  const done = (workouts || []).filter(w => (w.status ?? 'completed') === 'completed' && ms(w.date) != null);
  const recent = done.filter(w => now - ms(w.date) <= days * 86400000);
  const minutes = Math.round(recent.reduce((s, w) => s + (Number(w.totalDuration) || 0), 0) / 60);
  const q = recent.map(w => Number(w.technicalQuality)).filter(Number.isFinite);
  const accuracyPct = q.length ? Math.round((q.reduce((s, v) => s + v, 0) / q.length) * (Math.max(...q) <= 10 ? 10 : 1)) : null;
  // the weeks in a row (ending this week or last week) with ≥ 1 workout
  const week = (t) => Math.floor((t - 4 * 86400000) / (7 * 86400000));
  const weeks = new Set(done.map(w => week(ms(w.date))));
  let streak = 0; let w0 = week(now); if (!weeks.has(w0)) w0 -= 1;
  while (weeks.has(w0 - streak)) streak += 1;
  const out = { minutes, workouts: recent.length, streakWeeks: streak, periodDays: days };
  if (accuracyPct != null) out.accuracyPct = accuracyPct;
  return out;
}

/** The card's payload for this member's sport (only what his sport may share). */
export function cardPayload(stats, { sport, title } = {}) {
  const allowed = shareableFor(sport);
  const p = {};
  for (const [k, v] of Object.entries({ ...stats, ...(title ? { title } : {}) })) if (allowed.includes(k) && v != null) p[k] = v;
  return p;
}
