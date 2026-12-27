// node ui_redesign/demo_e2e.cjs — clicks through the interactive demo (01–10) like a person and checks every transition
const { createRequire } = require('module');
const { chromium } = createRequire(require('path').join(__dirname, '..', 'client', 'package.json'))('playwright');
const url = require('url').pathToFileURL(require('path').join(__dirname, 'demo', 'index.html')).href;
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 760, height: 920 } })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  await p.goto(url, { waitUntil: 'networkidle' });
  const cur = () => p.evaluate(() => document.querySelector('section.cur')?.dataset.id);
  const tap = async (text) => { await p.locator('section.cur [data-tap]', { hasText: text }).first().click(); await p.waitForTimeout(150); };
  const toast = () => p.evaluate(() => document.getElementById('toast').textContent);
  const log = []; const step = async (what) => log.push(`${what} → ${await cur()}`);
  const waitId = (id) => p.waitForFunction((x) => document.querySelector('section.cur')?.dataset.id === x, id, { timeout: 15000 });
  const thru = async () => { await waitId('13'); await p.waitForFunction(() => getComputedStyle(document.querySelector('section.cur .ec-next')).pointerEvents !== 'none', null, { timeout: 10000 }); await p.locator('section.cur .ec-next').click(); await waitId('14'); await p.locator('section.cur .br-start').click(); await waitId('15'); };
  await step('open');
  await tap('כניסה כפיזיותרפיסט'); log.push('  physio → ' + (await cur())); await p.locator('[data-jump="01"]').click(); await p.waitForTimeout(80);
  await tap('אין לך חשבון? הרשמה'); await step('sign-up button');
  await tap('חזרה'); await step('back');
  await tap('כניסה כמתאמן'); await step('trainee entry');
  await tap('הירשם'); await step('"הירשם"');
  await tap('הרשם'); await step('"הרשם"');
  log.push(`  04 fields (the app's first step): ${await p.evaluate(() => [...document.querySelectorAll('section.cur .field > label')].map(l => l.textContent).join(' · '))}`);
  await p.locator('section.cur .seg >> text=נקבה').click(); log.push(`  gender → ${await p.evaluate(() => document.querySelector('section.cur .seg > .on').textContent)}`);
  await tap('הבא – התחל סריקה'); await step('next → scan');
  await p.waitForFunction(() => document.querySelector('section.cur')?.dataset.id === '06', null, { timeout: 8000 }); await step('the scan runs by itself');
  // "דווח על טעות": the scan's findings now; the limitation in my own words → the local reading + its preview; aid; reset; note
  const rmShown = () => p.evaluate(() => getComputedStyle(document.querySelector('section.cur .rm-back')).display !== 'none');
  const q = (sel) => p.evaluate((x) => document.querySelector(x)?.innerText.split(String.fromCharCode(10)).join(' / ').trim(), sel);
  const sports = () => p.evaluate(() => [...document.querySelectorAll('section[data-id="07"] .opt b')].map(b => b.textContent).join(', '));
  const lim = (t) => p.locator('section.cur .rm-lim-in').fill(t);
  await tap('דווח על טעות'); log.push(`  "דווח על טעות" → open: ${await rmShown()} | now: ${await q('section.cur .rm-sum')} | ${await q('section.cur .rm-parse')}`);
  await p.locator('section.cur .rm-send').click(); log.push(`  nothing written / changed → "${await q('section.cur .rm-err')}" (open: ${await rmShown()})`);
  for (const t of ['קטיעה ברגל', 'רגל שמאל', 'כואב לי', 'חולשה בשתי הרגליים', 'קטוע יד ימין מתחת למרפק']) { await lim(t); log.push(`  type "${t}" → ${await q('section.cur .rm-parse')}`); }
  await lim('אני קטוע ברגל ימין מעל הברך'); await p.locator('section.cur [data-aid="פרוטזה"]').click();
  await p.locator('section.cur .rm-send').click(); await p.waitForTimeout(150);
  log.push(`  "שמור והחל" (right leg above knee + prosthesis) → closed: ${!(await rmShown())} | toast: "${await toast()}"`);
  log.push(`  06 ack: ${await q('section.cur .rm-ack-txt')}`);
  log.push(`  06 rows: ${await p.evaluate(() => [...document.querySelectorAll('section.cur .scan-rows .row')].map(r => r.innerText.split(String.fromCharCode(10)).join(' ')).join(' | '))} · posture "${await q('section.cur .scan-posture')}"`);
  log.push(`  06p: 06 aid ${await q('section[data-id="06"] .scan-aid')} | 07: ${await sports()} | 08a: ${await q('section[data-id="08a"] .wz-q')}`);
  await tap('דווח על טעות'); await lim('קטוע יד ימין מתחת למרפק'); await p.locator('section.cur [data-aid="ללא"]').click(); await p.locator('section.cur .rm-send').click(); await p.waitForTimeout(150);
  log.push(`  "קטוע יד ימין מתחת למרפק" + no aid → ${await q('section[data-id="06"] .scan-rows')} | 07: ${await sports()}`);
  await tap('דווח על טעות'); await lim('יש לי בעיה ברגל'); await p.locator('section.cur .rm-send').click(); await p.waitForTimeout(150);
  log.push(`  unclear "יש לי בעיה ברגל" → toast "${await toast()}" | 06 rows unchanged: ${await q('section[data-id="06"] .scan-rows')} | ack: ${await q('section.cur .rm-ack-txt')}`);
  await tap('דווח על טעות'); await p.locator('section.cur .rm-reset').click(); log.push(`  reset → ${await q('section.cur .rm-parse')} · aid ${await q('section.cur .rm-aids .chip.lime')}`);
  await p.locator('section.cur .rm-send').click(); await p.waitForTimeout(150);
  log.push(`  reset + apply → 06 aid ${await q('section[data-id="06"] .scan-aid')} | 07: ${await sports()}`);
  await tap('דווח על טעות'); await p.locator('section.cur .rm-cancel').click(); log.push(`  open + "ביטול" → closed: ${!(await rmShown())} (still ${await cur()})`);
  await tap('דווח על טעות'); await p.locator('section.cur .rm-rescan').click(); log.push(`  "סריקה חוזרת" → ${await cur()}`);
  await p.waitForFunction(() => document.querySelector('section.cur')?.dataset.id === '06', null, { timeout: 15000 }); log.push(`  the scan ran again → ${await cur()}`);
  log.push(`  06 order: ${await p.evaluate(() => [...document.querySelectorAll('section.cur .screen > .card, section.cur .screen > div > .card')].map(c => (c.querySelector('b, label')?.textContent || c.innerText.slice(0, 22)).trim()).join(' · '))}`);
  await p.locator('section.cur .extra-ta').fill('פציעה ישנה בכתף שמאל'); log.push(`  06 extra injury typed: "${await p.locator('section.cur .extra-ta').inputValue()}"`);
  await tap('מאשר'); await step('"מאשר" (→ the profile step, as the app)');
  log.push(`  06p order: ${await p.evaluate(() => [...document.querySelectorAll('section.cur .field > label, section.cur .card b')].map(l => l.textContent.trim()).join(' · '))}`);
  log.push(`  06p leftovers (must be 0): findings ${await p.locator('section[data-id="06p"] .sf-sum, section[data-id="06p"] .sf-aid').count()} · notes ${await p.locator('section[data-id="06p"] textarea, section[data-id="06p"] .notes').count()} · "מה זיהתה" text ${await p.evaluate(() => document.querySelector('section[data-id="06p"]').textContent.includes('מה זיהתה הסריקה') ? 1 : 0)} · free-note box in the window ${await p.locator('section[data-id="06"] .rm-text').count()}`);
  await p.locator('section.cur .eq .chip', { hasText: 'משקולות' }).click(); log.push(`  equipment → ${await p.evaluate(() => [...document.querySelectorAll('section.cur .eq .chip.lime')].map(c => c.textContent).join(', '))}`);
  await p.locator('section.cur').evaluate(s => s.querySelector('.screen').scrollTo(0, 9999)); await tap('שמור'); await step('"שמור"');
  log.push(`  07 sports (dani): ${await p.evaluate(() => [...document.querySelectorAll('section.cur .opt b')].map(b => b.textContent).join(', '))}`);
  // the SCAN SIMULATION: an arm amputee → 06 / 06p / 07 / 08a follow
  await p.locator('[data-sim="arm"]').click(); await p.waitForTimeout(150);
  log.push(`  SIM arm → 06: ${await p.evaluate(() => [...document.querySelectorAll('section[data-id="06"] .scan-rows .row')].map(r => r.innerText.split(String.fromCharCode(10)).join(' ')).join(' | '))}`);
  log.push(`  SIM arm → ${await p.evaluate(() => document.querySelector('section[data-id="06"] .scan-posture').textContent)} | aid: "${await p.evaluate(() => document.querySelector('section[data-id="06"] .scan-aid').textContent)}"`);
  log.push(`  SIM arm → 07: ${await p.evaluate(() => [...document.querySelectorAll('section[data-id="07"] .opt b')].map(b => b.textContent).join(', '))}`);
  log.push(`  SIM arm → 08a: ${await p.evaluate(() => document.querySelector('section[data-id="08a"] .wz-q').textContent)}`);
  await p.locator('[data-sim="chair"]').click(); await p.waitForTimeout(150);
  log.push(`  SIM chair → ${await p.evaluate(() => document.querySelector('section[data-id="06"] .scan-posture').textContent + ' / ' + document.querySelector('section[data-id="06"] .scan-aid').textContent)} → 07: ${await p.evaluate(() => [...document.querySelectorAll('section[data-id="07"] .opt b')].map(b => b.textContent).join(', '))}`);
  await p.locator('[data-sim="dani"]').click(); await p.waitForTimeout(150);
  // 07 → THE GOALS BY THE CHOICE (goalsFor.mjs): fitness → 'muscle mass or toning' first, no technique; rehab only → the rehab
  // goals; rehab + a sport → technique + the rehab goals (+ the sport's movements); a real sport → technique + explosive power;
  // a wheelchair sport → 'speed with the wheelchair'; strength → the muscles ('כל הגוף' marks all the relevant ones)
  const qtxt = () => p.evaluate(() => document.querySelector('section.cur .wz-q')?.textContent || '');
  const meta = () => p.evaluate(() => document.querySelectorAll('section.cur .wz-meta span')[1]?.textContent || '');
  const pickSport = (t) => p.locator('section[data-id="07"] .opt', { hasText: t }).first().click();
  const yes = async () => { await p.locator('section.cur .wz-yes').click(); await p.waitForTimeout(100); };
  const no = async () => { await p.locator('section.cur .wz-no').click(); await p.waitForTimeout(100); };
  const jump = async (id) => { await p.locator('[data-jump="' + id + '"]').click(); await p.waitForTimeout(100); };
  const rows = (id) => p.evaluate((x) => [...document.querySelectorAll('section[data-id="' + x + '"] .g8-row')].filter(r => r.style.display !== 'none').map(r => (r.classList.contains('on') ? '✓' : '·') + r.children[1].textContent.trim()).join(', '), id);
  const summary = () => p.evaluate(() => [...document.querySelectorAll('section.cur .wz-sum')].map(r => r.children[1].textContent + '=' + r.children[2].textContent).join(' | '));
  // A. general fitness
  await pickSport("כושר כללי"); await tap("המשך"); log.push('  FITNESS → ' + (await cur()) + ': "' + (await qtxt()) + '" · ' + (await meta()) + ' · options: ' + (await p.evaluate(() => [...document.querySelectorAll('section.cur [data-aim] b')].map(b => b.textContent).join(' / '))));
  await p.locator('section.cur [data-aim="tone"]').click(); await p.waitForTimeout(100); log.push('    "חיטוב" → ' + (await cur()) + ': "' + (await qtxt()) + '" · ' + (await meta()));
  await no(); await yes(); log.push('    strength לא · aerobic כן → ' + (await cur()) + ' (the weight-loss question skipped — toning answers it)');
  await no(); await yes(); log.push('    → ' + (await cur()) + ' summary: ' + (await summary()));
  // B. rehab only
  await jump('07'); await pickSport('שיקום ושיפור תפקוד'); await tap('המשך'); log.push('  REHAB ONLY → ' + (await cur()) + ': ' + (await rows('08r')));
  await tap('המשך'); log.push('    continue → ' + (await cur()) + ': "' + (await qtxt()) + '" · ' + (await meta()));
  // C. rehab + a sport
  const rsOpen = () => p.evaluate(() => getComputedStyle(document.querySelector('section[data-id="07"] .rs-back')).display !== 'none');
  const onCard = () => p.evaluate(() => document.querySelector('section[data-id="07"] .sport-list > .opt.on b')?.textContent);
  await jump('07'); await pickSport('כושר כללי');
  await pickSport('שיקום עם ענף'); log.push('  REHAB + SPORT → the window open: ' + (await rsOpen()) + ' | sports: ' + (await p.evaluate(() => [...document.querySelectorAll('section[data-id="07"] .rs-list b')].map(b => b.textContent).join(', '))));
  await p.locator('section[data-id="07"] .rs-ok').click(); log.push('    אישור without a pick → "' + (await p.evaluate(() => document.querySelector('section[data-id="07"] .rs-err').textContent)) + '" (open: ' + (await rsOpen()) + ')');
  await p.locator('section[data-id="07"] .rs-cancel').click(); log.push('    ביטול → closed: ' + !(await rsOpen()) + ' · the card back to: ' + (await onCard()));
  await pickSport('שיקום עם ענף'); await p.locator('section[data-id="07"] .rs-x').click(); log.push('    ✕ → closed: ' + !(await rsOpen()));
  await pickSport('שיקום עם ענף'); await p.mouse.click(5, 5); await p.locator('section[data-id="07"] .rs-back').click({ position: { x: 8, y: 8 } }); log.push('    the backdrop → closed: ' + !(await rsOpen()));
  await pickSport('שיקום עם ענף'); await p.keyboard.press('Escape'); log.push('    Esc → closed: ' + !(await rsOpen()) + ' · card: ' + (await onCard()));
  await pickSport('שיקום עם ענף'); await p.locator('section[data-id="07"] [data-rs="footballAmputee"]').click(); await p.locator('section[data-id="07"] .rs-ok').click();
  log.push('    כדורגל קטועים + אישור → closed: ' + !(await rsOpen()) + ' · card: ' + (await onCard()) + ' — "' + (await p.evaluate(() => document.querySelector('section[data-id="07"] .rs-chosen').textContent)) + '"');
  await tap('המשך'); log.push('    + כדורגל קטועים → ' + (await cur()) + ': "' + (await qtxt()) + '" · ' + (await meta()));
  await yes(); log.push('    → ' + (await cur()) + ': ' + (await rows('08r')));
  await p.locator('section.cur .g8-row', { hasText: 'שילוב תנועות' }).click(); await tap('המשך'); log.push('    + the sport movements → ' + (await cur()) + ' · ' + (await meta()));
  // D. a wheelchair sport (the chair scan)
  await p.locator('[data-sim="chair"]').click(); await p.waitForTimeout(150); await jump('07');
  await pickSport('כדורסל כיסאות גלגלים'); await tap('המשך'); await yes(); log.push('  WHEELCHAIR BASKETBALL → ' + (await cur()) + ': "' + (await qtxt()) + '"');
  await yes(); await yes(); log.push('    strength כן → ' + (await cur()) + ' muscles shown: ' + (await rows('08c')));
  await p.locator('section.cur .g8-row', { hasText: 'כל הגוף' }).click(); log.push('    "כל הגוף" → ' + (await rows('08c')));
  await tap('המשך'); await no(); await no(); log.push('    → ' + (await cur()) + ': "' + (await qtxt()) + '" (' + (await p.evaluate(() => document.querySelector('section.cur .wz-hint').textContent)) + ')');
  await no(); await no(); log.push('    summary: ' + (await summary()));
  // E. the main path — the owner's body, a real sport
  await p.locator('[data-sim="dani"]').click(); await p.waitForTimeout(150); await jump('07');
  await pickSport('כדורגל קטועים'); log.push('  sport → selected: ' + (await p.evaluate(() => document.querySelector('section[data-id="07"] .opt.on b').textContent)));
  await tap('המשך'); await step('sport → continue');
  log.push('  08a: "' + (await qtxt()) + '" · ' + (await meta()));
  await yes(); await step('technique: כן');
  log.push('  08x: "' + (await qtxt()) + '" · ' + (await meta()));
  await yes(); await step('explosive power: כן');
  await yes(); await step('strength: כן (opens the muscles)');
  log.push('  muscles shown: ' + (await rows('08c')));
  const allOn = await p.evaluate(() => document.querySelector('section.cur .g8-row').classList.contains('on'));
  if (allOn) { await p.locator('section.cur .g8-row', { hasText: 'כל הגוף' }).click(); log.push('  "כל הגוף" off → ' + (await rows('08c'))); }
  await p.locator('section.cur .g8-row', { hasText: 'כל הגוף' }).click(); log.push('  "כל הגוף" on → ' + (await rows('08c')));
  await p.locator('section.cur .g8-row', { hasText: 'ליבה' }).click(); log.push('  then ליבה off (by hand) → ' + (await rows('08c')));
  await p.locator('section.cur .g8-row', { hasText: 'ליבה' }).click(); log.push('  ליבה on again → ' + (await rows('08c')));
  for (const t of ['כל הגוף', 'פלג גוף עליון', 'ליבה']) await p.locator('section.cur .g8-row', { hasText: t }).click();
  log.push('  muscles → ' + (await rows('08c')) + ' | ' + (await p.evaluate(() => document.querySelector('section.cur .wz-auto').textContent)));
  await tap('המשך'); await step('muscles → continue');
  await p.locator('section.cur .wz-back').click(); await p.waitForTimeout(150); await step('חזור');
  await tap('המשך'); await step('continue again');
  await p.locator('section.cur .wz-no').click(); await p.waitForTimeout(150);
  log.push('  08e: "' + (await p.evaluate(() => document.querySelector('section.cur .wz-q').textContent)) + '" | the scale before "כן": opacity ' + (await p.evaluate(() => getComputedStyle(document.querySelector('section.cur .wz-scale')).opacity)));
  await p.locator('section.cur .wz-yes').click(); await p.waitForTimeout(150); log.push('    "כן" → still ' + (await cur()) + ' · the scale opacity ' + (await p.evaluate(() => getComputedStyle(document.querySelector('section.cur .wz-scale')).opacity)) + ' · "' + (await p.evaluate(() => document.querySelector('section.cur .wz-auto').textContent)) + '"');
  await p.locator('section.cur .wl-n[data-n="3"]').click(); await p.waitForTimeout(400); log.push('    3 → ' + (await cur()));
  for (const x of ['no', 'yes']) { await p.locator('section.cur .wz-' + x).click(); await p.waitForTimeout(150); }
  await step('aerobic לא · weight כן · speed לא · flexibility כן');
  log.push('  summary: ' + (await summary()));
  log.push('  summary muscles: ' + (await p.evaluate(() => [...document.querySelectorAll('section.cur .chip.lime')].map(c => c.textContent).join(', '))));
  log.push('  08s gone: ' + (await p.locator('section[data-id="08s"]').count() === 0));
  await tap('המשך לתוכנית האימונים שלי'); await step('summary → continue');
  // 11 — THE PLAN from everything chosen (07 / 08 / the scan / 06p) + the home bar with "אימונים" on
  const planInfo = () => p.evaluate(() => ({
    chips: [...document.querySelectorAll('section[data-id="11"] .plan-basis .chip')].map(c => c.textContent).join(' · '),
    limit: [...document.querySelectorAll('section[data-id="11"] .plan-basis .tiny')].map(c => c.textContent).join(' · '),
    days: [...document.querySelectorAll('section[data-id="11"] .plan-day')].map(d => d.querySelector('b').textContent + ': ' + d.children[1].textContent + ' [' + d.querySelector('.plan-ex').innerText.split(String.fromCharCode(10)).map(x => x.replace('• ', '')).join(', ') + ']').join(' | '),
    on: document.querySelector('section[data-id="11"] .tabscroll .on')?.textContent }));
  { const i = await planInfo(); log.push('  PLAN chips: ' + i.chips + ' | ' + i.limit); log.push('  PLAN days: ' + i.days); log.push('  the bar: "' + i.on + '" on'); }
  await p.locator('section.cur .tabscroll .track > div', { hasText: 'אימונים' }).click(); log.push('  bar "אימונים" on the plan → "' + (await toast()) + '"');
  await p.locator('section.cur .plan-start').click(); log.push('  today\'s "התחל אימון" → ' + (await cur())); await p.locator('[data-jump="11"]').click(); await p.waitForTimeout(100);
  // the plan follows a change: the prosthesis fix (06r) + 2 days (06p) → the exercises + the chips change
  await p.locator('[data-jump="06"]').click(); await tap('דווח על טעות'); await p.locator('section.cur [data-aid="פרוטזה"]').click(); await p.locator('section.cur .rs-ok, section.cur .rm-send').first().click(); await p.waitForTimeout(100);
  await p.locator('[data-jump="06p"]').click(); await p.locator('section.cur .seg > div', { hasText: /^2$/ }).click();
  await p.locator('[data-jump="11"]').click(); await p.waitForTimeout(100);
  { const i = await planInfo(); log.push('  after the fix + 2 days → chips: ' + i.chips + ' | ' + i.limit); log.push('    days: ' + i.days); }
  await p.locator('section.cur .tabscroll .track > div', { hasText: 'בית' }).click(); await p.waitForTimeout(100); await step('bar "בית"');
  await p.locator('section.cur .tabscroll .track > div', { hasText: 'אימונים' }).click(); await p.waitForTimeout(100); await step('home bar "אימונים"');
  await p.locator('section.cur .tabscroll .track > div', { hasText: 'בית' }).click(); await p.waitForTimeout(100);
  await tap('לתוכנית האימונים המלאה'); await step('home "לתוכנית האימונים המלאה"');
  await p.locator('section.cur .tabscroll .track > div', { hasText: 'בית' }).click(); await p.waitForTimeout(100); await step('back home');
  const bar = await p.evaluate(() => { const t = document.querySelector('section.cur .tabscroll .track'); const before = t.scrollLeft; t.scrollBy({ left: -500, behavior: 'instant' }); return { scrollable: t.scrollWidth > t.clientWidth, moved: t.scrollLeft !== before }; });
  log.push(`  home bottom bar: scrollable ${bar.scrollable}, scrolled ${bar.moved}`);
  await p.locator('section.cur .tabscroll .track > div', { hasText: 'סטטיסטיקות' }).click(); await p.waitForTimeout(100); log.push('  bar "סטטיסטיקות" (scrolled into view) → ' + (await cur())); await p.locator('section.cur .tabscroll .track > div', { hasText: 'בית' }).click(); await p.waitForTimeout(100);
  await p.locator('section.cur .avatar').click(); log.push('  avatar → ' + (await cur())); await p.locator('[data-jump="09"]').click(); await p.waitForTimeout(80);
  await tap('התחל אימון'); await step('home "התחל אימון" (straight to the prep screen)');
  const ck = () => p.evaluate(() => [...document.querySelectorAll('section[data-id="10b"] .card')].map(c => c.querySelector('b').textContent + ' [' + [...c.querySelectorAll('.seg > div')].map(x => (x.classList.contains('on') ? '✓' : '') + x.textContent).join('/') + ']').join(' | '));
  log.push('  10b: "' + (await p.evaluate(() => document.querySelector('section.cur .ck-same').innerText.split(String.fromCharCode(10)).join(' '))) + '" | ' + (await ck()));
  await p.locator('section.cur .ck-same').click(); log.push('  "כמו בפעם הקודמת" (first time) → "' + (await toast()) + '"');
  await p.locator('section.cur .ck-place > div', { hasText: 'מגרש' }).click();
  await p.locator('section.cur .ck-aid > div', { hasText: 'קביים' }).click(); log.push('  crutches note: "' + (await p.evaluate(() => document.querySelector('section.cur .ck-note').textContent)) + '"');
  await p.locator('section.cur .ck-coach > div', { hasText: 'מאמנת' }).click();
  log.push('  10b coach style: ' + (await p.evaluate(() => [...document.querySelectorAll('section.cur .ck-style > div')].map(x => (x.classList.contains('on') ? '✓' : '') + x.innerText.split(String.fromCharCode(10)).join(' ')).join(' / '))));
  await p.locator('section.cur .ck-style > div', { hasText: 'רגוע' }).click();
  await p.locator('section.cur .ck-start').click(); await p.waitForTimeout(150); await step('"▶ התחל אימון" (→ today\'s list)');
  log.push('  12: ' + (await p.evaluate(() => document.querySelector('section.cur h1').textContent + ' | ' + document.querySelector('section.cur .tiny').textContent + ' | ' + [...document.querySelectorAll('section.cur .td-list > .row')].map(r => r.innerText.split(String.fromCharCode(10)).join(' ')).join(' / '))));
  await p.locator('section.cur .td-start').click(); await p.waitForTimeout(150); await step('12 "▶ מתחילים" (the physio has notes)');
  log.push('  12p: ' + (await p.evaluate(() => document.querySelector('section.cur h1').textContent + ' | ' + [...document.querySelectorAll('section.cur .ph-notes .row')].map(r => r.innerText.split(String.fromCharCode(10)).join(' ')).join(' / '))));
  await p.waitForTimeout(1200); log.push('  waits on the notes (no auto-start): still ' + (await cur()));
  await p.locator('section.cur .ph-back').click(); await p.waitForTimeout(100); await step('"→ חזרה להכנה"');
  await p.locator('section.cur .ck-start').click(); await waitId('12'); await p.locator('section.cur .td-start').click(); await waitId('12p'); await p.locator('section.cur .ph-start').click(); await waitId('13');
  log.push('  13 (right after the notes): ' + (await p.evaluate(() => document.querySelector('section.cur .ec-next').textContent)));
  await p.waitForFunction(() => getComputedStyle(document.querySelector('section.cur .ec-next')).pointerEvents !== 'none', null, { timeout: 10000 });
  log.push('    checked: ' + (await p.evaluate(() => [...document.querySelectorAll('section.cur .ec-list > .row')].map(r => (r.querySelector('.ec-i').textContent ? '✓' : '·') + r.innerText.trim()).join(' / '))) + ' → "' + (await p.evaluate(() => document.querySelector('section.cur .ec-next').textContent)) + '"');
  await p.locator('section.cur .ec-next').click(); await waitId('14');
  log.push('  14 (right after 13): ' + (await p.evaluate(() => document.querySelector('section.cur .cam').innerText.split(String.fromCharCode(10)).filter(Boolean).join(' · ') + ' | ghost ' + !!document.querySelector('section.cur .cam svg') + ' | ' + document.querySelector('section.cur .screen > .card').innerText.split(String.fromCharCode(10)).join(' · '))));
  await p.locator('section.cur .br-start').click(); await waitId('15'); await step('14 "מוכן — מתחילים בחימום"');
  const order = () => p.evaluate(() => [...document.querySelector('section.cur .screen').children].map(x => x.classList.contains('cam') ? '[camera]' : x.classList.contains('tr-nextup') ? '[next]' : x.querySelector && x.querySelector('.tr-say') ? '[caption]' : x.classList.contains('tr-title') ? '[title]' : x.classList.contains('row') ? '[top]' : '').filter(Boolean).join(' '));
  log.push('  15 warm-up: ' + (await order()) + ' | top: ' + (await p.evaluate(() => [...document.querySelectorAll('section.cur .screen > .row .chip')].map(c => c.textContent).join(' · '))) + ' | "' + (await p.evaluate(() => document.querySelector('section.cur .tr-title').textContent)) + '" | caption: ' + (await p.evaluate(() => document.querySelector('section.cur .tr-say').parentNode.innerText.split(String.fromCharCode(10)).slice(0, 2).join(' — '))) + ' | camera chips: ' + (await p.evaluate(() => [...document.querySelectorAll('section.cur .cam .chip')].map(c => c.textContent).join(','))) + ' | next: ' + (await p.evaluate(() => document.querySelector('section.cur .tr-nextup').innerText.split(String.fromCharCode(10)).join(' '))) + ' | coach switch on screen: ' + (await p.evaluate(() => [...document.querySelectorAll('section.cur .chip')].some(c => c.textContent.includes('🎽')))));
  const ghostNow = () => p.evaluate(() => { const g = document.querySelector('section.cur .tr-gh'); const box = document.querySelector('section.cur .tr-ghost-box'); return document.querySelector('section.cur .tr-ghost').textContent + ' → ' + (!g ? 'not drawn' : box ? 'thumbnail ' + Math.round(g.getBoundingClientRect().height) + 'px' : 'overlay ' + Math.round(g.getBoundingClientRect().height) + 'px'); });
  { const seq = ['start: ' + (await ghostNow())]; const clock0 = await p.evaluate(() => document.querySelector('section.cur .tr-clock').textContent);
    for (let k = 1; k <= 4; k++) { await p.locator('section.cur .tr-ghost').click(); await p.waitForTimeout(350); seq.push(k + ': ' + (await ghostNow())); }
    await p.waitForTimeout(900); log.push('  ghost cycle (15): ' + seq.join(' | ') + ' · the clock ran on: ' + clock0 + ' → ' + (await p.evaluate(() => document.querySelector('section.cur .tr-clock').textContent))); }
  await p.waitForTimeout(1300); log.push('  the warm-up counts down → ' + (await p.evaluate(() => document.querySelector('section.cur .tr-clock').textContent)));
  await p.locator('section.cur .tr-pause').click(); log.push('  ⏸ → "' + (await toast()) + '"'); await p.locator('section.cur .tr-pause').click();
  // 17 — the pain window on the warm-up: it pauses the clock; ✕ / ביטול / Esc / the backdrop close it
  const pmOpen = () => p.evaluate(() => !!document.querySelector('section.cur .pm-back'));
  const clk = () => p.evaluate(() => document.querySelector('section.cur .tr-clock').textContent);
  await p.locator('section.cur .tr-pain').click(); await p.waitForTimeout(100);
  log.push('  כואב לי → open: ' + (await pmOpen()) + ' | zones (leg amputee): ' + (await p.evaluate(() => [...document.querySelectorAll('section.cur [data-zone]')].map(z => z.textContent).join(', '))));
  { const c1 = await clk(); await p.waitForTimeout(1500); log.push('  paused while open: ' + c1 + ' → ' + (await clk())); }
  await p.locator('section.cur .pm-save').click(); log.push('  "שמור" without a level → "' + (await p.evaluate(() => document.querySelector('section.cur .pm-err').textContent)) + '"');
  await p.locator('section.cur .pm-x').click(); log.push('  ✕ → closed: ' + !(await pmOpen()) + ' "' + (await toast()) + '"');
  await p.locator('section.cur .tr-pain').click(); await p.locator('section.cur .pm-cancel').click(); log.push('  ביטול → closed: ' + !(await pmOpen()));
  await p.locator('section.cur .tr-pain').click(); await p.keyboard.press('Escape'); log.push('  Esc → closed: ' + !(await pmOpen()));
  await p.locator('section.cur .tr-pain').click(); await p.locator('section.cur .pm-back').click({ position: { x: 6, y: 300 } }); log.push('  the backdrop → closed: ' + !(await pmOpen()));
  { const c1 = await clk(); await p.waitForTimeout(1200); log.push('  the clock runs again: ' + c1 + ' → ' + (await clk())); }
  await p.locator('section.cur .tr-pain').click(); await p.locator('section.cur [data-lvl="2"]').click(); await p.locator('section.cur [data-zone="back"]').click();
  log.push('  2 + גב → "' + (await p.evaluate(() => document.querySelector('section.cur .pm-light').textContent)) + '"');
  await p.locator('section.cur .pm-save').click(); log.push('  שמור → ' + (await p.evaluate(() => document.querySelector('section.cur .pm-out').innerText.split(String.fromCharCode(10)).join(' — '))));
  await p.locator('section.cur .pm-resume').click(); log.push('  "חזרה לאימון" → ' + (await cur()) + ' (open: ' + (await pmOpen()) + ')');
  await p.locator('section.cur .tr-skip').click(); await p.waitForTimeout(150); await step('warm-up done');
  { const r1 = await p.evaluate(() => document.querySelector('section.cur .tr-rep').textContent); await p.locator('section.cur .tr-ghost').click(); await p.waitForTimeout(120); await p.locator('section.cur .tr-ghost').click(); await p.waitForTimeout(500);
    log.push('  ghost on 16 (2 taps): ' + (await ghostNow()) + ' · the reps ran on: ' + r1 + ' → ' + (await p.evaluate(() => document.querySelector('section.cur .tr-rep').textContent))); }
  const restInfo = () => p.evaluate(() => { const s = document.querySelector('section.cur'); return s.dataset.id + ': ' + [...s.querySelectorAll('.screen > .row .chip')].map(c => c.textContent).join(' · ') + ' | clock ' + s.querySelector('.rest-clock').textContent + ' | ' + s.querySelector('.rest-clock').parentNode.querySelector('.tiny').textContent + ' | ' + [...s.querySelectorAll('.rest-debrief .rest-item')].map(x => x.innerText.split(String.fromCharCode(10)).join(': ')).join(' / ') + ' | next: ' + s.querySelector('.tr-nextup b').textContent; });
  // THE APP'S FLOW: a set → the rest between sets (18) → the next set → "כל הסטים הושלמו!" (18d) → "תרגיל הבא" → … → "סיים אימון" → 19
  const debrief = () => p.evaluate(() => [...document.querySelectorAll('section.cur .rest-debrief .rest-item')].map(x => x.innerText.split(String.fromCharCode(10)).join(' | ')).join(' // '));
  const chips = () => p.evaluate(() => [...document.querySelectorAll('section.cur .screen > .row .chip')].map(c => c.textContent).join(' · '));
  const waitCur = (id) => p.waitForFunction((x) => document.querySelector('section.cur')?.dataset.id === x, id, { timeout: 15000 });
  // ex 1 set 1: a yellow report (5, the residual limb) → the reps 8 → 6 for this exercise; the rest gets +15 s
  await p.locator('section.cur .tr-pain').click(); await p.locator('section.cur [data-lvl="5"]').click(); await p.locator('section.cur [data-zone="stump"]').click(); await p.locator('section.cur .pm-save').click(); await p.locator('section.cur .pm-resume').click();
  log.push('  16 ' + (await chips()) + ' · yellow → target ' + (await p.evaluate(() => document.querySelector('section.cur .tr-rep').parentNode.textContent)));
  await waitCur('18'); log.push('  REST 18 (between sets): ' + (await chips()) + ' | "' + (await p.evaluate(() => document.querySelector('section.cur .tr-title').textContent)) + '" | ' + (await p.evaluate(() => document.querySelector('section.cur .rest-clock').textContent + ' ' + document.querySelector('section.cur .rest-clock').parentNode.querySelector('.tiny').textContent)));
  log.push('    the rest buttons: ' + (await p.evaluate(() => [...document.querySelectorAll('section.cur .cta, section.cur .btn')].map(x => x.textContent.trim()).join(' / '))) + ' | "כואב לי" here: ' + (await p.locator('section.cur .tr-pain').count()));
  await p.locator('section.cur .rest-note-btn').click(); { const c1 = await p.evaluate(() => document.querySelector('section.cur .rest-clock').textContent); await p.waitForTimeout(1200); log.push('    "הערה למאמן" → the field open: ' + (await p.locator('section.cur .rest-note-in').isVisible()) + ' · the rest paused: ' + c1 + ' → ' + (await p.evaluate(() => document.querySelector('section.cur .rest-clock').textContent))); }
  await p.locator('section.cur .rest-note-save').click(); log.push('    empty save → "' + (await toast()) + '"');
  await p.locator('section.cur .rest-note-in').fill('הקביים החליקו בסט הזה'); await p.locator('section.cur .rest-note-save').click(); await p.waitForTimeout(100);
  log.push('    saved → "' + (await toast()) + '" | ' + (await p.evaluate(() => [...document.querySelectorAll('section.cur .rest-notes > .row')].map(r => r.innerText.split(String.fromCharCode(10)).join(' ')).join(' / '))) + ' | the field closed: ' + !(await p.locator('section.cur .rest-note-in').isVisible()));
  log.push('    first: ' + (await debrief()));
  await p.waitForTimeout(1400); log.push('    then: ' + (await debrief()));
  log.push('    clock ' + (await p.evaluate(() => document.querySelector('section.cur .rest-clock').textContent)) + ' | skip: "' + (await p.evaluate(() => document.querySelector('section.cur .rest-skip').textContent)) + '"');
  await p.locator('section.cur .rest-skip').click(); await p.waitForTimeout(150); log.push('  skip → ' + (await cur()) + ' ' + (await chips()) + ' · target ' + (await p.evaluate(() => document.querySelector('section.cur .tr-rep').parentNode.textContent)));
  await waitCur('18d'); log.push('  18d: ' + (await chips()) + ' | marks: ' + (await p.evaluate(() => [...document.querySelectorAll('section.cur .done-sets > div')].map(x => x.textContent).join(' '))) + ' | "' + (await p.evaluate(() => document.querySelector('section.cur .done-next').textContent)) + '" · ' + (await p.evaluate(() => document.querySelector('section.cur .done-next').nextElementSibling.textContent)));
  log.push('    the last set\'s card: ' + (await debrief()));
  await p.waitForTimeout(800); log.push('    waits for the trainee: still ' + (await cur()));
  await p.locator('section.cur .done-next').click(); await p.waitForTimeout(150); log.push('  "תרגיל הבא" → ' + (await cur()) + ' ' + (await chips()) + ' · target ' + (await p.evaluate(() => document.querySelector('section.cur .tr-rep').parentNode.textContent)));
  // ex 2: a red report on set 1 → the exercise stops → 18d (stopped)
  await p.waitForTimeout(500); await p.locator('section.cur .tr-pain').click(); await p.locator('section.cur [data-lvl="7"]').click(); await p.locator('section.cur .pm-save').click(); await p.locator('section.cur .pm-resume').click();
  await waitCur('18d'); log.push('  red (7) → 18d: ' + (await chips()) + ' | ' + (await debrief()).slice(0, 140));
  await p.locator('section.cur .done-next').click(); await p.waitForTimeout(150);
  // ex 3: two clean sets (the rest skipped) → "סיים אימון" → the summary
  await waitCur('18'); await p.locator('section.cur .rest-skip').click(); await waitCur('18d');
  log.push('  ex 3 → 18d: "' + (await p.evaluate(() => document.querySelector('section.cur .done-next').textContent)) + '"');
  await p.locator('section.cur .done-next').click(); await waitCur('19');
  const s19 = () => p.evaluate(() => { const s = document.querySelector('section.cur'); return s.querySelector('.sum-title').textContent + ' | badge: ' + !!s.querySelector('.sum-badge') + ' | tiles: ' + [...s.querySelectorAll('.sum-stats .card')].map(c => c.innerText.split(String.fromCharCode(10)).join(' ')).join(' · ') + ' | "דרוש חיבור לשעון": ' + s.textContent.includes('דרוש חיבור לשעון'); });
  log.push('  19: ' + (await s19()));
  log.push('    the phone: ' + (await p.evaluate(() => { const ph = document.querySelector('section.cur .phone'); const sc = ph.querySelector('.screen'); return Math.round(ph.getBoundingClientRect().height) + 'px (scrolls: ' + (sc.scrollHeight > sc.clientHeight) + ')'; })));
  log.push('    order: ' + (await p.evaluate(() => [...document.querySelector('section.cur .screen').children].map(x => x.matches('h2') ? x.textContent : x.classList.contains('sum-stats') ? '[tiles]' : x.classList.contains('sum-ex') ? '[ex]' : x.classList.contains('sum-coach-card') ? '[coach]' : x.classList.contains('sum-warm') ? '[warm-up pain]' : x.querySelector && x.querySelector('.sum-title') ? '[title]' : '').filter(Boolean).join(' → '))));
  await p.locator('[data-watch]').click(); await p.waitForTimeout(100); log.push('    watch on → ' + (await s19())); await p.locator('[data-watch]').click(); await p.waitForTimeout(100);
  const popState = () => p.evaluate(() => { const sc = document.querySelector('section.cur .screen'); return [...document.querySelectorAll('section.cur .sum-ex')].map((c, k) => (k + 1) + (c.classList.contains('open') ? ' ▲ popover' : ' ▼')).join(' / ') + ' | page height ' + sc.scrollHeight; });
  const h0 = await popState(); await p.locator('section.cur .sum-ex').nth(1).locator('.sum-head').click(); await p.waitForTimeout(400);
  log.push('    before: ' + h0 + ' → tap 2: ' + (await popState()));
  log.push('    the popover: ' + (await p.evaluate(() => { const c = document.querySelectorAll('section.cur .sum-ex')[1]; const pop = c.querySelector('.sum-pop').getBoundingClientRect(); const card = c.getBoundingClientRect(); return 'above the card: ' + (pop.bottom <= card.top) + ' · caret: ' + !!c.querySelector('.sum-caret') + ' · ' + c.querySelector('.sum-pop-in').innerText.split(String.fromCharCode(10)).slice(0, 9).join(' | '); })));
  await p.locator('section.cur .sum-ex').nth(2).locator('.sum-head').click(); await p.waitForTimeout(300); log.push('    tap 3 (one at a time): ' + (await popState()));
  await p.locator('section.cur .sum-x').nth(2).click(); log.push('    ✕: ' + (await popState()));
  await p.locator('section.cur .sum-ex').nth(0).locator('.sum-head').click(); await p.keyboard.press('Escape'); log.push('    tap 1 + Esc: ' + (await popState()));
  await p.locator('section.cur .sum-ex').nth(0).locator('.sum-head').click(); await p.locator('section.cur .sum-title').click(); log.push('    tap 1 + a tap outside: ' + (await popState()));
  log.push('    the bottom bar: "' + (await p.evaluate(() => document.querySelector('section.cur .tabscroll .on')?.textContent)) + '" on');
  await p.locator('section.cur .tabscroll .track > div', { hasText: 'אימונים' }).click(); await p.waitForTimeout(100); await step('summary bar "אימונים"');
  await p.locator('[data-jump="19"]').click(); await p.locator('section.cur .tabscroll .track > div', { hasText: 'בית' }).click(); await p.waitForTimeout(100); await step('summary bar "בית"');
  // no physio notes (the demo's switch) → straight to the warm-up, as before
  await p.locator('[data-physio]').click(); log.push('  switch → "' + (await toast()) + '"');
  await p.locator('[data-jump="10b"]').click(); await p.waitForTimeout(80); await p.locator('section.cur .ck-start').click(); await waitId('12'); await p.locator('section.cur .td-start').click(); await p.waitForTimeout(150); await step('no notes: 12 "▶ מתחילים" (→ straight to the check)');
  await p.locator('[data-physio]').click();
  // a wheelchair trainee's notes
    // the entries: the plan's "התחל אימון" (11) → 10b; "כמו בפעם הקודמת" now fills the last check-in
  await p.locator('[data-jump="11"]').click(); await p.locator('section.cur .plan-start').click(); await p.waitForTimeout(100); await step('plan "התחל אימון"');
  await p.locator('section.cur .ck-same').click(); log.push('  "כמו בפעם הקודמת" → "' + (await toast()) + '" · ' + (await ck()));
  // other tracks / bodies: general fitness (no ball), rehab only (no ball), wheelchair basketball (chairs), no limitation (no aids)
  const via = async (sim, sportText, label) => {
    if (sim) { await p.locator('[data-sim="' + sim + '"]').click(); await p.waitForTimeout(100); }
    await p.locator('[data-jump="07"]').click(); await p.locator('section[data-id="07"] .opt', { hasText: sportText }).first().click();
    await p.locator('[data-jump="10b"]').click(); await p.waitForTimeout(80); log.push('  10b ' + label + ': ' + (await ck()));
  };
  await via(null, 'כושר כללי', '(general fitness)'); await via(null, 'שיקום ושיפור תפקוד', '(rehab only)');
  await via('chair', 'כדורסל כיסאות גלגלים', '(wheelchair basketball)');
  await p.locator('[data-jump="10b"]').click(); await p.locator('section.cur .ck-start').click(); await waitId('12'); await p.locator('section.cur .td-start').click(); await waitId('12p'); log.push('  wheelchair → 12p notes: ' + (await p.evaluate(() => [...document.querySelectorAll('section.cur .ph-notes .row span:last-child')].map(x => x.textContent).join(' / '))));
  await p.locator('section.cur .ph-start').click(); await thru(); log.push('  wheelchair → the warm-up figure: ' + (await p.evaluate(() => document.querySelector('section.cur .tr-fig circle[r="34"]') ? 'seated (a wheel)' : 'standing')));
  await via('none', 'כדורגל', '(no limitation, football)');
  await p.locator('[data-sim="dani"]').click(); await p.locator('[data-jump="10b"]').click(); await p.waitForTimeout(100);
  // 20 — the clinician page (the bar's "המטפל שלי")
  await p.locator('[data-jump="09"]').click(); await p.locator('section.cur .tabscroll .track > div', { hasText: 'המטפל שלי' }).click(); await p.waitForTimeout(100); await step('home bar "המטפל שלי"');
  log.push('  20: ' + (await p.evaluate(() => { const s = document.querySelector('section.cur'); return s.querySelector('h1').textContent + ' | ' + s.querySelector('.ct-who').innerText.split(String.fromCharCode(10)).join(' ') + ' | notes ' + s.querySelectorAll('.ct-notes .row .chip').length + ' | order: ' + [...s.querySelector('.screen').children].map(x => x.classList.contains('ct-who') ? '[clinician]' : x.classList.contains('ct-notes') ? '[guidance]' : x.classList.contains('ct-actions') ? '[actions]' : x.classList.contains('ct-ex') ? '[EXERCISES!]' : '').filter(Boolean).join(' → ') + ' | actions: ' + [...s.querySelectorAll('.ct-actions b')].map(b => b.textContent).join(', ') + ' | "דמו" tags: ' + [...s.querySelectorAll('.chip')].filter(c => c.textContent === 'דמו').length + ' | bar on: ' + s.querySelector('.tabscroll .on').textContent; })));
  const sheet = () => p.evaluate(() => { const s = document.querySelector('section.cur .ct-sheet'); return s.style.display === 'none' ? 'closed' : s.innerText.split(String.fromCharCode(10)).slice(0, 4).join(' | '); });
  await p.locator('section.cur .ct-shared').click(); log.push('    מה המטפל רואה → ' + (await sheet()));
  const msgs = () => p.evaluate(() => [...document.querySelectorAll('section.cur .ct-msg-item')].map(x => x.innerText.split(String.fromCharCode(10)).join(' · ')).join(' // ') || '(none)');
  const panel = () => p.evaluate(() => getComputedStyle(document.querySelector('section.cur .ct-msgpanel')).display !== 'none');
  log.push('    by default: the message area open ' + (await panel()) + ' · the button: ' + (await p.evaluate(() => document.querySelector('section.cur .ct-msg').innerText.split(String.fromCharCode(10)).join(' · '))));
  await p.locator('section.cur .ct-msg').click(); log.push('    tap "הודעה למטפל" → open ' + (await panel()));
  await p.locator('section.cur .ct-msg').click(); log.push('    tap again → open ' + (await panel()));
  await p.locator('section.cur .ct-msg').click(); await p.locator('section.cur .ct-msg-x').click(); log.push('    open + ✕ → open ' + (await panel()));
  await p.locator('section.cur .ct-msg').click(); await p.keyboard.press('Escape'); log.push('    open + Esc → open ' + (await panel()));
  await p.locator('section.cur .ct-msg').click();
  await p.locator('section.cur .ct-send').click(); log.push('    empty "שלח" → "' + (await p.evaluate(() => document.querySelector('section.cur .ct-msg-err').textContent)) + '"');
  await p.locator('section.cur .ct-msg-in').fill('הברך הימנית קצת רגישה אחרי הבעיטות.\nלהוריד עוצמה?'); await p.locator('section.cur .ct-send').click();
  log.push('    sent → "' + (await toast()) + '" | ' + (await msgs()));
  await p.locator('section.cur .ct-msg-in').fill('שאלה נוספת: כמה מנוחה בין הסטים?'); await p.locator('section.cur .ct-send').click(); log.push('    2nd → ' + (await msgs()));
  await p.locator('section.cur .ct-msg-item').nth(1).locator('.ct-edit').click(); log.push('    edit → the box: "' + (await p.locator('section.cur .ct-msg-in').inputValue()).split('\n')[0] + '…" · button "' + (await p.evaluate(() => document.querySelector('section.cur .ct-send').textContent)) + '"');
  await p.locator('section.cur .ct-msg-in').fill('הברך הימנית רגישה אחרי בעיטות — להוריד עוצמה?'); await p.locator('section.cur .ct-send').click(); log.push('    saved → "' + (await toast()) + '" | ' + (await msgs()));
  await p.locator('section.cur .ct-msg-item').nth(0).locator('.ct-del').click(); log.push('    delete the 2nd → "' + (await toast()) + '" | ' + (await msgs()));
  await p.reload(); await p.waitForTimeout(400); await p.locator('[data-jump="20"]').click(); await p.waitForTimeout(150); log.push('    after a reload: the area closed ' + !(await panel()) + ' · the button "' + (await p.evaluate(() => document.querySelector('section.cur .ct-msg').innerText.split(String.fromCharCode(10)).join(' · '))) + '"');
  await p.locator('section.cur .ct-msg').click(); log.push('    → ' + (await msgs()));
  log.push('    RTL: the box dir=' + (await p.evaluate(() => document.querySelector('section.cur .ct-msg-in').getAttribute('dir'))) + ' · "דמו" on the box: ' + (await p.evaluate(() => document.querySelector('section.cur .ct-msgpanel .chip').textContent)));
  await p.locator('section.cur .tabscroll .track > div', { hasText: 'המטפל שלי' }).click(); log.push('    bar "המטפל שלי" again → "' + (await toast()) + '"');
  // 25 — the progress page (the bar's "התקדמות")
  await p.locator('[data-jump="09"]').click(); await p.locator('section.cur .tabscroll .track > div', { hasText: 'התקדמות' }).click(); await p.waitForTimeout(150); await step('home bar "התקדמות"');
  log.push('  25: ' + (await p.evaluate(() => { const s = document.querySelector('section.cur'); return s.querySelector('h1').textContent + ' | ' + [...s.querySelectorAll('h2')].map(h => h.textContent).join(' · ') + ' | exercises ' + s.querySelectorAll('.pg-ex').length + ' (sparklines ' + s.querySelectorAll('.pg-ex svg').length + ') | ROM ' + s.querySelectorAll('.pg-rom > .col').length + ' | pain ' + s.querySelectorAll('.pg-pain > .row').length + ' | workouts ' + s.querySelectorAll('.pg-w').length + ' | bar on: ' + s.querySelector('.tabscroll .on').textContent; })));
  log.push('    ex 1: ' + (await p.evaluate(() => document.querySelector('section.cur .pg-ex').innerText.split(String.fromCharCode(10)).join(' · '))));
  log.push('    the first workout row: ' + (await p.evaluate(() => document.querySelector('section.cur .pg-w-head').innerText.split(String.fromCharCode(10)).join(' '))));
  await p.locator('section.cur .pg-w-head').first().click(); log.push('    tap → ' + (await p.evaluate(() => document.querySelector('section.cur .pg-w-body').innerText.split(String.fromCharCode(10)).join(' · '))));
  await p.locator('section.cur .tabscroll .track > div', { hasText: 'התקדמות' }).click(); log.push('    bar "התקדמות" again → "' + (await toast()) + '"');
  // 26 — the statistics (the bar's "סטטיסטיקות" — scrolled into view)
  await p.locator('[data-jump="09"]').click(); await p.locator('section.cur .tabscroll .track > div', { hasText: 'סטטיסטיקות' }).click(); await p.waitForTimeout(150); await step('home bar "סטטיסטיקות"');
  const st = () => p.evaluate(() => { const s = document.querySelector('section.cur'); return [...s.querySelectorAll('.st-tabs > div')].map(x => (x.classList.contains('on') ? '✓' : '') + x.textContent).join('/') + ' | tiles: ' + [...s.querySelectorAll('.st-tiles .card')].map(c => c.innerText.split(String.fromCharCode(10)).join(' ')).join(' · ') + ' | ' + [...s.querySelectorAll('h2')].map(h => h.textContent).join(' · ') + ' | charts ' + s.querySelectorAll('.st-chart').length + ' · bests ' + s.querySelectorAll('.st-pbs .card').length + ' · summaries ' + s.querySelectorAll('.st-sum').length + ' · games ' + s.querySelectorAll('.st-game').length + ' | bar on: ' + s.querySelector('.tabscroll .on').textContent; });
  log.push('  26 training: ' + (await st()));
  await p.locator('[data-watch]').click(); await p.waitForTimeout(100); log.push('    watch on → ' + (await p.evaluate(() => [...document.querySelectorAll('section.cur .st-tiles .card')].map(c => c.innerText.split(String.fromCharCode(10)).join(' ')).join(' · ')))); await p.locator('[data-watch]').click();
  await p.locator('section.cur [data-st="game"]').click(); log.push('  26 game mode: ' + (await st()) + ' | ' + (await p.evaluate(() => document.querySelector('section.cur .tiny').textContent)));
  await p.locator('section.cur [data-st="train"]').click(); log.push('    back to training: ' + (await p.evaluate(() => document.querySelector('section.cur .st-tabs .on').textContent)));
  // ===== (owner 2026-12-23) the new pages =====
  // the bar: community + game-mode stubs
  await p.locator('[data-jump="09"]').click(); await p.locator('section.cur .tabscroll .track > div', { hasText: 'קהילה' }).click(); await p.waitForTimeout(120); log.push('  bar "קהילה" → ' + (await cur()) + ': ' + (await p.evaluate(() => document.querySelector('section.cur .card').innerText.split(String.fromCharCode(10)).join(' · '))));
  await p.locator('section.cur .tabscroll .track > div', { hasText: 'מצב משחק' }).click(); await p.waitForTimeout(120); log.push('  bar "מצב משחק" → ' + (await cur()) + ' | on: ' + (await p.evaluate(() => document.querySelector('section.cur .tabscroll .on').textContent)));
  // the avatar → the profile; edit → 06p → "שמור" → back; log out
  await p.locator('[data-jump="09"]').click(); await p.locator('section.cur .avatar').click(); await p.waitForTimeout(120);
  log.push('  pf: ' + (await p.evaluate(() => document.querySelector('section.cur h1').textContent + ' | ' + [...document.querySelectorAll('section.cur .screen > .card')].map(c => c.innerText.split(String.fromCharCode(10)).join(' ')).join(' // '))).slice(0, 420));
  await p.locator('section.cur .pf-edit').click(); await p.waitForTimeout(100); await step('pf "עריכת פרופיל"');
  await p.locator('section.cur .screen').evaluate(s => s.scrollTo(0, 9999)); await tap('שמור'); await p.waitForTimeout(100); await step('06p "שמור" (editing)'); log.push('    "' + (await toast()) + '"');
  await p.locator('section.cur .pf-logout').click(); await p.waitForTimeout(100); await step('"התנתקות"');
  // the bell: a badge + the list (the clinician's notes + the community)
  await p.locator('[data-jump="09"]').click(); await p.waitForTimeout(100); log.push('  bell badge: ' + (await p.evaluate(() => document.querySelector('section.cur .nt-n')?.textContent || 'none')));
  await p.locator('section.cur .bell').click(); log.push('    open → ' + (await p.evaluate(() => [...document.querySelectorAll('section.cur .nt-item')].map(x => x.innerText.split(String.fromCharCode(10)).join(' ')).join(' / '))) + ' | badge after: ' + (await p.evaluate(() => document.querySelector('section.cur .nt-n')?.textContent || 'none')));
  await p.locator('section.cur .nt-item').first().click(); await p.waitForTimeout(100); await step('    the clinician\'s note');
  // 02r — the password reset (a bad email; sent; again; blocked after 3)
  await p.locator('[data-jump="02"]').click(); await tap('שכחתי סיסמה'); await p.waitForTimeout(100); await step('02 "שכחתי סיסמה"');
  await p.locator('section.cur .rs-email').fill('dani'); await p.locator('section.cur .rs-send').click(); log.push('    bad email → "' + (await p.evaluate(() => document.querySelector('section.cur .rs-err').textContent)) + '"');
  await p.locator('section.cur .rs-email').fill('dani@example.com'); await p.locator('section.cur .rs-send').click(); log.push('    sent → ' + (await p.evaluate(() => document.querySelector('section.cur .rs-sent').innerText.split(String.fromCharCode(10)).join(' · '))));
  await p.locator('section.cur .rs-again').click(); await p.locator('section.cur .rs-email').fill('dani@example.com'); await p.locator('section.cur .rs-send').click(); await p.waitForTimeout(80);
  log.push('    after 3 sends → ' + (await p.evaluate(() => document.querySelector('section.cur .rs-blocked')?.innerText.split(String.fromCharCode(10)).join(' · ') || 'not blocked')));
  await p.locator('section.cur .rs-back').click(); await step('    "חזרה להתחברות"');
  // th — the clinician's entry: a request → pending → check again (twice) → the portal
  await p.locator('[data-jump="th"]').click(); await p.locator('section.cur [data-th="request"]').click(); await p.locator('section.cur .th-send').click(); log.push('  th request without a name → "' + (await p.evaluate(() => document.querySelector('section.cur .th-err').textContent)) + '"');
  await p.locator('section.cur .th-name').fill('מיכל לוי'); await p.locator('section.cur .th-send').click(); log.push('    sent → ' + (await p.evaluate(() => document.querySelector('section.cur .th-pending b').textContent)));
  await p.locator('section.cur .th-check').click(); log.push('    בדוק שוב → "' + (await toast()) + '"'); await p.locator('section.cur .th-check').click(); await p.waitForTimeout(100); await step('    בדוק שוב (approved)');
  // 21 / 22 / 23 — the portal
  { await p.locator('section.cur .pt-patient').first().click(); await p.waitForTimeout(100); await p.locator('section.cur [data-pv="kudos"]').click();
    log.push('  22 💚 חיזוק: ' + (await p.evaluate(() => document.querySelector('section.cur .pv-kudos').innerText.split(String.fromCharCode(10)).slice(0, 5).join(' · '))));
    await p.locator('section.cur .pv-kudos-send').click(); log.push('    empty send → "' + (await p.evaluate(() => document.querySelector('section.cur .pv-kudos-err').textContent)) + '"');
    await p.locator('section.cur .pv-kq').nth(1).click(); await p.locator('section.cur .pv-kudos-in').fill('רואים שיפור גדול בטכניקה — המשך כך, דני!'); await p.locator('section.cur .pv-kudos-send').click();
    log.push('    sent → "' + (await toast()) + '"'); await p.locator('section.cur .pv-back').click(); await p.waitForTimeout(80); }
  log.push('  21: ' + (await p.evaluate(() => [...document.querySelectorAll('section.cur .pt-patient')].map(x => x.innerText.split(String.fromCharCode(10)).join(' ')).join(' / '))));
  await p.locator('section.cur .pt-newcode').click(); log.push('    code → ' + (await p.evaluate(() => document.querySelector('section.cur .pt-code').textContent)));
  await p.locator('section.cur .pt-patient').first().click(); await p.waitForTimeout(100);
  for (const t of ['rom', 'pain', 'reports', 'notebook']) { await p.locator('section.cur [data-pv="' + t + '"]').click(); log.push('  22 ' + t + ': ' + (await p.evaluate(() => { const c = document.querySelector('section.cur .pv-tabs').nextElementSibling; return c.innerText.split(String.fromCharCode(10)).slice(0, 4).join(' · '); }))); }
  await p.locator('section.cur [data-pv="plan"]').click();
  const planNow = () => p.evaluate(() => [...document.querySelectorAll('section.cur .pv-ex')].map(x => (x.querySelector('.pv-name')?.value || x.querySelector('b').textContent) + (x.querySelector('.chip.sky') ? ' [AI]' : '') + ' ' + ([...x.querySelectorAll('.pv-v')].map(v => v.textContent).join('/') || x.querySelector('.tiny')?.textContent || '')).join(' | ') || '(empty)');
  const modeNow = () => p.evaluate(() => document.querySelector('section.cur .pv-mode .on').textContent);
  log.push('  23 [' + (await modeNow()) + ']: ' + (await planNow()) + ' | per-exercise fields: notes ' + (await p.locator('section.cur .pv-note').count()) + ', limits ' + (await p.locator('section.cur .pv-lim').count()) + ' (1st limit "' + (await p.locator('section.cur .pv-lim').first().inputValue()) + '")');
  await p.locator('section.cur .pv-ex').first().locator('.pv-step[data-k="sets"][data-d="1"]').click();
  await p.locator('section.cur .pv-ex').nth(2).locator('.pv-lim').fill('בלי קפיצה'); await p.locator('section.cur .pv-add').click(); await p.locator('section.cur .pv-ex').nth(1).locator('.pv-rm').click();
  log.push('    sets +1 · a limit typed · add · remove → ' + (await planNow()) + ' | the typed limit kept: "' + (await p.locator('section.cur .pv-ex').nth(1).locator('.pv-lim').inputValue()) + '"');
  await p.locator('section.cur [data-mode="ai"]').click(); log.push('  23 [' + (await modeNow()) + ']: "' + (await toast()) + '" | ' + (await p.evaluate(() => document.querySelector('section.cur .pv-score').textContent)) + ' | ' + (await planNow()) + ' | editable: ' + (await p.locator('section.cur .pv-step, section.cur .pv-note').count()));
  await p.locator('section.cur .pv-adopt').click(); log.push('    adopt → [' + (await modeNow()) + '] "' + (await toast()) + '" | ' + (await planNow()));
  await p.locator('section.cur [data-mode="manual"]').click(); log.push('  23 [' + (await modeNow()) + ']: ' + (await planNow()) + ' · "' + (await p.evaluate(() => document.querySelector('section.cur .pv-empty')?.textContent || '')) + '"');
  await p.locator('section.cur .pv-add').click(); await p.locator('section.cur .pv-save').click(); log.push('    a nameless exercise + save → "' + (await toast()) + '"');
  await p.locator('section.cur .pv-name').first().fill('הליכה עם קביים במסדרון'); await p.locator('section.cur .pv-note').first().fill('צעדים קצרים'); await p.locator('section.cur .pv-lim').first().fill('בלי עומס על הגדם');
  await p.locator('section.cur .pv-ex').first().locator('.pv-step[data-k="reps"][data-d="1"]').click();
  log.push('    named + note + limit + reps +1 → ' + (await planNow()) + ' | note "' + (await p.locator('section.cur .pv-note').first().inputValue()) + '" · limit "' + (await p.locator('section.cur .pv-lim').first().inputValue()) + '"');
  await p.locator('section.cur .pv-gnote').fill('השבוע בלי קפיצות.'); await p.locator('section.cur .pv-save').click(); log.push('    save → "' + (await toast()) + '"');
  await p.locator('section.cur [data-mode="mixed"]').click(); log.push('    back to combined (kept): ' + (await planNow()));
  await p.locator('section.cur .pv-back').click(); await step('    "חזרה לרשימה"');
  // 06ב — the posture confirm inside 06; 11 — building + the plan's end → a new plan
  await p.locator('[data-sim="dani"]').click(); await p.locator('[data-jump="06"]').click(); log.push('  06 "האם זה נכון?": ' + (await p.evaluate(() => document.querySelector('section.cur .pz-card').innerText.split(String.fromCharCode(10)).join(' · '))));
  await p.locator('section.cur .pz-seg > div', { hasText: 'כיסא גלגלים' }).click(); log.push('    → כיסא גלגלים: "' + (await toast()) + '" | 06 aid: ' + (await p.evaluate(() => document.querySelector('section.cur .scan-aid').textContent)));
  await p.locator('[data-sim="dani"]').click();
  await p.locator('[data-jump="08h"]').click(); await tap('המשך לתוכנית האימונים שלי'); await p.waitForTimeout(100); log.push('  08h → 11: ' + (await p.evaluate(() => document.querySelector('section.cur .pl-building')?.innerText.split(String.fromCharCode(10)).join(' · ') || 'no building state')));
  await p.waitForFunction(() => !!document.querySelector('section.cur .plan-day'), null, { timeout: 5000 }); log.push('    then the plan: ' + (await p.evaluate(() => document.querySelectorAll('section.cur .plan-day').length)) + ' days');
  await p.locator('[data-plandone]').click(); await p.waitForTimeout(100); log.push('    the plan finished → ' + (await p.evaluate(() => document.querySelector('section.cur .pl-done').innerText.split(String.fromCharCode(10)).join(' · '))));
  await p.locator('section.cur .pl-new').click(); await p.waitForFunction(() => !!document.querySelector('section.cur .plan-day'), null, { timeout: 5000 }); log.push('    "צור תוכנית חדשה" → ' + (await p.evaluate(() => document.querySelector('section.cur .sub').textContent)));
  log.push('  STUBS left: ' + (await p.evaluate(() => [...document.querySelectorAll('[data-tap^="stub:"]')].map(x => x.textContent.trim().slice(0, 30)).join(' / '))));

  // the kudos on the trainee's side + the bell; the home progress ring
  await p.locator('[data-jump="09"]').click(); await p.waitForTimeout(100);
  log.push('  09 progress ring: ' + (await p.evaluate(() => document.querySelector('section.cur .hm-prog').innerText.split(String.fromCharCode(10)).join(' · '))) + ' | rings in the summary: ' + (await p.locator('section.cur .ring').count()));
  log.push('    the bell after the kudos: ' + (await p.evaluate(() => document.querySelector('section.cur .nt-n')?.textContent || 'none')));
  await p.locator('section.cur .bell').click(); log.push('    → ' + (await p.evaluate(() => document.querySelector('section.cur .nt-item').innerText.split(String.fromCharCode(10)).join(' '))));
  await p.locator('section.cur .nt-item').first().click(); await p.waitForTimeout(100);
  log.push('  20 💚 card: ' + (await p.evaluate(() => document.querySelector('section.cur .ct-kudos').innerText.split(String.fromCharCode(10)).join(' · '))) + ' | position: ' + (await p.evaluate(() => [...document.querySelector('section.cur .screen').children].findIndex(x => x.classList.contains('ct-kudos')))));

  log.push('  page 10 gone: ' + ((await p.locator('section[data-id="10"]').count()) === 0));
  await p.screenshot({ path: require('path').join(__dirname, 'shots', 'demo_10.png') });
  console.log(log.join('\n')); console.log('errors', errors.length, errors.slice(0, 3));
  await b.close();
})();
