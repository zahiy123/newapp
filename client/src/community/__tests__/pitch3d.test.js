import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { perspective, lookAt, mul, apply, trs } from '../pitch/three/math.js';
import { box, sphere, cylinder, triangles } from '../pitch/three/meshes.js';
import { staticScene, dynamicScene, figure } from '../pitch/scene3d.js';
import { firstPerson, viewOf, EYE_H, SPECTATOR_H } from '../pitch/viewer.js';
import { createMatch, step, snapshot, FIELD } from '../pitch/sim.js';
import { createBodyInput, warmFrame, finishWarmUp, matchFrame, leanOf, SHOT_MIN } from '../pitch/input.js';

const screen = (cam, pt) => { const v = viewOf(cam, 16 / 9); return apply(mul(v.proj, v.view), pt); };

describe('6.7 v2 — the 3D math + shapes (our own small renderer — no library added)', () => {
  it('a point straight ahead lands in the middle of the screen; one to my right lands on the right', () => {
    const cam = { eye: [10, 1.65, 10], target: [20, 1.65, 10] };          // looking along +x (team A's attack)
    const mid = screen(cam, [20, 1.65, 10]);
    expect(Math.abs(mid[0])).toBeLessThan(1e-6); expect(Math.abs(mid[1])).toBeLessThan(1e-6);
    expect(screen(cam, [20, 1.65, 13])[0]).toBeGreaterThan(0.1);          // +z (= the sim's +y) is my right
    expect(screen(cam, [20, 3, 10])[1]).toBeGreaterThan(0.1);             // up is up
    expect(mul(trs([1, 2, 3]), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])[12]).toBe(1);
    expect(lookAt([0, 0, 5], [0, 0, 0])[14]).toBeCloseTo(-5);
    expect(perspective(1, 1, 0.1, 100)[11]).toBe(-1);
  });
  it('light enough for a phone: each shape is a few hundred triangles at most', () => {
    expect(triangles(box())).toBe(12);
    expect(triangles(sphere())).toBeLessThan(300); expect(triangles(cylinder())).toBeLessThan(100);
  });
});

describe('6.7 v2 — the scene (a real ground around the trainee) + the first-person eyes', () => {
  const s = createMatch({ teams: { A: ['me', 'mate'], B: ['b1', 'b2'] }, bots: ['b1', 'b2'], seconds: 60 });
  const snap = snapshot(s);
  it('the ground: grass stripes, lines + the centre circle, two goals with nets, the stands', () => {
    const st = staticScene();
    expect(st.length).toBeGreaterThan(40);
    expect(st.filter(i => i.mesh === 'cylinder').length).toBe(4);           // the 4 goal posts
  });
  it('the players + the ball; MY figure is NOT drawn (the camera is my eyes)', () => {
    const d = dynamicScene(snap, { me: 'me', sport: 'football' });
    const heads = d.filter(i => i.mesh === 'sphere' && i.color !== undefined && i.model[13] > 1.5);
    expect(heads).toHaveLength(3);                                          // mate + 2 bots — not me
    expect(d.some(i => i.mesh === 'sphere' && i.model[13] < 0.8)).toBe(true);   // the ball
  });
  it('the sport is seen: amputee football — two crutches; a wheelchair sport — a chair on wheels', () => {
    const crutches = figure({ x: 5, y: 5, team: 'A' }, 'footballAmputee').filter(i => i.model[0] < 0.1 && i.mesh === 'cylinder');
    expect(crutches).toHaveLength(2);
    expect(figure({ x: 5, y: 5, team: 'B' }, 'basketballWheelchair').filter(i => i.mesh === 'cylinder').length).toBeGreaterThanOrEqual(3);
  });
  it('first person: at my player\'s eye height, looking at the ball; seated lower; on the bench — a spectator up high', () => {
    const cam = firstPerson(snap, 'me');
    expect(cam.eye).toEqual([snap.players.me[0], EYE_H.standing, snap.players.me[1]]);
    expect(firstPerson(snap, 'me', null, 0.1, { seated: true }).eye[1]).toBe(EYE_H.seated);
    const benched = { ...snap, players: { ...snap.players, me: [...snap.players.me.slice(0, 3), 1, 0, 0] } };
    expect(firstPerson(benched, 'me').eye[1]).toBe(SPECTATOR_H);
    expect(firstPerson(benched, 'me').eye[0]).toBe(-2);                   // above my own goal (team A's is at x = 0)
  });
  it('the head turns smoothly — never a snap', () => {
    const a = firstPerson(snap, 'me');
    const moved = { ...snap, ball: { x: snap.ball.x + 6, y: snap.ball.y + 6 } };
    const b = firstPerson(moved, 'me', a, 0.1);
    const full = firstPerson(moved, 'me');
    expect(b.target[0]).toBeGreaterThan(a.target[0]); expect(b.target[0]).toBeLessThan(full.target[0]);
  });
});

