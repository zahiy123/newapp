// ============================================================
// COMMUNITY 6.3 — THE MODERATOR's API (owner 2026-12-21, option A: through the server). The ONLY server file of the
// community; mounted by ONE line in server.js behind requireAuthStrict.
//
// FAIL CLOSED, three gates on every request:
//   1. requireAuthStrict (server.js): no Admin SDK → 503; no / a bad token → 401 (never the dev pass-through)
//   2. the switch: COMMUNITY_MODERATION=1 in the server's environment — OFF by default (not set) → 404
//   3. the moderator: the verified token's e-mail must be in ADMIN_EMAILS (today: the owner only) → else 403
// What it does (the owner's decisions):
//   • the QUEUE: held posts + replies — 14–17 first, each with a 24-hour target (due / overdue), then the rest; the open
//     reports — 'medical' first. Shown: the text, the topic, the age band — never a profile / medical data
//   • APPROVE (publish) · REJECT (with a reason → the item is DELETED, the rejected text is never kept; the author gets an
//     in-app notice with the reason) · RESOLVE A REPORT (dismiss, or remove the reported item + tell its author)
//   • a server-only moderation log (who / what / the decision / the reason / when — never the text)
// The Admin SDK bypasses the rules: every check is here. Nothing of solo training / game mode is touched.
// ============================================================

import { Router } from 'express';
import admin from 'firebase-admin';
import { isAdminEmail } from '../services/clinic.js';

export const TEEN_TARGET_MS = 24 * 3600000;
export const REJECT_REASONS = Object.freeze({
  offensive: 'שפה פוגענית', medical: 'מידע רפואי או כאב אישי', personal_info: 'פרטים אישיים', spam: 'ספאם או פרסומת',
  off_topic: 'לא קשור לנושא', other: 'לא מתאים לקהילה',
});
const COLL = { post: 'communityForumPosts', reply: 'communityForumReplies' };

export class ModError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}

/**
 * The moderation logic over a small store: { get(path), update(path, data), del(path), where(coll, field, value), all(coll), add(coll, data) }
 * (documents as plain JSON, times in ms).
 */
export function createModeration({ db, now = () => Date.now() }) {
  const topics = new Map();
  const topicOf = async (id) => { if (!topics.has(id)) topics.set(id, await db.get(`communityForumTopics/${id}`)); return topics.get(id); };
  const bandOf = async (uid) => (await db.get(`communityProfiles/${uid}`))?.ageBand || '14-17';   // unknown → the stricter
  const log = (entry) => db.add('communityModerationLog', { ...entry, at: now() });
  const notify = (uid, n) => db.add(`communityNotices/${uid}/items`, { ...n, at: now() });
  const kindOk = (kind) => { if (!COLL[kind]) throw new ModError(400, 'bad_kind'); return COLL[kind]; };
  const reasonOk = (r) => { if (!REJECT_REASONS[r]) throw new ModError(400, 'bad_reason'); return r; };

  async function item(kind, d) {
    const band = await bandOf(d.author);
    const t = await topicOf(d.topicId);
    const created = typeof d.createdAt === 'number' ? d.createdAt : now();
    const teen = band !== '18+';
    return {
      kind, id: d.id, topicId: d.topicId, topicTitle: t?.title || d.topicId, ...(d.title ? { title: d.title } : {}), text: d.text, band, createdAt: created,
      ...(teen ? { dueAt: created + TEEN_TARGET_MS, overdue: now() > created + TEEN_TARGET_MS } : {}),
    };
  }
  async function targetOf(kind, id) {
    const d = COLL[kind] ? await db.get(`${COLL[kind]}/${id}`) : null;
    return d ? { ...d, id } : null;
  }
  async function removeItem(kind, d) {
    await db.del(`${COLL[kind]}/${d.id}`);
    if (kind === 'post') {               // a removed post takes its replies + "well done"s with it
      for (const r of await db.where('communityForumReplies', 'postId', d.id)) await db.del(`communityForumReplies/${r.id}`);
      for (const k of await db.where('communityForumKudos', 'postId', d.id)) await db.del(`communityForumKudos/${k.id}`);
    }
  }

  return {
    /** The queue: held items (14–17 first by their 24-h target, then the oldest) + the open reports ('medical' first). */
    async queue() {
      const posts = await db.where(COLL.post, 'approved', false);
      const replies = await db.where(COLL.reply, 'approved', false);
      const items = [...await Promise.all(posts.map(p => item('post', p))), ...await Promise.all(replies.map(r => item('reply', r)))];
      items.sort((a, b) => ((a.band === '18+') - (b.band === '18+')) || a.createdAt - b.createdAt);
      const reports = [];
      for (const r of (await db.all('communityForumReports')).filter(x => !x.resolvedAt)) {
        const t = await targetOf(r.kind, r.targetId);
        reports.push({ id: r.id, reason: r.reason, kind: r.kind, targetId: r.targetId, createdAt: typeof r.createdAt === 'number' ? r.createdAt : null,
          target: t ? { text: t.text, ...(t.title ? { title: t.title } : {}), topicTitle: (await topicOf(t.topicId))?.title || t.topicId, approved: t.approved === true } : null });
      }
      reports.sort((a, b) => ((b.reason === 'medical') - (a.reason === 'medical')) || (a.createdAt ?? 0) - (b.createdAt ?? 0));
      const teen = items.filter(i => i.band !== '18+');
      return { items, reports, summary: { pending: items.length, teenPending: teen.length, overdue: teen.filter(i => i.overdue).length, reports: reports.length } };
    },
    /** Publish a held post / reply. */
    async approve(by, { kind, id }) {
      const coll = kindOk(kind);
      const d = await db.get(`${coll}/${id}`);
      if (!d) throw new ModError(404, 'not_found');
      if (d.approved === true) throw new ModError(409, 'already_approved');
      await db.update(`${coll}/${id}`, { approved: true, approvedAt: now(), approvedBy: by });
      await log({ action: 'approve', kind, targetId: id, topicId: d.topicId, band: await bandOf(d.author), by });
      return { ok: true };
    },
    /** Reject a held post / reply: DELETED (the text is never kept), the author told why, the decision logged. */
    async reject(by, { kind, id, reason }) {
      const coll = kindOk(kind); reasonOk(reason);
      const d = await db.get(`${coll}/${id}`);
      if (!d) throw new ModError(404, 'not_found');
      if (d.approved === true) throw new ModError(409, 'already_approved');
      await removeItem(kind, { ...d, id });
      await notify(d.author, { type: 'rejected', what: kind, topicTitle: (await topicOf(d.topicId))?.title || '', reason, reasonHe: REJECT_REASONS[reason] });
      await log({ action: 'reject', kind, targetId: id, topicId: d.topicId, band: await bandOf(d.author), reason, by });
      return { ok: true };
    },
    /** A report: dismiss it, or remove the reported item (its author told why). */
    async resolveReport(by, { id, action, reason }) {
      const r = await db.get(`communityForumReports/${id}`);
      if (!r) throw new ModError(404, 'not_found');
      if (r.resolvedAt) throw new ModError(409, 'already_resolved');
      if (!['dismiss', 'remove'].includes(action)) throw new ModError(400, 'bad_action');
      if (action === 'remove') {
        reasonOk(reason);
        const t = await targetOf(r.kind, r.targetId);
        if (t) {
          await removeItem(r.kind, t);
          await notify(t.author, { type: 'removed', what: r.kind, topicTitle: (await topicOf(t.topicId))?.title || '', reason, reasonHe: REJECT_REASONS[reason] });
        }
      }
      await db.update(`communityForumReports/${id}`, { resolvedAt: now(), resolvedBy: by, outcome: action });
      await log({ action: `report_${action}`, kind: r.kind, targetId: r.targetId, reportReason: r.reason, ...(action === 'remove' ? { reason } : {}), by });
      return { ok: true };
    },
  };
}

