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
if (process.env.CAL !== 'landmarks') await page.selectOption('#ref-preset', 'full');
await page.getByText('המשך — כיול המגרש').click();
await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.readyState >= 2 && v.videoWidth > 0; }, null, { timeout: 30000 });
if (startAt) await page.evaluate((s) => { document.querySelector('video').currentTime = s; }, startAt);
const box = async () => page.evaluate(() => {
  const v = document.querySelector('video'); const r = v.getBoundingClientRect();
  const s = Math.min(r.width / v.videoWidth, r.height / v.videoHeight); const w = v.videoWidth * s; const h = v.videoHeight * s;
  return { left: r.left + (r.width - w) / 2, top: r.top + (r.height - h) / 2, w, h };
});
const tap = async (nx, ny) => { const b = await box(); await page.mouse.click(b.left + nx * b.w, b.top + ny * b.h); await page.waitForTimeout(250); };
if (process.env.CAL === 'landmarks') {
  // a PARTIAL view (game 1, min 10: the left goal only) — first 4 points on ONE line (must be refused), then spread ones
  const pick = async (he, x, y) => { await page.getByRole('button', { name: he, exact: true }).click(); await tap(x, y); };
  await pick('שער שמאלי — הקורה הקרובה', 0.17, 0.565); await pick('שער שמאלי — הקורה הרחוקה', 0.33, 0.54);
  await pick('פינה שמאלית רחוקה', 0.645, 0.50); await pick('רחבה שמאלית — פגישת הרחבה בקו השער (קרוב)', 0.12, 0.575);
  console.log(ts(), 'collinear refused:', await page.evaluate(() => document.body.innerText.includes('על אותו קו')));
  await pick('שער שמאלי — הקורה הקרובה', 0.17, 0.565); await pick('פינה שמאלית רחוקה', 0.645, 0.50);
  await pick('רחבה שמאלית — פינה קרובה', 0.36, 0.615); await pick('רחבה שמאלית — פינה רחוקה', 0.5, 0.575);
  console.log(ts(), 'calibrated:', await page.evaluate(() => !document.body.innerText.includes('מתוך 4')));
} else {
  for (const [x, y] of [[0.02, 0.5], [0.98, 0.5], [0.95, 0.9], [0.05, 0.9]]) await tap(x, y);
}
await tap(0.55, 0.6); await tap(0.45, 0.65);
await page.getByText('אין שופט בתמונה — המשך').click();
console.log(ts(), 'the lock');
let started = false;
for (let i = 0; i < 18 && !started; i++) { await page.waitForTimeout(5000); started = await page.evaluate(() => !document.body.innerText.includes('כיול לפני השריקה')); }
if (!started) { await page.getByText('התחל בכל זאת').click(); console.log(ts(), 'start anyway'); } else console.log(ts(), 'auto-started');
const t1 = Date.now();
while (Date.now() - t1 < secs * 1000) {
  await page.waitForTimeout(10000);
  if (process.env.MARKS === '1') await page.getByRole('button', { name: '📍 חוץ' }).click().catch(() => {});
  console.log(ts(), 'anchor:', await page.evaluate(() => ((document.body.innerText.split(String.fromCharCode(10)).find(l => l.includes('🧭')) || '').slice(0, 70))), 'rate', await page.evaluate(() => [...document.querySelectorAll('video')].map(v => `${v.playbackRate}/${v.defaultPlaybackRate}/${v.getAttribute('src') ? 'file' : 'nosrc'}`).join(',') + (document.body.innerText.includes('🐢') ? ' 🐢' : ' no-cpu-box')), await page.evaluate(() => [...document.querySelectorAll('.text-xs')].map(e => e.innerText).filter(t => /⚽|🦯/.test(t)).join(' | ').slice(0, 160)),
    '| suggestions:', await page.evaluate(() => [...document.querySelectorAll('.rounded-xl.border-2')].length));
}
await page.screenshot({ path: 'C:/rfdetr_work/video_live.png' });
console.log('RATE LOG', JSON.stringify(await page.evaluate(() => window.__rateLog)));
await page.getByText('סיום המשחק ודוח').click();
await page.getByText('דוח המשחק').waitFor({ timeout: 120000 });
await page.waitForTimeout(3000);
console.log(ts(), 'REPORT:\n' + (await page.evaluate(() => document.body.innerText)).slice(0, 1500));
await page.screenshot({ path: 'C:/rfdetr_work/video_report.png', fullPage: true });
console.log('page errors:', errors.length ? errors : 'none');
await browser.close();
