import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { forumTextProblem, buildPost, buildReply, buildReport, canPostIn, visibleTopics, heldFor, classLabelFor, isOffensive, MOD_REASONS, dueHe, MEDICAL_SRC, MEDIA_SRC, OFFENSIVE_SRC, POST_MAX } from '../forum/forum.js';
import { COMMUNITY_FLAGS } from '../flags.js';

const OPEN = { id: 'general', moderated: false, minorsAllowed: false };
const REHAB = { id: 'rehab', moderated: true, minorsAllowed: false };
const YOUTH = { id: 'youth', moderated: true, minorsAllowed: true };
const ADULT = { author: 'noa', authorName: 'נועה', band: '18+' };
const TEEN = { author: 'yossi', authorName: 'יוסי', band: '14-17' };

describe('6.3 — the switch', () => {
  it('the app\'s forum switch (and SESSIONS) stay OFF', () => {
    expect(COMMUNITY_FLAGS.COMMUNITY_FORUM).toBe(false);
    expect(COMMUNITY_FLAGS.SESSIONS).toBe(false);
  });
});

describe('6.3 — text only, never pain / medical', () => {
  it('refuses a personal pain report, physio limits, a diagnosis, surgery, medication (Hebrew + English)', () => {
    for (const t of ['כואב לי בגדם אחרי האימון', 'יש לי כאב בגב', 'הפיזיותרפיסט שלי אמר לא לרוץ', 'המגבלות שלי הן כיפוף עד 90', 'אסור לי לכופף את הברך',
      'אובחנתי עם דלקת', 'עברתי ניתוח בחודש שעבר', 'אני לוקחת תרופות', 'My physio said no', 'it hurts after the game', 'I am in pain']) {
      expect(forumTextProblem(t), t).toContain('רפואי');
    }
    expect(forumTextProblem('כאב 7 היום')).toContain('כאב');                          // a pain score (6.2's rule)
  });
  it('refuses files, images, HTML and embedded data', () => {
    for (const t of ['תראו https://x.com/a/photo.jpg', 'הסרטון: https://x.com/v.mp4', 'המסמך https://x.com/a.pdf', '<img src=x>', '<b>שלום</b>', 'data:image/png;base64,AAAA']) {
      expect(forumTextProblem(t), t).toBeTruthy();
    }
  });
  it('lets ordinary sport talk through (questions, tips, a normal link)', () => {
    for (const t of ['איך מחזקים את רגל הבעיטה?', 'טיפ: חימום של 10 דקות לפני משחק', 'איך נמנעים מכאבי גב באימון כוח?', 'מי מגיע בשבת? https://example.com/schedule', 'הקביים שלי חדשים']) {
      expect(forumTextProblem(t), t).toBeNull();
    }
    expect(forumTextProblem('')).toBeTruthy();
    expect(forumTextProblem('א'.repeat(POST_MAX + 1))).toContain(String(POST_MAX));
  });
  it('the database rules carry the SAME patterns, verbatim (the app and the rules cannot drift)', () => {
    const rules = readFileSync(new URL('../firestore.community.rules', import.meta.url), 'utf8');
    expect(rules).toContain(`'(?s).*(${MEDICAL_SRC}).*'`);
    expect(rules).toContain(`'(?s).*(${MEDIA_SRC}).*'`);
  });
});

describe('6.3 — the offensive-language filter (the same safety layer)', () => {
  it('refuses curses, insults and slurs — Hebrew (with a prefix letter) and English (any case)', () => {
    for (const t of ['אתה מפגר', 'איזה דביל', 'יא בן זונה', 'כוס אמק של המשחק', 'לך תזדיין', 'והמניאק הזה', 'נכה מסכן אחד', 'סתום תפה כבר', 'לך תמות',
      'this is FUCKING hard', 'what a Bitch', 'you retard', 'go die', 'stupid cripple', 'kys', 'f*ck this']) {
      expect(isOffensive(t), t).toBe(true);
      expect(forumTextProblem(t), t).toContain('השפה');
    }
  });
  it('does NOT catch ordinary words that contain or resemble them (whole words only)', () => {
    for (const t of ['שיעור התמותה ירד', 'כוס מים לפני האימון', 'הקביים שלי חדשים', 'מפגש קבוצתי בשבת', 'תמונת מצב של העונה', 'דבלין', 'זונאר',
      'shitake mushrooms', 'Scunthorpe United', 'class assessment', 'the cocktail', 'a fagot of wood is fine?', 'idiomatic', 'cripples' + 'xyz']) {
      expect(isOffensive(t), t).toBe(false);
    }
  });
  it('the rules carry the SAME pattern verbatim, on the lower-cased text', () => {
    const rules = readFileSync(new URL('../firestore.community.rules', import.meta.url), 'utf8');
    expect(rules).toContain(`!t.lower().matches('(?s).*(${OFFENSIVE_SRC}).*')`);
    expect(OFFENSIVE_SRC).not.toContain(String.fromCharCode(92));      // no backslash (copied verbatim)
  });
  it('a post / title / reply with offensive language is refused', () => {
    expect(buildPost({ ...ADULT, topicId: 'general', topic: OPEN, text: 'אתה מפגר' }).ok).toBe(false);
    expect(buildPost({ ...ADULT, topicId: 'general', topic: OPEN, title: 'what the fuck', text: 'שאלה' }).ok).toBe(false);
    expect(buildReply({ ...ADULT, post: { id: 'p', topicId: 'general', approved: true, minorsOk: false }, postId: 'p', topic: OPEN, text: 'דביל' }).ok).toBe(false);
  });
});

