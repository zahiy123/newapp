// THE FORUM (Stage 6.3) in the community preview: Dani (18+) and Yossi (16) — each tab its own demo store (seed.js).
// Checks: the topics by age, a post published / held, a pain / medical / file text refused on screen, the classification
// next to an adult's post only by his choice, replies, "well done", a report. The rules: the emulator.
import { chromium } from 'playwright';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 760, height: 1100 }, locale: 'he-IL' });
await ctx.route(/onrender\.com|\/api\//, r => r.abort());
const errors = [];
const base = 'http://localhost:5290/harness/community/index.html';
const msg = (p) => p.locator('.rounded-lg.border.p-3.text-sm').nth(1).innerText();
const A = await ctx.newPage(); A.on('pageerror', e => errors.push(`A: ${e.message.slice(0, 150)}`));
await A.goto(`${base}#/forum`, { waitUntil: 'networkidle' }); await A.waitForTimeout(1000);
console.log('DANI (18+) topics:', (await A.locator('a.block b').allInnerTexts()).join(' | '));
await A.getByText('כדורגל קטועים', { exact: true }).click(); await A.waitForTimeout(1000);
console.log('  the existing post:', (await A.locator('.space-y-2', { hasText: 'מסירה עם קביים' }).last().innerText()).replace(/\n/g, ' / ').slice(0, 260));
console.log('  his classification option:', await A.evaluate(() => (document.body.innerText.match(/הסיווג שלך[^\n]*|הצג את הסיווג שלי[^\n]*/) || ['—'])[0]));
for (const t of ['כואב לי בגדם אחרי האימון', 'הפיזיותרפיסט שלי אמר לא לבעוט', 'תמונה: https://x.com/a/kick.jpg', 'השופט הזה מפגר', 'this ref is a FUCKING joke']) {
  await A.fill('#f-text', t); await A.getByRole('button', { name: 'פרסם' }).click(); await A.waitForTimeout(300);
  console.log(`  "${t}" →`, await msg(A));
}
await A.fill('#f-title', 'בעיטה חזקה'); await A.fill('#f-text', 'איך מגבירים עוצמה בבעיטה בלי לאבד יציבות?'); await A.getByRole('button', { name: 'פרסם' }).click(); await A.waitForTimeout(600);
console.log('  a normal post →', await msg(A), '| posts now:', await A.locator('.font-bold', { hasText: 'בעיטה חזקה' }).count());
const noa = A.locator('.rounded-lg.border.p-3.text-sm.space-y-2', { hasText: 'מסירה עם קביים' });
await noa.getByRole('button', { name: /כל הכבוד/ }).click(); await A.waitForTimeout(400);
console.log('  "well done" on Noa\'s post →', await noa.getByRole('button', { name: /כל הכבוד/ }).innerText());
await noa.getByLabel('תגובה').fill('ניסיתי, עובד מצוין'); await noa.getByRole('button', { name: 'הגב' }).click(); await A.waitForTimeout(500);
console.log('  replied →', await msg(A), '| replies:', await noa.locator('.rounded-lg.border.p-3.text-sm:not(.space-y-2)').count());
await noa.getByRole('button', { name: 'דווח' }).first().click(); await noa.getByLabel('סיבת הדיווח').selectOption('medical'); await noa.getByRole('button', { name: 'שלח דיווח' }).click(); await A.waitForTimeout(400);
console.log('  reported →', await msg(A));
await A.goto(`${base}#/forum/rehab`, { waitUntil: 'networkidle' }); await A.waitForTimeout(800);
await A.fill('#f-text', 'חזרתי לשחק אחרי שנה, מה עזר לכם עם הביטחון?'); await A.getByRole('button', { name: 'פרסם' }).click(); await A.waitForTimeout(500);
console.log('  a moderated topic →', await msg(A), '|', await A.evaluate(() => (document.body.innerText.match(/ממתין לאישור המנחה[^\n]*/) || ['—'])[0]));
await A.screenshot({ path: 'C:/rfdetr_work/forum_A.png', fullPage: true });

const B = await ctx.newPage(); B.on('pageerror', e => errors.push(`B: ${e.message.slice(0, 150)}`));
await B.goto(`${base}?as=demo-yossi#/forum`, { waitUntil: 'networkidle' }); await B.waitForTimeout(1000);
console.log('YOSSI (16) topics:', (await B.locator('a.block b').allInnerTexts()).join(' | '), '|', await B.evaluate(() => (document.body.innerText.match(/בגיל 14–17[^\n]*/) || ['—'])[0]));
await B.goto(`${base}?as=demo-yossi#/forum/footballAmputee`, { waitUntil: 'networkidle' }); await B.waitForTimeout(800);
console.log('  an adults\' topic by its address →', await B.evaluate(() => (document.body.innerText.match(/הנושא הזה לא פתוח[^\n]*/) || ['(open!)'])[0]));
await B.goto(`${base}?as=demo-yossi#/forum/youth`, { waitUntil: 'networkidle' }); await B.waitForTimeout(800);
console.log('  classification option for him:', await B.evaluate(() => /הסיווג/.test(document.body.innerText) ? 'SHOWN' : 'none'));
await B.fill('#f-text', 'מי רוצה להתאמן איתי אחרי בית ספר?'); await B.getByRole('button', { name: 'פרסם' }).click(); await B.waitForTimeout(500);
console.log('  his post →', await msg(B), '|', await B.evaluate(() => (document.body.innerText.match(/ממתין לאישור המנחה[^\n]*/) || ['—'])[0]));
await B.fill('#f-text', 'יש לי כאב בברך'); await B.getByRole('button', { name: 'פרסם' }).click(); await B.waitForTimeout(300);
console.log('  "יש לי כאב בברך" →', await msg(B));
await B.screenshot({ path: 'C:/rfdetr_work/forum_B.png', fullPage: true });
console.log('errors', errors.length, errors.slice(0, 4));
await browser.close();
