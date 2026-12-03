import { describe, it, expect } from 'vitest';
import { createPlayerTracker, colourDist } from '../playerTracker.js';

const RED = { r: 200, g: 40, b: 40 }; const BLUE = { r: 40, g: 60, b: 200 }; const YELLOW = { r: 230, g: 210, b: 40 };
const shade = (c, k) => ({ r: c.r * k, g: c.g * k, b: c.b * k });
const refs = { A: RED, B: BLUE, ref: YELLOW };
const box = (x, colour, extra = {}) => ({ x, y: 0.6, w: 0.03, h: 0.12, samples: Array(6).fill(colour), crutch: true, inArea: false, ...extra });

describe('the player tracker — IDs, teams, roles by votes', () => {
  it('a shirt in the SHADE stays its team (chromaticity), where a plain RGB distance would flip it', () => {
    const darkRed = shade(RED, 0.35);
    expect(colourDist(darkRed, RED)).toBeLessThan(colourDist(darkRed, BLUE));
  });
  it('a stable ID while the player moves; the team after a few frames', () => {
    const tr = createPlayerTracker();
    let r;
    for (let i = 0; i < 6; i++) r = tr.update([box(0.30 + i * 0.004, RED), box(0.7, BLUE)], refs, i * 100);
    expect(r[0].id).not.toBe(r[1].id);
    expect(r[0]).toMatchObject({ team: 'A', role: 'field' });
    expect(r[1]).toMatchObject({ team: 'B', role: 'field' });
    const id0 = r[0].id;
    r = tr.update([box(0.7, BLUE), box(0.326, RED)], refs, 700);          // the order changed — the IDs did not
    expect(r[1].id).toBe(id0);
  });
  it('one bad sample frame (a shadow, an occlusion by an opponent) does not flip the team — the votes hold', () => {
    const tr = createPlayerTracker();
    for (let i = 0; i < 10; i++) tr.update([box(0.3, RED)], refs, i * 100);
    const r = tr.update([box(0.3, BLUE)], refs, 1000);                    // one frame of the wrong colour
    expect(r[0].team).toBe('A');
  });
  it('multi-point: a few wrong samples (the arm of an opponent across the shirt) are outvoted', () => {
    const tr = createPlayerTracker();
    let r;
    const mixed = [RED, RED, RED, RED, BLUE, BLUE];
    for (let i = 0; i < 6; i++) r = tr.update([{ ...box(0.3, RED), samples: mixed }], refs, i * 100);
    expect(r[0].team).toBe('A');
  });
  it('the REFEREE: his colour, no crutches → role ref (never a team)', () => {
    const tr = createPlayerTracker();
    let r;
    for (let i = 0; i < 6; i++) r = tr.update([box(0.5, YELLOW, { crutch: false })], refs, i * 100);
    expect(r[0]).toMatchObject({ role: 'ref', team: null });
  });
  it('the GOALKEEPER: in a goal area, without crutches → role gk, with his team', () => {
    const tr = createPlayerTracker();
    let r;
    for (let i = 0; i < 14; i++) r = tr.update([box(0.1, RED, { crutch: false, inArea: true })], refs, i * 100);
    expect(r[0]).toMatchObject({ role: 'gk', team: 'A' });
  });
  it('a field player who walks through the goal area on crutches is not the goalkeeper', () => {
    const tr = createPlayerTracker();
    let r;
    for (let i = 0; i < 14; i++) r = tr.update([box(0.1, RED, { crutch: true, inArea: true })], refs, i * 100);
    expect(r[0].role).toBe('field');
  });
  it('a track survives a short occlusion and is forgotten after a long one', () => {
    const tr = createPlayerTracker({ forgetMs: 1500 });
    const a = tr.update([box(0.3, RED)], refs, 0)[0].id;
    expect(tr.update([box(0.302, RED)], refs, 800)[0].id).toBe(a);
    expect(tr.update([box(0.302, RED)], refs, 3000)[0].id).not.toBe(a);
  });
});
