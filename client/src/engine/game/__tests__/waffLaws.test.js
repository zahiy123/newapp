import { describe, it, expect } from 'vitest';
import { decide, WAFF, OFFENCES } from '../amputeeRules.js';
import { createMatch, applyEvent } from '../matchEngine.js';
import { createAmputeeReferee } from '../amputeeReferee.js';

// the WAFF Laws of the Game (WAFF-Laws-of-game.pdf, re-read with the owner 2026-12-03) — the laws added this round
function sim(ref, steps, t0 = 0) {
  const out = []; let t = t0;
  for (const s of steps) { t += 100; out.push(...ref.update({ t, ...s })); }
  return out;
}
const field = (x, y, team, extra = {}) => ({ foot: { x, y }, team, crutchTips: [{ x: x + 0.5, y: y + 0.3 }, { x: x - 0.5, y: y + 0.3 }], ...extra });
const keeper = (x, y, team, extra = {}) => ({ foot: { x, y }, team, role: 'gk', crutchTips: [], ...extra });

describe('WAFF — the laws as decisions', () => {
  it('Law 1: the pitch 60 × 40 ± 5, the 6 m centre circle; Law 7.6: free kicks at 6 m', () => {
    expect(WAFF.pitchRange).toEqual({ length: [55, 65], width: [35, 45] });
    expect(WAFF.centreCircle).toBe(6);
    expect(WAFF.freeKickDistance).toBe(6);
  });
  it('7.5 — an IFK for the attackers INSIDE the goal area is taken on the goal-area line', () => {
    expect(decide('fallen_play', 'B', { inOwnGoalArea: true })).toMatchObject({ restart: 'IFK', onAreaLine: true, to: 'A' });
    expect(decide('fallen_play', 'B', {}).onAreaLine).toBeUndefined();
  });
  it('9.3.2 — the keeper sliding feet first at an opponent: a DFK + a yellow (a PK when in his own area)', () => {
    expect(decide('gk_feet_first_slide', 'A', {})).toMatchObject({ restart: 'DFK', card: 'yellow' });
    expect(decide('gk_feet_first_slide', 'A', { inOwnGoalArea: true }).restart).toBe('PK');
  });
  it('9.2.3 — a stump handball: a red only for denying an obvious goal-scoring opportunity (a note)', () => {
    expect(decide('stump_handball', 'A', {}).lawNote).toMatch(/9\.2\.3/);
  });
  it('Law 10 — the keeper sent off (2nd time outside): the decision says the keeper is sent off', () => {
    expect(decide('gk_outside', 'A', { gkPriorOutside: 1, byKeeper: true })).toMatchObject({ card: 'red', keeperSentOff: true });
  });
  it('Law 11 — striking a referee: red + the report note; 7.3 — the goal kick over the centre line: an IFK on the halfway line', () => {
    expect(decide('referee_strike', 'B', {})).toMatchObject({ card: 'red', restart: 'DFK' });
    expect(OFFENCES.referee_strike.note).toMatch(/חוק 11/);
    expect(decide('goal_kick_over_centre', 'A', {})).toMatchObject({ restart: 'IFK', spot: 'halfway', to: 'B' });
  });
});

describe('WAFF — the match (Laws 3, 6, 10)', () => {
  it('Law 6: extra time 2 × 10, a time-out per team per period', () => {
    let m = createMatch('footballAmputee');
    m = applyEvent(m, { type: 'period_end' }); m = applyEvent(m, { type: 'period_end' });
    expect(m.finished).toBe(true);
    m = applyEvent(m, { type: 'extra_time' });
    expect(m).toMatchObject({ finished: false, period: 3, periods: 4, periodMin: 10 });
    m = applyEvent(m, { type: 'timeout', team: 'A' });
    m = applyEvent(m, { type: 'timeout', team: 'A' });
    expect(m.log.at(-1).rejected).toBe('timeout_used');
    m = applyEvent(m, { type: 'period_end' });
    m = applyEvent(m, { type: 'timeout', team: 'A' });                 // a new period → a new time-out
    expect(m.log.at(-1).rejected).toBeUndefined();
    m = applyEvent(m, { type: 'period_end' });
    expect(m.finished).toBe(true);
  });
  it('Law 10 / 3.6.5: a red card = one player fewer; a second yellow too', () => {
    let m = createMatch('footballAmputee');
    m = applyEvent(m, { type: 'card', team: 'B', color: 'red' });
    expect(m.onField).toEqual({ A: 7, B: 6 });
    m = applyEvent(m, { type: 'card', team: 'A', color: 'yellow', player: '9' });
    m = applyEvent(m, { type: 'card', team: 'A', color: 'yellow', player: '9' });
    expect(m.onField.A).toBe(6);
  });
  it('3.6.3: a substitution only at a stoppage', () => {
    let m = createMatch('footballAmputee');
    m = applyEvent(m, { type: 'substitution', team: 'A', count: 1, duringPlay: true });
    expect(m.log.at(-1).rejected).toBe('only_at_stoppage');
    m = applyEvent(m, { type: 'substitution', team: 'A', count: 2 });
    expect(m.log.at(-1).rejected).toBeUndefined();
  });
});

