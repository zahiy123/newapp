// THE ROOM (Stage 6.6) end to end in the community preview: דני (18+) + יוסי (16) in two tabs with Chrome's fake camera
// (a REAL video link between them), + four "bot" members (מאיה, עומר, ליאור, טל — demo friends of everyone) played by a
// blank page on the same origin through the room's preview channel. Checks: invite → join, 6 members on the presence
// board, video only for the first 4 (a real stream דני↔יוסי; members 5–6 'בלי וידאו'), the common goals → the host's
// goal → each one's own workout, ready → the common start, the group counter + the challenge, the chat (a pain line
// refused), a pain stop → only 'הפסקה' for the others, the host closes → everyone sees the end.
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
for (const n of ['יוסי', 'מאיה', 'עומר', 'ליאור', 'טל']) await A.getByLabel(n).check();
await A.getByRole('button', { name: 'פתח חדר והפעל מצלמה' }).click();
const code = await A.waitForFunction(() => (document.body.innerText.match(/חדר (\d{6})/) || [])[1], null, { timeout: 15000 }).then(h => h.jsonValue());
console.log(ts(), 'דני opened room', code);
await B.waitForFunction(() => document.body.innerText.includes('הזמין אותך לחדר'), null, { timeout: 15000 });
console.log(ts(), 'יוסי sees:', await B.evaluate(() => (document.body.innerText.match(/📨[^\n]*/) || [''])[0]));
await B.getByRole('button', { name: 'הצטרף' }).click();
// the bots: join one by one + their state (goals, ready, totals) + a heartbeat
const BOT = await ctx.newPage(); BOT.on('pageerror', e => errors.push(`BOT: ${e.message.slice(0, 150)}`));
await BOT.goto('http://localhost:5290/harness/community/blank.html');
await BOT.evaluate(async (code) => {
  const ch = new BroadcastChannel('community-rooms'); let room = null;
  ch.onmessage = (e) => { const m = e.data; if (m.t === 'room' && m.code === code) room = m.doc; if (m.t === 'full' && m.data.rooms[code]) room = m.data.rooms[code]; };
  ch.postMessage({ t: 'sync?' });
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  for (let i = 0; i < 30 && !(room && room.members.includes('demo-yossi')); i++) await wait(200);
  const bots = [['demo-maya', 'מאיה', 30], ['demo-omer', 'עומר', 22], ['demo-lior', 'ליאור', 15], ['demo-tal', 'טל', 8]];
  for (const [u] of bots) { room = { ...room, members: [...room.members, u] }; ch.postMessage({ t: 'room', code, doc: room }); await wait(300); }
  window.__beat = (extra = {}) => bots.forEach(([u, name, total]) => ch.postMessage({ t: 'state', code, uid: u, state: { name, goals: ['strength', 'power', 'mobility', 'balanceCore', 'upperBody', 'technique', 'speed', 'agility', 'endurance'], ready: true, total: total + (extra.add || 0), activeSec: 240, lastSeen: Date.now(), ...extra.state } }));
  window.__beat(); setInterval(() => window.__beat(window.__extra || {}), 5000);
  window.__say = (from, name, text) => ch.postMessage({ t: 'msg', code, msg: { id: `b${Date.now()}`, from, name, text, at: Date.now() } });
}, code);
await A.waitForTimeout(3000);
const tiles = (p) => p.locator('.absolute.top-2').allInnerTexts();
console.log(ts(), 'presence:', await A.evaluate(() => document.body.innerText.split('\n')[0]));
console.log(ts(), 'A tiles:', (await tiles(A)).join(' | '));
await A.waitForFunction(() => [...document.querySelectorAll('video')].some((v, i) => i > 0 && v.videoWidth > 0), null, { timeout: 25000 });
console.log(ts(), 'A videos:', await A.evaluate(() => [...document.querySelectorAll('video')].map(v => `${v.videoWidth}x${v.videoHeight}`).join(' ')), '| name cards:', await A.evaluate(() => (document.body.innerText.match(/בלי וידאו/g) || []).length));
// the goal: the host's list = what EVERYONE can train
await A.waitForFunction(() => document.querySelectorAll('#room-goal option').length > 1, null, { timeout: 15000 });
console.log(ts(), 'the common goals:', (await A.locator('#room-goal option').allInnerTexts()).slice(1).join(' | '));
await A.selectOption('#room-goal', 'strength'); await A.getByRole('button', { name: 'קבע מטרה' }).click(); await A.waitForTimeout(1500);
console.log(ts(), 'A\'s own workout:', (await A.evaluate(() => (document.body.innerText.match(/האימון שלך:[^\n]*/) || [''])[0])).slice(0, 140));
console.log(ts(), 'B\'s own workout:', (await B.evaluate(() => (document.body.innerText.match(/האימון שלך:[^\n]*/) || [''])[0])).slice(0, 140));
await A.selectOption('#room-chal', 'reps:100');
await A.getByRole('button', { name: 'אני מוכן' }).click(); await B.getByRole('button', { name: 'אני מוכן' }).click(); await A.waitForTimeout(4000);
await A.getByRole('button', { name: 'התחילו יחד' }).click(); await A.waitForTimeout(1200);
console.log(ts(), 'countdown A:', await A.evaluate(() => (document.body.innerText.match(/מתחילים בעוד[^\n]*/) || ['—'])[0]), '| B:', await B.evaluate(() => (document.body.innerText.match(/מתחילים בעוד[^\n]*/) || ['—'])[0]));
await A.waitForTimeout(5000);
console.log(ts(), 'training — A tiles:', (await tiles(A)).join(' | '));
console.log(ts(), 'counter:', await A.evaluate(() => (document.body.innerText.match(/👥[^\n]*\n?[^\n]*/) || [''])[0].replace(/\n/g, ' / ')));
await BOT.evaluate(() => { window.__extra = { add: 10 }; window.__beat(window.__extra); }); await A.waitForTimeout(2500);
console.log(ts(), 'the bots +10 each → counter:', await A.evaluate(() => (document.body.innerText.match(/👥[^\n]*\n?[^\n]*/) || [''])[0].replace(/\n/g, ' / ')));
// the chat
await B.getByLabel('הודעה לחדר').fill('כואב לי 7 בברך'); await B.getByRole('button', { name: 'שלח' }).click(); await B.waitForTimeout(400);
console.log(ts(), 'B "כואב לי 7" in chat →', await B.evaluate(() => (document.body.innerText.match(/דיווח על כאב[^\n]*|מידע רפואי[^\n]*/) || ['sent!'])[0]));
await B.getByLabel('הודעה לחדר').fill('יאללה עוד סט!'); await B.getByRole('button', { name: 'שלח' }).click();
await BOT.evaluate(() => window.__say('demo-maya', 'מאיה', 'כל הכבוד לכולם')); await A.waitForTimeout(1500);
console.log(ts(), 'A chat:', await A.evaluate(() => [...document.querySelectorAll('h2')].find(h => h.innerText.includes('צ׳אט'))?.parentElement.innerText.split('\n').slice(1, 4).join(' / ')));
// a pain stop
await B.getByRole('button', { name: '🚦 כואב לי' }).click(); await A.waitForTimeout(4500);
const yTile = (await tiles(A)).find(t => t.includes('יוסי')) || '';
console.log(ts(), 'B pain → A sees:', yTile, '| A page mentions pain?', await A.evaluate(() => /כאב|כואב/.test(document.body.innerText.replace(/🚦 כואב לי/g, '')) ? 'YES' : 'no'));
await A.screenshot({ path: 'C:/rfdetr_work/room_A.png', fullPage: true });
await A.getByRole('button', { name: 'סגור את החדר' }).click(); await B.waitForTimeout(2000);
console.log(ts(), 'host closed → B:', await B.evaluate(() => document.body.innerText.split('\n').slice(0, 2).join(' | ')));
console.log('errors', errors.length, errors.slice(0, 4));
await browser.close();
