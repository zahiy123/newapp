// /forum, /forum/:topicId — THE FORUM (Stage 6.3, owner 2026-12-20). A community screen behind COMMUNITY_FORUM (off);
// opened only by the community preview. Text only; never pain / medical (refused here and by the rules); 14–17: only
// the moderated minors' topics, every post / reply held for the moderator, never a classification next to the name.
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../services/firebase';
import { useAuth } from '../context/AuthContext';
import { communityOn } from './flags';
import { ageBandOf } from './model';
import { forumOn, listNotices, dismissNotice, listTopics, getTopic, listPosts, listReplies, createPost, createReply, deleteForumItem, toggleKudos, kudosOf, reportForumItem } from './api';
import { visibleTopics, canPostIn, heldFor, REPORT_REASONS, POST_MAX, REPLY_MAX, TITLE_MAX } from './forum/forum';

function Gate({ children }) {
  const { userProfile } = useAuth();
  if (!communityOn()) return <div dir="rtl" className="max-w-2xl mx-auto p-4 text-sm">הקהילה כבויה.</div>;
  if (!forumOn()) return <div dir="rtl" className="max-w-2xl mx-auto p-4 text-sm">הפורום כבוי (המתג COMMUNITY_FORUM כבוי). <Link to="/community" className="underline">לקהילה</Link></div>;
  if (!ageBandOf(userProfile?.age)) return <div dir="rtl" className="max-w-2xl mx-auto p-4 text-sm">הקהילה פתוחה מגיל 14 ומעלה.</div>;
  return children;
}
const banner = <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">שלב 6.3, תצוגה מקדימה בלבד: הפורום. טקסט בלבד, בלי כאב ומידע רפואי. המתג כבוי באתר.</div>;

export function ForumTopics() {
  const { userProfile } = useAuth();
  const band = ageBandOf(userProfile?.age);
  const { user } = useAuth();
  const [topics, setTopics] = useState([]);
  const [notices, setNotices] = useState([]);
  useEffect(() => {
    if (!forumOn() || !band) return;
    listTopics().then(setTopics).catch(() => {});
    if (user?.uid) listNotices(user.uid).then(setNotices).catch(() => {});      // the moderator's notices to ME (never the text)
  }, [band, user?.uid]);
  const dismiss = async (id) => { await dismissNotice(user.uid, id); setNotices(n => n.filter(x => x.id !== id)); };
  return (
    <Gate>
      <div dir="rtl" className="max-w-2xl mx-auto p-4 space-y-4 text-gray-900">
        {banner}
        <h1 className="text-xl font-bold">הפורום</h1>
        {notices.map(n => (
          <div key={n.id} className="rounded-lg border p-3 text-sm space-y-2">
            <div>📣 הודעה מהמנחה: {n.what === 'reply' ? 'התגובה' : 'הפוסט'} שלך{n.topicTitle ? ` בנושא "${n.topicTitle}"` : ''} {n.what === 'reply' ? (n.type === 'removed' ? 'הוסרה' : 'לא אושרה') : (n.type === 'removed' ? 'הוסר' : 'לא אושר')}. הסיבה: {n.reasonHe}.</div>
            <div className="text-gray-600">אפשר לכתוב שוב בלי החלק הזה.</div>
            <button type="button" onClick={() => dismiss(n.id)} className="rounded border px-4 py-2 text-sm">הבנתי</button>
          </div>
        ))}
        {band === '14-17' && <div className="rounded-lg border p-3 text-sm">בגיל 14–17 רואים וכותבים רק בנושאים המפוקחים לנוער. כל פוסט מתפרסם אחרי אישור המנחה.</div>}
        {visibleTopics(topics, band).map(t => (
          <Link key={t.id} to={`/forum/${t.id}`} className="block rounded-lg border p-3 text-sm">
            <b>{t.title}</b>{t.about ? <div className="text-gray-600">{t.about}</div> : null}
            {t.moderated ? <div className="text-gray-600">נושא מפוקח: פוסטים מתפרסמים אחרי אישור</div> : null}
          </Link>
        ))}
        <Link to="/community" className="text-sm underline">← חזרה לקהילה</Link>
      </div>
    </Gate>
  );
}

