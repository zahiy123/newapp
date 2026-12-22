// THE DAILY CHECK-IN, step 2 ("הכנה לאימון", page 10b) — which questions this trainee gets (preview only).
// Mirrors the app's own check-in (client dailyCheckIn.js checkInQuestions — read, never changed):
//   • the ball: ball sports only — and (owner 2026-12-22) NOT in rehab only / general fitness; rehab WITH a ball sport keeps it
//   • the aids today, by the body: a leg amputee (not in a chair) → crutches / prosthesis (+ the app's crutches note);
//     a wheelchair → everyday chair / sports chair; an arm amputee → with / without the arm prosthesis; no limitation → not asked
// ONE self-contained function (the demo copies its text).
export function checkinFor({ track = 'sport', sport = null, body = {}, aid = null } = {}) {
  const BALL = ['football', 'footballAmputee', 'footballAmputeeGK', 'basketball', 'basketballWheelchair', 'tennis', 'tennisWheelchair'];
  const out = (k) => body?.limbs?.[k]?.canTrain === false;
  const chair = aid === 'כיסא גלגלים' || !!body?.wheelchair;
  const legAmp = !chair && (out('left_leg') !== out('right_leg'));
  const armAmp = out('left_arm') !== out('right_arm');
  const ball = (track === 'sport' || track === 'rehab_sport') && BALL.includes(sport);
  let aids = null; let pick = null;
  if (chair) { aids = ['כיסא יומיומי', 'כיסא ספורט']; pick = BALL.includes(sport) ? 'כיסא ספורט' : 'כיסא יומיומי'; }
  else if (legAmp) { aids = ['קביים', 'פרוטזה']; pick = aid === 'פרוטזה' ? 'פרוטזה' : 'קביים'; }
  else if (armAmp) { aids = ['עם פרוטזת יד', 'בלי פרוטזה']; pick = 'בלי פרוטזה'; }
  const notes = { 'קביים': 'על קביים: עבודה רק על הרגל המתפקדת ובתמיכת הקביים — בלי עמידה או החלפה לצד השני.' };
  return { ball, aids, pick, notes };
}
