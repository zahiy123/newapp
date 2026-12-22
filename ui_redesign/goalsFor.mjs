// THE GOALS by the choice on page 07 (preview only). Mirrors the app's own track idea (client trackGoals.js / RehabSelection.jsx —
// read, never changed): sport_only / rehab_only / rehab_sport; "fitness" and "rehab" are not sport branches.
//   • a real sport, or rehab WITH a sport → the technique question + a sport-goal question + the general goals
//   • general fitness, or rehab only → NO technique / sport goals — the general goals only
export const NON_SPORT = ['fitness', 'rehab'];
export function trackOfChoice(key) {
  if (key === 'rehab_sport') return 'rehab_sport';
  if (key === 'rehab') return 'rehab_only';
  if (key === 'fitness') return 'fitness';
  return 'sport';
}
export const isSportTrack = (track) => track === 'sport' || track === 'rehab_sport';
/** The goal screens, in order (08c — the muscles — opens from 08b's "yes"; 08h is the summary). */
export function goalFlow(track) {
  const general = ['08b', '08d', '08e', '08f', '08g'];
  return isSportTrack(track) ? ['08a', '08s', ...general] : general;
}
/** The sport-goal question (the app's sport goals: SPORT_GOALS_BY_SPORT / BY_FAMILY; rehab + sport: "שילוב כלי הענף בשיקום"). */
export function sportGoalQ(sport, name, track) {
  if (track === 'rehab_sport') return ['האם לשלב את כלי ה' + name + ' בשיקום?', 'השיקום קודם — תנועות הענף בצורה בטוחה'];
  const what = sport === 'footballAmputee' ? 'שיווי משקל וליבה, כוח פלג גוף עליון וכוח מתפרץ'
    : (sport === 'basketballWheelchair' || sport === 'tennisWheelchair') ? 'כוח פלג גוף עליון וכוח מתפרץ'
    : 'זריזות וכוח מתפרץ';
  return ['האם אתה רוצה לחזק את מה ש' + name + ' דורש?', what];
}
