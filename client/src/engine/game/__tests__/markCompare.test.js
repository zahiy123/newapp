import { describe, it, expect } from 'vitest';
import { compareMarks, suggestionFamily } from '../markCompare.js';

describe('the joint check: the owner\'s marks vs the system\'s suggestions', () => {
  it('the families', () => {
    expect(suggestionFamily({ kind: 'kick_in' })).toBe('kick_in');
    expect(suggestionFamily({ kind: 'offence', offence: 'crutch_handball' })).toBe('crutch');
    expect(suggestionFamily({ kind: 'penalty', offence: 'crutch_handball' })).toBe('crutch');
    expect(suggestionFamily({ kind: 'offence', offence: 'gk_outside' })).toBe('gk');
    expect(suggestionFamily({ kind: 'offence', offence: 'slide_tackle' })).toBe('foul');
  });
  it('matched within the tolerance, missed, and the system\'s extra calls; a note is never counted', () => {
    const marks = [{ type: 'kick_in', vt: 10 }, { type: 'corner', vt: 30 }, { type: 'crutch', vt: 50 }, { type: 'other', vt: 55 }];
    const sugs = [
      { kind: 'kick_in', vt: 11.5 },                               // matches the kick-in (+1.5 s)
      { kind: 'goal_kick', vt: 30 },                               // the wrong restart → extra, and the corner is missed
      { kind: 'offence', offence: 'crutch_handball', vt: 58 },     // too late (8 s) → extra; the crutch mark missed
    ];
    const r = compareMarks(marks, sugs);
    expect(r.matched).toHaveLength(1);
    expect(r.matched[0].dt).toBe(1.5);
    expect(r.missed.map(m => m.type)).toEqual(['corner', 'crutch']);
    expect(r.extra.map(s => s.kind)).toEqual(['goal_kick', 'offence']);
    expect(r.score).toBeCloseTo(1 / 3);
  });
  it('the window: the exit up to 12 s BEFORE the owner\'s mark (he marks around the restart), only 4 s after', () => {
    const marks = [{ type: 'corner', vt: 100 }, { type: 'kick_in', vt: 200 }, { type: 'goal_kick', vt: 300 }];
    const sugs = [{ kind: 'corner', vt: 89 }, { kind: 'kick_in', vt: 205 }, { kind: 'goal_kick', vt: 287 }];
    const r = compareMarks(marks, sugs);
    expect(r.matched.map(x => x.mark.type)).toEqual(['corner']);          // −11 s: the exit, then the restart
    expect(r.matched[0].dt).toBe(-11);
    expect(r.missed.map(m => m.type)).toEqual(['kick_in', 'goal_kick']); // +5 s too late, −13 s too early
    expect(compareMarks(marks, sugs, 13).matched).toHaveLength(3);        // a number = symmetric (the old ±tol)
  });
  it('the team: who gets the restart, checked when both say', () => {
    const r = compareMarks([{ type: 'kick_in', vt: 10, team: 'B' }, { type: 'kick_in', vt: 40, team: 'A' }, { type: 'corner', vt: 70 }],
      [{ kind: 'kick_in', vt: 9, to: 'B' }, { kind: 'kick_in', vt: 38, to: 'B' }, { kind: 'corner', vt: 66, to: 'A' }]);
    expect(r.matched.map(x => x.teamOk)).toEqual([true, false, null]);
  });
  it('one suggestion matches one mark only (the nearest)', () => {
    const r = compareMarks([{ type: 'kick_in', vt: 10 }, { type: 'kick_in', vt: 12 }], [{ kind: 'kick_in', vt: 12.2 }]);
    expect(r.matched).toHaveLength(1);
    expect(r.matched[0].mark.vt).toBe(12);
    expect(r.missed).toHaveLength(1);
  });
});
