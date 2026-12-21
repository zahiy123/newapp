import { describe, it, expect } from 'vitest';
import * as ROOM from '../room/room.js';
import { MAX_MEMBERS, MAX_VIDEO, PRESENT_MS, buildRoom, joinProblem, isPresent, videoMembers, myLinks, pairCode, myState, presenceHe, ordered, sportOptions, sportsShare } from '../room/room.js';
import { COMMUNITY_FLAGS } from '../flags.js';

const NOW = Date.UTC(2026, 11, 21, 12);
const FRIENDS = { h: ['a', 'b', 'c', 'teen'], a: ['h', 'b', 'c', 'teen'], b: ['h', 'a', 'c'], c: ['h', 'a', 'b'], teen: ['h', 'a'] };
const fw = (u) => (m) => m === u || (FRIENDS[u] || []).includes(m);
const base = { host: 'h', invited: ['a'], friendsOfHost: FRIENDS.h, sport: 'footballAmputee', goal: 'strength' };

describe('6.6 v2 — the room: up to 4, the sport + the goal before the start', () => {
  it('the switch stays OFF in the app (CO_TRAINING covers 6.5 + 6.6)', () => { expect(COMMUNITY_FLAGS.CO_TRAINING).toBe(false); });
  it('the room is for up to 4 — and everyone has a window (video)', () => {
    expect(MAX_MEMBERS).toBe(4); expect(MAX_VIDEO).toBe(4);
    expect(videoMembers({ members: ['h', 'a', 'b', 'c'] })).toEqual(['h', 'a', 'b', 'c']);
  });
  it('opening: the host + 1–3 accepted friends + the SPORT + the GOAL (chosen before the start)', () => {
    expect(buildRoom({ ...base, invited: ['a', 'b'] })).toEqual({ ok: true, doc: { host: 'h', members: ['h'], invited: ['a', 'b'], status: 'lobby', sport: 'footballAmputee', goal: 'strength', mode: 'group' } });
    expect(buildRoom({ ...base, mode: 'pair', invited: ['a', 'b'] }).reason).toContain('חבר אחד');   // a pair: one friend
    expect(buildRoom({ ...base, mode: 'pair' }).doc.mode).toBe('pair');
    expect(buildRoom({ ...base, invited: ['a', 'b', 'c', 'teen'] }).ok).toBe(false);          // 4 invited
    expect(buildRoom({ ...base, invited: ['stranger'] }).reason).toContain('חברים מאושרים');
    expect(buildRoom({ ...base, sport: 'chess' }).reason).toContain('ענף');
    expect(buildRoom({ ...base, goal: '' }).reason).toContain('מטרה');
  });
  it('the sport: the host\'s own + the ones the sport modes say share a workout with it (both ways)', () => {
    expect(sportOptions('footballAmputee')).toEqual(['footballAmputee', 'football', 'fitness']);
    expect(sportOptions('basketballWheelchair')).toEqual(['basketballWheelchair', 'tennisWheelchair']);
    expect(sportsShare('footballAmputee', 'football')).toBe(true);
    expect(sportsShare('footballAmputee', 'basketballWheelchair')).toBe(false);
  });
  it('joining: invited, open, not full, the sport shares the room\'s, the goal builds for the joiner\'s body, a friend of EVERY member', () => {
    const r = { code: '424242', host: 'h', members: ['h', 'a'], invited: ['a', 'b', 'teen', 'x'], status: 'lobby', sport: 'footballAmputee', goal: 'strength' };
    const ok = { mySport: 'football', myGoals: ['strength', 'power'] };
    expect(joinProblem(r, 'teen', fw('teen'), ok)).toBeNull();
    expect(joinProblem({ ...r, members: ['h', 'a', 'teen'] }, 'b', fw('b'), ok)).toContain('חברים של כולם');   // not the minor's friend
    expect(joinProblem(r, 'b', fw('b'), { mySport: 'basketballWheelchair', myGoals: ['strength'] })).toContain('לא חולק');
    expect(joinProblem(r, 'b', fw('b'), { mySport: 'football', myGoals: ['speed'] })).toContain('מטרת החדר');
    expect(joinProblem(r, 'c', fw('c'), ok)).toContain('לא הוזמנת');
    expect(joinProblem({ ...r, members: ['h', 'a', 'b', 'c'], invited: ['a', 'b', 'c', 'z'] }, 'z', () => true, ok)).toContain(String(MAX_MEMBERS));
    expect(joinProblem({ ...r, status: 'done' }, 'b', fw('b'), ok)).toContain('נסגר');
  });
});

describe('6.6 v2 — video: everyone, direct pairs', () => {
  const room = { code: '424242', members: ['h', 'a', 'b', 'c'] };
  it('my links: me ↔ each other member (at most 3); the smaller uid leads; the pair code the same on both sides', () => {
    const mine = myLinks(room, 'a');
    expect(mine.map(l => [l.partner, l.role])).toEqual([['h', 'leader'], ['b', 'leader'], ['c', 'leader']]);
    expect(myLinks(room, 'h').find(l => l.partner === 'a').role).toBe('partner');
    expect(myLinks(room, 'h').find(l => l.partner === 'a').code).toBe(mine.find(l => l.partner === 'h').code);
    expect(mine.every(l => /^[0-9]{6}$/.test(l.code))).toBe(true);
    expect(myLinks(room, 'c')).toHaveLength(3);                                         // the 4th member has video too
    expect(pairCode('424242', 'a', 'b')).not.toBe(pairCode('424243', 'a', 'b'));
  });
});

describe('6.6 v2 — presence; NO shared counter: each counts his own', () => {
  const states = { h: { reps: 4, lastSeen: NOW - 5000 }, a: { reps: 9, lastSeen: NOW - PRESENT_MS - 1 }, b: {} };
  it('presence by the last-seen time', () => {
    expect(isPresent(states.h, NOW)).toBe(true); expect(isPresent(states.a, NOW)).toBe(false); expect(isPresent(states.b, NOW)).toBe(false);
    expect(presenceHe({ members: ['h', 'a', 'b'] }, states, NOW)).toBe('1 מתוך 3 מחוברים');
    expect(ordered({ members: ['h', 'a'] }, states).map(m => [m.uid, m.order, m.reps])).toEqual([['h', 0, 4], ['a', 1, 9]]);
  });
  it('the shared counter / challenge are gone', () => {
    for (const k of ['groupTotals', 'challengeProgress', 'buildChallenge', 'CHALLENGES', 'roomGoals']) expect(ROOM[k], k).toBeUndefined();
  });
  it('MY state: only my own progress — no totals, no goals list; a pause has no reason; never pain / medical', () => {
    const s = myState({ name: 'דני', reps: 5, step: 2, total: 40, activeSec: 300, goals: ['x'], paused: 'pain', painLevel: 7, reason: 'pain', cap: 'א'.repeat(300) });
    expect(Object.keys(s).sort()).toEqual(['cap', 'name', 'paused', 'reps', 'step']);
    expect(s.paused).toBe(true); expect(s.cap).toHaveLength(200);
  });
});
