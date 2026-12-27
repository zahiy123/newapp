// THE UI REDESIGN — every screen as ONE PDF, in the flow's order, one screen a page with its name (owner 2026-12-23: a file that
// opens on any phone, iPhone included — an HTML file opened from WhatsApp / mail on an iPhone shows a preview that runs no script).
// Preview only. Run: node ui_redesign/pdf.mjs  →  ui_redesign/demo/screens.pdf
import { readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { PAGES } from './build.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, '..', 'client', 'package.json'));
const { chromium } = require('playwright');

const FLOW = [
  ['הרשמה וכניסה', ['01', '02', '02r', '03']],
  ['פרטים וסריקה', ['04', '05', '06', '06r', '06p']],
  ['ענף ומטרות', ['07', '07r', '08m', '08a', '08x', '08r', '08b', '08c', '08d', '08e', '08f', '08g', '08h']],
  ['תוכנית ובית', ['11', '09', 'pf']],
  ['אימון', ['10b', '12', '12p', '13', '14', '15', '16', '16s', '16l', '17', '17f', '18', '18n', '18d', '19', '19p']],
  ['המטפל שלי, התקדמות וסטטיסטיקות', ['20', '20m', '25', '26', '26g', 'cm', 'gm']],
  ['פורטל המטפלים', ['th', 'thp', '21', '22', '22k', '23', '23a', '23m']],
];
const shots = readdirSync(join(here, 'shots'));
const fileOf = (id) => shots.find(f => f.startsWith(id + '_') && f.endsWith('.png'));
const nameOf = (id) => (PAGES.find(p => p.id === id) || {}).name || id;

let n = 0; const missing = [];
const pages = FLOW.map(([part, ids]) => ids.map((id) => {
  const f = fileOf(id); if (!f) { missing.push(id); return ''; }
  n++;
  return `<section><div class="head"><span class="part">${part}</span><span class="num">${n}</span></div><h2>${nameOf(id)}</h2>
    <img src="${pathToFileURL(join(here, 'shots', f)).href}"></section>`;
}).join('')).join('');

const html = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><style>
  @page { size: 120mm 230mm; margin: 0; }
  * { box-sizing: border-box; margin: 0; } body { font-family: 'Segoe UI', Arial, sans-serif; background: #0b111e; color: #eef2f7; }
  .cover, section { width: 120mm; height: 230mm; padding: 7mm 6mm; display: flex; flex-direction: column; align-items: center; gap: 3mm; page-break-after: always; overflow: hidden; }
  .cover { justify-content: center; text-align: center; gap: 6mm; }
  .cover h1 { font-size: 26px; } .cover p { font-size: 13px; color: #9aa4b2; line-height: 1.6; }
  .head { width: 100%; display: flex; justify-content: space-between; font-size: 10px; color: #9aa4b2; }
  .part { color: #a3e635; font-weight: 700; } h2 { font-size: 15px; text-align: center; }
  img { flex: 1; min-height: 0; max-width: 100%; object-fit: contain; }
</style></head><body>
<div class="cover"><h1>המאמן האישי · עיצוב חדש</h1><p>כל המסכים לפי סדר הזרימה, מסך בכל עמוד.<br>נתוני דמה בלבד — זה מוקאפ לחוות דעת, לא האפליקציה החיה.</p><p>${n} מסכים</p></div>
${pages}</body></html>`;

const tmp = join(here, 'demo', '_screens.html'); writeFileSync(tmp, html);
const b = await chromium.launch(); const p = await b.newPage();
await p.goto(pathToFileURL(tmp).href); await p.waitForTimeout(500);
await p.pdf({ path: join(here, 'demo', 'screens.pdf'), width: '120mm', height: '230mm', printBackground: true });
await b.close();
console.log('pdf written:', n, 'screens', missing.length ? '· missing: ' + missing.join(', ') : '');
