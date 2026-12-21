// THE VIRTUAL PITCH (Stage 6.7) end to end in the community preview (Chrome's fake camera — no person, so the run / kick
// buttons play; the warm-up + the match are shortened for the test: __PITCH_WARMUP_SEC, __PITCH_MATCH_SEC).
//   1. 1 v 1 against a bot (one tab, no network): the warm-up → the match → goals, the clock → 'it hurts' (the bench + a
//      bot comes on) → the end
//   2. 2 v 2 with a friend (two tabs; the rest bots): the room → both warm up → the host's kickoff → the host referees,
//      the friend's screen draws the host's picture, the friend's RUN moves his player on the host's pitch (a data link)
import { chromium } from 'playwright';
const browser = await chromium.launch({ headless: false, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 820, height: 1000 }, locale: 'he-IL', permissions: ['camera'] });
await ctx.addInitScript(() => { window.__LINK_SIGNAL = 'broadcast'; window.__PITCH_WARMUP_SEC = 3; window.__PITCH_MATCH_SEC = 30; });
await ctx.route(/onrender\.com|\/api\//, r => r.abort());
const errors = []; const T0 = Date.now(); const ts = () => `${((Date.now() - T0) / 1000).toFixed(0)}s`;
const base = 'http://localhost:5290/harness/community/index.html';
const head = (p) => p.evaluate(() => (document.body.innerText.match(/כחולים \d+ : \d+ אדומים[^\n]*/) || ['—'])[0]);
const dots = (p) => p.evaluate(() => [...document.querySelectorAll('svg[aria-label="המגרש הווירטואלי"] g')].map(g => `${g.querySelector('text').textContent}@${Math.round(g.querySelector('circle').getAttribute('cx') / 20)},${Math.round(g.querySelector('circle').getAttribute('cy') / 20)}`).join(' '));
const A = await ctx.newPage(); A.on('pageerror', e => errors.push(`A: ${e.message.slice(0, 150)}`));
await A.goto(`${base}#/pitch`, { waitUntil: 'networkidle' }); await A.waitForTimeout(1200);
console.log(ts(), 'setup:', await A.evaluate(() => document.body.innerText.split('\n').slice(1, 3).join(' | ')));
console.log(ts(), 'the games:', (await A.locator('#pitch-kind option').allInnerTexts()).join(' | '));
// ---- 1. vs a bot
await A.getByRole('button', { name: 'חימום ומשחק מול בוט' }).click();
console.log(ts(), 'warm-up:', await A.evaluate(() => (document.body.innerText.match(/חימום לפני המשחק[^\n]*/) || ['—'])[0]));
await A.waitForFunction(() => /כחולים \d+ : \d+ אדומים/.test(document.body.innerText), null, { timeout: 15000 });
console.log(ts(), 'the match:', await head(A), '| on the pitch:', await dots(A));
for (let i = 0; i < 14; i++) { await A.getByRole('button', { name: '🏃 רוץ' }).click(); if (i % 2) await A.getByRole('button', { name: '🦶 בעט' }).click(); await A.waitForTimeout(700); }
console.log(ts(), 'after running + kicking:', await head(A), '|', await dots(A));
await A.getByRole('button', { name: '🚦 כואב לי' }).click(); await A.waitForTimeout(600);
console.log(ts(), 'it hurts →', await head(A), '|', await dots(A), '|', await A.evaluate(() => (document.body.innerText.match(/יצאת לספסל[^\n]*/) || ['—'])[0]));
await A.waitForFunction(() => /סיום המשחק/.test(document.body.innerText), null, { timeout: 30000 });
console.log(ts(), 'the end:', await A.evaluate(() => document.body.innerText.split('\n').slice(0, 2).join(' | ')));
// ---- 2. 2 v 2 with a friend
await A.goto(`${base}?round=2#/pitch`, { waitUntil: 'networkidle' });
const B = await ctx.newPage(); B.on('pageerror', e => errors.push(`B: ${e.message.slice(0, 150)}`));
await B.goto(`${base}?as=demo-yossi#/pitch`, { waitUntil: 'networkidle' }); await A.waitForTimeout(1200);
await A.selectOption('#pitch-kind', 'friends'); await A.selectOption('#pitch-format', '2v2');
await A.getByLabel('יוסי').check();
await A.getByRole('button', { name: 'פתח משחק והזמן' }).click();
await B.waitForFunction(() => document.body.innerText.includes('הזמין אותך למשחק'), null, { timeout: 15000 });
console.log(ts(), 'יוסי sees:', await B.evaluate(() => (document.body.innerText.match(/📨[^\n]*/) || [''])[0]));
await B.getByRole('button', { name: 'הצטרף' }).click();
await A.waitForFunction(() => /שריקת פתיחה/.test(document.body.innerText), null, { timeout: 20000 });
await A.waitForTimeout(3000);
console.log(ts(), 'the lobby (A):', await A.evaluate(() => [...document.querySelectorAll('.rounded-lg.border.p-3.text-sm.space-y-2')].map(e => e.innerText.replace(/\n/g, ' / ')).join(' || ')));
await A.getByRole('button', { name: 'שריקת פתיחה' }).click();
await B.waitForFunction(() => /כחולים \d+ : \d+ אדומים/.test(document.body.innerText), null, { timeout: 20000 });
await A.waitForTimeout(1500);
console.log(ts(), 'A (host, referee):', await head(A), '|', await dots(A));
console.log(ts(), 'B (draws the host\'s picture):', await head(B), '|', await dots(B));
// the friend's input reaches the referee: the effort of יוסי in the HOST's simulation (its snapshot) — standing, then running
const hostEffort = () => A.evaluate(() => window.__pitchSnap?.players?.['demo-yossi']?.[5] ?? null);
const standing = await hostEffort();
await B.getByRole('button', { name: '🏃 רוץ' }).click(); await A.waitForTimeout(400);
const running = await hostEffort();
await A.waitForTimeout(2500);
const after = await hostEffort();
console.log(ts(), 'the effort of יוסי on the HOST — standing:', standing, '| right after his run button:', running, '| 2.5 s later (stopped):', after);
await B.getByRole('button', { name: '🚦 כואב לי' }).click(); await A.waitForTimeout(800);
console.log(ts(), 'יוסי "it hurts" → on the host:', await dots(A));
await A.screenshot({ path: 'C:/rfdetr_work/pitch_A.png', fullPage: true });
await A.waitForFunction(() => /סיום המשחק/.test(document.body.innerText), null, { timeout: 40000 });
await B.waitForTimeout(1000);
console.log(ts(), 'the end — A:', await A.evaluate(() => document.body.innerText.split('\n').slice(0, 2).join(' | ')), '| B:', await B.evaluate(() => document.body.innerText.split('\n').slice(0, 2).join(' | ')));
console.log('errors', errors.length, errors.slice(0, 4));
await browser.close();
