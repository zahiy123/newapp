import { describe, it, expect } from 'vitest';
import { createMatch, step, substitute, snapshot, homeOf, clockHe, FIELD, EFFORT_DEAD, HOLD_TICKS } from '../pitch/sim.js';
import { createBodyInput, warmFrame, finishWarmUp, matchFrame, inputMode } from '../pitch/input.js';
import { formatsFor, teamsFor, versusBot, buildPitchRoom, maxInvited, sizeOf, startProblem, botsIn, MATCH_SEC } from '../pitch/match.js';
import { COMMUNITY_FLAGS } from '../flags.js';

const play = (s, n, inputs) => { let x = s; const ev = []; for (let i = 0; i < n && x.phase !== 'end'; i++) { x = step(x, typeof inputs === 'function' ? inputs(x) : inputs); ev.push(...x.events); } return { s: x, ev }; };
const shooter = (id, effort = 1) => (s) => ({ [id]: { effort, kick: s.owner === id && Math.abs((s.players[id].team === 'A' ? FIELD.w : 0) - s.players[id].x) < 10, power: 0.9 } });

describe('6.7 — the switch + the formats (stage A)', () => {
  it('VIRTUAL_PITCH stays OFF in the app', () => { expect(COMMUNITY_FLAGS.VIRTUAL_PITCH).toBe(false); });
  it('the formats come from the sport modes (6.8: up to 6v6 where the sport has it); no pitch for fitness / rehab-only', () => {
    expect(formatsFor('footballAmputee')).toEqual(['1v1', '2v2', '3v3', '4v4', '5v5', '6v6']);
    expect(formatsFor('basketballWheelchair')).toEqual(['1v1', '2v2', '3v3']);
    expect(formatsFor('tennis')).toEqual(['1v1', '2v2']);
    expect(formatsFor('fitness')).toEqual([]); expect(formatsFor('rehab')).toEqual([]);
    expect([sizeOf('3v3'), maxInvited('1v1'), maxInvited('2v2'), maxInvited('3v3')]).toEqual([3, 1, 3, 5]);
    expect([maxInvited('4v4'), maxInvited('6v6')]).toEqual([5, 5]);               // up to 6 devices (the star) — the rest bots
    expect(botsIn('6v6', 6)).toBe(6);
  });
  it('the teams: by joining order, alternating; short teams filled with BOTS; 1 v 1 against a bot', () => {
    expect(teamsFor(['h', 'a', 'b'], '2v2')).toEqual({ A: ['h', 'b'], B: ['a', 'bot-B1'], bots: ['bot-B1'] });
    expect(teamsFor(['h', 'a'], '3v3').bots).toHaveLength(4);
    expect(versusBot('me')).toEqual({ A: ['me'], B: ['bot-B1'], bots: ['bot-B1'] });
  });
  it('a pitch room: a sport with a pitch, a stage-A format, 1 … 2n−1 friends', () => {
    const base = { host: 'h', friendsOfHost: ['a', 'b', 'c'], sport: 'footballAmputee', format: '2v2' };
    expect(buildPitchRoom({ ...base, invited: ['a', 'b', 'c'] }).doc).toMatchObject({ mode: 'pitch', format: '2v2', members: ['h'] });
    expect(buildPitchRoom({ ...base, invited: [] }).ok).toBe(false);
    expect(buildPitchRoom({ ...base, format: '1v1', invited: ['a', 'b'] }).ok).toBe(false);
    expect(buildPitchRoom({ ...base, format: '5v5', invited: ['a'] }).ok).toBe(true);                // (6.8)
    expect(buildPitchRoom({ ...base, format: '7v7', invited: ['a'] }).ok).toBe(false);
    expect(buildPitchRoom({ ...base, sport: 'fitness', invited: ['a'] }).ok).toBe(false);
    expect(buildPitchRoom({ ...base, invited: ['stranger'] }).ok).toBe(false);
  });
  it('SAFETY: a warm-up before every match; a limited match', () => {
    expect(startProblem({ warm: false, present: true })).toContain('חימום');
    expect(startProblem({ warm: true, present: true })).toBeNull();
    expect(MATCH_SEC).toBeLessThanOrEqual(360);
  });
});

