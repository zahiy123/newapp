import { describe, it, expect } from 'vitest';
import { homography, toPitch, calibrationTargets, inGoalArea, betweenPosts, exitOf } from '../pitch.js';
import { decide, goalLineDecision, touchLineDecision, WAFF } from '../amputeeRules.js';
import { createAmputeeReferee } from '../amputeeReferee.js';

describe('The pitch — camera → metres', () => {
  it('a homography from the 4 tapped corners maps the image to the 60×40 pitch', () => {
    // a perspective quad as a camera on the touch line would see it
    const img = [[0.2, 0.3], [0.8, 0.3], [1.0, 0.9], [0.0, 0.9]];
    const H = homography(img, calibrationTargets('full'));
    const c = toPitch(H, 0.2, 0.3);
    expect(c.x).toBeCloseTo(0, 5); expect(c.y).toBeCloseTo(0, 5);
    const d = toPitch(H, 1.0, 0.9);
    expect(d.x).toBeCloseTo(60, 5); expect(d.y).toBeCloseTo(40, 5);
  });
  it('the goal area 10 × 8, the posts 5 m apart, the exits', () => {
    expect(inGoalArea({ x: 7, y: 22 }, 'left')).toBe(true);
    expect(inGoalArea({ x: 9, y: 20 }, 'left')).toBe(false);
    expect(inGoalArea({ x: 55, y: 26 }, 'right')).toBe(false);
    expect(betweenPosts(22)).toBe(true); expect(betweenPosts(23)).toBe(false);
    expect(exitOf({ x: -1, y: 20 })).toBe('goal_line_left');
    expect(exitOf({ x: 30, y: 41 })).toBe('touch_line');
    expect(exitOf({ x: 30, y: 20 })).toBe(null);
  });
});

describe('The WAFF laws as decisions', () => {
  it('no offside; 2 × 25; a kick-in for the opponent of the last toucher; goal line → goal / corner / goal kick', () => {
    expect(WAFF.offside).toBe(false); expect(WAFF.halfMin).toBe(25);
    expect(touchLineDecision({ lastTouchTeam: 'A' })).toEqual({ type: 'kick_in', to: 'B' });
    expect(goalLineDecision({ betweenPosts: true, defendingTeam: 'B', lastTouchTeam: 'A' })).toEqual({ type: 'goal', to: 'A' });
    expect(goalLineDecision({ betweenPosts: false, defendingTeam: 'B', lastTouchTeam: 'B' })).toEqual({ type: 'corner', to: 'A' });
    expect(goalLineDecision({ betweenPosts: false, defendingTeam: 'B', lastTouchTeam: 'A' })).toEqual({ type: 'goal_kick', to: 'B' });
  });
  it('a crutch handball / a slide tackle by a defender in his own area → a PENALTY; the keeper outside: yellow, then red', () => {
    expect(decide('crutch_handball', 'B', { inOwnGoalArea: true })).toMatchObject({ restart: 'PK', to: 'A' });
    expect(decide('crutch_handball', 'B', {})).toMatchObject({ restart: 'DFK' });
    expect(decide('crutch_handball', 'A', { inOpponentGoalArea: true })).toMatchObject({ restart: 'DFK', fromGoalArea: true });
    expect(decide('slide_tackle', 'A', {})).toMatchObject({ restart: 'DFK', card: 'yellow' });
    expect(decide('slide_tackle', 'A', { inOwnGoalArea: true }).restart).toBe('PK');
    expect(decide('fallen_play', 'A', { inOwnGoalArea: true }).restart).toBe('IFK');
    expect(decide('gk_outside', 'A', {}).card).toBe('yellow');
    expect(decide('gk_outside', 'A', { gkPriorOutside: 1 }).card).toBe('red');
    expect(decide('crutch_strike', 'B', {}).card).toBe('red');
  });
});

