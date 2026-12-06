import { describe, it, expect } from 'vitest';
import { createMatchStats } from '../matchStats.js';

describe('the game analytics', () => {
  it('possession = the time since each team\'s last touch, the ball on the pitch', () => {
    const st = createMatchStats();
    let t = 0;
    for (let i = 0; i < 30; i++) st.update({ t: (t += 100), ball: { x: 20, y: 20 }, lastTouch: { t: 1, team: 'A' }, players: 8 });
    for (let i = 0; i < 10; i++) st.update({ t: (t += 100), ball: { x: 40, y: 20 }, lastTouch: { t: 3000, team: 'B' }, players: 8 });
    const s = st.summary();
    expect(s.possession).toEqual({ A: 74, B: 26 });
    expect(s.touches).toEqual({ A: 1, B: 1 });
  });
  it('the thirds from team A\'s point of view, and after the ends swap', () => {
    const st = createMatchStats({ pitchLength: 60, sides: { A: 'left', B: 'right' } });
    let t = 0;
    for (let i = 0; i < 10; i++) st.update({ t: (t += 100), ball: { x: 55, y: 20 }, lastTouch: { t: 1, team: 'A' } });   // A attacks right
    st.swapSides();
    for (let i = 0; i < 10; i++) st.update({ t: (t += 100), ball: { x: 55, y: 20 }, lastTouch: { t: 1, team: 'A' } });   // now A defends right
    const s = st.summary();
    expect(s.thirdsForA.attacking).toBeGreaterThan(40);
    expect(s.thirdsForA.defensive).toBeGreaterThan(40);
  });
  it('the coverage: how much of the time the ball and the players were seen', () => {
    const st = createMatchStats();
    let t = 0;
    for (let i = 0; i < 10; i++) st.update({ t: (t += 100), ball: i < 5 ? { x: 30, y: 20 } : null, lastTouch: null, players: i < 8 ? 6 : 0 });
    const s = st.summary();
    expect(s.coverage.ball).toBe(44);
    expect(s.coverage.players).toBe(78);
  });
  it('the ball\'s top speed (a detection jump over 130 km/h is ignored); per-half possession', () => {
    const st = createMatchStats();
    st.update({ t: 0, ball: { x: 10, y: 20 }, lastTouch: { t: 1, team: 'A' }, period: 1 });
    st.update({ t: 100, ball: { x: 12, y: 20 }, lastTouch: { t: 1, team: 'A' }, period: 1 });       // 72 km/h
    st.update({ t: 200, ball: { x: 30, y: 20 }, lastTouch: { t: 1, team: 'A' }, period: 2 });       // a jump — ignored
    const s = st.summary();
    expect(s.topSpeedKmh).toBe(72);
    expect(s.halves['1'].A).toBe(100);
  });
});
