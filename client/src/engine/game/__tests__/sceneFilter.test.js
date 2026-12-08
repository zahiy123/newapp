import { describe, it, expect } from 'vitest';
import { createSceneFilter } from '../sceneFilter.js';

const run = (f, n, boxes, camAt = () => ({ x: 0, y: 0, cut: 0 })) => { let r; for (let k = 0; k < n; k++) r = f.filter(boxes(k), k * 500, camAt(k)); return r; };

describe('who is in the play (step 2)', () => {
  it('a corner flag (a thin upright box) is never a player', () => {
    const r = createSceneFilter().filter([{ x: 0.6, y: 0.4, w: 0.006, h: 0.09 }, { x: 0.5, y: 0.5, w: 0.035, h: 0.12, crutch: true }], 0, null);
    expect(r.keep).toHaveLength(1);
    expect(r.dropped[0].why).toBe('thin');
  });
  it('a photographer standing still at the bottom edge for 4 s → a bystander; a player with crutches there is kept', () => {
    const f = createSceneFilter();
    const r = run(f, 10, () => [{ x: 0.1, y: 0.85, w: 0.06, h: 0.2 }, { x: 0.4, y: 0.84, w: 0.05, h: 0.2, crutch: true }]);
    expect(r.dropped.map(d => d.why)).toEqual(['bystander']);
    expect(r.keep).toHaveLength(1);
  });
  it('the goalkeeper (no crutch, still) by his goal — not at the edge — is kept', () => {
    const r = run(createSceneFilter(), 12, () => [{ x: 0.3, y: 0.42, w: 0.02, h: 0.07 }]);
    expect(r.keep).toHaveLength(1);
  });
  it('the camera pans: a bystander moving only WITH the picture is still a bystander; a walking person at the edge is not', () => {
    const f = createSceneFilter();
    const pan = run(f, 10, (k) => [{ x: 0.1 + k * 0.01, y: 0.85, w: 0.06, h: 0.2 }], (k) => ({ x: k * 0.01, y: 0, cut: 0 }));
    expect(pan.dropped).toHaveLength(1);
    const walk = run(createSceneFilter(), 10, (k) => [{ x: 0.1 + k * 0.03, y: 0.85, w: 0.06, h: 0.2 }]);
    expect(walk.keep).toHaveLength(1);
  });
});

describe('a slow walker by the line is not a bystander (12-08)', () => {
  it('moving 0.012 of the frame each half second (under the match radius) — he leaves his origin → kept', () => {
    const r = run(createSceneFilter(), 12, (k) => [{ x: 0.1 + k * 0.012, y: 0.86, w: 0.06, h: 0.2 }]);
    expect(r.keep).toHaveLength(1);
  });
});