describe('6.3 — 14–17 limits + moderation', () => {
  it('a minor sees and writes only in moderated topics open to minors; an adult everywhere', () => {
    expect(visibleTopics([OPEN, REHAB, YOUTH], '14-17').map(t => t.id)).toEqual(['youth']);
    expect(visibleTopics([OPEN, REHAB, YOUTH], '18+')).toHaveLength(3);
    expect([canPostIn(OPEN, '14-17'), canPostIn(REHAB, '14-17'), canPostIn(YOUTH, '14-17')]).toEqual([false, false, true]);
    expect(canPostIn(OPEN, null)).toBe(false);
  });
  it('held for the moderator: a minor always; anyone in a moderated topic; an adult in an open topic → published', () => {
    expect([heldFor(OPEN, '18+'), heldFor(REHAB, '18+'), heldFor(YOUTH, '14-17')]).toEqual([false, true, true]);
    expect(buildPost({ ...ADULT, topicId: 'general', topic: OPEN, text: 'שלום' }).doc).toMatchObject({ approved: true, minorsOk: false });
    expect(buildPost({ ...ADULT, topicId: 'rehab', topic: REHAB, text: 'שלום' }).doc.approved).toBe(false);
    expect(buildPost({ ...TEEN, topicId: 'youth', topic: YOUTH, text: 'היי' }).doc).toMatchObject({ approved: false, minorsOk: true });
    expect(buildPost({ ...TEEN, topicId: 'general', topic: OPEN, text: 'היי' }).reason).toContain('14–17');
  });
  it('the classification next to a post: only an adult who shares it at the forum level and asks; never a minor', () => {
    const share = { visibility: 'forum', label: 'כדורגל קטועים · קטיעת רגל שמאל' };
    expect(classLabelFor({ band: '18+', classShare: share, show: true })).toBe(share.label);
    expect(classLabelFor({ band: '18+', classShare: share, show: false })).toBeNull();
    expect(classLabelFor({ band: '18+', classShare: { ...share, visibility: 'friend' }, show: true })).toBeNull();
    expect(classLabelFor({ band: '14-17', classShare: share, show: true })).toBeNull();
    expect(buildPost({ ...TEEN, topicId: 'youth', topic: YOUTH, text: 'היי', classShare: share, showClass: true }).doc).not.toHaveProperty('classLabel');
    expect(buildPost({ ...ADULT, topicId: 'general', topic: OPEN, text: 'שלום', classShare: share, showClass: true }).doc.classLabel).toBe(share.label);
  });
  it('a post / title with medical content is refused; no unknown field is ever written', () => {
    expect(buildPost({ ...ADULT, topicId: 'general', topic: OPEN, title: 'הפיזיו שלי', text: 'שאלה' }).ok).toBe(false);
    expect(Object.keys(buildPost({ ...ADULT, topicId: 'general', topic: OPEN, title: 'שאלה', text: 'שלום' }).doc).sort())
      .toEqual(['approved', 'author', 'authorName', 'minorsOk', 'text', 'title', 'topicId']);
  });
});

describe('6.3 — replies + reports', () => {
  const post = { id: 'p1', topicId: 'youth', approved: true, minorsOk: true };
  it('a reply only to an approved post, in the post\'s topic, with the same minors flag; held as the post would be', () => {
    expect(buildReply({ ...TEEN, post, postId: 'p1', topic: YOUTH, text: 'גם אני' }).doc).toMatchObject({ postId: 'p1', topicId: 'youth', approved: false, minorsOk: true });
    expect(buildReply({ ...ADULT, post: { ...post, approved: false }, postId: 'p1', topic: YOUTH, text: 'x' }).ok).toBe(false);
    expect(buildReply({ ...TEEN, post: { ...post, topicId: 'general', minorsOk: false }, postId: 'p1', topic: OPEN, text: 'x' }).ok).toBe(false);
    expect(buildReply({ ...ADULT, post, postId: 'p1', topic: YOUTH, text: 'כואב לי גם' }).ok).toBe(false);
  });
  it('a report: a known reason and target only', () => {
    expect(buildReport({ reporter: 'noa', kind: 'post', targetId: 'p1', reason: 'medical' }).ok).toBe(true);
    expect(buildReport({ reporter: 'noa', kind: 'user', targetId: 'p1', reason: 'medical' }).ok).toBe(false);
    expect(buildReport({ reporter: 'noa', kind: 'post', targetId: 'p1', reason: 'boring' }).ok).toBe(false);
  });
});

describe('6.3 — the moderator (the server decides; this side only shows)', () => {
  it('the client rejection reasons = the server REJECT_REASONS (keys + Hebrew)', () => {
    const server = readFileSync(new URL('../../../../server/routes/communityModeration.js', import.meta.url), 'utf8');
    const start = server.indexOf('REJECT_REASONS = Object.freeze({');
    const block = server.slice(start, server.indexOf('});', start));
    const pairs = [...block.matchAll(/([a-z_]+): '([^']+)'/g)].map(m => [m[1], m[2]]);
    expect(Object.fromEntries(pairs)).toEqual(MOD_REASONS);
  });
  it('the 24-hour target in Hebrew', () => {
    const now = Date.UTC(2026, 11, 21, 12);
    expect(dueHe(now + 5 * 3600000, now)).toBe('נשארו 5 שעות ליעד');
    expect(dueHe(now - 2 * 3600000, now)).toBe('באיחור של 2 שעות מיעד ה-24 שעות');
  });
  it('the moderator switch stays OFF in the app', () => {
    expect(COMMUNITY_FLAGS.MODERATION).toBe(false);
  });
});
