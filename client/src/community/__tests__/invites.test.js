import { describe, it, expect } from 'vitest';
import { buildInvite, respond, applyChanges, actionsFor, slotProblem, overlapsWith, remindersFor, untilHe, STATUS, MAX_COUNTERS } from '../sessions/invite.js';
import { toIcs, foldLine, icsText, icsTime, nameAllowed } from '../sessions/calendar.js';

const NOW = Date.UTC(2026, 11, 20, 10, 0);
const H = 3600000;
const base = { from: 'dani', to: 'yossi', friendState: 'friends', start: NOW + 26 * H, minutes: 45, tz: 'Asia/Jerusalem', sport: 'footballAmputee' };
const mk = (over = {}) => ({ id: 'i1', ...buildInvite({ ...base, ...over }, NOW).doc });

describe('6.4 — an invitation: only to an ACCEPTED friend, a sane time, nothing medical', () => {
  it('a valid invitation → proposed, the friend\'s turn, round 0; only the whitelisted fields', () => {
    const r = buildInvite({ ...base, note: 'נעשה כוח?' }, NOW);
    expect(r.ok).toBe(true);
    expect(r.doc).toEqual({ from: 'dani', to: 'yossi', status: 'proposed', turn: 'yossi', rounds: 0, start: base.start, minutes: 45, tz: 'Asia/Jerusalem', kind: 'co_training', sport: 'footballAmputee', note: 'נעשה כוח?', lastBy: 'dani' });
  });
  it('not a friend / pending / blocked / myself → refused', () => {
    for (const s of ['pending_in', 'pending_out', 'blocked', 'none', undefined]) expect(buildInvite({ ...base, friendState: s }, NOW).ok).toBe(false);
    expect(buildInvite({ ...base, to: 'dani' }, NOW).ok).toBe(false);
  });
  it('the time: ≥ 5 minutes ahead, ≤ 90 days, 15–120 minutes, a time zone', () => {
    expect(slotProblem({ start: NOW + 60000, minutes: 45, tz: 'UTC' }, NOW)).toContain('5 דקות');
    expect(slotProblem({ start: NOW + 91 * 24 * H, minutes: 45, tz: 'UTC' }, NOW)).toContain('90');
    expect(slotProblem({ start: NOW + H, minutes: 10, tz: 'UTC' }, NOW)).toContain('15');
    expect(slotProblem({ start: NOW + H, minutes: 45, tz: '' }, NOW)).toBeTruthy();
    expect(slotProblem({ start: NOW + H, minutes: 45, tz: 'UTC' }, NOW)).toBeNull();
  });
  it('the note never carries a pain score or a file', () => {
    expect(buildInvite({ ...base, note: 'כואב לי 7 בברך' }, NOW).reason).toContain('כאב');
    expect(buildInvite({ ...base, note: 'data:image/png;base64,AAA' }, NOW).ok).toBe(false);
    expect(buildInvite({ ...base, note: '   ' }, NOW).doc.note).toBeUndefined();
  });
});

describe('6.4 — invite → accept, or another time → the final OK; decline / cancel', () => {
  it('the invitee accepts → scheduled', () => {
    const inv = mk();
    expect(actionsFor(inv, 'yossi', NOW)).toEqual(['accept', 'counter', 'decline']);
    expect(actionsFor(inv, 'dani', NOW)).toEqual(['cancel']);                 // the inviter can only withdraw
    expect(respond(inv, 'dani', 'accept', {}, NOW).ok).toBe(false);           // not his turn
    expect(applyChanges(inv, respond(inv, 'yossi', 'accept', {}, NOW).changes).status).toBe(STATUS.SCHEDULED);
  });
  it('another time → the turn moves; the inviter gives the FINAL OK; at most 3 counters', () => {
    let inv = mk();
    const r = respond(inv, 'yossi', 'counter', { start: NOW + 50 * H }, NOW);
    expect(r.changes).toMatchObject({ status: 'countered', turn: 'dani', rounds: 1, start: NOW + 50 * H, minutes: 45, lastBy: 'yossi' });
    inv = applyChanges(inv, r.changes);
    expect(actionsFor(inv, 'yossi', NOW)).toEqual(['cancel']);
    inv = applyChanges(inv, respond(inv, 'dani', 'counter', { start: NOW + 52 * H }, NOW).changes);
    inv = applyChanges(inv, respond(inv, 'yossi', 'counter', { start: NOW + 54 * H }, NOW).changes);
    expect(inv.rounds).toBe(MAX_COUNTERS);
    expect(actionsFor(inv, 'dani', NOW)).toEqual(['accept', 'decline']);      // no 4th counter
    expect(respond(inv, 'dani', 'counter', { start: NOW + 56 * H }, NOW).ok).toBe(false);
    inv = applyChanges(inv, respond(inv, 'dani', 'accept', {}, NOW).changes);
    expect(inv).toMatchObject({ status: 'scheduled', start: NOW + 54 * H });
  });
  it('a counter needs a DIFFERENT valid time', () => {
    const inv = mk();
    expect(respond(inv, 'yossi', 'counter', { start: inv.start }, NOW).reason).toContain('אחר');
    expect(respond(inv, 'yossi', 'counter', { start: NOW }, NOW).ok).toBe(false);
  });
  it('decline (whose turn) → declined; cancel a scheduled one (either) → cancelled; closed = no actions', () => {
    const d = applyChanges(mk(), respond(mk(), 'yossi', 'decline', {}, NOW).changes);
    expect(d.status).toBe('declined'); expect(actionsFor(d, 'dani', NOW)).toEqual([]);
    const s = applyChanges(mk(), { status: 'scheduled' });
    expect(actionsFor(s, 'dani', NOW)).toEqual(['calendar', 'cancel']);
    expect(applyChanges(s, respond(s, 'yossi', 'cancel', {}, NOW).changes).status).toBe('cancelled');
    expect(actionsFor(s, 'noa', NOW)).toEqual([]);                            // a stranger: nothing
    expect(actionsFor(s, 'dani', s.start + 46 * 60000)).toEqual([]);          // over
  });
  it('applyChanges never lets an unknown (e.g. medical) field in', () => {
    expect(applyChanges(mk(), { status: 'scheduled', pain: 7, physio: 'x' })).not.toHaveProperty('pain');
  });
});

