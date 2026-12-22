// The demo's LOCAL reading of the trainee's own words about his limitation ("דווח על טעות" window, 06).
// Preview only — no server, no AI: a small word list (Hebrew + a few English words, Hebrew prefixes ב/ה/ל/מ/ו/ש/כ dropped).
// → { status: 'empty' } | { status: 'unclear', reason } | { status: 'ok', summary, parts, rows, body }
// summary uses the app's ScanFindings wording ("קטיעה ברגל שמאל מתחת לברך." / "מגבלה בשתי הרגליים." / "לא זוהו קטיעות או מגבלות.")
export function parseLimit(text) {
  const raw = String(text || '').trim();
  if (!raw) return { status: 'empty' };
  const words = raw.toLowerCase().replace(/[.,;:!?()"'״׳\-–—/]/g, ' ').split(/\s+/).filter(Boolean);
  const inW = (list) => words.some(w => [w, w.slice(1), w.slice(2)].some(x => x.length > 1 && list.includes(x)));
  const LEG = ['רגל', 'רגליים', 'ברך', 'ברכיים', 'ירך', 'שוק', 'קרסול', 'leg', 'legs', 'knee', 'foot'];
  const ARM = ['יד', 'ידיים', 'זרוע', 'מרפק', 'כתף', 'arm', 'arms', 'hand', 'elbow'];
  const PLURAL = ['רגליים', 'ידיים', 'ברכיים', 'legs', 'arms'];
  const BOTH = ['שתי', 'שני', 'שתיהן', 'שתיהם', 'both'];
  const LEFT = ['שמאל', 'שמאלית', 'שמאלי', 'left'];
  const RIGHT = ['ימין', 'ימנית', 'ימני', 'right'];
  const AMP = ['קטיעה', 'קטיעת', 'קטוע', 'קטועה', 'קטועות', 'קטועים', 'נקטעה', 'נקטע', 'amputation', 'amputee', 'amputated'];
  const LIM = ['חולשה', 'חלש', 'חלשה', 'שיתוק', 'משותק', 'משותקת', 'מוגבל', 'מוגבלת', 'מגבלה', 'פגיעה', 'פגוע', 'פגועה', 'weak', 'paralysis', 'paralyzed', 'limited'];
  const NONE = ['אין', 'ללא', 'בלי', 'none', 'no'];
  const ABOVE = ['מעל', 'above', 'transfemoral']; const BELOW = ['מתחת', 'below', 'transtibial'];
  const leg = inW(LEG); const arm = inW(ARM);
  const amp = inW(AMP); const lim = inW(LIM);
  if (!leg && !arm) {
    if (inW(NONE) && (lim || amp)) return { status: 'ok', summary: 'לא זוהו קטיעות או מגבלות.', parts: ['ללא מגבלה'], none: true,
      rows: [['רגל שמאל', 'בריא', 'lime'], ['רגל ימין', 'בריא', 'lime'], ['יד שמאל', 'בריא', 'lime'], ['יד ימין', 'בריא', 'lime']],
      body: { limbs: { left_leg: { canTrain: true }, right_leg: { canTrain: true }, left_arm: { canTrain: true }, right_arm: { canTrain: true } }, wheelchair: false } };
    return { status: 'unclear', reason: 'לא זיהיתי איזה איבר — רגל או יד?' };
  }
  if (leg && arm) return { status: 'unclear', reason: 'כתבת גם על רגל וגם על יד — זה ייבדק ידנית' };
  const both = inW(BOTH) || inW(PLURAL) || (inW(LEFT) && inW(RIGHT));
  const side = both ? 'both' : inW(LEFT) ? 'left' : inW(RIGHT) ? 'right' : null;
  if (!side) return { status: 'unclear', reason: 'לא ברור באיזה צד — ימין או שמאל?' };
  if (!amp && !lim) return { status: 'unclear', reason: 'לא ברור אם זו קטיעה או מגבלה (חולשה / שיתוק)' };
  const limb = leg ? 'leg' : 'arm';
  const level = !amp ? '' : inW(ABOVE) ? (leg ? 'מעל הברך' : 'מעל המרפק') : inW(BELOW) ? (leg ? 'מתחת לברך' : 'מתחת למרפק') : '';
  const where = side === 'both' ? (leg ? 'בשתי הרגליים' : 'בשתי הידיים') : (leg ? 'ברגל ' : 'ביד ') + (side === 'left' ? 'שמאל' : 'ימין');
  const summary = (amp ? 'קטיעה ' : 'מגבלה ') + where + (level ? ' ' + level : '') + '.';
  const hit = (s) => side === 'both' || side === s;
  const desc = amp ? 'קטיעה' + (level ? ' ' + level : '') : 'חלש / מוגבל';
  const row = (name, l, s) => (limb === l && hit(s)) ? [name, desc, 'amber'] : [name, 'בריא', 'lime'];
  const rows = [row('רגל שמאל', 'leg', 'left'), row('רגל ימין', 'leg', 'right'), row('יד שמאל', 'arm', 'left'), row('יד ימין', 'arm', 'right')];
  const can = (l, s) => ({ canTrain: !(limb === l && hit(s)) });
  const body = { limbs: { left_leg: can('leg', 'left'), right_leg: can('leg', 'right'), left_arm: can('arm', 'left'), right_arm: can('arm', 'right') }, wheelchair: false };
  const parts = [leg ? 'רגל' : 'יד', side === 'both' ? 'שני הצדדים' : side === 'left' ? 'שמאל' : 'ימין', amp ? 'קטיעה' : 'מגבלה'].concat(level ? [level] : amp ? ['רמה לא צוינה'] : []);
  return { status: 'ok', summary, parts, rows, body };
}
