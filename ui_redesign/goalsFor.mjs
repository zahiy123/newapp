// THE GOALS by the choice on page 07 (preview only). Mirrors the app's own tracks (client trackGoals.js / RehabSelection.jsx —
// read, never changed): sport_only / rehab_only / rehab_sport; "fitness" and "rehab" are not sport branches.
//   • a real sport        → technique in the sport + EXPLOSIVE POWER + the general goals
//   • rehab WITH a sport  → technique in the sport + the REHAB goals (incl. the sport's movements in rehab) + the general goals
//   • rehab only          → the rehab goals + the general goals (no technique)
//   • general fitness     → FIRST "muscle mass or toning" (it steers the next questions) + the general goals (no technique)
//   • a wheelchair sport  → "speed" is "speed with the wheelchair"
// No goal is tied to a particular sport beyond the sport's own name (owner 2026-12-22).
export const NON_SPORT = ['fitness', 'rehab'];
export const WHEELCHAIR_SPORTS = ['basketballWheelchair', 'tennisWheelchair'];
export function trackOfChoice(key) {
  if (key === 'rehab_sport') return 'rehab_sport';
  if (key === 'rehab') return 'rehab_only';
  if (key === 'fitness') return 'fitness';
  return 'sport';
}
export const isSportTrack = (track) => track === 'sport' || track === 'rehab_sport';
/** The goal screens, in order (08c — the muscles — opens from 08b's "yes"; 08h is the summary). aim: the fitness answer. */
export function goalFlow(track, aim = null) {
  const GENERAL = ['08b', '08d', '08e', '08f', '08g'];   // (inside — the demo copies this function's text)
  if (track === 'sport') return ['08a', '08x', ...GENERAL];
  if (track === 'rehab_sport') return ['08a', '08r', ...GENERAL];
  if (track === 'rehab_only') return ['08r', ...GENERAL];
  // fitness: "muscle mass" → no weight-loss question (not the aim); "toning" → weight loss is part of it (not asked again)
  return ['08m', ...GENERAL.filter(id => !(id === '08e' && (aim === 'mass' || aim === 'tone')))];
}
/** What the fitness aim answers by itself (the questions it skips). */
export const aimPresets = (aim) => (aim === 'mass' ? { weightLoss: false } : aim === 'tone' ? { weightLoss: true } : {});
export const AIMS = [['mass', '💪', 'עלייה במסת שריר'], ['tone', '🔥', 'חיטוב'], ['none', '➖', 'אף אחד מהם']];
export const speedLabel = (sport) => (WHEELCHAIR_SPORTS.includes(sport) ? 'מהירות עם הכיסא גלגלים' : 'מהירות');
/** The rehab goals (the app's REHAB_GOALS; rehab + sport adds the sport's movements — the app's "rehabSport" goal). */
export function rehabGoals(track, sportName) {
  const g = ['חיזוק שרירים ממוקד', 'יציבות ושיווי משקל', 'טווח תנועה'];
  return track === 'rehab_sport' && sportName ? [...g, 'שילוב תנועות ה' + sportName + ' בשיקום'] : g;
}
/** The muscle groups this body can train (the app's getAvailableMuscleGroups: a group goes only when ALL its limbs are out). */
export function musclesFor(body) {
  const out = (k) => body?.limbs?.[k]?.canTrain === false;
  const armsOut = out('left_arm') && out('right_arm'); const legsOut = out('left_leg') && out('right_leg');
  return ['כל הגוף', 'פלג גוף עליון', 'פלג גוף תחתון', 'ליבה', 'כתפיים וידיים']
    .filter(m => !((m === 'פלג גוף עליון' || m === 'כתפיים וידיים') && armsOut) && !(m === 'פלג גוף תחתון' && legsOut));
}
