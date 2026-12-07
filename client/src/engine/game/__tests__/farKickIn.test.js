import { describe, it, expect } from 'vitest';
import { createFarKickIn } from '../farKickIn.js';

const top = new Int32Array(320).fill(90);            // the grass edge at row 90 of 180 → y = 0.5
const run = (k, pts, extra = {}) => { const out = []; let t = 0; for (const p of pts) { t += 100; const r = k.update({ t, ball: p, top, ...extra }); if (r) out.push({ t, ...r }); } return out; };

describe('a kick-in on the far side, from the grass edge', () => {
  it('a ball rolling over the edge and staying out ≥ 1 s → one kick-in', () => {
    const k = createFarKickIn();
    const pts = [];
    for (let i = 0; i < 5; i++) pts.push({ x: 0.5, y: 0.6 - i * 0.02 });       // rolling to the edge
    for (let i = 0; i < 14; i++) pts.push({ x: 0.5, y: 0.47 });                 // out, near the boards
    const r = run(k, pts);
    expect(r).toHaveLength(1);
    expect(r[0].y).toBeCloseTo(0.5, 2);
  });
  it('a LOFTED ball above the edge that comes back within a second is not out', () => {
    const k = createFarKickIn();
    const pts = [];
    for (let i = 0; i < 5; i++) pts.push({ x: 0.5, y: 0.58 - i * 0.015 });
    for (let i = 0; i < 6; i++) pts.push({ x: 0.5, y: 0.45 });                  // 0.6 s up there
    for (let i = 0; i < 6; i++) pts.push({ x: 0.5, y: 0.56 });
    expect(run(k, pts)).toHaveLength(0);
  });
  it('a ball INTO A GOAL (the goal\'s x-range) is never a kick-in', () => {
    const k = createFarKickIn();
    const pts = [];
    for (let i = 0; i < 5; i++) pts.push({ x: 0.3, y: 0.6 - i * 0.02 });
    for (let i = 0; i < 14; i++) pts.push({ x: 0.3, y: 0.47 });
    expect(run(k, pts, { goals: [{ x0: 0.22, x1: 0.36 }] })).toHaveLength(0);
  });
  it('a detection JUMP from the middle of the pitch to beyond the edge is not out', () => {
    const k = createFarKickIn();
    const pts = [];
    for (let i = 0; i < 5; i++) pts.push({ x: 0.5, y: 0.85 });
    for (let i = 0; i < 14; i++) pts.push({ x: 0.5, y: 0.45 });
    expect(run(k, pts)).toHaveLength(0);
  });
  it('a ball held by a person (inside his box) is not out; one call per exit (back inside to re-arm)', () => {
    const k = createFarKickIn();
    const pts = [];
    for (let i = 0; i < 5; i++) pts.push({ x: 0.5, y: 0.6 - i * 0.02 });
    for (let i = 0; i < 14; i++) pts.push({ x: 0.5, y: 0.47 });
    expect(run(k, pts, { people: [{ x: 0.5, y: 0.45, w: 0.04, h: 0.12 }] })).toHaveLength(0);
    const k2 = createFarKickIn();
    const twice = [...pts, ...pts.slice(14)];                                  // stays out longer → still one
    expect(run(k2, twice)).toHaveLength(1);
  });
});
