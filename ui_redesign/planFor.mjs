// THE TRAINING PLAN — a DEMO SIMULATION for page 11 (preview only; the app builds the real plan on the server — Claude +
// the catalog; nothing here is the app's logic). In: what the trainee chose (07), answered (08) and what the scan found
// (incl. a manual fix / the text reading on 06r) + the days / location (06p). Out: the week, a card a day.
// ONE self-contained function (the demo copies its text).
export function planFor(input) {
  const { track = 'sport', sport = null, sportName = '', goals = [], aim = null, rehab = [], muscles = [], aid = null,
    limitSummary = '', fixed = false, body = {}, days = 3, place = 'בית' } = input || {};
  const out = (k) => body?.limbs?.[k]?.canTrain === false;
  const mode = aid === 'כיסא גלגלים' || body?.wheelchair ? 'chair' : aid === 'קביים' ? 'crutches' : aid === 'פרוטזה' ? 'prosthesis'
    : (out('left_leg') || out('right_leg')) ? 'prosthesis' : 'standing';
  const oneArm = out('left_arm') !== out('right_arm');
  const pick = (m) => m[mode] || m.standing;
  const TECH = {
    football: ['מסירות לקיר בשתי הרגליים', 'כדרור בין קונוסים', 'בעיטה לשער'],
    footballAmputee: ['מסירות לקיר על קביים', 'שליטה בכדור ברגל המתפקדת', 'בעיטה לשער מעמידה על הקביים'],
    footballAmputeeGK: ['תפיסות כדור', 'צלילות קצרות', 'הוצאת כדור ברגל'],
    basketball: ['כדרור בשתי הידיים', 'זריקות עונשין', 'לייאפ'],
    basketballWheelchair: ['כדרור תוך דחיפת הכיסא', 'מסירת חזה מהכיסא', 'זריקה לסל מהכיסא'],
    tennis: ['פורהנד לקיר', 'בקהנד לקיר', 'עבודת רגליים לכדור'],
    tennisWheelchair: ['פורהנד מהכיסא', 'בקהנד מהכיסא', 'תנועה עם הכיסא לכדור'],
  };
  const upper = oneArm ? 'עבודת גומייה ביד המתפקדת' : pick({ chair: 'לחיצת כתפיים בגומייה', standing: 'שכיבות סמיכה' });
  const MUSCLE_EX = {
    'פלג גוף עליון': upper,
    'פלג גוף תחתון': pick({ crutches: 'סקוואט על רגל אחת לכיסא', prosthesis: 'סקוואט עם פרוטזה ליד קיר', standing: 'סקוואט', chair: 'הרמות ברך בישיבה' }),
    'ליבה': pick({ chair: 'רוטציות גו בישיבה', standing: 'פלאנק' }),
    'כתפיים וידיים': oneArm ? 'הרחקות כתף ביד המתפקדת' : 'הרחקות כתפיים בגומייה',
  };
  const speedName = ['basketballWheelchair', 'tennisWheelchair'].includes(sport) ? 'מהירות עם הכיסא גלגלים' : 'מהירות';
  const G = {
    technique: ['🎯', 'טכניקה ב' + sportName, TECH[sport] || ['תרגול תנועות הענף']],
    power: ['🚀', 'כוח מתפרץ', pick({ crutches: ['קפיצות קביים קדימה', 'דחיפות מתפרצות מהקביים', 'ספרינט קצר על קביים'], chair: ['האצות כיסא קצרות', 'זריקת כדור כבד מהכיסא'], standing: ['קפיצות סקוואט', 'ספרינטים קצרים', 'זריקת כדור כבד'] })],
    // "כל הגוף" = its real exercises (lower + upper + core — what this body can do), never a general "circuit" name
    strength: ['💪', 'כוח', [...new Set((muscles.filter(m => m !== 'כל הגוף').length ? muscles.filter(m => m !== 'כל הגוף') : ['פלג גוף תחתון', 'פלג גוף עליון', 'ליבה']).map(m => MUSCLE_EX[m]).filter(Boolean))]],
    aerobic: ['🫁', 'כושר אירובי', [pick({ chair: 'דחיפת כיסא מתמשכת 10 דק׳', crutches: 'הליכה מהירה על קביים 10 דק׳', standing: 'ריצה קלה 12 דק׳' })]],
    weightLoss: ['⚖️', 'שריפת קלוריות', [pick({ chair: 'אינטרוולים 30/30 בכיסא', crutches: 'אינטרוולים 30/30 על קביים', standing: 'אינטרוולים 30/30' }), pick({ chair: 'חתירה בגומייה מהכיסא', crutches: 'הרמות ברך על קביים', standing: 'ג׳אמפינג ג׳קס' })]],
    speed: ['⚡', speedName, [pick({ chair: 'האצות ועצירות עם הכיסא', crutches: 'שינויי כיוון על קביים', standing: 'ספרינטים וסלאלום' })]],
    flexibility: ['🤸', 'גמישות', ['מתיחות דינמיות', 'טווחי תנועה לכתפיים ולירכיים']],
  };
  const REHAB_EX = (t) => t.startsWith('שילוב תנועות') ? (TECH[sport] || ['תנועות הענף'])[0] + ' בקצב שיקומי'
    : t === 'חיזוק שרירים ממוקד' ? 'חיזוק סביב האזור הפגוע בקצב מבוקר'
    : t === 'יציבות ושיווי משקל' ? pick({ chair: 'שיווי משקל בישיבה', standing: 'עמידה על רגל אחת עם תמיכה' })
    : 'טווחי תנועה עדינים';
  // the day goals, in order (rehab first on a rehab track); fitness: the aim shapes the strength / calorie days
  const order = ['technique', 'power', 'strength', 'aerobic', 'weightLoss', 'speed', 'flexibility'].filter(k => goals.includes(k));
  const isRehab = track === 'rehab_only' || track === 'rehab_sport';
  if (!order.length) order.push(isRehab ? 'flexibility' : 'strength');
  const NAMES = { 2: ['ראשון', 'רביעי'], 3: ['ראשון', 'שלישי', 'חמישי'], 4: ['ראשון', 'שני', 'רביעי', 'חמישי'], 5: ['ראשון', 'שני', 'שלישי', 'חמישי', 'שישי'], 6: ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי'] };
  const n = Math.min(6, Math.max(2, Number(days) || 3));
  const week = NAMES[n].map((day, i) => {
    const k = order[i % order.length]; const [icon, title, ex] = G[k];
    const rehabBlock = isRehab && rehab.length ? [REHAB_EX(rehab[i % rehab.length])] : [];
    const note = k === 'strength' && aim === 'mass' ? '8–12 חזרות, משקל עולה' : k === 'strength' && aim === 'tone' ? 'מעגל, מנוחה קצרה' : '';
    return { day, icon: isRehab && rehabBlock.length ? '🏥' : icon, title: isRehab && rehabBlock.length ? 'שיקום + ' + title : title,
      minutes: isRehab ? 25 : 35, exercises: ['חימום 5 דק׳', ...rehabBlock, ...ex].slice(0, 5), note, today: i === 0 };
  });
  const trackChip = track === 'rehab_sport' ? '🏅 שיקום + ' + sportName : track === 'rehab_only' ? '🏥 שיקום ושיפור תפקוד' : track === 'fitness' ? '💪 כושר כללי' : '⚽ ' + sportName;
  return {
    chips: [trackChip, aid ? '🦯 ' + aid : null, n + ' ימים בשבוע', '📍 ' + place].filter(Boolean),
    limit: limitSummary ? limitSummary + (fixed ? ' (עודכן לפי הדיווח שלך)' : '') : '',
    aim: aim === 'mass' ? 'עלייה במסת שריר' : aim === 'tone' ? 'חיטוב' : '',
    week,
  };
}
