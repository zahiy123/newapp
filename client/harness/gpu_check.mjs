import { chromium } from 'playwright';
for (const opt of [{ channel: 'chrome', headless: false }, { headless: false }]) {
  try {
    const b = await chromium.launch({ ...opt, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
    const p = await b.newPage();
    await p.goto('http://localhost:5288/harness/referee.html');
    const r = await p.evaluate(async () => {
      if (!navigator.gpu) return 'no navigator.gpu';
      const a = await navigator.gpu.requestAdapter().catch(e => String(e));
      if (!a || typeof a === 'string') return 'no adapter ' + a;
      const info = a.info || {};
      return `adapter OK: ${info.vendor || ''} ${info.architecture || ''} ${info.description || ''}`;
    });
    console.log(opt.channel || 'playwright-chromium', '→', r);
    await b.close();
  } catch (e) { console.log(opt.channel || 'playwright-chromium', 'launch failed', String(e).slice(0, 120)); }
}
