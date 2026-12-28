// The 3D coach panel end to end: load time, FPS, errors, and the cases of the checklist (the ball on crutches,
// the wheelchair, the prosthesis, the fallback). Needs the dev server: npx vite --port 5179
// Usage: node harness/run_coach3d.mjs [--phone] [--out <dir>]
import { chromium } from 'playwright';

const phone = process.argv.includes('--phone');
const out = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : '.';
const BASE = process.env.COACH3D_URL || 'http://localhost:5179/harness/coach3d.html';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 } : { viewport: { width: 900, height: 900 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
if (phone) {   // a phone's CPU: 4× slower
  const cdp = await page.context().newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
}
const t = Date.now();
await page.goto(BASE + '?who=regular&ex=squat&size=large');
await page.waitForFunction(() => window.__h && window.__h.loadedMs !== null, null, { timeout: 120000 });
await page.waitForTimeout(2500);
console.log('first load (page → coach on screen):', Date.now() - t, 'ms', '| fps:', await page.evaluate(() => window.__h.fps));
const cases = [
  ['regular', 'L', 'squat'], ['regular', 'L', 'shadowKick'], ['crutches', 'L', 'shadowKick'], ['crutches', 'L', 'dribbling'], ['crutches', 'R', 'crutchDribble'],
  ['crutches', 'L', 'singleLegSquat'], ['crutches', 'L', 'shoulderPress'], ['wheelchair', 'L', 'wcPushSprint'], ['wheelchair', 'L', 'wheelchairDribble'],
  ['wheelchair', 'L', 'shoulderPress'], ['wheelchair', 'L', 'squat'], ['prosthesis', 'L', 'singleLegSquat'], ['arm', 'R', 'rehabExtRot'],
];
for (const [who, side, ex] of cases) {
  await page.evaluate((o) => window.__h.set(o), { who, side, ex });
  await page.waitForTimeout(1800);
  const r = await page.evaluate(() => ({ clip: window.__h.pick?.clip || 'Ghost (no clip)', fps: window.__h.fps, err: window.__h.errors.length }));
  console.log(`${who}${side ? ' ' + side : ''} · ${ex} → ${r.clip} | fps ${r.fps} | panel errors ${r.err}`);
  await page.screenshot({ path: `${out}/coach3d_${who}_${ex}.png` });
}
console.log('page errors', errs.length, JSON.stringify(errs.slice(0, 4)));
await browser.close();