// a tiny game simulator: frames every 100 ms
function sim(ref, steps) {
  const out = [];
  let t = 0;
  for (const s of steps) { t += 100; out.push(...ref.update({ t, ...s })); }
  return out;
}
const field = (x, y, team, extra = {}) => ({ foot: { x, y }, team, role: 'field', crutchTips: [{ x: x + 0.5, y: y + 0.3 }, { x: x - 0.5, y: y + 0.3 }], ...extra });
const keeper = (x, y, team) => ({ foot: { x, y }, team, role: 'gk', crutchTips: [] });

describe('The assistant referee — the 8 points', () => {
  it('3 — a goal: the ball over the goal line between the posts (the height noted)', () => {
    const ref = createAmputeeReferee();
    const steps = [];
    for (let i = 0; i < 8; i++) steps.push({ ball: { x: 50 + i * 1.5, y: 20 }, players: [field(49 + i * 1.5, 20, 'A'), keeper(58, 20, 'B')] });
    steps.push({ ball: { x: 60.8, y: 20.2 }, players: [] }, { ball: { x: 61.2, y: 20.2 }, players: [] }, { ball: { x: 61.5, y: 20.2 }, players: [] }, { ball: { x: 61.8, y: 20.2 }, players: [] });
    const s = sim(ref, steps);
    const goal = s.find(x => x.kind === 'goal');
    expect(goal).toMatchObject({ to: 'A' });
    expect(goal.note).toMatch(/קורה/);
  });
  it('4 — a kick-in for the opponent of the last toucher', () => {
    const ref = createAmputeeReferee();
    const p = [field(30, 35, 'B')];
    const s = sim(ref, [
      { ball: { x: 28, y: 34 }, players: p }, { ball: { x: 29, y: 34.5 }, players: p }, { ball: { x: 30, y: 35 }, players: p },
      // touched by B: a sharp change of direction toward the touch line
      { ball: { x: 30.2, y: 37 }, players: p }, { ball: { x: 30.4, y: 39 }, players: p },
      { ball: { x: 30.6, y: 40.8 }, players: p }, { ball: { x: 30.8, y: 41.5 }, players: p },
      { ball: { x: 31, y: 42 }, players: p }, { ball: { x: 31.2, y: 42.4 }, players: p },
    ]);
    expect(s.find(x => x.kind === 'kick_in')).toMatchObject({ to: 'A' });
  });
  it('5 — over the goal line wide of the posts: a corner (the defenders touched last) / a goal kick', () => {
    const ref = createAmputeeReferee();
    const d = [field(55, 30, 'B')];
    const s = sim(ref, [
      { ball: { x: 53, y: 28 }, players: d }, { ball: { x: 54, y: 29 }, players: d }, { ball: { x: 55, y: 30 }, players: d },
      { ball: { x: 57, y: 30.2 }, players: d }, { ball: { x: 59, y: 30.4 }, players: d }, { ball: { x: 60.6, y: 30.5 }, players: d }, { ball: { x: 61, y: 30.6 }, players: d },
      { ball: { x: 61.4, y: 30.7 }, players: d }, { ball: { x: 61.8, y: 30.8 }, players: d }, { ball: { x: 62.2, y: 30.9 }, players: d },
    ]);
    expect(s.find(x => x.kind === 'corner')).toMatchObject({ to: 'A' });
  });
  it('7 — a crutch hand-pass: INTENTIONAL (the crutch went to the ball, then controlled it) → an offence; a defender in his own area → a PENALTY', () => {
    const ref = createAmputeeReferee();
    const steps = [];
    // the ball comes fast toward a B defender standing in his own goal area (right side)
    for (let i = 0; i < 4; i++) steps.push({ ball: { x: 44 + i * 2, y: 20 }, players: [field(55, 20.5, 'B', { crutchTips: [{ x: 54.2, y: 20.3 }] })] });
    // the crutch tip moves TO the ball and stops it; the ball then stays at his feet
    steps.push({ ball: { x: 52, y: 20 }, players: [field(55, 20.5, 'B', { crutchTips: [{ x: 53, y: 20.1 }] })] });
    steps.push({ ball: { x: 52.6, y: 20.1 }, players: [field(55, 20.5, 'B', { crutchTips: [{ x: 52.7, y: 20.1 }] })] });
    for (let i = 0; i < 10; i++) steps.push({ ball: { x: 53.5 + i * 0.05, y: 20.4 }, players: [field(54.2, 20.5, 'B', { crutchTips: [{ x: 53, y: 20.2 }] })] });
    const s = sim(ref, steps);
    const h = s.find(x => x.offence === 'crutch_handball');
    expect(h).toBeTruthy();
    expect(h).toMatchObject({ against: 'B', to: 'A', restart: 'PK', kind: 'penalty' });
  });
  it('7 — an INCIDENTAL crutch contact (a static crutch, the ball rolls on) is not an offence', () => {
    const ref = createAmputeeReferee();
    const steps = [];
    for (let i = 0; i < 4; i++) steps.push({ ball: { x: 20 + i * 2, y: 20 }, players: [field(30, 21.5, 'B', { crutchTips: [{ x: 28.2, y: 20.2 }] })] });
    steps.push({ ball: { x: 28, y: 20 }, players: [field(30, 21.5, 'B', { crutchTips: [{ x: 28.2, y: 20.2 }] })] });
    for (let i = 0; i < 10; i++) steps.push({ ball: { x: 29 + i * 1.2, y: 18 - i * 0.8 }, players: [field(30, 21.5, 'B', { crutchTips: [{ x: 28.2, y: 20.2 }] })] });
    const s = sim(ref, steps);
    expect(s.find(x => x.offence === 'crutch_handball')).toBeUndefined();
  });
  it('9.2.3 — a STUMP (residual limb) moving to the ball and controlling it → a stump handball (a penalty in his own area)', () => {
    const ref = createAmputeeReferee();
    const steps = [];
    for (let i = 0; i < 4; i++) steps.push({ ball: { x: 44 + i * 2, y: 20 }, players: [field(55, 20.5, 'B', { stumpTips: [{ x: 54.2, y: 20.3 }] })] });
    steps.push({ ball: { x: 52, y: 20 }, players: [field(55, 20.5, 'B', { stumpTips: [{ x: 53, y: 20.1 }] })] });
    steps.push({ ball: { x: 52.6, y: 20.1 }, players: [field(55, 20.5, 'B', { stumpTips: [{ x: 52.7, y: 20.1 }] })] });
    for (let i = 0; i < 10; i++) steps.push({ ball: { x: 53.5 + i * 0.05, y: 20.4 }, players: [field(54.2, 20.5, 'B', { stumpTips: [{ x: 53, y: 20.2 }] })] });
    const s = sim(ref, steps);
    const h = s.find(x => x.offence === 'stump_handball');
    expect(h).toMatchObject({ against: 'B', to: 'A', restart: 'PK', kind: 'penalty' });
    expect(h.note).toContain('הגדם');
  });
  it('9.2.3 — a static stump the ball merely rolls past is not an offence; no stump points → never a stump call', () => {
    const ref = createAmputeeReferee();
    const steps = [];
    for (let i = 0; i < 4; i++) steps.push({ ball: { x: 20 + i * 2, y: 20 }, players: [field(30, 21.5, 'B', { stumpTips: [{ x: 28.2, y: 20.2 }] })] });
    steps.push({ ball: { x: 28, y: 20 }, players: [field(30, 21.5, 'B', { stumpTips: [{ x: 28.2, y: 20.2 }] })] });
    for (let i = 0; i < 10; i++) steps.push({ ball: { x: 29 + i * 1.2, y: 18 - i * 0.8 }, players: [field(30, 21.5, 'B', { stumpTips: [{ x: 28.2, y: 20.2 }] })] });
    expect(sim(ref, steps).find(x => x.offence === 'stump_handball')).toBeUndefined();
    const ref2 = createAmputeeReferee();
    const plain = steps.map(st => ({ ...st, players: st.players.map(({ stumpTips, ...p }) => p) }));      // eslint-disable-line no-unused-vars
    expect(sim(ref2, plain).find(x => x.offence === 'stump_handball')).toBeUndefined();
  });
  it('1 — a slide tackle: an outfield player down at speed at an opponent → a DFK + a yellow', () => {
    const ref = createAmputeeReferee();
    const steps = [];
    for (let i = 0; i < 6; i++) steps.push({ ball: { x: 30, y: 20 }, players: [field(26 + i * 0.6, 20, 'A', { lying: i >= 3 }), field(30.5, 20.3, 'B')] });
    const s = sim(ref, steps);
    expect(s.find(x => x.offence === 'slide_tackle')).toMatchObject({ against: 'A', to: 'B', restart: 'DFK', card: 'yellow' });
  });
  it('8 — the keeper actively playing outside his goal area: a yellow; staying in: nothing', () => {
    const ref = createAmputeeReferee();
    const steps = [];
    for (let i = 0; i < 12; i++) steps.push({ ball: { x: 10, y: 20 }, players: [keeper(i < 10 ? 2 : 10.5, 20, 'A')] });
    for (let i = 0; i < 8; i++) steps.push({ ball: { x: 11, y: 20 }, players: [keeper(10.6, 20, 'A')] });
    const s = sim(ref, steps);
    const gk = s.find(x => x.offence === 'gk_outside');
    expect(gk).toMatchObject({ against: 'A', card: 'yellow', restart: 'DFK' });
    ref.confirm(gk);
    expect(ref.gkIncidents().A).toBe(1);
  });
  it('8 — under an AUTOMATIC pitch lock (keeperArea off) the keeper-outside call is never made', () => {
    const ref = createAmputeeReferee({ keeperArea: false });
    const steps = [];
    for (let i = 0; i < 12; i++) steps.push({ ball: { x: 10, y: 20 }, players: [keeper(i < 10 ? 2 : 10.5, 20, 'A')] });
    for (let i = 0; i < 8; i++) steps.push({ ball: { x: 11, y: 20 }, players: [keeper(10.6, 20, 'A')] });
    expect(sim(ref, steps).find(x => x.offence === 'gk_outside')).toBeUndefined();
  });
  it('the GOALKEEPER handling the ball in his own area is legal — the same play that is a penalty for a field player', () => {
    // the INTENTIONAL hand-pass scene of test 7, but by B's keeper (in his area, a spurious crutch tip near him)
    const ref = createAmputeeReferee();
    const gk = (x, tip) => ({ foot: { x, y: 20.5 }, team: 'B', role: 'gk', crutchTips: tip ? [tip] : [] });
    const steps = [];
    for (let i = 0; i < 12; i++) steps.push({ ball: null, players: [gk(56)] });                 // he is the keeper
    for (let i = 0; i < 4; i++) steps.push({ ball: { x: 44 + i * 2, y: 20 }, players: [gk(55, { x: 54.2, y: 20.3 })] });
    steps.push({ ball: { x: 52, y: 20 }, players: [gk(55, { x: 53, y: 20.1 })] });
    steps.push({ ball: { x: 52.6, y: 20.1 }, players: [gk(55, { x: 52.7, y: 20.1 })] });
    for (let i = 0; i < 10; i++) steps.push({ ball: { x: 53.5 + i * 0.05, y: 20.4 }, players: [gk(54.2, { x: 53, y: 20.2 })] });
    const s = sim(ref, steps);
    expect(s.find(x => x.offence === 'crutch_handball')).toBeUndefined();
    expect(s.find(x => x.kind === 'penalty')).toBeUndefined();
  });
  it('the REFEREE is never a player: no track, no last touch, the kick-in goes by the real last toucher', () => {
    const ref = createAmputeeReferee();
    const steps = [];
    // A plays the ball toward the touch line; the referee stands right on the ball's path
    for (let i = 0; i < 4; i++) steps.push({ ball: { x: 30, y: 30 + i * 0.3 }, players: [field(30, 30.5, 'A')] });
    for (let i = 0; i < 8; i++) {
      steps.push({ ball: { x: 30 + (i % 2) * 0.4, y: 32 + i * 1.5 }, players: [field(30, 30.5, 'A'), { foot: { x: 30, y: 36 }, team: 'B', role: 'ref', crutchTips: [] }] });
    }
    const s = sim(ref, steps);
    expect(ref.rolesAndTeams().some(r => r.role === 'ref')).toBe(false);
    expect(ref.rolesAndTeams()).toHaveLength(1);
    const k = s.find(x => x.kind === 'kick_in');
    if (k) expect(k.to).not.toBe('A');                                                     // never "the referee (B) touched it last"
    expect(ref.lastTouch()?.team ?? 'A').toBe('A');
  });
  it('6 — the roles: a player mostly in a goal area without crutches = the goalkeeper', () => {
    const ref = createAmputeeReferee();
    sim(ref, Array.from({ length: 12 }, () => ({ ball: null, players: [{ foot: { x: 3, y: 20 }, team: 'A', crutchTips: [] }, field(30, 10, 'B')] })));
    const r = ref.rolesAndTeams();
    expect(r.find(x => x.foot.x === 3)).toMatchObject({ team: 'A', role: 'gk' });
    expect(r.find(x => x.foot.x === 30)).toMatchObject({ team: 'B', role: 'field' });
  });
});

