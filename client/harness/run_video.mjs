// A WHOLE GAME VIDEO through the referee screen (the owner's "analyse a game like the app", 2026-12-03): choose the
// file → calibrate → colours → the lock → live for N seconds → end → the report (the analytics + the deep analysis).
// Usage: node harness/run_video.mjs "<video file>" [seconds=60] [startAtSec=0]
import { chromium } from 'playwright';

const file = process.argv[2]; const secs = Number(process.argv[3] || 60); const startAt = Number(process.argv[4] || 0);
const browser = await chromium.launch({ headless: process.env.HEADLESS === '1', args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 1000 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message.slice(0, 200)));
page.on('crash', () => console.log('PAGE CRASHED'));
page.on('close', () => console.log('PAGE CLOSED'));
browser.on('disconnected', () => console.log('BROWSER DISCONNECTED'));
page.on('console', m => { const x = m.text(); if ((m.type() === 'error' || m.type() === 'warning' || x.includes('] ready')) && !/404|ERR_CONNECTION|VerifyEach/.test(x)) console.log('console:', x.slice(0, 160)); });
const T0 = Date.now(); const ts = () => `${((Date.now() - T0) / 1000).toFixed(0)}s`;
await page.addInitScript(() => {
  const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'playbackRate');
  window.__rateLog = [];
  Object.defineProperty(HTMLMediaElement.prototype, 'playbackRate', { get() { return d.get.call(this); }, set(v) { window.__rateLog.push(v + ' t=' + Math.round(performance.now()/1000) + ' ' + (document.activeElement?.id || document.activeElement?.tagName) + ' @ ' + (new Error().stack || '').split(String.fromCharCode(10)).slice(2, 4).join(' | ').slice(0, 200)); d.set.call(this, v); }, configurable: true });
});
await page.goto('http://localhost:5288/harness/referee.html' + (process.env.QS || ''));
await page.setInputFiles('#ref-file', file);
await page.getByRole('button', { name: 'המשך', exact: true }).click();
await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.readyState >= 2 && v.videoWidth > 0; }, null, { timeout: 30000 });
if (startAt) await page.evaluate((s) => { document.querySelector('video').currentTime = s; }, startAt);
await page.evaluate(() => document.querySelector('video').play());
// THE TEAMS, automatically (no taps): wait for the two kits
const tTeams = Date.now();
await page.getByText('הקבוצות שזוהו').waitFor({ timeout: 120000 });
console.log(ts(), 'teams found in', ((Date.now() - tTeams) / 1000).toFixed(0), 's:', await page.evaluate(() => [...document.querySelectorAll('span.w-5.h-5')].map(e => e.style.background).join(' | ')));
await page.screenshot({ path: 'C:/rfdetr_work/auto_teams.png' });
await page.getByRole('button', { name: 'המשך', exact: true }).click();
console.log(ts(), 'the lock');
let started = false;
for (let i = 0; i < 18 && !started; i++) { await page.waitForTimeout(5000); started = await page.evaluate(() => !document.body.innerText.includes('כיול לפני השריקה')); }
if (!started) { await page.getByText('התחל בכל זאת').click(); console.log(ts(), 'start anyway'); } else console.log(ts(), 'auto-started');
await page.evaluate(() => { window.__REF_DEBUG = []; window.__LOCK_DEBUG = {}; });
await page.locator('summary', { hasText: 'מצב הזיהוי' }).click().catch(() => {});
const t1 = Date.now();
while (Date.now() - t1 < secs * 1000) {
  await page.waitForTimeout(5000);
  console.log(ts(), 'RATES', await page.evaluate(() => { document.querySelectorAll('details').forEach(d => { if (d.innerText.includes('מצב הזיהוי')) d.open = true; }); return document.body.innerText.split(String.fromCharCode(10)).filter(l => l.includes('זיהויים בשנייה') || l.includes('קביים פעיל')).join(' || ').slice(0, 200); }));
  if (!globalThis.__ki) globalThis.__ki = 0;
  const kiNow = await page.evaluate(() => (document.body.innerText.match(/חוץ בצד הרחוק — הכדור עבר/g) || []).length);
  if (kiNow > 0 && globalThis.__ki < 4) { globalThis.__ki += 1; await page.screenshot({ path: `C:/rfdetr_work/ki_${globalThis.__ki}.png` }); console.log(ts(), 'KICKIN SHOT', globalThis.__ki, 'video', await page.evaluate(() => document.querySelector('video').currentTime.toFixed(1))); }
  if (!globalThis.__shots) globalThis.__shots = 0;
  if (globalThis.__shots < 3 && await page.evaluate(() => document.body.innerText.includes('ננעל אוטומטית'))) { globalThis.__shots += 1; await page.screenshot({ path: `C:/rfdetr_work/lock_${globalThis.__shots}.png` }); console.log(ts(), 'LOCK SHOT', globalThis.__shots); }
  if (process.env.MARKS === '1') await page.getByRole('button', { name: '📍 חוץ' }).click().catch(() => {});
  console.log(ts(), 'mode:', await page.evaluate(() => ((document.body.innerText.split(String.fromCharCode(10)).find(l => l.includes('📐')) || '').slice(0, 95))), '|', await page.evaluate(() => ((document.body.innerText.split(String.fromCharCode(10)).find(l => l.includes('🧭')) || '').slice(0, 60))), 'rate', await page.evaluate(() => [...document.querySelectorAll('video')].map(v => `${v.playbackRate}/${v.defaultPlaybackRate}/${v.getAttribute('src') ? 'file' : 'nosrc'}`).join(',') + (document.body.innerText.includes('🐢') ? ' 🐢' : ' no-cpu-box')), await page.evaluate(() => [...document.querySelectorAll('.text-xs')].map(e => e.innerText).filter(t => /⚽/.test(t)).join(' | ').slice(0, 160)),
    '| suggestions:', await page.evaluate(() => [...document.querySelectorAll('.rounded-xl.border-2')].length));
}
await page.screenshot({ path: 'C:/rfdetr_work/video_live.png' });
console.log('LOCKDBG', JSON.stringify(await page.evaluate(() => window.__LOCK_DEBUG)).slice(0, 1500));
const dbg = await page.evaluate(() => (window.__REF_DEBUG || []).filter((_, i) => i % 25 === 0).slice(0, 14));
if (dbg.length) console.log('DEBUG', JSON.stringify(dbg));
console.log('RATE LOG', JSON.stringify(await page.evaluate(() => window.__rateLog)));
await page.getByText('סיום המשחק ודוח').click();
await page.getByText('דוח המשחק').waitFor({ timeout: 120000 });
await page.waitForTimeout(3000);
console.log(ts(), 'REPORT:\n' + (await page.evaluate(() => document.body.innerText)).slice(0, 1500));
await page.screenshot({ path: 'C:/rfdetr_work/video_report.png', fullPage: true });
console.log('page errors:', errors.length ? errors : 'none');
await browser.close();
