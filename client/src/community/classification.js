// ============================================================
// THE COMMUNITY — Stage 6.1: the classification + fair comparison + compatibility (owner 2026-12-20)
//
// ⛔ IRON LAW: reads the user's existing profile as PLAIN DATA (sport, trainingTrack, rehabSport, mobilityAid,
// amputationSide, amputationLevel) — imports nothing of solo training; changes nothing.
// • classify(profile) → { mode, sport, family, mobility, limb: { type, side, level }, key, he }
// • FAIR COMPARISON: rehab → only against yourself; otherwise yourself OR a member with the SAME classification key
//   (the same family + the same limb type + the same mobility group) — never an amputee in one table with a
//   non-amputee
// • CO-TRAINING: 'same' (the same workout together), 'parallel' (each his own workout, together on video with the
//   app's coach), or 'no' — with the reasons in Hebrew
// • THE VIRTUAL PITCH: who can play together (the same sport family, a pitch for that sport, the right mobility)
// ============================================================

import { SPORT_MODES, MOBILITY_LABELS, LEVEL_LABELS, SIDE_LABELS, sportLabel } from './sports.js';

const LEG_LEVELS = ['below_knee', 'above_knee'];
const ARM_LEVELS = ['below_elbow', 'above_elbow'];

/** The community mode of a profile: one of the 9 (rehab through a sport / rehab take the track first). */
export function modeOf(profile = {}) {
  if (profile.trainingTrack === 'rehab_sport') return 'rehabSport';
  if (profile.trainingTrack === 'rehab_only' || profile.sport === 'rehab') return 'rehab';
  if (profile.sport === 'footballAmputeeGK') return 'footballAmputee';
  return SPORT_MODES[profile.sport] ? profile.sport : 'fitness';
}

/** The mobility group: wheelchair sports → wheelchair; else the profile's aid ('none' / 'crutches' / 'prosthesis' / 'wheelchair'). */
export function mobilityOf(profile = {}, mode = modeOf(profile)) {
  const m = SPORT_MODES[mode];
  if (m?.mobility.length === 1 && m.mobility[0] === 'wheelchair') return 'wheelchair';
  const aid = profile.mobilityAid;
  if (['crutches', 'prosthesis', 'wheelchair'].includes(aid)) return aid;
  if (mode === 'footballAmputee' && profile.sport !== 'footballAmputeeGK') return 'crutches';   // the sport is played on crutches
  return 'none';
}

/** The limb: { type: 'leg' / 'arm' / null, side, level } — from the profile's own amputation fields. */
export function limbOf(profile = {}) {
  const level = profile.amputationLevel || null;
  const side = ['left', 'right', 'both'].includes(profile.amputationSide) ? profile.amputationSide : null;
  let type = LEG_LEVELS.includes(level) ? 'leg' : ARM_LEVELS.includes(level) ? 'arm' : null;
  if (!type && profile.sport === 'footballAmputeeGK') type = 'arm';           // the amputee-football keeper: an arm amputee
  if (!type && side && modeOf(profile) === 'footballAmputee') type = 'leg';
  return { type, side, level: type ? level : null };
}

/** The full classification + its key (for fair comparisons) + a clear Hebrew label. */
export function classify(profile = {}) {
  const mode = modeOf(profile);
  const m = SPORT_MODES[mode];
  const mobility = mobilityOf(profile, mode);
  const limb = limbOf(profile);
  const key = [m.family, limb.type || 'no_limb', mobility === 'wheelchair' ? 'wheelchair' : mobility === 'none' ? 'standing' : 'aided'].join('|');
  const parts = [m.he];
  if (limb.type) parts.push(`קטיעת ${limb.type === 'leg' ? 'רגל' : 'יד'}${limb.side ? ` ${SIDE_LABELS[limb.side]}` : ''}${limb.level ? ` ${LEVEL_LABELS[limb.level] || ''}` : ''}`.trim());
  parts.push(MOBILITY_LABELS[mobility]);
  return { mode, sport: mode, family: m.family, track: m.track, mobility, limb, key, he: parts.join(' · ') };
}

/**
 * FAIR COMPARISON between two members: { allowed, basis: 'self' | 'class', reason }.
 * Rehab (either side) → only yourself. Otherwise only a member with the same classification key.
 */
export function canCompare(a, b) {
  const ca = a.key ? a : classify(a); const cb = b.key ? b : classify(b);
  if (SPORT_MODES[ca.mode].compare === 'self' || SPORT_MODES[cb.mode].compare === 'self') return { allowed: false, basis: 'self', reason: 'בשיקום משווים רק מול עצמך' };
  if (ca.key !== cb.key) return { allowed: false, basis: 'self', reason: 'סיווג שונה — כל אחד מושווה מול עצמו' };
  return { allowed: true, basis: 'class', reason: 'אותו סיווג — השוואה הוגנת' };
}

