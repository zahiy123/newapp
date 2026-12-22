// THE PAIN WINDOW (page 17, "🚦 כואב לי" on 15 / 16) — preview only. Mirrors the app's own Pain Traffic Light
// (client painTrafficLight.js — read, never changed): 0–3 green → continue · 4–5 yellow → continue at a GRADED lower load
// (reps × 0.8, at least 3, + 15 s rest) · 6–10 red → the exercise STOPS (the report into the pain log; the next exercise or
// end the workout). The zones = the app's PAIN_ZONES ("גדם" for an amputee only); a wheelchair → no knee / ankle-foot zones.
// Self-contained functions (the demo copies their text).
export function painZones({ body = {}, aid = null } = {}) {
  const ZONES = [['knee', 'ברך'], ['stump', 'גדם'], ['back', 'גב'], ['hip', 'ירך / אגן'], ['ankle', 'קרסול / כף רגל'], ['shoulder', 'כתף'], ['arm', 'יד / מרפק / שורש כף יד'], ['other', 'מקום אחר']];
  const out = (k) => body?.limbs?.[k]?.canTrain === false;
  const chair = String(aid || '').includes('כיסא') || !!body?.wheelchair;
  const legAmp = !chair && (out('left_leg') !== out('right_leg'));
  const armAmp = out('left_arm') !== out('right_arm');
  const amputee = legAmp || armAmp || aid === 'קביים' || aid === 'פרוטזה';
  return ZONES.filter(([id]) => (id !== 'stump' || amputee) && !(chair && (id === 'knee' || id === 'ankle')));
}
export function painOutcome(level, { target = 8, zone = '' } = {}) {
  const n = Number(level);
  const where = zone ? ' (' + zone + ')' : '';
  if (n <= 3) return { light: 'green', action: 'continue', title: '🟢 ממשיכים', msg: 'רשמתי את הכאב' + where + '. ממשיכים כרגיל, והמאמן ישים לב לזה.', tip: 'אם הכאב עולה, לחץ שוב על "כואב לי".' };
  if (n <= 5) {
    const reps = Math.max(3, Math.min(target, Math.round(target * 0.8)));
    return { light: 'yellow', action: 'reduce', reps, title: '🟡 ממשיכים בעומס נמוך יותר', msg: 'רשמתי' + where + '. החזרות ירדו ל-' + reps + ' ונוספו 15 שניות מנוחה.', tip: 'הקלה: תנועה קטנה ואיטית יותר. אם הכאב עולה, לחץ שוב.' };
  }
  return { light: 'red', action: 'stop', title: '🔴 עוצרים את התרגיל', msg: 'התרגיל הזה נעצר, והדיווח' + where + ' נשמר ביומן הכאב.', tip: 'המלצה: עוברים לתרגיל הבא. אם הכאב לא יורד, מסיימים את האימון ומעדכנים את הפיזיותרפיסט.' };
}