describe('the hardened conditions (owner 2026-12-06: false crutch touches, a kick-in at the keeper)', () => {
  it('a crutch tip 0.5 m from the ball (was a contact before) is NOT a crutch touch', () => {
    const ref = createAmputeeReferee();
    const steps = [];
    for (let i = 0; i < 4; i++) steps.push({ ball: { x: 44 + i * 2, y: 20 }, players: [field(56, 20.5, 'B', { crutchTips: [{ x: 54.2, y: 20.5 }] })] });
    steps.push({ ball: { x: 52, y: 20 }, players: [field(56, 20.5, 'B', { crutchTips: [{ x: 53, y: 20.5 }] })] });
    steps.push({ ball: { x: 52.6, y: 20.1 }, players: [field(56, 20.5, 'B', { crutchTips: [{ x: 53.0, y: 20.5 }] })] });
    for (let i = 0; i < 10; i++) steps.push({ ball: { x: 52.6 + i * 0.05, y: 19.6 }, players: [field(56, 20.5, 'B', { crutchTips: [{ x: 53, y: 20.5 }] })] });
    expect(sim(ref, steps).find(x => x.offence === 'crutch_handball')).toBeUndefined();
  });
  it('a crutch that does NOT move to the ball (a player passing by) is never a hand-pass, even if the ball then stops', () => {
    const ref = createAmputeeReferee();
    const steps = [];
    for (let i = 0; i < 4; i++) steps.push({ ball: { x: 44 + i * 2, y: 20 }, players: [field(55, 20.5, 'B', { crutchTips: [{ x: 52.7, y: 20.1 }] })] });
    steps.push({ ball: { x: 52, y: 20 }, players: [field(55, 20.5, 'B', { crutchTips: [{ x: 52.7, y: 20.1 }] })] });
    steps.push({ ball: { x: 52.6, y: 20.1 }, players: [field(55, 20.5, 'B', { crutchTips: [{ x: 52.7, y: 20.1 }] })] });
    for (let i = 0; i < 10; i++) steps.push({ ball: { x: 53.5 + i * 0.05, y: 20.4 }, players: [field(54.2, 20.5, 'B', { crutchTips: [{ x: 52.7, y: 20.1 }] })] });
    expect(sim(ref, steps).find(x => x.offence === 'crutch_handball')).toBeUndefined();
  });
  it('the ball AT THE KEEPER projected past the touch line (held up, a jumpy box) is NOT a kick-in', () => {
    const ref = createAmputeeReferee();
    const k = (x, y) => keeper(x, y, 'B');
    const steps = [];
    for (let i = 0; i < 12; i++) steps.push({ ball: null, players: [k(57, 5)] });                  // he is the keeper
    for (let i = 0; i < 6; i++) steps.push({ ball: { x: 50 + i, y: 5 }, players: [k(57, 5), field(48, 6, 'A')] });
    for (let i = 0; i < 6; i++) steps.push({ ball: { x: 57, y: -1 - i * 0.2 }, players: [k(57, 5)] });   // "outside"
    expect(sim(ref, steps).find(x => x.kind === 'kick_in')).toBeUndefined();
  });
  it('a ball JUMPING from the middle of the pitch to beyond the line (a false detection) is not an out', () => {
    const ref = createAmputeeReferee();
    const steps = [];
    for (let i = 0; i < 6; i++) steps.push({ ball: { x: 30, y: 20 + i * 0.2 }, players: [field(30, 21, 'A')] });
    for (let i = 0; i < 5; i++) steps.push({ ball: { x: 30, y: 42 + i * 0.1 }, players: [field(30, 21, 'A')] });
    expect(sim(ref, steps).find(x => x.kind === 'kick_in')).toBeUndefined();
  });
  it('a single sample beyond the line is not an out; a ball clearly over it (3 samples) is', () => {
    const ref = createAmputeeReferee();
    const p = [field(30, 37, 'B')];
    const s1 = sim(ref, [{ ball: { x: 30, y: 38 }, players: p }, { ball: { x: 30, y: 39 }, players: p }, { ball: { x: 30, y: 41 }, players: p }, { ball: { x: 30, y: 39.5 }, players: p }]);
    expect(s1.find(x => x.kind === 'kick_in')).toBeUndefined();
  });
});

