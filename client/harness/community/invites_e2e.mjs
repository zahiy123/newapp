// INVITATIONS (Stage 6.4) in the community preview: Dani (18+) and Yossi (16) — each tab its own demo store (seed.js:
// invitations in every state, from both sides). Checks: the lists by whose turn it is, accept / the final OK / withdraw /
// another time, a new invitation (+ the overlap warning, a pain note refused), the reminder, "add to calendar" (.ics —
// its content: no partner name when a side is 14–17, never the note / pain). The two-sided flow itself: the emulator.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 760, height: 1100 }, locale: 'he-IL', timezoneId: 'Asia/Jerusalem', acceptDownloads: true });
await ctx.route(/onrender\.com|\/api\//, r => r.abort());
const errors = [];
const base = 'http://localhost:5290/harness/community/index.html';
const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const sections = (p) => p.evaluate(() => [...document.querySelectorAll('h2')].map(h => `${h.innerText}: ${h.parentElement.querySelectorAll(':scope > .rounded-lg').length}`).join(' | '));
const ics = async (p, card) => { const [dl] = await Promise.all([p.waitForEvent('download'), card.getByRole('button', { name: 'הוסף ליומן' }).click()]); return readFileSync(await dl.path(), 'utf8'); };
const A = await ctx.newPage(); A.on('pageerror', e => errors.push(`A: ${e.message.slice(0, 150)}`));
await A.goto(`${base}#/invites`, { waitUntil: 'networkidle' }); await A.waitForTimeout(1200);
console.log('DANI — sections:', await sections(A));
console.log('  reminder:', await A.evaluate(() => (document.body.innerText.match(/⏰[^\n]*/) || ['—'])[0]));
const cardOf = (p, text) => p.locator('.rounded-lg.border.p-3.text-sm.space-y-2', { hasText: text });
await cardOf(A, 'נעשה כוח?').getByRole('button', { name: 'אשר', exact: true }).click(); await A.waitForTimeout(500);
console.log('  accepted Yossi\'s invitation →', await A.evaluate(() => document.body.innerText.match(/האימון נקבע/)?.[0]), '| sections:', await sections(A));
await cardOf(A, 'הציע').getByRole('button', { name: 'אשר סופית' }).click(); await A.waitForTimeout(500);
console.log('  the FINAL OK on Yossi\'s other time → sections:', await sections(A));
await cardOf(A, 'ממתין לתשובה של').first().getByRole('button', { name: 'בטל הזמנה' }).click(); await A.waitForTimeout(500);
console.log('  withdrew his own waiting invitation → sections:', await sections(A));
// a new invitation at the time of the (now scheduled) one tomorrow 18:00 → the overlap warning; a pain note refused
await A.selectOption('#inv-friend', 'demo-yossi'); await A.fill('#inv-date', day(1)); await A.fill('#inv-time', '18:15');
console.log('  overlap warning:', await A.evaluate(() => (document.body.innerText.match(/שים לב: באותה שעה[^\n]*/) || ['—'])[0]));
await A.fill('#inv-note', 'כואב לי 6 בברך'); await A.getByRole('button', { name: 'שלח הזמנה' }).click(); await A.waitForTimeout(400);
console.log('  a pain note →', await A.locator('.rounded-lg.border.p-3.text-sm').nth(2).innerText());
await A.fill('#inv-note', 'אחרי העבודה'); await A.fill('#inv-time', '20:00'); await A.getByRole('button', { name: 'שלח הזמנה' }).click(); await A.waitForTimeout(500);
console.log('  sent →', await A.evaluate(() => document.body.innerText.match(/ההזמנה נשלחה[^\n]*/)?.[0]), '| sections:', await sections(A));
const tA = await ics(A, cardOf(A, 'נעשה כוח?'));
console.log('  .ics (Dani 18+ ↔ Yossi 14–17):', tA.split('\r\n').filter(l => /^(SUMMARY|DTSTART|DTEND|DESCRIPTION|TRIGGER|CLASS)/.test(l)).join(' | '));
console.log('  .ics has Yossi\'s name?', /יוסי/.test(tA) ? 'YES' : 'no', '· the note / pain?', /כוח\?|כאב|כואב/.test(tA) ? 'YES' : 'no');
await A.screenshot({ path: 'C:/rfdetr_work/invites_A.png', fullPage: true });

const B = await ctx.newPage(); B.on('pageerror', e => errors.push(`B: ${e.message.slice(0, 150)}`));
await B.goto(`${base}?as=demo-yossi#/invites`, { waitUntil: 'networkidle' }); await B.waitForTimeout(1200);
console.log('YOSSI (16) — sections:', await sections(B));
const c4 = cardOf(B, '60 דקות').first();                                  // Dani's invitation, waiting for Yossi
await c4.getByRole('button', { name: 'הצע מועד אחר' }).click();
await c4.getByLabel('תאריך חלופי').fill(day(4)); await c4.getByLabel('שעה חלופית').fill('17:30');
await c4.getByRole('button', { name: 'שלח מועד חלופי' }).click(); await B.waitForTimeout(500);
console.log('  offered another time →', await B.evaluate(() => document.body.innerText.match(/הצעת מועד אחר/)?.[0]), '| sections:', await sections(B));
console.log('  that card now:', (await cardOf(B, '60 דקות').first().innerText()).replace(/\n/g, ' / '));
const tB = await ics(B, cardOf(B, 'נקבע').first());
console.log('  .ics (Yossi, 14–17):', tB.split('\r\n').find(l => l.startsWith('SUMMARY')), '· Dani\'s name?', /דני/.test(tB) ? 'YES' : 'no');
await B.screenshot({ path: 'C:/rfdetr_work/invites_B.png', fullPage: true });
console.log('errors', errors.length, errors.slice(0, 4));
await browser.close();
