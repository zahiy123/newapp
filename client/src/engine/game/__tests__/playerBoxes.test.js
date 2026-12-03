import { describe, it, expect } from 'vitest';
import { boxesToPlayers, crutchTip } from '../playerBoxes.js';

const person = (x, y, w = 0.03, h = 0.12, score = 0.8) => ({ x, y, w, h, score });

describe('the referee players from detection boxes', () => {
  it('the ground point = the bottom centre; the shirt point = the upper body', () => {
    const [p] = boxesToPlayers([person(0.5, 0.6)], []);
    expect(p.foot.x).toBeCloseTo(0.5, 6);
    expect(p.foot.y).toBeCloseTo(0.66, 6);
    expect(p.torso.y).toBeLessThan(0.6);
    expect(p.lying).toBe(false);
  });
  it('the pitch filter drops the bench / the crowd (their ground point off the pitch)', () => {
    const onPitch = (x, y) => y > 0.4;
    const ps = boxesToPlayers([person(0.5, 0.6), person(0.2, 0.3)], [], onPitch);
    expect(ps).toHaveLength(1);
    expect(ps[0].foot.x).toBeCloseTo(0.5, 6);
  });
  it('a low score is dropped', () => {
    expect(boxesToPlayers([person(0.5, 0.6, 0.03, 0.12, 0.2)], [])).toHaveLength(0);
  });
  it('a box wider than tall = down (a fallen player / a slide)', () => {
    expect(boxesToPlayers([person(0.5, 0.6, 0.12, 0.05)], [])[0].lying).toBe(true);
  });
  it('a crutch held beside the body → that player, the tip at the crutch bottom', () => {
    const ps = boxesToPlayers([person(0.3, 0.6), person(0.7, 0.6)], [{ x: 0.716, y: 0.63, w: 0.008, h: 0.07 }]);
    expect(ps[0].crutchTips).toHaveLength(0);
    expect(ps[1].crutchTips).toHaveLength(1);
    expect(ps[1].crutchTips[0].y).toBeCloseTo(0.665, 6);
  });
  it('a crutch far from everyone belongs to nobody', () => {
    const ps = boxesToPlayers([person(0.3, 0.6)], [{ x: 0.9, y: 0.2, w: 0.008, h: 0.07 }]);
    expect(ps[0].crutchTips).toHaveLength(0);
  });
  it('a slanted crutch: the tip is the outer lower corner (away from the body)', () => {
    expect(crutchTip({ x: 0.55, y: 0.6, w: 0.04, h: 0.08 }, 0.5).x).toBeCloseTo(0.57, 6);
    expect(crutchTip({ x: 0.45, y: 0.6, w: 0.04, h: 0.08 }, 0.5).x).toBeCloseTo(0.43, 6);
  });
});