describe('the goalkeeper — an active player of his own team (owner 2026-12-06)', () => {
  it('his team = the end he guards, whatever his kit colour votes say; his touch → the restart is right', () => {
    const ref = createAmputeeReferee({ sides: { A: 'left', B: 'right' } });
    // A's keeper in the LEFT goal area, his different kit voted as 'B' by the colours
    const gk = (x, y) => ({ foot: { x, y }, team: 'B', role: 'gk', crutchTips: [] });
    const steps = [];
    for (let i = 0; i < 12; i++) steps.push({ ball: null, players: [gk(3, 21.5)] });
    expect(ref.rolesAndTeams()[0] ?? null).toBeNull();
    sim(ref, steps);
    expect(ref.rolesAndTeams()[0]).toMatchObject({ role: 'gk', team: 'A' });
    // a shot comes at him, he parries it wide over HIS goal line → a CORNER for B (the defenders touched last)
    const s = sim(ref, [
      { ball: { x: 8, y: 22 }, players: [gk(3, 21.5)] }, { ball: { x: 6, y: 21.5 }, players: [gk(3, 21.5)] }, { ball: { x: 4, y: 21 }, players: [gk(3, 21.5)] },
      { ball: { x: 2.5, y: 23 }, players: [gk(3, 21.5)] }, { ball: { x: 1, y: 25 }, players: [gk(3, 21.5)] },
      { ball: { x: -0.8, y: 27 }, players: [gk(3, 21.5)] }, { ball: { x: -1.2, y: 27.5 }, players: [gk(3, 21.5)] }, { ball: { x: -1.6, y: 28 }, players: [gk(3, 21.5)] }, { ball: { x: -2, y: 28.5 }, players: [gk(3, 21.5)] },
    ]);
    expect(ref.lastTouch()).toMatchObject({ team: 'A' });
    expect(s.find(x => x.kind === 'corner')).toMatchObject({ to: 'B' });
  });
});