describe('6.7 v2 — PHYSICAL CONTROL ONLY', () => {
  const frame = (t, amp, kick = 0, shift = 0) => {
    const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5 }));
    lm[11] = { x: 0.45 + shift, y: 0.3 }; lm[12] = { x: 0.55 + shift, y: 0.3 }; lm[23] = { x: 0.5, y: 0.55 };
    const w = Math.sin(t / 80) * amp;
    for (const i of [25, 26, 27, 28, 15, 16]) lm[i] = { x: 0.5, y: 0.7 + (i % 2 ? w : -w) };
    if (kick) lm[27] = { x: 0.5 + kick, y: 0.6 };
    return lm;
  };
  const warm = () => { const st = createBodyInput('legs'); for (let t = 0; t < 6000; t += 66) warmFrame(st, frame(t, 0.05, t % 1980 < 66 ? 0.3 : 0), t); finishWarmUp(st); return st; };
  it('a STRONG kick (≥ 60 % of my hardest) = a shot; a SOFT touch = a pass', () => {
    const st = warm(); let hard = null; let soft = null;
    for (let t = 7000; t < 7400; t += 66) { const r = matchFrame(st, frame(t, 0.02, t === 7264 ? 0.3 : 0), t); if (r.kick || r.pass) hard = r; }
    for (let t = 8000; t < 8400; t += 66) { const r = matchFrame(st, frame(t, 0.02, t === 8264 ? 0.12 : 0), t); if (r.kick || r.pass) soft = r; }
    expect(hard).toMatchObject({ kick: true, pass: false }); expect(hard.power).toBeGreaterThanOrEqual(SHOT_MIN);
    expect(soft).toMatchObject({ kick: false, pass: true }); expect(soft.power).toBeLessThan(SHOT_MIN);
  });
  it('leaning steers: my right (the picture\'s left — a front camera is a mirror) → +1; a small sway → 0', () => {
    const st = warm();
    expect(leanOf(st, frame(0, 0, 0, -0.12))).toBe(1);
    expect(leanOf(st, frame(0, 0, 0, 0.12))).toBe(-1);
    expect(leanOf(st, frame(0, 0, 0, 0.01))).toBe(0);
  });
  it('in the match, the lean moves my player to that side (team A: right = +y; team B: right = −y)', () => {
    const run = (team, lean) => {
      let s = createMatch({ teams: team === 'A' ? { A: ['me'], B: ['bot'] } : { A: ['bot'], B: ['me'] }, bots: ['bot'], seconds: 30 });
      for (let i = 0; i < 15; i++) s = step(s, { me: { effort: 1, lean } });
      return s.players.me.y;
    };
    expect(run('A', 1)).toBeGreaterThan(run('A', 0)); expect(run('A', -1)).toBeLessThan(run('A', 0));
    expect(run('B', 1)).toBeLessThan(run('B', 0));
    expect(FIELD.h).toBe(20);
  });
  it('the screen has NO game buttons; the test input is read only behind the tests\' own flag', () => {
    const src = readFileSync(new URL('../pitch/PitchScreen.jsx', import.meta.url), 'utf8');
    for (const label of ['🏃 רוץ', '🦶 בעט', '↪ מסור']) expect(src).not.toContain(label);
    expect(src).toContain("window.__PITCH_TEST === true ? window.__PITCH_TEST_INPUT");
    expect(src).not.toMatch(/__PITCH_TEST\s*=\s*true/);                      // the app never turns it on
  });
});
