import { describe, it, expect } from 'vitest';
import { createNearKickIn, createNearLine } from '../nearKickIn.js';

// a flat near touch line at row 150 of 180 (y = 0.833), the pitch ABOVE it (+ side): nx·x + ny·y + c, ny = −1
const line = { nx: 0, ny: -1, c: 150, spanX: 300 };
const run = (k, pts, extra = {}) => { const out = []; let t = 0; for (const p of pts) { t += 100; const r = k.update({ t, ball: p, line, ...extra }); if (r) out.push({ t, ...r }); } return out; };
const rollOut = (x = 0.5) => {
  const pts = [];
  for (let i = 0; i < 5; i++) pts.push({ x, y: 0.76 + i * 0.012 });          // rolling down to the near line
  for (let i = 0; i < 14; i++) pts.push({ x, y: 0.87 });                       // beyond it ≥ 1 s
  return pts;
};

describe('a kick-in on the near side (the touch line nearest the camera)', () => {
  it('a ball rolling over the near line and staying out ≥ 1 s → one kick-in, placed on the line', () => {
    const r = run(createNearKickIn(), rollOut());
    expect(r).toHaveLength(1);
    expect(r[0].y).toBeCloseTo(150 / 180, 3);
  });
  it('a ball only touching the line (within the margin) is still in play', () => {
    const pts = [];
    for (let i = 0; i < 20; i++) pts.push({ x: 0.5, y: 0.838 });               // 1 px past the line
    expect(run(createNearKickIn(), pts)).toHaveLength(0);
  });
  it('out for less than a second (a bouncing ball / a flicker) is not a kick-in', () => {
    const pts = rollOut().slice(0, 10);
    for (let i = 0; i < 8; i++) pts.push({ x: 0.5, y: 0.78 });
    expect(run(createNearKickIn(), pts)).toHaveLength(0);
  });
  it('a detection JUMP from the middle of the pitch to beyond the line is not out', () => {
    const pts = [];
    for (let i = 0; i < 5; i++) pts.push({ x: 0.5, y: 0.5 });
    for (let i = 0; i < 14; i++) pts.push({ x: 0.5, y: 0.9 });
    expect(run(createNearKickIn(), pts)).toHaveLength(0);
  });
  it('a ball in a person\'s box (picked up for the kick-in) is not counted; one call per exit, re-armed back inside', () => {
    const held = run(createNearKickIn(), rollOut(), { people: [{ x: 0.5, y: 0.8, w: 0.06, h: 0.2 }] });
    expect(held).toHaveLength(0);
    const k = createNearKickIn();
    const pts = [...rollOut(), ...rollOut()];                                  // stays out → no second call…
    expect(run(k, pts)).toHaveLength(1);
    const k2 = createNearKickIn();
    const back = [...rollOut()]; for (let i = 0; i < 8; i++) back.push({ x: 0.5, y: 0.7 });
    expect(run(k2, [...back, ...rollOut()])).toHaveLength(2);                  // …but back in play ≥ 0.5 s → re-armed
  });
  it('no line → nothing (never guessed)', () => {
    const k = createNearKickIn(); let n = 0; let t = 0;
    for (const p of rollOut()) { t += 100; if (k.update({ t, ball: p, line: null })) n += 1; }
    expect(n).toBe(0);
  });
});

describe('the near line, stable', () => {
  it('a long, low line seen in 2 looks in a row is used; one look alone is not', () => {
    const nl = createNearLine();
    expect(nl.update({ t: 0, line })).toBeNull();
    expect(nl.update({ t: 250, line: { ...line, c: 152 } })).not.toBeNull();
  });
  it('a line HIGH in the frame (a goal-area line), a short one or a jumping one is refused', () => {
    const nl = createNearLine();
    const high = { nx: 0, ny: -1, c: 70, spanX: 300 };
    nl.update({ t: 0, line: high }); expect(nl.update({ t: 250, line: high })).toBeNull();
    const nl2 = createNearLine(); const short = { ...line, spanX: 60 };
    nl2.update({ t: 0, line: short }); expect(nl2.update({ t: 250, line: short })).toBeNull();
    const nl3 = createNearLine();
    nl3.update({ t: 0, line }); expect(nl3.update({ t: 250, line: { ...line, c: 130 } })).toBeNull();
  });
});