/** The router: the switch + the moderator gate (requireAuthStrict is in front of it in server.js). */
export function buildRouter({ getModeration, isModerator, enabled }) {
  const router = Router();
  router.use((req, res, next) => {
    if (!enabled()) return res.status(404).json({ error: 'moderation_off' });
    if (!req.uid) return res.status(401).json({ error: 'auth_required' });                 // (never a pass-through)
    if (!isModerator(req.userEmail)) return res.status(403).json({ error: 'not_moderator' });
    next();
  });
  const handle = (fn) => async (req, res) => {
    try { res.json(await fn(getModeration(), req.uid, req.body || {})); } catch (err) {
      if (err instanceof ModError) return res.status(err.status).json({ error: err.code });
      console.error('[Moderation]', req.path, err.message);
      res.status(500).json({ error: 'server_error' });
    }
  };
  router.get('/queue', handle((m) => m.queue()));
  router.post('/approve', handle((m, by, b) => m.approve(by, { kind: String(b.kind || ''), id: String(b.id || '') })));
  router.post('/reject', handle((m, by, b) => m.reject(by, { kind: String(b.kind || ''), id: String(b.id || ''), reason: String(b.reason || '') })));
  router.post('/reports/resolve', handle((m, by, b) => m.resolveReport(by, { id: String(b.id || ''), action: String(b.action || ''), reason: String(b.reason || '') })));
  return router;
}

// the real store: Firestore through the Admin SDK (initialised by server.js); timestamps → ms
const plain = (v) => (v && typeof v.toMillis === 'function' ? v.toMillis() : Array.isArray(v) ? v.map(plain)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)])) : v);
function firestoreStore() {
  const fs = admin.firestore();
  const rows = (q) => q.docs.map(d => ({ id: d.id, ...plain(d.data()) }));
  return {
    async get(p) { const d = await fs.doc(p).get(); return d.exists ? plain(d.data()) : null; },
    async update(p, data) { await fs.doc(p).set(data, { merge: true }); },
    async del(p) { await fs.doc(p).delete(); },
    async where(c, f, v) { return rows(await fs.collection(c).where(f, '==', v).limit(500).get()); },
    async all(c) { return rows(await fs.collection(c).limit(500).get()); },
    async add(c, data) { return (await fs.collection(c).add(data)).id; },
  };
}
let moderation = null;
export default buildRouter({
  getModeration: () => (moderation ||= createModeration({ db: firestoreStore() })),
  isModerator: (email) => isAdminEmail(email),
  enabled: () => process.env.COMMUNITY_MODERATION === '1',
});
