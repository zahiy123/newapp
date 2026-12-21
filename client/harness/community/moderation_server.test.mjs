// THE MODERATOR's API (server/routes/communityModeration.js, Stage 6.3 — owner 2026-12-21) — run: node --test harness/community/moderation_server.test.mjs
// The REAL router (express from the server's own node_modules) over an in-memory store, behind a test auth step that
// plays requireAuthStrict's part (req.uid / req.userEmail). The real server's fail-closed 503 without the Admin SDK is
// shown separately (the report: curl against server.js with no credentials).
import { test } from 'node:test';
import assert from 'node:assert/strict';
const { default: express } = await import(new URL('../../../server/node_modules/express/index.js', import.meta.url));
const { createModeration, buildRouter, TEEN_TARGET_MS } = await import(new URL('../../../server/routes/communityModeration.js', import.meta.url));

const H = 3600000;
const NOW = Date.UTC(2026, 11, 21, 12, 0);
function memStore(seed) {
  const m = new Map(Object.entries(seed)); let n = 0;
  const inColl = (c) => [...m.keys()].filter(k => k.startsWith(`${c}/`) && !k.slice(c.length + 1).includes('/'));
  return {
    m,
    async get(p) { return m.has(p) ? structuredClone(m.get(p)) : null; },
    async update(p, d) { m.set(p, { ...(m.get(p) || {}), ...d }); },
    async del(p) { m.delete(p); },
    async where(c, f, v) { return inColl(c).map(k => ({ id: k.split('/').pop(), ...m.get(k) })).filter(x => x[f] === v); },
    async all(c) { return inColl(c).map(k => ({ id: k.split('/').pop(), ...m.get(k) })); },
    async add(c, d) { const id = `a${++n}`; m.set(`${c}/${id}`, d); return id; },
  };
}
const seed = () => ({
  'communityProfiles/teen': { ageBand: '14-17' }, 'communityProfiles/noa': { ageBand: '18+' }, 'communityProfiles/dani': { ageBand: '18+' },
  'communityForumTopics/youth': { title: 'נוער' }, 'communityForumTopics/rehab': { title: 'שיקום' }, 'communityForumTopics/open': { title: 'כללי' },
  'communityForumPosts/teenOld': { author: 'teen', topicId: 'youth', text: 'מי מתאמן בבוקר?', approved: false, createdAt: NOW - 25 * H },
  'communityForumPosts/adult': { author: 'noa', topicId: 'rehab', title: 'חזרה', text: 'חזרתי לשחק', approved: false, createdAt: NOW - 30 * H },
  'communityForumReplies/teenNew': { author: 'teen', postId: 'pub', topicId: 'youth', text: 'גם אני', approved: false, createdAt: NOW - 1 * H },
  'communityForumPosts/pub': { author: 'dani', topicId: 'open', text: 'פוסט שפורסם', approved: true, createdAt: NOW - 50 * H },
  'communityForumReplies/onPub': { author: 'noa', postId: 'pub', topicId: 'open', text: 'תגובה', approved: true },
  'communityForumKudos/pub_noa': { who: 'noa', postId: 'pub' },
  'communityForumReports/r1': { reporter: 'noa', kind: 'post', targetId: 'pub', reason: 'offensive', createdAt: NOW - 3 * H },
  'communityForumReports/r2': { reporter: 'teen', kind: 'reply', targetId: 'onPub', reason: 'medical', createdAt: NOW - 1 * H },
});

