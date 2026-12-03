// The referee screen end to end, the owner's game 1 (min 12, 640x360) as the camera: setup → 4 calibration taps
// → 2 colour taps → the pre-game lock (the checklist every 5 s) → live (the ball / crutch lines every 3 s).
// Usage: node harness/run_referee.mjs [--headed]
import { chromium } from 'playwright';

const headed = process.argv.includes('--headed');
const weakGpu = process.argv.includes('--weak-gpu');           // the low-power (integrated) GPU — a weaker device
const VIDEO = 'C:\\rfdetr_work\\game1_12min.y4m';
const browser = await chromium.launch({
  headless: !headed,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${VIDEO}`,
    '--enable-unsafe-webgpu', '--enable-features=Vulkan,WebGPU', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1000, height: 900 } });
const logs = [];
page.on('console', m => { const t = m.text(); if (/\[Ball\]|\[Crutch\]|error|Error|failed/i.test(t)) logs.push(`${m.type()}: ${t.slice(0, 200)}`); });
page.on('pageerror', e => logs.push(`PAGEERROR: ${e.message.slice(0, 300)}`));
const T0 = Date.now(); const ts = () => `${((Date.now() - T0) / 1000).toFixed(0)}s`;

await page.goto(`http://localhost:5288/harness/referee.html${weakGpu ? '?gpu=low' : ''}`);
console.log(ts(), 'webgpu in this browser:', await page.evaluate(async () => !!(navigator.gpu && await navigator.gpu.requestAdapter().catch(() => null))));
await page.getByText('המשך — כיול המגרש').click();
await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.readyState >= 2 && v.videoWidth > 0; }, null, { timeout: 30000 });
const box = async () => page.evaluate(() => {
  const v = document.querySelector('video'); const r = v.getBoundingClientRect();
  const s = Math.min(r.width / v.videoWidth, r.height / v.videoHeight); const w = v.videoWidth * s; const h = v.videoHeight * s;
  return { left: r.left + (r.width - w) / 2, top: r.top + (r.height - h) / 2, w, h };
});
const tap = async (nx, ny) => { const b = await box(); await page.mouse.click(b.left + nx * b.w, b.top + ny * b.h); await page.waitForTimeout(250); };
// the visible grass as the pitch (far-left, far-right, near-right, near-left)
for (const [x, y] of [[0.02, 0.5], [0.98, 0.5], [0.98, 0.98], [0.02, 0.98]]) await tap(x, y);
console.log(ts(), 'calibrated; colours:');
await tap(0.55, 0.55); await tap(0.45, 0.6);
await page.getByText('אין שופט בתמונה — המשך').click();
await page.getByText('כיול לפני השריקה', { exact: false }).waitFor({ timeout: 10000 });
console.log(ts(), 'the pre-game lock is shown');
const panel = () => page.evaluate(() => {
  const rows = [...document.querySelectorAll('.tabular-nums.text-xs')].map(e => `${e.parentElement.innerText.replace(/\s+/g, ' ')}`);
  const lines = [...document.querySelectorAll('.text-xs')].map(e => e.innerText).filter(t => /⚽|🦯|🧭|📥/.test(t));
  return { rows, lines, hint: document.querySelector('.text-amber-800')?.innerText || '' };
});
let started = false;
for (let i = 0; i < 36 && !started; i++) {                       // up to 3 minutes
  await page.waitForTimeout(5000);
  started = await page.evaluate(() => !document.body.innerText.includes('כיול לפני השריקה'));
  const p = await panel();
  console.log(ts(), started ? 'AUTO-STARTED (all green)' : `lock: ${p.rows.join(' | ')}`, p.hint ? `| ${p.hint}` : '', '|', p.lines.join(' | '));
}
if (!started) { await page.getByText('התחל בכל זאת').click(); console.log(ts(), 'pressed "start anyway"'); }
await page.screenshot({ path: 'C:\\rfdetr_work\\harness_live_0.png' });
for (let i = 0; i < 15; i++) {
  await page.waitForTimeout(3000);
  const p = await panel();
  console.log(ts(), 'LIVE |', p.lines.join(' | '));
  if (i === 7) await page.screenshot({ path: 'C:\\rfdetr_work\\harness_live_1.png' });
}
await page.getByText('VAR — הילוך חוזר', { exact: false }).click();
await page.waitForTimeout(3000);
console.log(ts(), 'manual VAR card:', await page.evaluate(() => { const c = [...document.querySelectorAll('.rounded-xl.border-2')].find(e => e.innerText.includes('בדיקת VAR')); return c ? c.innerText.replace(/\s+/g, ' ').slice(0, 200) + ` | replay frames: ${c.querySelectorAll('img').length}` : 'NO CARD'; }));
await page.screenshot({ path: 'C:/rfdetr_work/harness_var.png' });
console.log('--- console (ball / crutch / errors):'); console.log(logs.slice(0, 30).join('\n') || '(none)');
await browser.close();