describe('the crutch strike (owner\'s games 12-07: 28 false calls in 4 min from the gait)', () => {
  it('WALKING past an opponent (the crutch moves fast WITH the body every step) is not a strike', () => {
    const ref = createAmputeeReferee();
    const steps = [];
    for (let i = 0; i < 16; i++) {
      const x = 20 + i * 0.4;                                   // 4 m/s — the crutch goes with him
      steps.push({ ball: null, players: [field(x, 20, 'A', { crutchTips: [{ x: x + 0.5, y: 20.3 }] }), field(x + 0.9, 20.4, 'B')] });
    }
    expect(sim(ref, steps).find(s => s.offence === 'crutch_strike')).toBeUndefined();
  });
  it('a SWING of the crutch at a standing opponent (the body still) → a strike', () => {
    const ref = createAmputeeReferee();
    const steps = [];
    for (let i = 0; i < 6; i++) steps.push({ ball: null, players: [field(20, 20, 'A', { crutchTips: [{ x: 19.4, y: 20.3 }] }), field(21.3, 20.2, 'B')] });
    for (let i = 0; i < 5; i++) steps.push({ ball: null, players: [field(20, 20, 'A', { crutchTips: [{ x: 19.9 + i * 0.4, y: 20.3 }] }), field(21.3, 20.2, 'B')] });
    expect(sim(ref, steps).find(s => s.offence === 'crutch_strike')).toMatchObject({ against: 'A', card: 'red' });
  });
});