/** A leaderboard that is fair: only the members with this member's classification key (rehab: himself only). */
export function fairGroup(me, members) {
  const c = me.key ? me : classify(me);
  if (SPORT_MODES[c.mode].compare === 'self') return [];
  return members.filter(x => (x.key ? x : classify(x)).key === c.key);
}

/**
 * CO-TRAINING between two members: { mode: 'same' | 'parallel' | 'no', reasons[] }.
 * 'same' — the same workout together (the same family of workouts, the same mobility group);
 * 'parallel' — each does his own workout, together on video with the app's coach (different sports / mobility / a
 *   rehab member with a non-rehab member);
 * 'no' — the sport mode does not allow it / too many people.
 */
export function coTrainingMatch(a, b, { people = 2 } = {}) {
  const ca = a.key ? a : classify(a); const cb = b.key ? b : classify(b);
  const ma = SPORT_MODES[ca.mode]; const mb = SPORT_MODES[cb.mode];
  const reasons = [];
  if (!ma.coTraining.allowed || !mb.coTraining.allowed) return { mode: 'no', reasons: ['הענף לא תומך באימון משותף'] };
  if (people > Math.min(ma.coTraining.max, mb.coTraining.max)) return { mode: 'no', reasons: [`עד ${Math.min(ma.coTraining.max, mb.coTraining.max)} משתתפים בענף הזה`] };
  const rehab = ma.family === 'rehab' || mb.family === 'rehab';
  if (rehab && ma.family !== mb.family) reasons.push('אחד מכם בשיקום — כל אחד באימון שלו, בהתאם למגבלות שלו');
  const sameWorkout = ma.coTraining.sameWorkoutWith.includes(cb.mode) && mb.coTraining.sameWorkoutWith.includes(ca.mode);
  if (!sameWorkout && !(rehab && ma.family !== mb.family)) reasons.push(`${sportLabel(ca.mode)} ו${sportLabel(cb.mode)} — אימונים שונים`);
  const wheelA = ca.mobility === 'wheelchair'; const wheelB = cb.mobility === 'wheelchair';
  if (wheelA !== wheelB) reasons.push('אחד מכם בכיסא גלגלים — תרגילים שונים');
  if (reasons.length) return { mode: 'parallel', reasons: [...reasons, 'מתאמנים יחד בווידאו, עם המאמן לשניכם — כל אחד את האימון שלו'] };
  return { mode: 'same', reasons: ['אותו אימון, כל אחד ברמה שלו'] };
}

/** THE VIRTUAL PITCH for one member: { eligible, phase, formats, roles, reason }. */
export function pitchFor(member) {
  const c = member.key ? member : classify(member);
  const p = SPORT_MODES[c.mode].pitch;
  if (!p) return { eligible: false, phase: null, formats: [], roles: [], reason: SPORT_MODES[c.mode].challengesOnly ? 'בכושר כללי — אתגרים קבוצתיים' : 'בשיקום — חדר אימון משותף, בלי מגרש' };
  return { eligible: true, phase: p.phase, formats: p.formats, roles: p.roles, soft: !!p.soft, laws: p.laws || null, reason: null };
}

/** Can these members share one virtual pitch? The same sport family with a pitch, and the same mobility world (a wheelchair court is not a standing pitch). */
export function pitchCompatible(members) {
  const cs = members.map(m => (m.key ? m : classify(m)));
  if (cs.some(c => !pitchFor(c).eligible)) return { ok: false, reason: 'לא לכל המשתתפים יש מגרש בענף שלהם' };
  const fams = new Set(cs.map(c => c.family));
  if (fams.size > 1) return { ok: false, reason: 'ענפים שונים — מגרש וירטואלי משותף רק לאותו ענף' };
  const wheel = new Set(cs.map(c => c.mobility === 'wheelchair'));
  if (wheel.size > 1) return { ok: false, reason: 'כיסאות גלגלים ושחקנים עומדים — מגרשים נפרדים' };
  const soft = cs.some(c => pitchFor(c).soft) && !cs.every(c => pitchFor(c).soft);
  if (soft) return { ok: false, reason: 'שיקום דרך ענף משחק רק עם שחקני שיקום (תרגילים רכים)' };
  const formats = cs.map(c => pitchFor(c).formats).reduce((a, f) => a.filter(x => f.includes(x)));
  return { ok: true, formats, reason: null };
}
