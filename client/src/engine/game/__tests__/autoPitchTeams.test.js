import { describe, it, expect } from 'vitest';
import { fitHeightLine, createGroundScale } from '../groundScale.js';
import { splitTeams, medianColour } from '../teamColors.js';
import { pitchTop } from '../pitchLines.js';

describe('metres without a calibration — from the players\' heights', () => {
  it('the height line h = c·(v − vh) is found, robust to a crouching / cut box', () => {
    const s = [];
    for (let v = 0.5; v <= 0.95; v += 0.05) s.push({ v, h: 0.4 * (v - 0.3) });
    s.push({ v: 0.7, h: 0.02 }, { v: 0.8, h: 0.5 });                       // two outliers
    const L = fitHeightLine(s);
    expect(L.c).toBeCloseTo(0.4, 1);
    expect(L.vh).toBeCloseTo(0.3, 1);
  });
  it('a metre across is the same metre near and far (the scale follows the depth)', () => {
    const g = createGroundScale({ aspect: 16 / 9 });
    const boxes = [];
    for (let v = 0.5; v <= 0.95; v += 0.05) { const h = 0.4 * (v - 0.3); boxes.push({ x: 0.5, y: v - h / 2, w: h / 3, h }); }
    for (let i = 0; i < 3; i++) g.add(boxes);
    expect(g.ready()).toBe(true);
    // two points one "person-width" apart at two depths → the same metres across
    const near = (u) => g.toGround(u, 0.9); const far = (u) => g.toGround(u, 0.55);
    const dNear = near(0.6).x - near(0.5).x; const dFar = far(0.6).x - far(0.5).x;
    expect(dFar / dNear).toBeGreaterThan(2);                                  // far away the same image gap is more metres
    expect(g.toGround(0.5, 0.2)).toBeNull();                                  // above the horizon
  });
});

describe('the two teams found automatically (the crutch carriers\' shirts)', () => {
  it('two kits → two groups, whatever the shade', () => {
    const cols = [];
    for (let i = 0; i < 20; i++) { const k = 0.6 + (i % 5) * 0.1; cols.push({ r: 30 * k, g: 60 * k, b: 170 * k }); }   // blue, shaded
    for (let i = 0; i < 18; i++) { const k = 0.6 + (i % 5) * 0.1; cols.push({ r: 60 * k, g: 190 * k, b: 50 * k }); }   // green
    const t = splitTeams(cols);
    expect(t.nA + t.nB).toBe(38);
    const blue = [t.A, t.B].find(c => c.b > c.g); const green = [t.A, t.B].find(c => c.g > c.b);
    expect(blue).toBeTruthy(); expect(green).toBeTruthy();
    expect(t.distinct).toBe(true);
  });
  it('one kit only → no clear split', () => {
    const cols = Array.from({ length: 20 }, (_, i) => ({ r: 50 + (i % 3), g: 60, b: 170 - (i % 4) }));
    const t = splitTeams(cols);
    expect(!t || !t.distinct).toBe(true);
  });
  it('the median colour of a shirt ignores a stray sample', () => {
    expect(medianColour([{ r: 10, g: 20, b: 200 }, { r: 12, g: 22, b: 190 }, { r: 250, g: 250, b: 250 }])).toEqual({ r: 12, g: 22, b: 200 });
  });
});

describe('the pitch area found automatically (no taps)', () => {
  it('grass at the bottom, boards, then green trees above: the pitch ends at the boards', () => {
    const w = 40; const h = 60; const img = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const c = y >= 30 ? [50, 120, 50] : y >= 22 ? [200, 60, 40] : [40, 110, 45];   // grass / red boards / trees
      img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = 255;
    }
    const top = pitchTop(img, w, h);
    expect(Math.max(...top)).toBeLessThanOrEqual(31);
    expect(Math.min(...top)).toBeGreaterThanOrEqual(29);
  });
});