async function server(store, { on = true, admins = ['owner@example.com'] } = {}) {
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => { req.uid = req.get('x-uid') || undefined; req.userEmail = req.get('x-email') || undefined; next(); });
  app.use('/m', buildRouter({ getModeration: () => createModeration({ db: store, now: () => NOW }), isModerator: (e) => admins.includes(e), enabled: () => on }));
  const s = await new Promise(r => { const x = app.listen(0, () => r(x)); });
  const call = async (method, path, body, who = { uid: 'owner', email: 'owner@example.com' }) => {
    const res = await fetch(`http://127.0.0.1:${s.address().port}/m${path}`, { method, headers: { 'Content-Type': 'application/json', ...(who?.uid ? { 'x-uid': who.uid } : {}), ...(who?.email ? { 'x-email': who.email } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: res.status, body: await res.json() };
  };
  return { call, close: () => s.close() };
}

test('FAIL CLOSED gates: the switch off → 404; no user → 401; not a moderator (not in ADMIN_EMAILS) → 403; the owner → 200', async () => {
  const off = await server(memStore(seed()), { on: false });
  assert.equal((await off.call('GET', '/queue')).status, 404); off.close();
  const s = await server(memStore(seed()));
  assert.equal((await s.call('GET', '/queue', null, null)).status, 401);
  assert.equal((await s.call('GET', '/queue', null, { uid: 'noa', email: 'noa@example.com' })).status, 403);
  assert.equal((await s.call('POST', '/approve', { kind: 'post', id: 'adult' }, { uid: 'noa', email: 'noa@example.com' })).status, 403);
  assert.equal((await s.call('GET', '/queue')).status, 200);
  s.close();
});

test('THE QUEUE: 14–17 first with the 24-hour target (overdue flagged), then the others; reports — "medical" first; text + topic + band only', async () => {
  const s = await server(memStore(seed()));
  const { body } = await s.call('GET', '/queue');
  assert.deepEqual(body.items.map(i => i.id), ['teenOld', 'teenNew', 'adult']);
  assert.deepEqual(body.items[0], { kind: 'post', id: 'teenOld', topicId: 'youth', topicTitle: 'נוער', text: 'מי מתאמן בבוקר?', band: '14-17', createdAt: NOW - 25 * H, dueAt: NOW - 25 * H + TEEN_TARGET_MS, overdue: true });
  assert.equal(body.items[1].overdue, false);
  assert.equal('dueAt' in body.items[2], false);                               // an adult: no 24-h target
  assert.equal('author' in body.items[0], false);                              // no identity / profile in the queue
  assert.deepEqual(body.summary, { pending: 3, teenPending: 2, overdue: 1, reports: 2 });
  assert.deepEqual(body.reports.map(r => [r.id, r.reason]), [['r2', 'medical'], ['r1', 'offensive']]);
  assert.equal(body.reports[1].target.text, 'פוסט שפורסם');
  s.close();
});

test('APPROVE: published (approvedAt / approvedBy), logged; twice → 409; unknown → 404; a bad kind → 400', async () => {
  const st = memStore(seed()); const s = await server(st);
  assert.deepEqual((await s.call('POST', '/approve', { kind: 'post', id: 'teenOld' })).body, { ok: true });
  assert.deepEqual(st.m.get('communityForumPosts/teenOld'), { ...seed()['communityForumPosts/teenOld'], approved: true, approvedAt: NOW, approvedBy: 'owner' });
  const logs = (await st.all('communityModerationLog'));
  assert.equal(logs.length, 1); assert.equal(logs[0].action, 'approve'); assert.equal(logs[0].band, '14-17');
  assert.equal((await s.call('POST', '/approve', { kind: 'post', id: 'teenOld' })).status, 409);
  assert.equal((await s.call('POST', '/approve', { kind: 'post', id: 'nope' })).status, 404);
  assert.equal((await s.call('POST', '/approve', { kind: 'user', id: 'teenOld' })).status, 400);
  assert.equal((await s.call('POST', '/approve', { kind: 'reply', id: 'teenNew' })).status, 200);
  s.close();
});

test('REJECT: the item DELETED, the author told why in-app, the decision logged — the rejected TEXT kept nowhere; a bad reason → 400', async () => {
  const st = memStore(seed()); const s = await server(st);
  assert.equal((await s.call('POST', '/reject', { kind: 'post', id: 'teenOld', reason: 'whatever' })).status, 400);
  assert.deepEqual((await s.call('POST', '/reject', { kind: 'post', id: 'teenOld', reason: 'personal_info' })).body, { ok: true });
  assert.equal(st.m.has('communityForumPosts/teenOld'), false);
  const notices = await st.all('communityNotices/teen/items');
  assert.deepEqual(notices.map(({ id, ...n }) => n), [{ type: 'rejected', what: 'post', topicTitle: 'נוער', reason: 'personal_info', reasonHe: 'פרטים אישיים', at: NOW }]);
  const everything = JSON.stringify([...st.m.values()]);
  assert.equal(everything.includes('מי מתאמן בבוקר?'), false);                  // the text is gone everywhere
  assert.equal((await st.all('communityModerationLog'))[0].reason, 'personal_info');
  assert.equal((await s.call('POST', '/reject', { kind: 'post', id: 'pub', reason: 'spam' })).status, 409);   // a published one: via a report
  s.close();
});

test('REPORTS: dismiss keeps the item; remove deletes it (a post: + its replies + "well done"s) and tells its author; twice → 409', async () => {
  const st = memStore(seed()); const s = await server(st);
  assert.deepEqual((await s.call('POST', '/reports/resolve', { id: 'r2', action: 'dismiss' })).body, { ok: true });
  assert.equal(st.m.has('communityForumReplies/onPub'), true);
  assert.equal(st.m.get('communityForumReports/r2').outcome, 'dismiss');
  assert.equal((await s.call('POST', '/reports/resolve', { id: 'r2', action: 'dismiss' })).status, 409);
  assert.equal((await s.call('POST', '/reports/resolve', { id: 'r1', action: 'remove' })).status, 400);          // a reason is required
  assert.deepEqual((await s.call('POST', '/reports/resolve', { id: 'r1', action: 'remove', reason: 'offensive' })).body, { ok: true });
  for (const p of ['communityForumPosts/pub', 'communityForumReplies/onPub', 'communityForumKudos/pub_noa']) assert.equal(st.m.has(p), false, p);
  assert.deepEqual((await st.all('communityNotices/dani/items')).map(n => [n.type, n.reasonHe]), [['removed', 'שפה פוגענית']]);
  const { body } = await s.call('GET', '/queue');
  assert.equal(body.reports.length, 0);
  s.close();
});