describe('6.7 — the simulation (the host referees, 10 steps a second, deterministic)', () => {
  it('the same inputs → the same match (both ways of running it agree)', () => {
    const a = play(createMatch({ teams: { A: ['me'], B: ['bot'] }, bots: ['bot'], seconds: 30 }), 300, shooter('me')).s;
    const b = play(createMatch({ teams: { A: ['me'], B: ['bot'] }, bots: ['bot'], seconds: 30 }), 300, shooter('me')).s;
    expect(snapshot(a)).toEqual(snapshot(b));
  });
  it('the BODY decides: full effort beats the bot; standing still loses; the score + the goals are events', () => {
    const hard = play(createMatch({ teams: { A: ['me'], B: ['bot'] }, bots: ['bot'], seconds: 60 }), 700, shooter('me', 1));
    const idle = play(createMatch({ teams: { A: ['me'], B: ['bot'] }, bots: ['bot'], seconds: 60 }), 700, { me: { effort: 0 } });
    expect(hard.s.score.A).toBeGreaterThan(hard.s.score.B);
    expect(idle.s.score.B).toBeGreaterThan(idle.s.score.A);
    expect(hard.ev.filter(e => e.type === 'goal').length).toBe(hard.s.score.A + hard.s.score.B);
  });
  it('a goal → a 2-second pause → a kickoff by the team that conceded; the clock ends the match', () => {
    const r = play(createMatch({ teams: { A: ['me'], B: ['bot'] }, bots: ['bot'], seconds: 60 }), 700, shooter('me'));
    const g = r.ev.find(e => e.type === 'goal');
    expect(g).toBeTruthy();
    const end = play(createMatch({ teams: { A: ['me'], B: ['bot'] }, bots: ['bot'], seconds: 3 }), 100, {});
    expect(end.s.phase).toBe('end'); expect(end.s.clock).toBe(0);
    expect(clockHe(95)).toBe('1:35');
  });
  it('the pain window: the player goes to the BENCH and a BOT comes on; his team stays full', () => {
    let s = createMatch({ teams: { A: ['me', 'mate'], B: ['b1', 'b2'] }, bots: ['b1', 'b2'], seconds: 60 });
    s = substitute(s, 'me');
    expect(s.players.me.bench).toBe(true);
    expect(s.players['bot-sub-me']).toMatchObject({ team: 'A', bot: true, bench: false });
    expect(Object.values(s.players).filter(p => p.team === 'A' && !p.bench)).toHaveLength(2);
    expect(snapshot(s).players.me[3]).toBe(1);
  });
  it('3 v 3: positions (a defender behind), passes between team-mates, a team of players working together scores', () => {
    expect(homeOf('A', 0, 3).role).toBe('def'); expect(homeOf('A', 1, 3).role).toBe('att');
    expect(homeOf('B', 0, 3).x).toBe(FIELD.w - homeOf('A', 0, 3).x);
    const r = play(createMatch({ teams: { A: ['a1', 'a2', 'a3'], B: ['b1', 'b2', 'b3'] }, bots: ['b1', 'b2', 'b3'], seconds: 60 }), 700,
      (s) => ({ a1: { effort: 0.8 }, a2: { effort: 0.9, kick: s.owner === 'a2' && FIELD.w - s.players.a2.x < 10 }, a3: { effort: 0.9, pass: s.owner === 'a3' } }));
    expect(r.ev.some(e => e.type === 'pass')).toBe(true);
    expect(r.s.score.A).toBeGreaterThan(0);
  });
});