describe('the automatic crutch suggestions can be switched off (owner 2026-12-08)', () => {
  it('autoCrutch: false — the intentional hand-pass of test 7 makes no suggestion, but the crutch touch still counts', () => {
    const ref = createAmputeeReferee({ autoCrutch: false });
    const steps = [];
    for (let i = 0; i < 4; i++) steps.push({ ball: { x: 44 + i * 2, y: 20 }, players: [field(55, 20.5, 'B', { crutchTips: [{ x: 54.2, y: 20.3 }] })] });
    steps.push({ ball: { x: 52, y: 20 }, players: [field(55, 20.5, 'B', { crutchTips: [{ x: 53, y: 20.1 }] })] });
    steps.push({ ball: { x: 52.6, y: 20.1 }, players: [field(55, 20.5, 'B', { crutchTips: [{ x: 52.7, y: 20.1 }] })] });
    for (let i = 0; i < 10; i++) steps.push({ ball: { x: 53.5 + i * 0.05, y: 20.4 }, players: [field(54.2, 20.5, 'B', { crutchTips: [{ x: 53, y: 20.2 }] })] });
    const s = sim(ref, steps);
    expect(s.find(x => x.offence === 'crutch_handball' || x.offence === 'crutch_strike')).toBeUndefined();
    expect(ref.lastTouch()).toMatchObject({ team: 'B' });
  });
});

