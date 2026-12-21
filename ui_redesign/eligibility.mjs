// THE UI REDESIGN — preview only. Which sports (and the goalkeeper ROLE) a trainee may see on the sport page.
// Mirrors the app's OWN rules as they are meant (client/src/utils/sportLogic.js — read, never changed):
//   • the requirements ("football / basketball / tennis need both legs", basketball also both arms)
//   • "footballAmputee — designed for leg amputees", "footballAmputeeGK — designed for ARM amputees", the wheelchair sports
//     for wheelchair users (+ leg amputees — the app's own legacy mapping 'one_leg'), fitness + rehab always
//   • a sport / a role the trainee cannot do is NOT shown at all (no 'not available', no disabled card)
// ⚠ (found, not changed — a core file): the live scan path gives the four adapted entries `requires: []`, so it would also
//   show the goalkeeper to a LEG amputee and the adapted sports to anyone; the preview follows the intended rule above.
export const LABEL = {
  football: ['⚽', 'כדורגל'], basketball: ['🏀', 'כדורסל'], tennis: ['🎾', 'טניס'],
  footballAmputee: ['⚽', 'כדורגל קטועים'], footballAmputeeGK: ['🧤', 'שוער כדורגל קטועים'],
  basketballWheelchair: ['🏀', 'כדורסל כיסאות גלגלים'], tennisWheelchair: ['🎾', 'טניס כיסאות גלגלים'],
  fitness: ['💪', 'כושר כללי'], rehab: ['🏥', 'שיקום ושיפור תפקוד'],
};
const ORDER = Object.keys(LABEL);

/** limbs: { left_leg, right_leg, left_arm, right_arm } each { canTrain }; wheelchair: bool → the sport keys to SHOW. */
export function sportsFor({ limbs, wheelchair = false }) {
  const ok = (k) => limbs?.[k]?.canTrain !== false;
  const legs = ok('left_leg') && ok('right_leg'); const arms = ok('left_arm') && ok('right_arm');
  const legAmputee = !wheelchair && (ok('left_leg') !== ok('right_leg'));          // one leg (crutches / a prosthesis)
  const armAmputee = ok('left_arm') !== ok('right_arm');
  const show = new Set(['fitness', 'rehab']);
  if (legs && !wheelchair) { show.add('football'); show.add('tennis'); if (arms) show.add('basketball'); }
  if (legAmputee) { show.add('footballAmputee'); show.add('basketballWheelchair'); show.add('tennisWheelchair'); }
  if (wheelchair || (!ok('left_leg') && !ok('right_leg'))) { show.add('basketballWheelchair'); show.add('tennisWheelchair'); }
  if (armAmputee && legs) show.add('footballAmputeeGK');                            // the goalkeeper: an ARM amputee only
  return ORDER.filter(k => show.has(k));
}

// the demo trainee of the mockups — the owner's own body: a LEFT below-knee amputee on crutches
export const DEMO = { limbs: { left_leg: { canTrain: false }, right_leg: { canTrain: true }, left_arm: { canTrain: true }, right_arm: { canTrain: true } }, wheelchair: false };