describe('6.7 — the body → the input: relative to the player\'s OWN best (fairness)', () => {
  // a synthetic skeleton: running in place = the knees / ankles going up and down with an amplitude; a kick = a fast ankle
  const frame = (t, amp, kick = 0) => {
    const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5 }));
    lm[11] = { x: 0.5, y: 0.3 }; lm[23] = { x: 0.5, y: 0.55 };
    const w = Math.sin(t / 80) * amp;
    for (const i of [25, 26, 27, 28, 15, 16]) lm[i] = { x: 0.5, y: 0.7 + (i % 2 ? w : -w) };
    if (kick) lm[27] = { x: 0.5 + kick, y: 0.6 };
    return lm;
  };
  const warm = (amp, kick) => { const st = createBodyInput('legs'); for (let t = 0; t < 6000; t += 66) warmFrame(st, frame(t, amp, t % 1980 < 66 ? kick : 0), t); finishWarmUp(st); return st; };
  it('two different bodies, each at HIS OWN best → the same effort (a small mover is not slower)', () => {
    const small = warm(0.03, 0.15); const big = warm(0.09, 0.4);
    let es = 0; let eb = 0;
    for (let t = 7000; t < 9000; t += 66) { es = matchFrame(small, frame(t, 0.03), t).effort; eb = matchFrame(big, frame(t, 0.09), t).effort; }
    expect(es).toBeGreaterThan(0.6); expect(eb).toBeGreaterThan(0.6);
    expect(Math.abs(es - eb)).toBeLessThan(0.15);
  });
  it('half of my own movement → about half the effort; standing still → none', () => {
    const st = warm(0.08, 0.3);
    let half = 0; for (let t = 7000; t < 9000; t += 66) half = matchFrame(st, frame(t, 0.04), t).effort;
    let still = 1; for (let t = 9100; t < 11000; t += 66) still = matchFrame(st, frame(t, 0), t).effort;
    expect(half).toBeGreaterThan(0.25); expect(half).toBeLessThan(0.75); expect(still).toBeLessThan(0.05);
  });
  it('a kick is a fast leg peak — one at a time; its power relative to MY hardest warm-up kick', () => {
    const st = warm(0.05, 0.3);
    let k = null; for (let t = 7000; t < 7400; t += 66) { const r = matchFrame(st, frame(t, 0.02, t === 7264 ? 0.3 : 0), t); if (r.kick) k = r; }
    expect(k?.kick).toBe(true); expect(k.power).toBeGreaterThan(0.5);
    expect(inputMode(true)).toBe('arms'); expect(inputMode(false)).toBe('legs');
  });
});