function Report({ onSend }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('offensive');
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="rounded border px-4 py-2 text-sm">דווח</button>;
  return (
    <span className="flex gap-2">
      <select aria-label="סיבת הדיווח" value={reason} onChange={e => setReason(e.target.value)} className="mt-1 w-full rounded border px-2 py-1.5">
        {Object.entries(REPORT_REASONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <button type="button" onClick={() => { onSend(reason); setOpen(false); }} className="rounded border px-4 py-2 text-sm">שלח דיווח</button>
    </span>
  );
}

function Post({ post, topic, uid, band, onChange, setMsg }) {
  const [replies, setReplies] = useState([]);
  const [kudos, setKudos] = useState({ count: 0, mine: false });
  const [text, setText] = useState('');
  const load = useCallback(() => {
    if (post.approved !== true) return;
    listReplies(uid, post.id, band).then(setReplies).catch(() => {});
    kudosOf(uid, post.id).then(setKudos).catch(() => {});
  }, [uid, post.id, post.approved, band]);
  useEffect(() => { Promise.resolve().then(load); }, [load]);
  async function reply() {
    const r = await createReply(uid, { post, topic, band, text });
    if (!r.ok) { setMsg(r.reason); return; }
    setText(''); setMsg(r.held ? 'התגובה נשלחה ותתפרסם אחרי אישור המנחה' : 'התגובה פורסמה'); load();
  }
  const report = async (kind, id, reason) => { const r = await reportForumItem(uid, kind, id, reason); setMsg(r.ok ? 'הדיווח נשלח למנחה' : r.reason); };
  return (
    <div className="rounded-lg border p-3 text-sm space-y-2">
      <div><b>{post.authorName}</b>{post.classLabel ? <span className="text-gray-600"> · {post.classLabel}</span> : null}</div>
      {post.title && <div className="font-bold">{post.title}</div>}
      <div>{post.text}</div>
      {post.approved !== true && <div className="text-gray-600">ממתין לאישור המנחה (רק אתה רואה את זה כרגע)</div>}
      <div className="flex gap-2">
        {post.approved === true && <button type="button" onClick={async () => setKudos(await toggleKudos(uid, post.id))} className={kudos.mine ? 'rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white' : 'rounded border px-4 py-2 text-sm'}>👏 כל הכבוד{kudos.count ? ` · ${kudos.count}` : ''}</button>}
        {post.author === uid
          ? <button type="button" onClick={async () => { await deleteForumItem('post', post.id); onChange(); }} className="rounded border px-4 py-2 text-sm">מחק</button>
          : <Report onSend={(r) => report('post', post.id, r)} />}
      </div>
      {replies.map(r => (
        <div key={r.id} className="rounded-lg border p-3 text-sm">
          <b>{r.authorName}</b>: {r.text}{r.approved !== true ? <span className="text-gray-600"> · ממתין לאישור</span> : null}
          <div className="flex gap-2">
            {r.author === uid
              ? <button type="button" onClick={async () => { await deleteForumItem('reply', r.id); load(); }} className="rounded border px-4 py-2 text-sm">מחק</button>
              : <Report onSend={(x) => report('reply', r.id, x)} />}
          </div>
        </div>
      ))}
      {post.approved === true && canPostIn(topic, band) && (
        <div className="flex gap-2">
          <input aria-label="תגובה" value={text} maxLength={REPLY_MAX} onChange={e => setText(e.target.value)} className="mt-1 w-full rounded border px-2 py-1.5" />
          <button type="button" disabled={!text.trim()} onClick={reply} className="rounded border px-4 py-2 text-sm">הגב</button>
        </div>
      )}
    </div>
  );
}

export function ForumTopic() {
  const { topicId } = useParams();
  const { user, userProfile } = useAuth();
  const uid = user?.uid;
  const band = ageBandOf(userProfile?.age);
  const [topic, setTopic] = useState(null);
  const [posts, setPosts] = useState([]);
  const [canShowClass, setCanShowClass] = useState(false);
  const [form, setForm] = useState({ title: '', text: '', showClass: false });
  const [msg, setMsg] = useState('');
  const load = useCallback(() => listPosts(uid, topicId, band).then(setPosts).catch(() => {}), [uid, topicId, band]);
  useEffect(() => {
    if (!forumOn() || !band || !uid) return;
    getTopic(topicId).then(setTopic).catch(() => {});
    Promise.resolve().then(load);
    // my classification can sit next to my post only if I (an adult) share it at the forum level (6.2)
    if (band === '18+') getDoc(doc(db, 'communityClassifications', uid)).then(s => setCanShowClass(s.exists() && s.data().visibility === 'forum')).catch(() => {});
  }, [topicId, band, uid, load]);

  async function send() {
    setMsg('');
    const r = await createPost(uid, { topic, band, title: form.title, text: form.text, showClass: form.showClass });
    if (!r.ok) { setMsg(r.reason); return; }
    setForm({ title: '', text: '', showClass: false }); setMsg(r.held ? 'הפוסט נשלח ויתפרסם אחרי אישור המנחה' : 'הפוסט פורסם'); load();
  }
  const topicOpen = topic && visibleTopics([topic], band).length > 0;
  return (
    <Gate>
      <div dir="rtl" className="max-w-2xl mx-auto p-4 space-y-4 text-gray-900">
        {banner}
        {!topic ? <div className="text-sm">טוען…</div> : !topicOpen ? <div className="rounded-lg border p-3 text-sm">הנושא הזה לא פתוח בגיל 14–17.</div> : (
          <>
            <h1 className="text-xl font-bold">{topic.title}</h1>
            {msg && <div className="rounded-lg border p-3 text-sm">{msg}</div>}
            {canPostIn(topic, band) && (
              <div className="rounded-lg border p-3 text-sm space-y-2">
                <h2 className="font-bold">פוסט חדש</h2>
                <label htmlFor="f-title" className="block">כותרת (לא חובה)<input id="f-title" value={form.title} maxLength={TITLE_MAX} onChange={e => setForm(x => ({ ...x, title: e.target.value }))} className="mt-1 w-full rounded border px-2 py-1.5" /></label>
                <label htmlFor="f-text" className="block">מה תרצה לשתף או לשאול?<textarea id="f-text" value={form.text} maxLength={POST_MAX} rows={4} onChange={e => setForm(x => ({ ...x, text: e.target.value }))} className="mt-1 w-full rounded border px-2 py-1.5" /></label>
                {band === '18+' && (canShowClass
                  ? <label htmlFor="f-class" className="block"><input id="f-class" type="checkbox" checked={form.showClass} onChange={e => setForm(x => ({ ...x, showClass: e.target.checked }))} /> הצג את הסיווג שלי ליד הפוסט</label>
                  : <div className="text-gray-600">הסיווג שלך לא מוצג בפורום (אפשר לשתף אותו בדף הקהילה ברמת "הפורום").</div>)}
                <button type="button" disabled={!form.text.trim()} onClick={send} className="rounded bg-gray-900 px-4 py-2 text-sm font-bold text-white">פרסם</button>
                <div className="text-gray-600">טקסט בלבד. לא כותבים כאב, מגבלות של המטפל, אבחנות או תרופות.{heldFor(topic, band) ? ' הפוסט יתפרסם אחרי אישור המנחה.' : ''}</div>
              </div>
            )}
            {posts.length ? posts.map(p => <Post key={p.id} post={p} topic={topic} uid={uid} band={band} onChange={load} setMsg={setMsg} />) : <div className="text-sm text-gray-600">עוד אין פוסטים בנושא הזה.</div>}
          </>
        )}
        <Link to="/forum" className="text-sm underline">← כל הנושאים</Link>
      </div>
    </Gate>
  );
}
