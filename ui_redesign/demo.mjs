// THE UI REDESIGN — an INTERACTIVE local demo of screens 01–10 (owner 2026-12-22). PREVIEW ONLY: demo data only, no
// client/ code, nothing uploaded. Writes ONE standalone file — ui_redesign/demo/index.html (the kit's CSS inlined) — that
// opens straight from the disk (file://). The screens are the SAME bodies as the mockups (build.mjs PAGES); this file
// only wires the taps between them. Run: node ui_redesign/demo.mjs   ·   the list of stubs: ui_redesign/demo/STUBS.md
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { PAGES, renderPhone } from './build.mjs';

const here = dirname(fileURLToPath(import.meta.url));

// what each tap does: [screen, the element's text (contains), the action] — 'go:<id>' | 'back' | 'stub:<why>' | a special
export const WIRES = [
  ['01', 'כניסה כמתאמן', 'go:02'], ['01', 'כניסה כפיזיותרפיסט', 'stub:פורטל המטפלים עוד לא בנוי ב-preview'], ['01', 'אין לך חשבון? הרשמה', 'go:03'],
  ['02', 'חזרה', 'back'], ['02', 'התחבר', 'go:09'], ['02', 'שכחתי סיסמה', 'stub:מסך איפוס סיסמה (03ב) עוד לא בנוי'], ['02', 'הירשם', 'go:03'],
  ['03', 'חזרה', 'back'], ['03', 'הרשם', 'go:04'], ['03', 'התחבר', 'go:02'],
  ['04', 'הבא – התחל סריקה', 'go:05'],
  ['05', 'ביטול', 'back'],
  ['06', 'מאשר', 'go:07'], ['06', 'דווח על טעות', 'stub:דיווח על טעות בסריקה — עוד לא בנוי'],
  ['07', 'המשך', 'go:08a'],
  ['08c', 'המשך', 'go:08d'],
  ['08h', 'המשך לתוכנית האימונים שלי', 'go:09'],
  ['09', 'התחל אימון', 'go:10'], ['09', 'לתוכנית האימונים המלאה', 'stub:עמוד "אימונים" (11) עוד לא בנוי'],
  ['10', 'יאללה, בונים את האימון של היום', 'stub:מסכי האימון (12 עד 19) עוד לא בנויים'],
];
// the bottom bar / the header's small items (by their own markers)
export const BAR_STUBS = { 'אימונים': 'עמוד "אימונים" (11)', 'המטפל שלי': 'עמוד "המטפל שלי" (20)', 'התקדמות': 'עמוד "ההתקדמות שלי" (25)', 'סטטיסטיקות': 'עמוד "סטטיסטיקות" (26)' };
export const OTHER_STUBS = [['09', 'העיגול עם האות "ד"', 'ממתין להחלטה שלך: פרופיל / תפריט / אחר'], ['09', 'הפעמון 🔔', 'התראות — עוד לא בנוי'], ['04 עד 10', 'שדות הקלט (אימייל, סיסמה, גיל…)', 'מוצגים כערכי דמה, לא ניתנים להקלדה']];

// the goals questionnaire: yes / no → the next screen; strength yes → the muscles
const WIZARD = { '08a': ['technique', '08b'], '08b': ['strength', '08d'], '08d': ['aerobic', '08e'], '08e': ['weightLoss', '08f'], '08f': ['speed', '08g'], '08g': ['flexibility', '08h'] };
const GOAL_HE = { technique: ['🎯', 'שיפור טכניקה'], strength: ['💪', 'כוח'], aerobic: ['🫁', 'כושר אירובי'], weightLoss: ['⚖️', 'ירידה במשקל'], speed: ['⚡', 'מהירות'], flexibility: ['🤸', 'גמישות'] };

const ORDER = ['01', '02', '03', '04', '05', '06', '07', '08a', '08b', '08c', '08d', '08e', '08f', '08g', '08h', '09', '10'];
const pages = ORDER.map(id => PAGES.find(p => p.id === id)).filter(Boolean);

