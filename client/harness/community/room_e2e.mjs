// THE ROOM (Stage 6.6 v2) end to end in the community preview: דני (18+) + יוסי (16) in two tabs with Chrome's fake camera
// (a REAL video link between them) + two "bot" members (מאיה, עומר — demo friends of everyone) played by a blank page on
// the same origin through the room's preview channel. v2 checks: the SPORT + the GOAL chosen before opening, at most 3
// invited (the room is up to 4), a WINDOW for every member (2 side by side → a 2×2 of 4) with the coach in the centre,
// each one's own workout + own reps, NO shared counter / challenge, the chat, a pain stop → only 'הפסקה', the host closes.
import { chromium } from 'playwright';
const browser = await chromium.launch({ headless: false, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 820, height: 1200 }, locale: 'he-IL', permissions: ['camera'] });
await ctx.addInitScript(() => { window.__LINK_SIGNAL = 'broadcast'; });
await ctx.route(/onrender\.com|\/api\//, r => r.abort());
const errors = []; const T0 = Date.now(); const ts = () => `${((Date.now() - T0) / 1000).toFixed(0)}s`;
const base = 'http://localhost:5290/harness/community/index.html';
const A = await ctx.newPage(); const B = await ctx.newPage();
for (const [n, p] of [['A', A], ['B', B]]) p.on('pageerror', e => errors.push(`${n}: ${e.message.slice(0, 150)}`));
await A.goto(`${base}#/room`, { waitUntil: 'networkidle' }); await B.goto(`${base}?as=demo-yossi#/room`, { waitUntil: 'networkidle' });
await A.waitForTimeout(1500);
console.log(ts(), 'the sports:', (await A.locator('#room-sport option').allInnerTexts()).join(' | '));
console.log(ts(), 'the goals (football amputee):', (await A.locator('#room-goal option').allInnerTexts()).join(' | '));
await A.selectOption('#room-goal', 'strength');
for (const n of ['יוסי', 'מאיה', 'עומר', 'ליאור']) await A.getByLabel(n).check();
console.log(ts(), '4 invited → "open" enabled?', await A.getByRole('button', { name: 'פתח חדר והפעל מצלמה' }).isEnabled());
await A.getByLabel('ליאור').uncheck();
await A.getByRole('button', { name: 'פתח חדר והפעל מצלמה' }).click();
const code = await A.waitForFunction(() => (document.body.innerText.match(/חדר (\d{6})/) || [])[1], null, { timeout: 15000 }).then(h => h.jsonValue());
console.log(ts(), 'דני opened room', code, '—', await A.evaluate(() => document.body.innerText.split('\n')[0]));
await B.waitForFunction(() => document.body.innerText.includes('הזמין אותך לחדר'), null, { timeout: 15000 });
await B.getByRole('button', { name: 'הצטרף' }).click();
await A.waitForFunction(() => [...document.querySelectorAll('video')].some((v, i) => i > 0 && v.videoWidth > 0), null, { timeout: 25000 });
const windows = (p) => p.evaluate(() => document.querySelectorAll('.grid.grid-cols-2 > div').length);
console.log(ts(), 'two in the room → windows:', await windows(A), '| videos:', await A.evaluate(() => [...document.querySelectorAll('video')].map(v => `${v.videoWidth}x${v.videoHeight}`).join(' ')));
console.log(ts(), 'the coach in the centre:', await A.evaluate(() => (document.body.innerText.match(/🧑‍🏫[^\n]*/) || ['—'])[0]));
const BOT = await ctx.newPage(); BOT.on('pageerror', e => errors.push(`BOT: ${e.message.slice(0, 150)}`));
await BOT.goto('http://localhost:5290/harness/community/blank.html');
await BOT.evaluate(async (code) => {
  const ch = new BroadcastChannel('community-rooms'); let room = null;
  ch.onmessage = (e) => { const m = e.data; if (m.t === 'room' && m.code === code) room = m.doc; if (m.t === 'full' && m.data.rooms[code]) room = m.data.rooms[code]; };
  ch.postMessage({ t: 'sync?' });
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  for (let i = 0; i < 30 && !(room && room.members.includes('demo-yossi')); i++) await wait(200);
  const bots = [['demo-maya', 'מאיה'], ['demo-omer', 'עומר']];
  for (const [u] of bots) { room = { ...room, members: [...room.members, u] }; ch.postMessage({ t: 'room', code, doc: room }); await wait(300); }
  window.__beat = (extra = {}) => bots.forEach(([u, name]) => ch.postMessage({ t: 'state', code, uid: u, state: { name, ready: true, lastSeen: Date.now(), ...extra } }));
  window.__beat(); setInterval(() => window.__beat(window.__extra || {}), 5000);
  window.__say = (from, name, text) => ch.postMessage({ t: 'msg', code, msg: { id: `b${Date.now()}`, from, name, text, at: Date.now() } });
}, code);
await A.waitForTimeout(3000);
const tiles = (p) => p.locator('.absolute.top-2').allInnerTexts();
console.log(ts(), 'four in the room → windows:', await windows(A), '|', await A.evaluate(() => document.body.innerText.split('\n')[0]));
console.log(ts(), 'A windows:', (await tiles(A)).join(' | '), '| name-only cards ("בלי וידאו"):', await A.evaluate(() => (document.body.innerText.match(/בלי וידאו/g) || []).length));
console.log(ts(), 'the room\'s goal + own workouts — A:', (await A.evaluate(() => (document.body.innerText.match(/האימון שלך:[^\n]*/) || [''])[0])).slice(0, 110));
console.log(ts(), '                               B:', (await B.evaluate(() => (document.body.innerText.match(/האימון שלך:[^\n]*/) || [''])[0])).slice(0, 110));
await A.getByRole('button', { name: 'אני מוכן' }).click(); await B.getByRole('button', { name: 'אני מוכן' }).click(); await A.waitForTimeout(4000);
await A.getByRole('button', { name: 'התחילו יחד' }).click(); await A.waitForTimeout(1200);
console.log(ts(), 'countdown A:', await A.evaluate(() => (document.body.innerText.match(/מתחילים בעוד[^\n]*/) || ['—'])[0]), '| B:', await B.evaluate(() => (document.body.innerText.match(/מתחילים בעוד[^\n]*/) || ['—'])[0]));
await A.waitForTimeout(5000);
await BOT.evaluate(() => { window.__extra = { step: 0, steps: 9, reps: 7, target: 24 }; window.__beat(window.__extra); }); await A.waitForTimeout(1500);
console.log(ts(), 'training — A windows:', (await tiles(A)).join(' | '));
console.log(ts(), 'the coach in the centre:', await A.evaluate(() => (document.body.innerText.match(/🧑‍🏫[^\n]*/) || ['—'])[0]));
console.log(ts(), 'a shared counter / challenge on screen?', await A.evaluate(() => /מונה קבוצתי|אתגר|יחד:/.test(document.body.innerText) ? 'YES' : 'no'));
await B.getByLabel('הודעה לחדר').fill('כואב לי 7 בברך'); await B.getByRole('button', { name: 'שלח' }).click(); await B.waitForTimeout(400);
console.log(ts(), 'B "כואב לי 7" in chat →', await B.evaluate(() => (document.body.innerText.match(/דיווח על כאב[^\n]*/) || ['sent!'])[0]));
await B.getByLabel('הודעה לחדר').fill('יאללה עוד סט!'); await B.getByRole('button', { name: 'שלח' }).click();
await BOT.evaluate(() => window.__say('demo-maya', 'מאיה', 'כל הכבוד לכולם')); await A.waitForTimeout(1500);
console.log(ts(), 'A chat:', await A.evaluate(() => [...document.querySelectorAll('h2')].find(h => h.innerText.includes('צ׳אט'))?.parentElement.innerText.split('\n').slice(1, 3).join(' / ')));
await B.getByRole('button', { name: '🚦 כואב לי' }).click(); await A.waitForTimeout(4500);
console.log(ts(), 'B pain → A sees:', (await tiles(A)).find(t => t.includes('יוסי')), '| A page mentions pain?', await A.evaluate(() => /כאב|כואב/.test(document.body.innerText.replace(/🚦 כואב לי/g, '')) ? 'YES' : 'no'));
await A.screenshot({ path: 'C:/rfdetr_work/room_A.png', fullPage: true });
await A.getByRole('button', { name: 'סגור את החדר' }).click(); await B.waitForTimeout(2000);
console.log(ts(), 'host closed → B:', await B.evaluate(() => document.body.innerText.split('\n').slice(0, 2).join(' | ')));
console.log('errors', errors.length, errors.slice(0, 4));
await browser.close();
