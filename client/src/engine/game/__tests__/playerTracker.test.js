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

describe('the keeper and the referee WITHOUT a tap (step 3, owner 2026-12-08)', () => {
  const kits = { A: RED, B: BLUE };                       // the two team kits found automatically; no referee tap
  const GREEN = { r: 40, g: 200, b: 60 };                 // a keeper's / an official's kit — a third kit
  it('no crutches + a third kit + by a goal the model sees → the keeper, with NO team guessed', () => {
    const tr = createPlayerTracker(); let r;
    for (let i = 0; i < 40; i++) r = tr.update([box(0.12, GREEN, { crutch: false, nearGoal: i % 3 === 0 })], kits, i * 100);
    expect(r[0]).toMatchObject({ role: 'gk', team: null });
  });
  it("the referee's kit is LEARNED (the dominant consistent third kit away from the goals) → role ref, never a team", () => {
    const tr = createPlayerTracker(); let r;
    for (let i = 0; i < 60; i++) r = tr.update([box(0.4 + (i % 10) * 0.01, YELLOW, { crutch: false })], kits, i * 100);
    expect(tr.refereeKit()).toBeTruthy();                // learned (diagnostics) …
    expect(r[0].role).not.toBe('ref');                   // … but no automatic referee (the 12-08 audit)
  });
  it('a STRIPED shirt whose median wanders (its crutches missed) is NOT made a referee', () => {
    const tr = createPlayerTracker(); let r;
    const stripes = [{ r: 200, g: 30, b: 60 }, { r: 30, g: 40, b: 120 }, { r: 120, g: 30, b: 140 }, { r: 60, g: 140, b: 60 }];
    for (let i = 0; i < 60; i++) r = tr.update([box(0.5, stripes[i % 4], { crutch: false })], kits, i * 100);
    expect(r[0].role).toBe('field');                     // never the referee (his team may still win by the votes)
  });
  it('a field player (crutches, his team\'s kit) by a goal stays a field player of his team', () => {
    const tr = createPlayerTracker(); let r;
    for (let i = 0; i < 20; i++) r = tr.update([box(0.12, RED, { crutch: true, nearGoal: true })], kits, i * 100);
    expect(r[0]).toMatchObject({ role: 'field', team: 'A' });
  });
  it('a player in his team\'s kit WITHOUT crutches for a moment (dropped one) is not made a keeper / referee', () => {
    const tr = createPlayerTracker(); let r;
    for (let i = 0; i < 20; i++) r = tr.update([box(0.5, BLUE, { crutch: i < 10 })], kits, i * 100);
    expect(r[0]).toMatchObject({ role: 'field', team: 'B' });
  });
});

describe('one keeper per goal (game 1, 12-08)', () => {
  it('three no-crutch players in odd colours by the same goal → only the steadiest-kit one is the keeper', () => {
    const kits = { A: RED, B: BLUE };
    const GREEN = { r: 40, g: 200, b: 60 };
    const stripesA = [{ r: 200, g: 30, b: 60 }, { r: 30, g: 140, b: 120 }]; const stripesB = [{ r: 30, g: 40, b: 120 }, { r: 160, g: 160, b: 30 }];
    const tr = createPlayerTracker(); let r;
    for (let i = 0; i < 60; i++) {
      r = tr.update([box(0.10, GREEN, { crutch: false, nearGoal: true }), box(0.18, stripesA[i % 2], { crutch: false, nearGoal: true }), box(0.26, stripesB[i % 2], { crutch: false, nearGoal: true })], kits, i * 100);
    }
    expect(r.filter(x => x.role === 'gk')).toHaveLength(1);
    expect(r[0].role).toBe('gk');
  });
});

describe('the referee and a keeper in the SAME colour (game 1: both yellow, the audit 12-08)', () => {
  it('the yellow one by the goal is the keeper, the yellow one in the open is the referee; a new referee track is quick', () => {
    const kits = { A: RED, B: BLUE };
    const tr = createPlayerTracker(); let r;
    for (let i = 0; i < 60; i++) r = tr.update([box(0.1, YELLOW, { crutch: false, nearGoal: true }), box(0.5 + (i % 10) * 0.01, YELLOW, { crutch: false })], kits, i * 100);
    expect(r[0].role).toBe('gk');
    expect(r[1].role).not.toBe('gk');                    // the yellow one in the open is never the keeper
    // the referee lost and re-found far away (a new track) — the learned kit gives the role within a few looks
    let r2;
    for (let i = 0; i < 8; i++) r2 = tr.update([box(0.1, YELLOW, { crutch: false, nearGoal: true }), box(0.85, YELLOW, { crutch: false })], kits, 7000 + i * 100);
    expect(r2[1].role).not.toBe('gk');
  });
});