const css = readFileSync(join(here, 'kit.css'), 'utf8');
const html = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>דמו אינטראקטיבי · 01 עד 10</title><style>${css}
  body { gap: 28px; align-items: flex-start; }
  .demo-side { width: 230px; position: sticky; top: 24px; display: flex; flex-direction: column; gap: 6px; direction: rtl; }
  .demo-side h3 { font-size: 15px; margin-bottom: 4px; } .demo-side .tiny { margin-bottom: 8px; }
  .demo-side button { text-align: right; background: rgba(255,255,255,.04); border: 1px solid var(--line); color: var(--muted); border-radius: 10px; padding: 6px 10px; font: inherit; font-size: 13px; cursor: pointer; }
  .demo-side button.cur { color: #0b111e; background: var(--lime); font-weight: 700; }
  section[data-id] { display: none; } section[data-id].cur { display: block; }
  [data-tap] { cursor: pointer; } [data-tap]:active { transform: scale(.98); }
  .seg > div, .opt, .g8-row, .wz-yes, .wz-no { cursor: pointer; }
  .toast { position: fixed; bottom: 28px; left: 50%; transform: translateX(-50%) translateY(30px); opacity: 0; transition: .25s; background: #1f2937; border: 1px solid var(--amber); color: var(--text);
    padding: 10px 16px; border-radius: 14px; font-size: 14px; direction: rtl; box-shadow: 0 0 20px var(--amber-glow); z-index: 99; max-width: 90vw; }
  .toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }
  .phone .screen { overflow-y: auto; scrollbar-width: none; } .phone .screen::-webkit-scrollbar { display: none; }
