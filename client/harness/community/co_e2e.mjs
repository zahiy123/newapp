// CO-TRAINING (Stage 6.5) end to end on one computer: two tabs = two trainees (דני ↔ יוסי), Chrome's fake camera,
// the handshake over a BroadcastChannel, the video + data over a REAL WebRTC link. Checks: connect by code, video both
// ways (its real size / rate), "I'm ready" → the synced countdown, a hidden camera → "pause" on the partner, the move to
// an exercise, a pain stop on both → the finish. (The fake camera shows no person — the rep counting is unit-tested.)
import { chromium } from 'playwright';
const browser = await chromium.launch({ headless: false, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 760, height: 900 }, locale: 'he-IL', permissions: ['camera'] });
await ctx.addInitScript(() => { window.__LINK_SIGNAL = 'broadcast'; });
await ctx.route(/onrender\.com|\/api\//, r => r.abort());
const errors = [];
const T0 = Date.now(); const ts = () => `${((Date.now() - T0) / 1000).toFixed(0)}s`;
const base = 'http://localhost:5290/harness/community/index.html';
const A = await ctx.newPage(); const B = await ctx.newPage();
for (const [n, p] of [['A', A], ['B', B]]) p.on('pageerror', e => errors.push(`${n}: ${e.message.slice(0, 150)}`));
await A.goto(`${base}#/co-training`, { waitUntil: 'networkidle' }); await B.goto(`${base}?as=demo-yossi#/co-training`, { waitUntil: 'networkidle' });
await A.waitForTimeout(1500);
await A.selectOption('#co-friend', 'demo-yossi'); await A.getByRole('button', { name: 'אני פותח' }).click();
const code = (await A.locator('b.tracking-widest').innerText()).trim();
console.log(ts(), 'A (דני) opened, code', code);
await B.selectOption('#co-friend', 'demo-user'); await B.getByRole('button', { name: 'אני מצטרף' }).click(); await B.fill('#co-code', code);
await A.getByRole('button', { name: 'הפעל מצלמה והתחבר' }).click(); await B.getByRole('button', { name: 'הפעל מצלמה והתחבר' }).click();
await A.waitForFunction(() => document.body.innerText.includes('✅ מחובר'), null, { timeout: 30000 });
await B.waitForFunction(() => document.body.innerText.includes('✅ מחובר'), null, { timeout: 30000 });
console.log(ts(), 'connected:', (await A.evaluate(() => document.body.innerText.split('\n')[0])), '|', (await B.evaluate(() => document.body.innerText.split('\n')[0])));
await A.waitForTimeout(3000);
const vid = (p) => p.evaluate(() => [...document.querySelectorAll('video')].map(v => `${v.videoWidth}x${v.videoHeight}`));
console.log(ts(), 'videos A (mine | partner):', await vid(A), ' B:', await vid(B));
console.log(ts(), 'A outgoing:', await A.evaluate(async () => { const pcs = []; return 'see the partner tile'; }));
await A.getByRole('button', { name: 'אני מוכן' }).click(); await A.waitForTimeout(800);
console.log(ts(), 'A after ready:', (await A.locator('.rounded-lg.border.p-3').first().innerText()));
await B.getByRole('button', { name: 'אני מוכן' }).click(); await A.waitForTimeout(1500);
console.log(ts(), 'countdown A:', await A.locator('.rounded-lg.border.p-3').first().innerText(), '| B:', await B.locator('.rounded-lg.border.p-3').first().innerText());
await A.waitForTimeout(4000);
console.log(ts(), 'warm-up A:', await A.locator('.rounded-lg.border.p-3').first().innerText(), '| B:', await B.locator('.rounded-lg.border.p-3').first().innerText());
await B.getByRole('button', { name: 'הסתר את המצלמה שלי' }).click(); await A.waitForTimeout(1500);
console.log(ts(), 'B hid his camera → A sees on B\'s tile:', await A.evaluate(() => document.body.innerText.includes('הפסקה') ? '"הפסקה"' : 'nothing'));
await B.getByRole('button', { name: 'הצג את המצלמה שלי' }).click(); await A.waitForTimeout(1500);
console.log(ts(), 'B shows again → A:', await A.evaluate(() => document.body.innerText.includes('הפסקה') ? 'still pause' : 'live again'));
await A.waitForFunction(() => document.body.innerText.includes('אגרופים קדימה'), null, { timeout: 70000 });
console.log(ts(), 'videos later A:', await vid(A), ' B:', await vid(B));
console.log(ts(), 'the exercise A:', await A.locator('.rounded-lg.border.p-3').first().innerText(), '| B:', await B.locator('.rounded-lg.border.p-3').first().innerText());
await B.getByRole('button', { name: '🚦 כואב לי' }).click(); await A.waitForTimeout(1500);
console.log(ts(), 'B "it hurts" → B:', await B.evaluate(() => (document.body.innerText.match(/האימון המשותף נעצר בשבילך[^\n]*/) || [''])[0]), '| A sees:', await A.evaluate(() => document.body.innerText.includes('הפסקה') ? '"הפסקה" (no reason)' : '—'), '| A mentions pain?', await A.evaluate(() => /כאב/.test(document.body.innerText) ? 'YES' : 'no'));
await A.getByRole('button', { name: '🚦 כואב לי' }).click(); await A.waitForTimeout(2500);
console.log(ts(), 'both stopped → A:', await A.evaluate(() => document.body.innerText.split('\n').slice(0, 3).join(' | ')), '| B:', await B.evaluate(() => document.body.innerText.split('\n').slice(0, 3).join(' | ')));
await A.screenshot({ path: 'C:/rfdetr_work/co_A.png', fullPage: true });
console.log('errors', errors.length, errors.slice(0, 4));
await browser.close();