describe('WAFF — the referee engine (9.4, 9.3.2, 7.3, 7.5)', () => {
  it('9.4 — KEEPER ENDANGERMENT: an opponent plays the ball while the keeper holds it on the ground → an IFK for the defence', () => {
    const ref = createAmputeeReferee();
    const steps = [];
    for (let i = 0; i < 12; i++) steps.push({ ball: null, players: [keeper(2, 20, 'A'), field(20, 20, 'B')] });       // the roles settle
    for (let i = 0; i < 8; i++) steps.push({ ball: { x: 2.6, y: 20 }, players: [keeper(2, 20, 'A'), field(4, 20, 'B')] });   // he holds it
    // the attacker plays the ball out of the keeper's hands (a sharp move of the ball, the attacker's foot at it)
    steps.push({ ball: { x: 3.4, y: 20.2 }, players: [keeper(2, 20, 'A'), field(3.2, 20.3, 'B')] });
    steps.push({ ball: { x: 5.4, y: 21.5 }, players: [keeper(2, 20, 'A'), field(3.3, 20.3, 'B')] });
    steps.push({ ball: { x: 7.4, y: 23 }, players: [keeper(2, 20, 'A'), field(3.3, 20.3, 'B')] });
    const s = sim(ref, steps);
    expect(s.find(x => x.offence === 'keeper_endangerment')).toMatchObject({ against: 'B', to: 'A', restart: 'IFK' });
  });
  it('9.3.2 — the keeper sliding feet first at an opponent (away from the ball) is suggested; his dive at the ball is not', () => {
    const run = (ballAt) => {
      const ref = createAmputeeReferee();
      const steps = [];
      for (let i = 0; i < 12; i++) steps.push({ ball: null, players: [keeper(3, 20, 'A'), field(20, 20, 'B')] });
      for (let i = 0; i < 6; i++) steps.push({ ball: ballAt, players: [keeper(3 + i * 0.4, 20, 'A', { lying: i >= 2 }), field(5.4, 20, 'B')] });
      return sim(ref, steps);
    };
    expect(run({ x: 30, y: 30 }).find(x => x.offence === 'gk_feet_first_slide')).toMatchObject({ against: 'A', card: 'yellow' });
    expect(run({ x: 5, y: 20 }).find(x => x.offence === 'gk_feet_first_slide')).toBeUndefined();
  });
  it('7.3 — a goal kick that crosses the halfway line untouched is flagged (low confidence: the height is not seen)', () => {
    const ref = createAmputeeReferee();
    ref.goalKick('A');
    const steps = [];
    for (let i = 0; i < 12; i++) steps.push({ ball: { x: 6 + i * 3, y: 20 }, players: [field(50, 5, 'B')] });
    const s = sim(ref, steps);
    expect(s.find(x => x.offence === 'goal_kick_over_centre')).toMatchObject({ against: 'A', to: 'B', restart: 'IFK', location: { x: 30 } });
  });
  it('7.3 — a goal kick touched before the halfway line is fine', () => {
    const ref = createAmputeeReferee();
    ref.goalKick('A');
    const steps = [];
    for (let i = 0; i < 4; i++) steps.push({ ball: { x: 6 + i * 3, y: 20 }, players: [field(16, 20.4, 'A')] });
    steps.push({ ball: { x: 16, y: 24 }, players: [field(16, 20.4, 'A')] });                       // a touch (direction change)
    for (let i = 0; i < 8; i++) steps.push({ ball: { x: 18 + i * 3, y: 26 }, players: [field(16, 20.4, 'A')] });
    expect(sim(ref, steps).find(x => x.offence === 'goal_kick_over_centre')).toBeUndefined();
  });
});
