// THE MODERATOR's screen (Stage 6.3, owner 2026-12-21) in the community preview: the REAL screen; its server calls are
// answered by the REAL moderation logic (server/routes/communityModeration.js createModeration) over an in-memory store
// in this process (the preview has no server). Also: a non-moderator (the server says 403) sees "for the moderator
// only"; the author's in-app notice (seed.js) — shown with the reason, never the text — and dismissed.
import { chromium } from 'playwright';
const { createModeration } = await import(new URL('../../../server/routes/communityModeration.js', import.meta.url));
const H = 3600000; const NOW = Date.now();
const m = new Map(Object.entries({
  'communityProfiles/demo-yossi': { ageBand: '14-17' }, 'communityProfiles/demo-noa': { ageBand: '18+' }, 'communityProfiles/demo-user': { ageBand: '18+' },
  'communityForumTopics/youth': { title: 'נוער (14–17)' }, 'communityForumTopics/rehab': { title: 'שיקום וחזרה לספורט' }, 'communityForumTopics/footballAmputee': { title: 'כדורגל קטועים' },
  'communityForumPosts/y1': { author: 'demo-yossi', topicId: 'youth', text: 'מי מתאמן איתי אחרי בית ספר?', approved: false, createdAt: NOW - 26 * H },
  'communityForumReplies/y2': { author: 'demo-yossi', postId: 'p0', topicId: 'youth', text: 'גם אני רוצה', approved: false, createdAt: NOW - 2 * H },
  'communityForumPosts/a1': { author: 'demo-noa', topicId: 'rehab', title: 'חזרה למגרש', text: 'חזרתי לשחק אחרי שנה, מה עזר לכם?', approved: false, createdAt: NOW - 5 * H },
  'communityForumPosts/fp1': { author: 'demo-noa', topicId: 'footballAmputee', text: 'מה עוזר לייצב את הקביים?', approved: true, createdAt: NOW - 50 * H },
  'communityForumReports/r1': { reporter: 'demo-yossi', kind: 'post', targetId: 'fp1', reason: 'spam', createdAt: NOW - 3 * H },
}));
let n = 0; const inColl = (c) => [...m.keys()].filter(k => k.startsWith(`${c}/`) && !k.slice(c.length + 1).includes('/'));
const store = {
  async get(p) { return m.has(p) ? structuredClone(m.get(p)) : null; }, async update(p, d) { m.set(p, { ...(m.get(p) || {}), ...d }); }, async del(p) { m.delete(p); },
  async where(c, f, v) { return inColl(c).map(k => ({ id: k.split('/').pop(), ...m.get(k) })).filter(x => x[f] === v); },
  async all(c) { return inColl(c).map(k => ({ id: k.split('/').pop(), ...m.get(k) })); }, async add(c, d) { const id = `a${++n}`; m.set(`${c}/${id}`, d); return id; },
};
const mod = createModeration({ db: store });
let asModerator = true;
async function answer(route) {
  const req = route.request(); const path = new URL(req.url()).pathname.replace(/^.*\/api\/community\/moderation/, '');
  if (!asModerator) return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'not_moderator' }) });
  const b = req.postDataJSON?.() || {};
  try {
    const out = path === '/queue' ? await mod.queue() : path === '/approve' ? await mod.approve('owner', b) : path === '/reject' ? await mod.reject('owner', b) : await mod.resolveReport('owner', b);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(out) });
  } catch (e) { return route.fulfill({ status: e.status || 500, contentType: 'application/json', body: JSON.stringify({ error: e.code || 'server_error' }) }); }
}
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 760, height: 1300 }, locale: 'he-IL' });
await ctx.route(/\/api\/community\/moderation\//, answer);
await ctx.route(/onrender\.com\/api\/(?!community)|localhost:3001\/api\/(?!community)/, r => r.abort());
const errors = [];
const base = 'http://localhost:5290/harness/community/index.html';
const A = await ctx.newPage(); A.on('pageerror', e => errors.push(e.message.slice(0, 150)));
await A.goto(`${base}#/moderation`, { waitUntil: 'networkidle' }); await A.waitForTimeout(800);
const box = (t) => A.locator('.rounded-lg.border.p-3.text-sm.space-y-2', { hasText: t });
console.log('summary:', await A.locator('.rounded-lg.border.p-3.text-sm', { hasText: 'ממתינים:' }).innerText());
console.log('the queue order:', (await A.locator('.rounded-lg.border.p-3.text-sm.space-y-2 .text-gray-600').allInnerTexts()).join('  ||  '));
await box('מי מתאמן איתי').getByRole('button', { name: 'אשר ופרסם' }).click(); await A.waitForTimeout(500);
console.log('approved the teen post →', await A.locator('.rounded-lg.border.p-3.text-sm').nth(1).innerText(), '| stored approved:', m.get('communityForumPosts/y1')?.approved);
await box('גם אני רוצה').getByLabel('סיבת הדחייה').selectOption('personal_info'); await box('גם אני רוצה').getByRole('button', { name: 'דחה' }).click(); await A.waitForTimeout(500);
console.log('rejected the teen reply →', await A.locator('.rounded-lg.border.p-3.text-sm').nth(1).innerText());
console.log('   stored: the reply exists?', m.has('communityForumReplies/y2'), '| Yossi\'s notice:', JSON.stringify((await store.all('communityNotices/demo-yossi/items')).map(({ id, at, ...x }) => x)), '| the text anywhere?', JSON.stringify([...m.values()]).includes('גם אני רוצה'));
await box('דיווח: ספאם').getByRole('button', { name: 'השאר (הדיווח לא מוצדק)' }).click(); await A.waitForTimeout(500);
console.log('report dismissed →', await A.locator('.rounded-lg.border.p-3.text-sm').nth(1).innerText(), '| the post stays?', m.has('communityForumPosts/fp1'));
console.log('summary now:', await A.locator('.rounded-lg.border.p-3.text-sm', { hasText: 'ממתינים:' }).innerText());
console.log('the log (no text):', JSON.stringify((await store.all('communityModerationLog')).map(l => [l.action, l.kind, l.band || '', l.reason || ''])));
await A.screenshot({ path: 'C:/rfdetr_work/moderation_A.png', fullPage: true });
asModerator = false;
await A.reload({ waitUntil: 'networkidle' }); await A.waitForTimeout(600);
console.log('NOT a moderator (the server: 403) →', await A.locator('.rounded-lg.border.p-3.text-sm').nth(1).innerText(), '| queue shown?', await A.getByText('ממתינים לאישור').count() ? 'YES' : 'no');
await A.goto(`${base}#/forum`, { waitUntil: 'networkidle' }); await A.waitForTimeout(800);
console.log('Dani\'s notice in the forum:', await A.evaluate(() => (document.body.innerText.match(/📣[^\n]*/) || ['—'])[0]));
await A.getByRole('button', { name: 'הבנתי' }).click(); await A.waitForTimeout(400);
console.log('  after "הבנתי":', await A.evaluate(() => (/📣/.test(document.body.innerText) ? 'still shown' : 'gone')));
console.log('errors', errors.length, errors.slice(0, 3));
await browser.close();
