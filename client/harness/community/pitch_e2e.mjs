// THE VIRTUAL PITCH v2 (Stage 6.7 — the owner: a FIRST-PERSON 3D pitch, PHYSICAL control only) end to end in the
// community preview. Chrome's fake camera shows no person, so the test plays through the screen's INTERNAL test hook
// (window.__PITCH_TEST + __PITCH_TEST_INPUT — set here only; the app has no game buttons). Shortened: the warm-up + the match.
//   1. 1 v 1 against a bot: no game buttons; the 3D view draws (frames, my eyes at my player's height); 'running' moves my
//      eyes; a strong kick = a shot / a soft touch = a pass; a lean moves me sideways; 'it hurts' → the bench → my eyes go up
//      to the spectator seat + a bot comes on; the end
//   2. (6.8) 6 v 6 with a friend (2 devices + 10 bots): the host's referee core; the friend's 3D view draws the host's picture; his body's input reaches the referee
import { chromium } from 'playwright';
const browser = await chromium.launch({ headless: false, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 820, height: 1000 }, locale: 'he-IL', permissions: ['camera'] });
await ctx.addInitScript(() => { window.__LINK_SIGNAL = 'broadcast'; window.__PITCH_WARMUP_SEC = 3; window.__PITCH_MATCH_SEC = 30; window.__PITCH_TEST = true; window.__PITCH_TEST_INPUT = {}; });
await ctx.route(/onrender\.com|\/api\//, r => r.abort());
const errors = []; const T0 = Date.now(); const ts = () => `${((Date.now() - T0) / 1000).toFixed(0)}s`;
const base = 'http://localhost:5290/harness/community/index.html';
const head = (p) => p.evaluate(() => (document.body.innerText.match(/כחולים \d+ : \d+ אדומים[^\n]*/) || ['—'])[0]);
const view = (p) => p.evaluate(() => window.__pitch3d ? { frames: window.__pitch3d.frames, eye: window.__pitch3d.eye.map(v => Math.round(v * 10) / 10), size: window.__pitch3d.size } : null);
const me = (p, id) => p.evaluate((i) => window.__pitchSnap?.players?.[i] || null, id);
const set = (p, input) => p.evaluate((i) => { window.__PITCH_TEST_INPUT = { ...window.__PITCH_TEST_INPUT, ...i }; }, input);
const A = await ctx.newPage(); A.on('pageerror', e => errors.push(`A: ${e.message.slice(0, 150)}`));
await A.goto(`${base}#/pitch`, { waitUntil: 'networkidle' }); await A.waitForTimeout(1200);
await A.getByRole('button', { name: 'חימום ומשחק מול בוט' }).click();
await A.waitForFunction(() => /כחולים \d+ : \d+ אדומים/.test(document.body.innerText), null, { timeout: 15000 });
await A.waitForTimeout(1500);
console.log(ts(), 'game buttons on screen:', await A.evaluate(() => [...document.querySelectorAll('button')].map(b => b.innerText).filter(t => /רוץ|בעט|מסור/.test(t)).length), '| all buttons:', await A.evaluate(() => [...document.querySelectorAll('button')].map(b => b.innerText).join(', ')));
const v0 = await view(A);
console.log(ts(), '3D view:', JSON.stringify(v0), '| my player:', JSON.stringify(await me(A, 'demo-user')), '| HUD:', await head(A));
// (v3) NO MOVEMENT = NO AUTOMATION: a few seconds with no input — the player stays put, no pass / shot; the bot takes the ball
const owner = () => A.evaluate(() => window.__pitchSnap?.owner ?? null);
const p0 = (await me(A, 'demo-user')).slice(0, 2); const o0 = await owner();
const track = [];
for (let k = 0; k < 8; k++) { await A.waitForTimeout(500); track.push(JSON.stringify((await me(A, 'demo-user')).slice(0, 2))); }
console.log(ts(), 'no movement for 4 s — my spot:', JSON.stringify(p0), '→', [...new Set(track)].join(' '), '| the ball:', o0, '→', await owner(), '|', await head(A));
await set(A, { effort: 1 }); await A.waitForTimeout(2000);
const v1 = await view(A);
console.log(ts(), 'running (effort 1) — frames', v0.frames, '→', v1.frames, '| my eyes', JSON.stringify(v0.eye), '→', JSON.stringify(v1.eye), '| effort bar:', await A.evaluate(() => (document.body.innerText.match(/המאמץ שלך[^\n]*\n?[^\n]*/) || [''])[0].replace(/\n/g, ' ')));
await A.screenshot({ path: 'C:/rfdetr_work/pitch3d_A.png' });
const yBefore = (await me(A, 'demo-user'))[1]; await set(A, { lean: 1 }); await A.waitForTimeout(1500); const yLean = (await me(A, 'demo-user'))[1]; await set(A, { lean: 0 });
console.log(ts(), 'leaning right (team A: +y): my y', yBefore, '→', yLean);
for (let i = 0; i < 8; i++) { await set(A, { kick: true }); await A.waitForTimeout(900); }
console.log(ts(), 'strong kicks:', await head(A));
await set(A, { pass: true }); await A.waitForTimeout(300);
await A.getByRole('button', { name: '🚦 כואב לי' }).click(); await A.waitForTimeout(1500);
console.log(ts(), 'it hurts → my eyes:', JSON.stringify((await view(A)).eye), '(the spectator seat) | me:', JSON.stringify(await me(A, 'demo-user')), '| a bot on:', !!(await me(A, 'bot-sub-demo-user')));
await A.waitForFunction(() => /סיום המשחק/.test(document.body.innerText), null, { timeout: 40000 });
console.log(ts(), 'the end:', await A.evaluate(() => document.body.innerText.split('\n').slice(0, 2).join(' | ')));
// ---- 2. 2 v 2 with a friend
await A.goto(`${base}?round=2#/pitch`, { waitUntil: 'networkidle' });
await A.evaluate(() => { window.__PITCH_TEST_INPUT = {}; });
const B = await ctx.newPage(); B.on('pageerror', e => errors.push(`B: ${e.message.slice(0, 150)}`));
await B.goto(`${base}?as=demo-yossi#/pitch`, { waitUntil: 'networkidle' }); await A.waitForTimeout(1200);
console.log(ts(), 'the formats (6.8):', (await A.locator('#pitch-format option').allInnerTexts()).join(' | '));
await A.selectOption('#pitch-kind', 'friends'); await A.selectOption('#pitch-format', '6v6'); await A.getByLabel('יוסי').check();
await A.getByRole('button', { name: 'פתח משחק והזמן' }).click();
await B.waitForFunction(() => document.body.innerText.includes('הזמין אותך למשחק'), null, { timeout: 15000 });
await B.getByRole('button', { name: 'הצטרף' }).click();
await A.waitForFunction(() => /שריקת פתיחה/.test(document.body.innerText), null, { timeout: 20000 }); await A.waitForTimeout(3000);
await A.getByRole('button', { name: 'שריקת פתיחה' }).click();
await B.waitForFunction(() => /כחולים \d+ : \d+ אדומים/.test(document.body.innerText), null, { timeout: 20000 }); await A.waitForTimeout(1500);
console.log(ts(), '6v6 — players on the referee:', await A.evaluate(() => Object.keys(window.__pitchSnap?.players || {}).length), '| humans:', await A.evaluate(() => Object.values(window.__pitchSnap?.players || {}).filter(p => !p[4]).length), '| on the friend screen:', await head(B));
console.log(ts(), 'A (host) 3D:', JSON.stringify(await view(A)), '| B 3D:', JSON.stringify(await view(B)));
console.log(ts(), 'B draws the host\'s picture:', await head(B), '| B eyes at יוסי:', JSON.stringify((await view(B)).eye), 'vs יוסי on the host:', JSON.stringify((await me(A, 'demo-yossi')).slice(0, 2)));
const eff = async () => (await me(A, 'demo-yossi'))?.[5];
const e0 = await eff(); await set(B, { effort: 1 }); await A.waitForTimeout(500); const e1 = await eff(); await set(B, { effort: 0 }); await A.waitForTimeout(500); const e2 = await eff();
console.log(ts(), 'the effort of יוסי (his body → the referee): standing', e0, '→ running', e1, '→ stopped', e2);
await B.getByRole('button', { name: '🚦 כואב לי' }).click(); await A.waitForTimeout(800);
console.log(ts(), 'יוסי "it hurts" → a bot on:', !!(await me(A, 'bot-sub-demo-yossi')));
await B.screenshot({ path: 'C:/rfdetr_work/pitch3d_B.png' });
await A.waitForFunction(() => /סיום המשחק/.test(document.body.innerText), null, { timeout: 40000 }); await B.waitForTimeout(1000);
console.log(ts(), 'the end — A:', await A.evaluate(() => document.body.innerText.split('\n').slice(0, 2).join(' | ')), '| B:', await B.evaluate(() => document.body.innerText.split('\n').slice(0, 2).join(' | ')));
console.log('errors', errors.length, errors.slice(0, 4));
await browser.close();