describe('6.4 — overlap warning + in-app reminders', () => {
  const list = [{ ...mk(), id: 'a', status: 'scheduled', start: NOW + 2 * H, minutes: 60 }, { ...mk(), id: 'b', status: 'declined', start: NOW + 2 * H, minutes: 60 }, { ...mk(), id: 'c', status: 'proposed', start: NOW + 30 * H, minutes: 30 }];
  it('an overlap with my open / scheduled sessions (not a declined one) is reported', () => {
    expect(overlapsWith({ start: NOW + 2.5 * H, minutes: 30 }, list).map(x => x.id)).toEqual(['a']);
    expect(overlapsWith({ start: NOW + 3 * H, minutes: 30 }, list)).toEqual([]);   // touching ends do not overlap
  });
  it('reminders: scheduled within 24 h; "now" from 10 minutes before', () => {
    expect(remindersFor(list, NOW)).toEqual([{ id: 'a', start: NOW + 2 * H, minutesTo: 120, now: false }]);
    expect(remindersFor(list, NOW + 2 * H - 5 * 60000)[0].now).toBe(true);
    expect(remindersFor(list, NOW + 4 * H)).toEqual([]);
    expect([untilHe(0), untilHe(25), untilHe(60), untilHe(180)]).toEqual(['עכשיו', 'בעוד 25 דקות', 'בעוד שעה', 'בעוד 3 שעות']);
  });
});

describe('6.4 — "add to calendar" (.ics): standard, private, 14–17 safe', () => {
  const inv = { id: 'inv-3', start: Date.UTC(2026, 11, 21, 16, 0), minutes: 45, sport: 'footballAmputee', note: 'כואב לי 7' };
  it('a valid VEVENT in UTC with a 30-minute alarm, CRLF lines folded at 75 octets', () => {
    const t = toIcs({ inv, partnerName: 'נועה', myBand: '18+', partnerBand: '18+', now: NOW });
    expect(t).toContain('BEGIN:VCALENDAR\r\nVERSION:2.0');
    expect(t).toContain('DTSTART:20261221T160000Z\r\nDTEND:20261221T164500Z');
    expect(t).toContain('TRIGGER:-PT30M'); expect(t).toContain('CLASS:PRIVATE');
    expect(t).toContain('SUMMARY:אימון משותף עם נועה');
    for (const line of t.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(t.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });
  it('NEVER the free note / pain / anything medical in the calendar', () => {
    const t = toIcs({ inv, partnerName: 'נועה', myBand: '18+', partnerBand: '18+', now: NOW });
    expect(t).not.toMatch(/כאב|כואב|pain|physio/i);
  });
  it('14–17 (either side, or an unknown band): no partner name', () => {
    expect(nameAllowed('18+', '18+')).toBe(true);
    expect(nameAllowed('14-17', '18+')).toBe(false); expect(nameAllowed('18+', '14-17')).toBe(false); expect(nameAllowed('18+', null)).toBe(false);
    const t = toIcs({ inv, partnerName: 'יוסי', myBand: '18+', partnerBand: '14-17', now: NOW });
    expect(t).toContain('SUMMARY:אימון משותף\r\n'); expect(t).not.toContain('יוסי');
  });
  it('RFC 5545 text escaping + folding keeps every Hebrew letter whole', () => {
    expect(icsText('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');
    expect(icsTime(Date.UTC(2026, 0, 2, 3, 4, 5))).toBe('20260102T030405Z');
    const long = `DESCRIPTION:${'אימון '.repeat(30)}`;
    const folded = foldLine(long);
    expect(folded.split('\r\n ').join('')).toBe(long);
    for (const part of folded.split('\r\n')) expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
  });
});
