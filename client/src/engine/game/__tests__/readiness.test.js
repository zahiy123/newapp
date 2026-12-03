import { describe, it, expect } from 'vitest';
import { createReadiness } from '../readiness.js';

const all = { models: { pose: true, crutch: true, ball: true }, players: 6, crutches: 3, ball: true };

describe('the pre-game lock (readiness)', () => {
  it('ready only after a STABLE run — not one lucky sample', () => {
    const r = createReadiness({ window: 8, need: 6 });
    let s;
    for (let i = 0; i < 5; i++) s = r.update(all);
    expect(s.ready).toBe(false);
    s = r.update(all);
    expect(s.ready).toBe(true);
    expect(s.items.ball).toEqual({ ok: true, seen: 6, of: 8 });
  });
  it('a flickering ball (seen in half the samples) is not stable', () => {
    const r = createReadiness({ window: 8, need: 6 });
    let s;
    for (let i = 0; i < 12; i++) s = r.update({ ...all, ball: i % 2 === 0 });
    expect(s.items.ball.ok).toBe(false);
    expect(s.items.players.ok).toBe(true);
    expect(s.ready).toBe(false);
  });
  it('a model not loaded / not running blocks the lock', () => {
    const r = createReadiness({ window: 4, need: 3 });
    let s;
    for (let i = 0; i < 6; i++) s = r.update({ ...all, models: { pose: true, crutch: false, ball: true } });
    expect(s.items.models.ok).toBe(false);
    expect(s.ready).toBe(false);
  });
  it('players: at least two in the frame', () => {
    const r = createReadiness({ window: 4, need: 3 });
    let s;
    for (let i = 0; i < 6; i++) s = r.update({ ...all, players: 1 });
    expect(s.items.players.ok).toBe(false);
  });
  it('the window forgets old samples: lost after the ball disappears for long', () => {
    const r = createReadiness({ window: 4, need: 3 });
    let s;
    for (let i = 0; i < 4; i++) s = r.update(all);
    expect(s.items.ball.ok).toBe(true);
    for (let i = 0; i < 2; i++) s = r.update({ ...all, ball: false });
    expect(s.items.ball.ok).toBe(false);
  });
});