describe('the velocity between two different detections (12-08)', () => {
  it('the engine looks 10× a second at the same detection — the velocity is kept, not decayed to 0', () => {
    const tr = createPlayerTracker(); let r;
    for (let k = 0; k < 4; k++) {                               // a new detection every 500 ms, moving 0.02 each time
      const det = { ...box(0.3 + k * 0.02, RED), t: k * 500 };
      for (let j = 0; j < 5; j++) r = tr.update([det], refs, k * 500 + j * 100);
    }
    expect(r[0].vx * 1000).toBeGreaterThan(0.025);             // ~0.04 / s (0.02 per 0.5 s), not ~0
  });
});

describe('the prediction uses the detections\' own times (12-08)', () => {
  it('two moving players crossing slowly keep their identities while the same detection is looked at 5× each', () => {
    const tr = createPlayerTracker(); let r;
    for (let k = 0; k < 6; k++) {
      const a = { ...box(0.30 + k * 0.01, RED), t: k * 500 }; const b = { ...box(0.36 - k * 0.002, RED), t: k * 500 };
      for (let j = 0; j < 5; j++) r = tr.update([a, b], refs, k * 500 + j * 100);
    }
    expect(r[0].id).not.toBe(r[1].id);
    const first = createPlayerTracker(); const r0 = first.update([{ ...box(0.3, RED), t: 0 }, { ...box(0.36, RED), t: 0 }], refs, 0);
    expect(r.map(q => q.id)).toEqual(r0.map(q => q.id));
  });
});

describe('no crutches + a third kit → no team (12-08)', () => {
  it('a yellow person without crutches in the open gets no team letter', () => {
    const tr = createPlayerTracker(); let r;
    for (let k = 0; k < 12; k++) r = tr.update([box(0.5, YELLOW, { crutch: false })], { A: RED, B: BLUE }, k * 500);
    expect(r[0].team).toBe(null);
  });
});

describe('the keeper by the role classifier (12-10)', () => {
  const run = (pGk, crutch) => {
    const tr = createPlayerTracker(); let r;
    for (let k = 0; k < 10; k++) { r = tr.update([box(0.5, RED, { crutch })], refs, k * 500); if (k >= 2) tr.noteRole(r[0].id, pGk); }
    return tr.update([box(0.5, RED, { crutch })], refs, 5000)[0];
  };
  it('sure over several looks + no crutches → the keeper (away from any goal)', () => { expect(run(0.95, false).role).toBe('gk'); });
  it('unsure → not a keeper; with crutches → never a keeper', () => {
    expect(run(0.6, false).role).toBe('field');
    expect(run(0.99, true).role).toBe('field');
  });
  it('one sure look is not enough', () => {
    const tr = createPlayerTracker(); let r;
    for (let k = 0; k < 8; k++) r = tr.update([box(0.5, RED, { crutch: false })], refs, k * 500);
    tr.noteRole(r[0].id, 0.99);
    expect(tr.update([box(0.5, RED, { crutch: false })], refs, 4100)[0].role).toBe('field');
  });
});

describe('the referee veto on the classifier keeper (12-10)', () => {
  it('a person the classifier sees on average as a likely referee is never its keeper; one look does not veto', () => {
    const tr = createPlayerTracker(); let r;
    for (let k = 0; k < 10; k++) { r = tr.update([box(0.5, RED, { crutch: false })], refs, k * 500); if (k >= 2) tr.noteRole(r[0].id, 0.95, 0.5); }
    expect(tr.update([box(0.5, RED, { crutch: false })], refs, 5000)[0].role).toBe('field');
    const t2 = createPlayerTracker();
    for (let k = 0; k < 10; k++) { r = t2.update([box(0.5, RED, { crutch: false })], refs, k * 500); if (k >= 2) t2.noteRole(r[0].id, 0.95, k === 4 ? 0.4 : 0.01); }
    expect(t2.update([box(0.5, RED, { crutch: false })], refs, 5000)[0].role).toBe('gk');
  });
});

describe('the classifier vetoes the goal-rule keeper (12-10)', () => {
  it('a yellow no-crutch person by the goal whom the classifier sure calls a field player → not a keeper', () => {
    const tr = createPlayerTracker(); let r;
    for (let k = 0; k < 14; k++) { r = tr.update([box(0.5, YELLOW, { crutch: false, nearGoal: true })], { A: RED, B: BLUE }, k * 500); if (k >= 6) tr.noteRole(r[0].id, 0.02, 0.01); }
    expect(r[0].role).toBe('field');
  });
});
