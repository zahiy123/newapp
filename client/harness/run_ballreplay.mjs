// node harness/run_ballreplay.mjs "<video>" <t0> <t1> '<cfg json>' <out.json> [stepMs]
import { chromium } from 'playwright';
import { writeFileSync } from 'fs';
const [file, t0, t1, cfg = '{}', outFile, step = '230'] = process.argv.slice(2);
const browser = await chromium.launch({ headless: process.env.HEADLESS === '1', args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
const T = Date.now();
await page.goto(`http://localhost:5288/harness/ballreplay.html?t0=${t0}&t1=${t1}&step=${step}&cfg=${encodeURIComponent(cfg)}`);
await page.setInputFiles('#f', file);
await page.waitForFunction(() => window.__DONE === true, null, { timeout: 3600000, polling: 2000 });
const res = await page.evaluate(() => window.__RES);
writeFileSync(outFile, JSON.stringify(res));
console.log(`${((Date.now() - T) / 1000).toFixed(0)}s written ${outFile} steps ${res.out.length}`);
await browser.close();