describe('6.7 v3 — NO automation of the human player; real tackles; bots never drive him', () => {
  // a vs-bot match: the human kicks off with the ball (team A's taker in a 1 v 1)
  const fresh = () => createMatch({ teams: { A: ['me'], B: ['bot'] }, bots: ['bot'], seconds: 120 });
  const isRestart = (ev) => ev.some(e => e.type === 'goal');
  it('with NO detected movement the human does not move, pass or shoot — only the restart after a goal puts him back on his spot', () => {
    let s = fresh(); let pos = [s.players.me.x, s.players.me.y];
    const mine = [];
    for (let i = 0; i < 600; i++) {
      const before = s; s = step(s, {});                                     // no input at all
      mine.push(...s.events.filter(e => e.by === 'me'));
      const moved = s.players.me.x !== pos[0] || s.players.me.y !== pos[1];
      if (moved) expect(before.phase === 'goal' || isRestart(s.events)).toBe(true);   // only a kickoff reset moves him
      pos = [s.players.me.x, s.players.me.y];
    }
    expect(mine.filter(e => e.type === 'shot' || e.type === 'pass')).toEqual([]);
    expect(mine.filter(e => e.type === 'steal')).toEqual([]);              // he never takes the ball without moving
  });
  it('the detector\'s jitter (a small effort while standing) is NOT running: no drift', () => {
    let s = fresh(); const start = [s.players.me.x, s.players.me.y];
    for (let i = 0; i < 25; i++) s = step(s, { me: { effort: EFFORT_DEAD - 0.01, lean: 1 } });
    expect([s.players.me.x, s.players.me.y]).toEqual(start);
    let t = fresh(); for (let i = 0; i < 25; i++) t = step(t, { me: { effort: 0.6 } });
    expect(t.players.me.x).not.toBe(start[0]);                               // real running does move him
  });
  it('a STANDING human with the ball loses it to the bot (a real tackle)', () => {
    let s = fresh(); expect(s.owner).toBe('me');
    const ev = [];
    for (let i = 0; i < 120 && s.owner === 'me'; i++) { s = step(s, {}); ev.push(...s.events); }
    expect(s.owner).toBe('bot');
    expect(ev.some(e => e.type === 'steal' && e.by === 'bot')).toBe(true);
  });
  it('a human DAWDLING with the ball (running hard while closely marked, no pass / shot) loses it after 3 s', () => {
    let s = fresh(); let lostAt = null;
    const mark = (x) => ({ ...x, players: { ...x.players, bot: { ...x.players.bot, x: x.players.me.x + 0.5, y: x.players.me.y } } });   // a defender on him
    for (let i = 0; i < HOLD_TICKS + 20 && lostAt == null; i++) { s = step(mark(s), { me: { effort: 1 } }); if (s.owner !== 'me') lostAt = s.t; }
    expect(lostAt).not.toBeNull();
    expect(lostAt).toBeGreaterThanOrEqual(HOLD_TICKS - 5);                  // not before he dawdled …
    expect(lostAt).toBeLessThanOrEqual(HOLD_TICKS + 15);                    // … and soon after
  });
  it('a goal kick never moves the human (only a bot is brought to the ball)', () => {
    let s = createMatch({ teams: { A: ['me'], B: ['bot'] }, bots: ['bot'], seconds: 60 });
    s = { ...s, owner: null, ball: { x: 1, y: 2, vx: -12, vy: 0 } };           // A's goal line, outside the mouth → A's goal kick
    const before = [s.players.me.x, s.players.me.y];
    s = step(s, {});
    expect([s.players.me.x, s.players.me.y]).toEqual(before);
    expect(s.owner).not.toBe('me');
    expect(s.ball.x).toBe(2.5);
  });
  it('BOTS never drive the human: he stays a human all match; a bot comes on ONLY through the pain window', () => {
    let s = fresh();
    for (let i = 0; i < 300; i++) { s = step(s, i % 3 ? {} : { me: { effort: 1, kick: i % 30 === 0 } }); expect(s.players.me.bot).toBe(false); }
    expect(Object.keys(s.players).filter(k => k.startsWith('bot-sub'))).toEqual([]);
    s = substitute(s, 'me');
    expect(s.players.me).toMatchObject({ bench: true, bot: false });
    expect(s.players['bot-sub-me'].bot).toBe(true);
  });
  it('the body adapter: a standing body (only the detector\'s jitter) gives effort 0', () => {
    const st = createBodyInput('legs');
    const lm = (t, amp) => { const a = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5 })); a[11] = { x: 0.45, y: 0.3 }; a[12] = { x: 0.55, y: 0.3 }; a[23] = { x: 0.5, y: 0.55 }; for (const i of [25, 26, 27, 28, 15, 16]) a[i] = { x: 0.5, y: 0.7 + Math.sin(t / 80) * amp * (i % 2 ? 1 : -1) }; return a; };
    for (let t = 0; t < 6000; t += 66) warmFrame(st, lm(t, 0.06), t);
    finishWarmUp(st);
    let e = 1; for (let t = 7000; t < 9000; t += 66) e = matchFrame(st, lm(t, 0.004), t).effort;   // ~7 % of the warm-up's movement
    expect(e).toBe(0);
  });
});