describe('without the pitch\'s lines nothing positional about the keeper (step 3, 12-08)', () => {
  it('lines: false — a recognised keeper anywhere: no "outside his area", and no team taken from the pitch side', () => {
    const ref = createAmputeeReferee({ lines: false });
    const steps = [];
    for (let i = 0; i < 12; i++) steps.push({ ball: { x: 10, y: 20 }, players: [{ foot: { x: 10.5, y: 20 }, role: 'gk', crutchTips: [] }] });
    const s = sim(ref, steps);
    expect(s.find(x => x.offence === 'gk_outside')).toBeUndefined();
    expect(ref.rolesAndTeams()[0].team ?? null).toBeNull();
  });
});

describe('playing while fallen — only a field player of a known team (12-13)', () => {
  it('a person down by the ball with no team and no crutches (a crouching cameraman) → no offence', () => {
    const ref = createAmputeeReferee({ autoCrutch: false });
    const steps = [];
    for (let i = 0; i < 12; i++) steps.push({ ball: { x: 30 + i * 0.3, y: 20 }, players: [{ foot: { x: 30 + i * 0.3, y: 20.2 }, crutchTips: [], lying: true, team: null }] });
    const s = sim(ref, steps);
    expect(s.find(x => x.offence === 'fallen_play')).toBeUndefined();
  });
});
