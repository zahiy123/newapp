// THE JOINT CHECK, offline (owner 2026-12-07): a game video through the real referee screen from `startAt` for
// `secs`, the VAR's network calls BLOCKED (zero cost), and every suggestion (with its video time) + the ball's track
// (the video time, the ball in the image, the grass edge under it, the last toucher) written to a JSON file — to
// compare with the owner's own marks (harness/compare_marks.mjs).
// Usage: node harness/run_marks.mjs "<video file>" <startAtSec> <secs> <out.json>
import { chromium } from 'playwright';
import { writeFileSync } from 'fs';
import * as fs from 'fs';


const [file, startArg, secsArg, outFile = 'C:/rfdetr_work/marks_run.json'] = process.argv.slice(2);
const startAt = Number(startArg || 0); const secs = Number(secsArg || 60);
const browser = await chromium.launch({ headless: process.env.HEADLESS === '1', args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 1000 } });
const errors = []; let varBlocked = 0;
page.on('pageerror', e => errors.push(e.message.slice(0, 200)));
await page.route('**/api/**', r => { varBlocked += 1; return r.abort(); });              // zero cost: no server at all
const T0 = Date.now(); const ts = () => `${((Date.now() - T0) / 1000).toFixed(0)}s`;
await page.goto('http://localhost:5288/harness/referee.html');
await page.setInputFiles('#ref-file', file);
await page.getByRole('button', { name: 'המשך', exact: true }).click();
await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.readyState >= 2 && v.videoWidth > 0; }, null, { timeout: 30000 });
await page.evaluate((s) => { document.querySelector('video').currentTime = s; }, startAt);
await page.evaluate(() => document.querySelector('video').play());
// the teams found — or the screen already past that step (a click on the window moved it on: seen 12-08)
await page.waitForFunction(() => /הקבוצות שזוהו|כיול לפני השריקה|מחצית 1/.test(document.body.innerText), null, { timeout: 300000 });
const kits = await page.evaluate(() => [...document.querySelectorAll('span.w-5.h-5')].map(e => e.style.background));
console.log(ts(), 'teams:', kits.join(' | ') || '(the step had already moved on)');
if (await page.evaluate(() => document.body.innerText.includes('הקבוצות שזוהו'))) await page.getByRole('button', { name: 'המשך', exact: true }).click();
let started = false;
for (let i = 0; i < 12 && !started; i++) { await page.waitForTimeout(5000); started = await page.evaluate(() => !document.body.innerText.includes('כיול לפני השריקה')); }
if (!started) await page.getByText('התחל בכל זאת').click();
await page.evaluate(() => { window.__REF_DEBUG = []; window.__LOCK_DEBUG = {}; window.__FOLLOW = { s: [] }; window.__ROLE_DEBUG = []; window.__BALL_DEBUG = []; });
const vt0 = await page.evaluate(() => document.querySelector('video').currentTime);
console.log(ts(), 'live from video', vt0.toFixed(1));
const end = startAt + secs; let last = 0; let lastSave = 0;
page.on('crash', () => console.log(ts(), 'PAGE CRASHED')); page.on('close', () => console.log(ts(), 'PAGE CLOSED'));
const save = async () => { const o = await page.evaluate(() => ({ sug: window.__REF_SUG || [], dbg: window.__REF_DEBUG || [], lock: window.__LOCK_DEBUG, ended: window.__VIDEO_ENDED || [], follow: (window.__FOLLOW || {}).s || [], role: window.__ROLE_DEBUG || [], balldbg: window.__BALL_DEBUG || [] })); writeFileSync(outFile, JSON.stringify({ file, startAt, secs, kits, vt0, varBlocked, errors, partial: true, ...o })); };
for (;;) {
  await page.waitForTimeout(10000);
  if (Date.now() - lastSave > 30000) { lastSave = Date.now(); await save(); }
  const vt = await page.evaluate(() => document.querySelector('video')?.currentTime ?? null);
  if (vt == null) { console.log(ts(), 'NO VIDEO — the screen left the live step:', (await page.evaluate(() => document.body.innerText)).slice(0, 600).replace(/\n/g, ' | ')); await page.screenshot({ path: outFile.replace(/\.json$/, '_fail.png') }); break; }
  const n = await page.evaluate(() => (window.__REF_SUG || []).length);
  if (vt - last >= 60) { last = vt; console.log(ts(), 'video', vt.toFixed(0), 'suggestions', n); if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}_${Math.round(vt)}.png` }); }
  if (vt >= end || await page.evaluate(() => document.querySelector('video')?.ended)) break;
}
await save().catch(() => {});
const out = JSON.parse(fs.readFileSync(outFile, 'utf8'));
const teamNames = await page.evaluate(() => [...document.querySelectorAll('span.w-5.h-5')].map(e => ({ color: e.style.background, label: e.parentElement?.innerText?.trim().slice(0, 30) })));
writeFileSync(outFile, JSON.stringify({ ...out, teamNames, partial: false }));
console.log(ts(), 'written', outFile, 'suggestions', out.sug.length, 'debug', out.dbg.length, 'VAR calls blocked', varBlocked, 'page errors', errors.length);
await page.screenshot({ path: 'C:/rfdetr_work/marks_run_end.png' });
await browser.close();