</style></head><body>
<div class="demo-side"><h3>דמו מקומי · מסכים 01 עד 10</h3><div class="tiny">נתוני דמה בלבד · שום דבר לא נשמר · לחיצה על "דמו" = עדיין לא מחובר</div>
${pages.map(p => `<button data-jump="${p.id}">${p.id} · ${p.name}</button>`).join('')}
<button data-reset="1" style="margin-top:8px">↺ התחל מחדש</button></div>
${pages.map(p => `<section data-id="${p.id}">${renderPhone(p)}</section>`).join('\n')}
<div class="toast" id="toast"></div>
<script>
const WIRES = ${JSON.stringify(WIRES)}; const BAR_STUBS = ${JSON.stringify(BAR_STUBS)}; const WIZARD = ${JSON.stringify(WIZARD)}; const GOAL_HE = ${JSON.stringify(GOAL_HE)};
const state = { stack: [], answers: {}, muscles: new Set(['פלג גוף תחתון', 'ליבה']) };
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const sec = (id) => document.querySelector('section[data-id="' + id + '"]');
let toastT = 0;
function toast(msg) { const t = document.getElementById('toast'); t.textContent = 'דמו: ' + msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600); }
function show(id, push = true) {
  const cur = document.querySelector('section.cur');
  if (cur && push && cur.dataset.id !== id) state.stack.push(cur.dataset.id);
  $$('section[data-id]').forEach(s => s.classList.toggle('cur', s.dataset.id === id));
  $$('[data-jump]').forEach(b => b.classList.toggle('cur', b.dataset.jump === id));
  history.replaceState(null, '', '#' + id);
  if (id === '05') runScan();
  if (id === '08h') renderSummary();
  if (id === '08c') syncMuscles();
}
function back() { const prev = state.stack.pop(); if (prev) show(prev, false); }
function act(a) { if (a === 'back') return back(); if (a.startsWith('go:')) return show(a.slice(3)); if (a.startsWith('stub:')) return toast(a.slice(5)); }
// wire the taps by their text (the screens are the mockups' own markup)
for (const [id, text, a] of WIRES) {
  const s = sec(id); if (!s) continue;
  const el = $$('.cta, .btn, .link, span, div', s).filter(e => e.children.length <= 2 && e.textContent.trim().includes(text)).sort((x, y) => x.textContent.length - y.textContent.length)[0];
  if (el) { el.dataset.tap = a; el.addEventListener('click', (e) => { e.stopPropagation(); act(a); }); }
}
// the bottom bar (scrolls on the home page) + the header's bell / avatar
$$('.tabbar > div, .tabscroll .track > div').forEach(d => { const t = d.textContent.trim(); d.dataset.tap = 'bar'; d.addEventListener('click', () => (t === 'בית' ? toast('אתה כבר בבית') : toast((BAR_STUBS[t] || t) + ' עוד לא בנוי'))); });
$$('.avatar').forEach(a => { a.dataset.tap = 'stub'; a.addEventListener('click', () => toast('העיגול עם האות — ממתין להחלטה שלך (פרופיל / תפריט)')); });
$$('.bell').forEach(a => { a.dataset.tap = 'stub'; a.addEventListener('click', () => toast('התראות — עוד לא בנוי')); });
// choices: a segment = one of its group; a sport card = one; the check-in's "like last time"
$$('.seg').forEach(g => $$(':scope > div', g).forEach(o => o.addEventListener('click', () => { $$(':scope > div', g).forEach(x => x.classList.remove('on')); o.classList.add('on'); })));
const sports = $$('section[data-id="07"] .opt'); sports.forEach(o => o.addEventListener('click', () => { sports.forEach(x => x.classList.remove('on')); o.classList.add('on'); }));
const same = $$('section[data-id="10"] .opt')[0]; if (same) same.addEventListener('click', () => { same.classList.toggle('on'); toast(same.classList.contains('on') ? 'הבחירות של הפעם הקודמת מולאו' : 'בחר מחדש'); });
// the goals questionnaire: yes / no → the next; strength yes → the muscles; back ↩
for (const [id, [goal, next]] of Object.entries(WIZARD)) {
  const s = sec(id); if (!s) continue;
  s.querySelector('.wz-yes').addEventListener('click', () => { state.answers[goal] = true; show(goal === 'strength' ? '08c' : next); });
  s.querySelector('.wz-no').addEventListener('click', () => { state.answers[goal] = false; if (goal === 'strength') state.muscles.clear(); show(next); });
}
$$('.wz-back').forEach(b => { b.dataset.tap = 'back'; b.addEventListener('click', back); });
function syncMuscles() { $$('section[data-id="08c"] .g8-row').forEach(r => r.classList.toggle('on', state.muscles.has(r.children[1].textContent.trim()))); countMuscles(); }
function countMuscles() { const n = state.muscles.size; const t = $$('section[data-id="08c"] .wz-auto')[0]; if (t) t.textContent = n ? 'נבחרו ' + n + ' קבוצות שרירים' : 'בחר לפחות קבוצה אחת'; }
$$('section[data-id="08c"] .g8-row').forEach(r => r.addEventListener('click', () => { const t = r.children[1].textContent.trim(); state.muscles.has(t) ? state.muscles.delete(t) : state.muscles.add(t); syncMuscles(); }));
function renderSummary() {
  const box = $$('section[data-id="08h"] .card')[0]; if (!box) return;
  const rows = Object.entries(GOAL_HE).map(([k, [e, t]]) => { const on = state.answers[k] === true; return '<div class="wz-sum ' + (on ? 'on' : '') + '"><span class="e">' + e + '</span><span>' + t + '</span><span class="v">' + (on ? '✓ כן' : (k in state.answers ? 'לא' : '—')) + '</span></div>'; }).join('');
  const m = state.answers.strength ? '<div class="divider" style="margin:4px 0"></div><div class="row" style="flex-wrap:wrap;gap:6px"><span class="tiny">שרירים לחיזוק:</span>' + ([...state.muscles].map(x => '<span class="chip lime">' + x + '</span>').join('') || '<span class="tiny">לא נבחרו</span>') + '</div>' : '';
  box.innerHTML = rows + m;
}
// the scan: the bar fills, the timer counts down → the result
let scanT = 0;
function runScan() {
  clearInterval(scanT); const s = sec('05'); const bar = s.querySelector('.bar > i'); const pct = $$('.sub', s).find(e => /%$/.test(e.textContent.trim())); const clock = $$('.chip.sky', s)[0];
  let p = 0; scanT = setInterval(() => { p += 4; bar.style.width = Math.min(100, p) + '%'; if (pct) pct.textContent = Math.min(100, p) + '%'; if (clock) clock.textContent = '00:' + String(Math.max(0, 60 - Math.round(p * 0.6))).padStart(2, '0');
    if (!document.querySelector('section[data-id="05"].cur')) { clearInterval(scanT); return; }
    if (p >= 100) { clearInterval(scanT); setTimeout(() => show('06'), 400); } }, 160);
}
$$('[data-jump]').forEach(b => b.addEventListener('click', () => show(b.dataset.jump)));
document.querySelector('[data-reset]').addEventListener('click', () => { state.stack = []; state.answers = {}; state.muscles = new Set(['פלג גוף תחתון', 'ליבה']); show('01', false); });
window.__demo = state;
show((location.hash || '#01').slice(1), false);
</script></body></html>`;
mkdirSync(join(here, 'demo'), { recursive: true });
writeFileSync(join(here, 'demo', 'index.html'), html);

// the list of what is still a mock / a stub
const stubs = [
  ...WIRES.filter(w => w[2].startsWith('stub:')).map(([id, t, a]) => `| ${id} | ${t} | ${a.slice(5)} |`),
  ...Object.entries(BAR_STUBS).map(([t, why]) => `| 09 | הסרגל התחתון: "${t}" | ${why} — עוד לא בנוי |`),
  ...OTHER_STUBS.map(([id, t, why]) => `| ${id} | ${t} | ${why} |`),
];
writeFileSync(join(here, 'demo', 'STUBS.md'), `# הדמו האינטראקטיבי (מסכים 01 עד 10): מה עדיין דמה (mock / stub)\nפתיחה: \`ui_redesign/demo/index.html\` (קובץ אחד שנפתח מהמחשב). נתוני דמה בלבד, ושום דבר לא נשמר.\n\n| מסך | כפתור / אזור | מצב |\n|---|---|---|\n${stubs.join('\n')}\n`);
console.log('demo written:', pages.length, 'screens,', stubs.length, 'stubs');
