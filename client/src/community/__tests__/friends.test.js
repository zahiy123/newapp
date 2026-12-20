import { describe, it, expect } from 'vitest';
import { textBlockReason, buildMessage, newFriendCode, isFriendCode, friendshipState, buildClassificationShare, buildShare } from '../model.js';
import { progressFromWorkouts, cardPayload } from '../progress.js';
import { classify } from '../classification.js';

describe('6.2 — messages: no pain report, no file', () => {
  it('a pain score / an embedded file is blocked; ordinary training talk passes', () => {
    for (const bad of ['הכאב היום 6', 'כואב לי 7 בברך', 'pain: 8', 'PAIN 10', 'data:image/png;base64,AA']) expect(textBlockReason(bad)).not.toBeNull();
    for (const ok of ['נתאמן מחר ב-7?', 'עשיתי 3 סטים של 12', 'כל הכבוד!', 'הגב כואב לפעמים אבל הולך']) expect(textBlockReason(ok)).toBeNull();
    expect(textBlockReason('הכאב היום 6')).toContain('חלון הכאב');
    expect(buildMessage({ from: 'u', text: '   ' }).ok).toBe(false);
    expect(buildMessage({ from: 'u', text: 'x'.repeat(1001) }).ok).toBe(false);
    expect(buildMessage({ from: 'u', text: ' נתאמן? ' }).doc).toEqual({ from: 'u', text: 'נתאמן?' });
  });
  it('a card\'s text / title with a pain score is refused too', () => {
    expect(buildShare({ owner: 'u', ageBand: '18+', kind: 'progress_card', payload: { text: 'כאב 5 אבל המשכתי' } }).ok).toBe(false);
    expect(buildShare({ owner: 'u', ageBand: '18+', kind: 'progress_card', payload: { title: 'pain 9' } }).ok).toBe(false);
    expect(buildShare({ owner: 'u', ageBand: '18+', kind: 'progress_card', payload: { title: 'החודש שלי', text: 'אימון טוב!' } }).ok).toBe(true);
  });
});

describe('6.2 — friends', () => {
  it('the friend code: 6 characters without 0 / O / 1 / I / L', () => {
    let seed = 1; const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 50; i++) expect(isFriendCode(newFriendCode(rand))).toBe(true);
    expect(isFriendCode('AB0DEF')).toBe(false); expect(isFriendCode('abcdef')).toBe(false); expect(isFriendCode('ABCDE')).toBe(false);
  });
  it('the state of a friendship for me: incoming / outgoing / friends / blocked by me / blocked me', () => {
    expect(friendshipState(null, 'a')).toBe('none');
    expect(friendshipState({ status: 'pending', requestedBy: 'b' }, 'a')).toBe('incoming');
    expect(friendshipState({ status: 'pending', requestedBy: 'a' }, 'a')).toBe('outgoing');
    expect(friendshipState({ status: 'accepted' }, 'a')).toBe('friends');
    expect(friendshipState({ status: 'blocked', blockedBy: 'a' }, 'a')).toBe('blocked_by_me');
    expect(friendshipState({ status: 'blocked', blockedBy: 'b' }, 'a')).toBe('blocked_me');
  });
});

describe('6.2 — the OPTIONAL classification share (hidden by default)', () => {
  const cls = classify({ sport: 'footballAmputee', mobilityAid: 'crutches', amputationSide: 'left', amputationLevel: 'below_knee' });
  it('hidden (the default) = nothing is stored; a level stores only the key + the label', () => {
    expect(buildClassificationShare({ ageBand: '18+', cls })).toEqual({ ok: true, doc: null, errors: [] });
    expect(buildClassificationShare({ ageBand: '18+', visibility: 'hidden', cls }).doc).toBeNull();
    expect(buildClassificationShare({ ageBand: '18+', visibility: 'friend', cls }).doc).toEqual({ visibility: 'friend', key: 'football|leg|aided', label: cls.he });
  });
  it('14–17: at most a friend; "only me" is not a share level (that is hidden)', () => {
    expect(buildClassificationShare({ ageBand: '14-17', visibility: 'forum', cls }).ok).toBe(false);
    expect(buildClassificationShare({ ageBand: '14-17', visibility: 'friend', cls }).ok).toBe(true);
    expect(buildClassificationShare({ ageBand: '18+', visibility: 'only_me', cls }).ok).toBe(false);
  });
});

describe('6.2 — the progress card (from the trainee\'s own workouts, read-only)', () => {
  const day = 86400000; const now = Date.UTC(2026, 11, 20, 12);
  const w = (ago, min, q, status = 'completed') => ({ date: new Date(now - ago * day), totalDuration: min * 60, technicalQuality: q, status });
  it('minutes / workouts / accuracy over 28 days; the weeks in a row; unfinished workouts ignored', () => {
    const s = progressFromWorkouts([w(1, 40, 8.0), w(3, 35, 7.6), w(9, 45, 7.4), w(16, 30, 7.0), w(40, 50, 6.0), w(2, 20, 9, 'aborted')], { now });
    expect(s).toMatchObject({ minutes: 150, workouts: 4, periodDays: 28, accuracyPct: 75 });
    expect(s.streakWeeks).toBeGreaterThanOrEqual(3);
  });
  it('the card carries only what the member\'s sport may share — rehab: no sport / exercise names', () => {
    const s = { minutes: 100, workouts: 3, streakWeeks: 2, accuracyPct: 80, periodDays: 28 };
    expect(Object.keys(cardPayload(s, { sport: 'footballAmputee', title: 'החודש שלי' })).sort()).toEqual(['accuracyPct', 'minutes', 'periodDays', 'streakWeeks', 'title', 'workouts']);
    expect(cardPayload({ ...s, sport: 'rehab', exercises: ['x'] }, { sport: 'rehab' })).not.toHaveProperty('exercises');
    expect(buildShare({ owner: 'u', ageBand: '18+', kind: 'progress_card', sport: 'footballAmputee', payload: cardPayload(s, { sport: 'footballAmputee' }) }).doc.level).toBe('only_me');
  });
});
