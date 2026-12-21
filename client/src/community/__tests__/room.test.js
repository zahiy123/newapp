import { describe, it, expect } from 'vitest';
import { MAX_MEMBERS, MAX_VIDEO, PRESENT_MS, buildRoom, joinProblem, isPresent, videoMembers, myLinks, pairCode, groupTotals, challengeProgress,
  buildChallenge, roomGoals, myState, presenceHe, ordered } from '../room/room.js';
import { COMMUNITY_FLAGS } from '../flags.js';

const NOW = Date.UTC(2026, 11, 21, 12);
const FRIENDS = { h: ['a', 'b', 'c', 'd', 'e', 'teen'], a: ['h', 'b', 'c', 'd', 'e', 'teen'], b: ['h', 'a', 'c', 'd', 'e'], c: ['h', 'a', 'b', 'd', 'e'], d: ['h', 'a', 'b', 'c', 'e'], e: ['h', 'a', 'b', 'c', 'd'], teen: ['h', 'a'] };
const fw = (u) => (m) => m === u || (FRIENDS[u] || []).includes(m);

describe('6.6 — the room: who', () => {
  it('the switch stays OFF in the app (CO_TRAINING covers 6.5 + 6.6)', () => { expect(COMMUNITY_FLAGS.CO_TRAINING).toBe(false); });
  it('the host invites 1–5 of his ACCEPTED friends', () => {
    expect(buildRoom({ host: 'h', invited: ['a', 'b'], friendsOfHost: FRIENDS.h })).toEqual({ ok: true, doc: { host: 'h', members: ['h'], invited: ['a', 'b'], status: 'lobby' } });
    expect(buildRoom({ host: 'h', invited: [], friendsOfHost: FRIENDS.h }).ok).toBe(false);
    expect(buildRoom({ host: 'h', invited: ['a', 'stranger'], friendsOfHost: FRIENDS.h }).reason).toContain('חברים מאושרים');
    expect(buildRoom({ host: 'h', invited: ['a', 'b', 'c', 'd', 'e', 'teen'], friendsOfHost: FRIENDS.h }).ok).toBe(false);
  });
  it('a member joins only as a friend of EVERY member (protects the 14–17: a stranger to him cannot come in); full at 6', () => {
    const r = { code: '424242', host: 'h', members: ['h', 'a'], invited: ['a', 'b', 'teen', 'x'], status: 'lobby' };
    expect(joinProblem(r, 'teen', fw('teen'))).toBeNull();                          // friends of h + a
    const withTeen = { ...r, members: ['h', 'a', 'teen'] };
    expect(joinProblem(withTeen, 'b', fw('b'))).toContain('חברים של כולם');          // b is not the minor's friend
    expect(joinProblem(r, 'x', fw('x'))).toBeTruthy();                                // not a's friend
    expect(joinProblem(r, 'c', fw('c'))).toContain('לא הוזמנת');
    expect(joinProblem({ ...r, members: ['h', 'a', 'b', 'c', 'd', 'e'], invited: ['a', 'b', 'c', 'd', 'e', 'z'] }, 'z', () => true)).toContain(String(MAX_MEMBERS));
    expect(joinProblem({ ...r, status: 'done' }, 'b', fw('b'))).toContain('נסגר');
  });
});

describe('6.6 — video: small, for the first 4 only, as direct pairs', () => {
  const room = { code: '424242', members: ['h', 'a', 'b', 'c', 'd', 'e'] };
  it('the first 4 members have video; 5–6 do not', () => {
    expect(videoMembers(room)).toEqual(['h', 'a', 'b', 'c']);
    expect(MAX_VIDEO).toBe(4);
  });
  it('my links: me ↔ each other video member (at most 3); the smaller uid leads; the pair code the same on both sides', () => {
    const mine = myLinks(room, 'a');
    expect(mine.map(l => [l.partner, l.role])).toEqual([['h', 'leader'], ['b', 'leader'], ['c', 'leader']]);
    expect(myLinks(room, 'h').find(l => l.partner === 'a').role).toBe('partner');
    expect(myLinks(room, 'h').find(l => l.partner === 'a').code).toBe(mine.find(l => l.partner === 'h').code);
    expect(mine.every(l => /^[0-9]{6}$/.test(l.code))).toBe(true);
    expect(myLinks(room, 'e')).toEqual([]);                                          // member 6: no video
    expect(pairCode('424242', 'a', 'b')).not.toBe(pairCode('424243', 'a', 'b'));
  });
});

describe('6.6 — the presence board, the group counter, the co-operative challenge', () => {
  const states = { h: { total: 40, activeSec: 300, lastSeen: NOW - 5000 }, a: { total: 25, activeSec: 250, lastSeen: NOW - PRESENT_MS - 1 }, b: { total: 0, activeSec: 70 } };
  it('presence by the last-seen time', () => {
    expect(isPresent(states.h, NOW)).toBe(true); expect(isPresent(states.a, NOW)).toBe(false); expect(isPresent(states.b, NOW)).toBe(false);
    expect(presenceHe({ members: ['h', 'a', 'b'] }, states, NOW)).toBe('1 מתוך 3 מחוברים');
    expect(ordered({ members: ['h', 'a'] }, states).map(m => [m.uid, m.order, m.total])).toEqual([['h', 0, 40], ['a', 1, 25]]);
  });
  it('the group counter adds everyone; the challenge is a SHARED target (never a ranking)', () => {
    expect(groupTotals(states)).toEqual({ reps: 65, minutes: 10 });
    expect(challengeProgress({ type: 'reps', target: 100 }, states)).toEqual({ have: 65, target: 100, unit: 'חזרות', pct: 65, done: false });
    expect(challengeProgress({ type: 'minutes', target: 10 }, states)).toMatchObject({ have: 10, pct: 100, done: true });
    expect(buildChallenge('reps', 100).ok).toBe(true);
    expect(buildChallenge('fastest', 5).ok).toBe(false);
    expect(buildChallenge('reps', 77).ok).toBe(false);
  });
  it('the room goal = the goals EVERY member can train (each one\'s catalog list); until all sent theirs → none', () => {
    expect(roomGoals({ h: { goals: ['strength', 'power', 'mobility'] }, a: { goals: ['power', 'strength'] } }, ['h', 'a'])).toEqual(['strength', 'power']);
    expect(roomGoals({ h: { goals: ['strength'] } }, ['h', 'a'])).toEqual([]);
  });
  it('MY state carries only the whitelisted fields — a pause has no reason, never pain / medical', () => {
    const s = myState({ name: 'דני', reps: 5, total: 40, paused: 'pain', painLevel: 7, physio: 'x', reason: 'pain', cap: 'א'.repeat(300) });
    expect(Object.keys(s).sort()).toEqual(['cap', 'name', 'paused', 'reps', 'total']);
    expect(s.paused).toBe(true); expect(s.cap).toHaveLength(200);
  });
});
