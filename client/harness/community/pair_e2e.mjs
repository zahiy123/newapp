// PAIR TRAINING (Stage 6.6 v3, owner 2026-12-21) end to end in the community preview: דני (18+, amputee) + יוסי (16)
// in two tabs with Chrome's fake camera and a REAL live link between them. A short step length for the test only
// (window.__ROOM_STEP_SECONDS = 8). Checks: a pair invites one friend; the SAME exercise for both at the same time (each
// in his body's version); the virtual ball in the passing exercise — only the holder passes, it flies, the other
// receives it, his turn — both ways over the link; each one's OWN counts; no combined counter.
import { chromium } from 'playwright';
const browser = await chromium.launch({ headless: false, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 820, height: 1200 }, locale: 'he-IL', permissions: ['camera'] });
await ctx.addInitScript(() => { window.__LINK_SIGNAL = 'broadcast'; window.__ROOM_STEP_SECONDS = 8; });
await ctx.route(/onrender\.com|\/api\//, r => r.abort());
const errors = []; const T0 = Date.now(); const ts = () => `${((Date.now() - T0) / 1000).toFixed(0)}s`;
const base = 'http://localhost:5290/harness/community/index.html';
const center = (p) => p.evaluate(() => (document.body.innerText.match(/🧑‍🏫[^\n]*/) || ['—'])[0]);
const A = await ctx.newPage(); const B = await ctx.newPage();
for (const [n, p] of [['A', A], ['B', B]]) p.on('pageerror', e => errors.push(`${n}: ${e.message.slice(0, 150)}`));
await A.goto(`${base}#/room`, { waitUntil: 'networkidle' }); await B.goto(`${base}?as=demo-yossi#/room`, { waitUntil: 'networkidle' });
await A.waitForTimeout(1500);
console.log(ts(), 'the kinds:', (await A.locator('#room-mode option').allInnerTexts()).join(' | '));
await A.selectOption('#room-mode', 'pair'); await A.selectOption('#room-goal', 'strength');
await A.getByLabel('יוסי').check(); await A.getByLabel('מאיה').check();
console.log(ts(), 'a pair with 2 invited → "open" enabled?', await A.getByRole('button', { name: 'פתח חדר והפעל מצלמה' }).isEnabled());
await A.getByLabel('מאיה').uncheck();
await A.getByRole('button', { name: 'פתח חדר והפעל מצלמה' }).click();
await A.waitForFunction(() => /חדר \d{6}/.test(document.body.innerText), null, { timeout: 15000 }); await A.waitForTimeout(800);
console.log(ts(), 'the centre — before the friend joins:', await center(A), '| the banner was:', 'pair');
await B.waitForFunction(() => document.body.innerText.includes('הזמין אותך לחדר'), null, { timeout: 15000 });
await B.getByRole('button', { name: 'הצטרף' }).click();
const sharedLine = (p) => p.evaluate(() => (document.body.innerText.match(/האימון המשותף:[^\n]*/) || ['—'])[0]);
await A.waitForFunction(() => /האימון המשותף:/.test(document.body.innerText), null, { timeout: 20000 });
await B.waitForFunction(() => /האימון המשותף:/.test(document.body.innerText), null, { timeout: 20000 });
console.log(ts(), 'the centre — the shared workout ready: A:', await center(A), '| B:', await center(B));
console.log(ts(), 'A (דני) :', await sharedLine(A));
console.log(ts(), 'B (יוסי):', await sharedLine(B));
await A.waitForFunction(() => [...document.querySelectorAll('video')].some((v, i) => i > 0 && v.videoWidth > 0), null, { timeout: 25000 });
console.log(ts(), 'windows:', await A.evaluate(() => document.querySelectorAll('.grid.grid-cols-2 > div').length), '| videos:', await A.evaluate(() => [...document.querySelectorAll('video')].map(v => `${v.videoWidth}x${v.videoHeight}`).join(' ')));
await A.getByRole('button', { name: 'אני מוכן' }).click(); await B.getByRole('button', { name: 'אני מוכן' }).click(); await A.waitForTimeout(4000);
await A.getByRole('button', { name: 'התחילו יחד' }).click(); await A.waitForTimeout(1200);
console.log(ts(), 'the centre — the countdown: A:', await center(A), '| B:', await center(B));
const mine = (p, who) => p.evaluate((w) => ([...document.querySelectorAll('.absolute.top-2')].map(e => e.innerText).find(t => t.includes(w)) || '').replace(/^🟢 /, ''), who);
for (let k = 0; k < 3; k++) { await A.waitForTimeout(k ? 8000 : 4000); console.log(ts(), `  centre — A: ${await center(A)}  ||  B: ${await center(B)}`); console.log(ts(), `in sync #${k + 1} — A: ${await mine(A, 'דני')}  ||  B: ${await mine(B, 'יוסי')}`); }
// the passing exercise: wait for the ball
await A.waitForFunction(() => /הכדור/.test(document.body.innerText), null, { timeout: 40000 });
const ballLine = (p) => p.evaluate(() => (document.body.innerText.match(/⚽ (הכדור|מסרת ל)[^\n]*/) || ['—'])[0]);
const ballX = (p) => p.evaluate(() => document.querySelector('[aria-label="הכדור הווירטואלי"]')?.style.left || '—');
console.log(ts(), 'the passing exercise — A:', await mine(A, 'דני'), '|| B:', await mine(B, 'יוסי'));
console.log(ts(), 'the centre — the ball: A:', await center(A), '| B:', await center(B));
console.log(ts(), 'ball A:', await ballLine(A), '@', await ballX(A), '| B:', await ballLine(B), '@', await ballX(B));
console.log(ts(), 'B can pass? (not his ball)', await B.getByRole('button', { name: '⚽ מסור' }).isEnabled());
await A.getByRole('button', { name: '⚽ מסור' }).click(); await A.waitForTimeout(500);
console.log(ts(), 'A passed → in the air — A:', await ballLine(A), '@', await ballX(A), '| B:', await ballLine(B), '@', await ballX(B));
await A.waitForTimeout(1200);
console.log(ts(), 'landed — A:', await ballLine(A), '@', await ballX(A), '| B:', await ballLine(B), '@', await ballX(B));
await B.getByRole('button', { name: '⚽ מסור' }).click(); await B.waitForTimeout(1800);
console.log(ts(), 'B passed back — A:', await ballLine(A), '| B:', await ballLine(B));
await A.screenshot({ path: 'C:/rfdetr_work/pair_A.png', fullPage: true });
await A.waitForTimeout(3000);
console.log(ts(), 'the old line anywhere on the screens?', await A.evaluate(() => /כל אחד באימון שלו/.test(document.body.innerText) ? 'YES' : 'no'), await B.evaluate(() => /כל אחד באימון שלו/.test(document.body.innerText) ? 'YES' : 'no'));
console.log(ts(), 'a combined counter on screen?', await A.evaluate(() => /מונה קבוצתי|אתגר|יחד:/.test(document.body.innerText) ? 'YES' : 'no'));
await A.waitForFunction(() => /החדר נסגר|סיימת/.test(document.body.innerText), null, { timeout: 40000 }).catch(() => {});
await A.getByRole('button', { name: 'סגור את החדר' }).click().catch(() => {}); await B.waitForTimeout(2000);
console.log(ts(), 'the end — A:', await A.evaluate(() => document.body.innerText.split('\n').slice(0, 3).join(' | ')));
console.log(ts(), '          B:', await B.evaluate(() => document.body.innerText.split('\n').slice(0, 3).join(' | ')));
console.log('errors', errors.length, errors.slice(0, 4));
await browser.close();
