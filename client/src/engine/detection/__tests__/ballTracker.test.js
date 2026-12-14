import { describe, it, expect } from 'vitest';
import { createBallTracker } from '../ballTracker.js';

// a detection given in FRAME coordinates, converted into the region's own coordinates (what the model returns)
const inRegion = (r, x, y, score = 0.8, s = 0.02) => ({ x: (x - r.x) / r.w, y: (y - r.y) / r.h, w: s / r.w, h: s / r.h, score });

describe('the smart ball tracker', () => {
  it('searches the whole frame until a ball is found, then tracks a window around it', () => {
    const tr = createBallTracker({ searchTiles: false, confirmMs: 0, confirmEvery: 0, windowFrac: 0.5 });
    let r = tr.nextRegion(0);
    expect(r).toMatchObject({ x: 0, y: 0, w: 1, h: 1, mode: 'search' });
    const b = tr.update(r, [inRegion(r, 0.6, 0.7)], 0);
    expect(b.x).toBeCloseTo(0.6, 5);
    r = tr.nextRegion(50);
    expect(r.mode).toBe('track');
    expect(r.w).toBeCloseTo(0.5, 5);
    expect(r.x + r.w / 2).toBeCloseTo(0.6, 5);                      // centred on the ball
  });
  it('a window detection is mapped back to the frame', () => {
    const tr = createBallTracker({ searchTiles: false, confirmMs: 0, confirmEvery: 0, windowFrac: 0.5 });
    tr.update(tr.nextRegion(0), [inRegion({ x: 0, y: 0, w: 1, h: 1 }, 0.5, 0.5)], 0);
    const r = tr.nextRegion(40);
    const b = tr.update(r, [{ x: 0.6, y: 0.5, w: 0.05, h: 0.05, score: 0.9 }], 40);
    expect(b.x).toBeCloseTo(r.x + 0.6 * r.w, 6);
    expect(b.w).toBeCloseTo(0.05 * r.w, 6);
  });
  it('the window follows the ball by its velocity', () => {
    const tr = createBallTracker({ searchTiles: false, confirmMs: 0, confirmEvery: 0, windowFrac: 0.4 });
    tr.update(tr.nextRegion(0), [inRegion({ x: 0, y: 0, w: 1, h: 1 }, 0.30, 0.6)], 0);
    let r = tr.nextRegion(100);
    tr.update(r, [inRegion(r, 0.35, 0.6)], 100);                     // moving right 0.05 / 100 ms
    r = tr.nextRegion(200);
    expect(r.x + r.w / 2).toBeGreaterThan(0.36);                     // the window leads the ball
  });
  it('the pitch filter: a "ball" in the sky is never picked', () => {
    const tr = createBallTracker({ searchTiles: false, confirmMs: 0, confirmEvery: 0, searchTiles: false });
    const onPitch = (x, y) => y > 0.35;                              // the pitch starts at 35 % of the height
    const r = tr.nextRegion(0);
    const b = tr.update(r, [inRegion(r, 0.5, 0.1, 0.95), inRegion(r, 0.2, 0.8, 0.6)], 0, onPitch);
    expect(b.y).toBeCloseTo(0.8, 5);
  });
  it('in TRACK a confident far-away candidate is not "the ball" (gated); in SEARCH the most confident wins', () => {
    const tr = createBallTracker({ searchTiles: false, confirmMs: 0, confirmEvery: 0, windowFrac: 1, gate: 0.1 });       // a full-frame "window" to test the gate alone
    tr.update(tr.nextRegion(0), [inRegion({ x: 0, y: 0, w: 1, h: 1 }, 0.5, 0.5)], 0);
    const r = { x: 0, y: 0, w: 1, h: 1 };
    const b = tr.update(r, [inRegion(r, 0.9, 0.9, 0.99), inRegion(r, 0.52, 0.5, 0.6)], 30);
    expect(b.x).toBeCloseTo(0.52, 5);
  });
  it('misses widen the window, then the tracker goes back to searching the whole frame', () => {
    const tr = createBallTracker({ searchTiles: false, confirmMs: 0, confirmEvery: 0, windowFrac: 0.4, growPerMiss: 0.25, maxMisses: 2 });
    tr.update(tr.nextRegion(0), [inRegion({ x: 0, y: 0, w: 1, h: 1 }, 0.5, 0.5)], 0);
    let r = tr.nextRegion(10); tr.update(r, [], 10);
    r = tr.nextRegion(20);
    expect(r.w).toBeCloseTo(0.5, 5);                                 // 0.4 × 1.25
    tr.update(r, [], 20);
    r = tr.nextRegion(30); tr.update(r, [], 30);
    expect(tr.nextRegion(40).mode).toBe('search');
  });
  it('the reported ball expires after staleMs', () => {
    const tr = createBallTracker({ searchTiles: false, confirmMs: 0, confirmEvery: 0, staleMs: 500 });
    tr.update(tr.nextRegion(0), [inRegion({ x: 0, y: 0, w: 1, h: 1 }, 0.5, 0.5)], 0);
    expect(tr.current(400)).not.toBeNull();
    expect(tr.current(700)).toBeNull();
  });
  it('a low score is ignored', () => {
    const tr = createBallTracker({ searchTiles: false, confirmMs: 0, confirmEvery: 0, threshold: 0.5 });
    const r = tr.nextRegion(0);
    expect(tr.update(r, [inRegion(r, 0.5, 0.5, 0.3)], 0)).toBeNull();
  });
});

describe('the ACTIVE ball first (owner 2026-12-08, step 2)', () => {
  const det = (x, y, score = 0.8) => ({ x, y, w: 0.01, h: 0.01, score });
  const full = { x: 0, y: 0, w: 1, h: 1 };
  it('a ball near the players beats a more confident ball standing alone (a spare ball)', () => {
    const tr = createBallTracker({ searchTiles: false, confirmMs: 0, confirmEvery: 0, windowFrac: 1 });
    tr.setContext({ players: [{ x: 0.5, y: 0.62, h: 0.12 }], cam: { x: 0, y: 0, cut: 0 } });
    const b = tr.update(full, [det(0.9, 0.3, 0.95), det(0.52, 0.6, 0.7)], 0);
    expect(b.x).toBeCloseTo(0.52, 2);
  });
  it('a ball still for 3 s with nobody near is SET ASIDE; the play\'s ball is taken even outside the tracking gate', () => {
    const tr = createBallTracker({ searchTiles: false, confirmMs: 0, confirmEvery: 0, windowFrac: 1 });
    tr.setContext({ players: [{ x: 0.2, y: 0.62, h: 0.12 }], cam: { x: 0, y: 0, cut: 0 } });
    let b;
    for (let t = 0; t <= 3500; t += 250) b = tr.update(full, [det(0.85, 0.4)], t);           // alone, still
    expect(b).toBeNull();                                                                       // set aside by now
    b = tr.update(full, [det(0.85, 0.4), det(0.21, 0.6, 0.6)], 3750);
    expect(b.x).toBeCloseTo(0.21, 2);
  });
  it('the camera pans: a spare ball moving WITH the picture stays set aside (its spot moves with the camera)', () => {
    const tr = createBallTracker({ searchTiles: false, confirmMs: 0, confirmEvery: 0, windowFrac: 1 });
    let b;
    for (let t = 0, k = 0; t <= 4000; t += 250, k++) {
      tr.setContext({ players: [], cam: { x: k * 0.01, y: 0, cut: 0 } });
      b = tr.update(full, [det(0.6 + k * 0.01, 0.4)], t);
    }
    expect(b).toBeNull();
  });
  it('a ball in FLIGHT on a long pass (away from the players for a moment) is kept, not swapped for a "ball" near a player', () => {
    const tr = createBallTracker({ searchTiles: false, confirmMs: 0, confirmEvery: 0, windowFrac: 1, gate: 0.2 });
    tr.setContext({ players: [{ x: 0.2, y: 0.62, h: 0.12 }, { x: 0.8, y: 0.62, h: 0.12 }], cam: { x: 0, y: 0, cut: 0 } });
    tr.update(full, [det(0.22, 0.6)], 0);
    let b;
    for (let k = 1; k <= 4; k++) b = tr.update(full, [det(0.22 + k * 0.1, 0.55), det(0.81, 0.6, 0.6)], k * 200);   // flying
    expect(b.x).toBeCloseTo(0.62, 2);
  });
});

describe('the spare spot does not drift away (game 1, 12-08)', () => {
  it('a still ball, the camera\'s motion estimate NOISY (no real pan) → still set aside after 3 s', () => {
    const tr = createBallTracker({ searchTiles: false, confirmMs: 0, confirmEvery: 0, windowFrac: 1 });
    const full = { x: 0, y: 0, w: 1, h: 1 };
    let b; let cx = 0;
    for (let t = 0, k = 0; t <= 4000; t += 250, k++) {
      cx += (k % 2 ? 0.0035 : -0.0035);                    // the estimate's noise (zero-mean, ~0.29 px of 80 measured), no pan
      tr.setContext({ players: [], cam: { x: cx, y: 0, cut: 0 } });
      b = tr.update(full, [{ x: 0.64, y: 0.73, w: 0.01, h: 0.01, score: 0.8 }], t);
    }
    expect(b).toBeNull();
  });
});

describe('"near a player" = near his FEET (game 1, 12-08: a time-out, a spectator close to the camera)', () => {
  it('a ball lying alone mid-frame is set aside even with a TALL spectator at the bottom of the frame', () => {
    const tr = createBallTracker({ searchTiles: false, confirmMs: 0, confirmEvery: 0, windowFrac: 1 });
    const full = { x: 0, y: 0, w: 1, h: 1 };
    let b;
    for (let t = 0; t <= 4000; t += 250) {
      tr.setContext({ players: [{ x: 0.45, y: 1.0, h: 0.35 }], cam: { x: 0, y: 0, cut: 0 } });   // a spectator, cut at the bottom
      b = tr.update(full, [{ x: 0.64, y: 0.73, w: 0.01, h: 0.01, score: 0.8 }], t);
    }
    expect(b).toBeNull();
  });
  it('a ball at a player\'s feet stays in play', () => {
    const tr = createBallTracker({ searchTiles: false, confirmMs: 0, confirmEvery: 0, windowFrac: 1 });
    const full = { x: 0, y: 0, w: 1, h: 1 };
    let b;
    for (let t = 0; t <= 4000; t += 250) {
      tr.setContext({ players: [{ x: 0.5, y: 0.62, h: 0.1 }], cam: { x: 0, y: 0, cut: 0 } });
      b = tr.update(full, [{ x: 0.52, y: 0.615, w: 0.01, h: 0.01, score: 0.8 }], t);
    }
    expect(b).not.toBeNull();
  });
});

describe('the play crop while searching (12-09, off by default)', () => {
  it('every other search look is a crop around the players; the whole frame alternates; no players → the whole frame', () => {
    const tr = createBallTracker({ searchTiles: false, confirmMs: 0, confirmEvery: 0, threshold: 0.5, playCrop: 0.5 });
    tr.setContext({ players: [{ x: 0.7, y: 0.6, h: 0.1 }, { x: 0.75, y: 0.62, h: 0.1 }, { x: 0.8, y: 0.58, h: 0.1 }], cam: null });
    const a = tr.nextRegion(0); const b = tr.nextRegion(100);
    expect(a.w).toBe(1);
    expect(b.w).toBe(0.5);
    expect(b.x + b.w).toBeLessThanOrEqual(1);
    expect(b.x).toBeGreaterThan(0.4);
    // a ball found in the crop is mapped back to the frame
    const got = tr.update(b, [{ x: 0.5, y: 0.5, w: 0.01, h: 0.01, score: 0.9 }], 100);
    expect(got.x).toBeCloseTo(b.x + 0.25, 5);
    const t2 = createBallTracker({ searchTiles: false, confirmMs: 0, confirmEvery: 0, playCrop: 0.5 }); t2.setContext({ players: [], cam: null });
    expect(t2.nextRegion(0).w).toBe(1); expect(t2.nextRegion(1).w).toBe(1);
  });
});

describe('the ball NOW, not where it was (12-13)', () => {
  it('moved by its measured velocity; older than 400 ms → not reported', () => {
    const tr = createBallTracker({ searchTiles: false, confirmMs: 0, confirmEvery: 0, threshold: 0.5 });
    tr.update({ x: 0, y: 0, w: 1, h: 1 }, [{ x: 0.5, y: 0.5, w: 0.01, h: 0.01, score: 0.9 }], 0);
    tr.update({ x: 0, y: 0, w: 1, h: 1 }, [{ x: 0.52, y: 0.5, w: 0.01, h: 0.01, score: 0.9 }], 100);
    const b = tr.current(300);
    expect(b.x).toBeGreaterThan(0.52);
    expect(b.rawX).toBeCloseTo(0.52, 5);
    expect(tr.current(600)).toBe(null);
  });
});

describe('the search in tiles (12-14)', () => {
  it('left tile, right tile, the whole frame — in turn', () => {
    const tr = createBallTracker({ searchTiles: true });
    const r = [tr.nextRegion(0), tr.nextRegion(1), tr.nextRegion(2), tr.nextRegion(3)];
    expect(r[0]).toMatchObject({ x: 0, w: 0.6, tile: true });
    expect(r[1].x).toBeCloseTo(0.4, 5);
    expect(r[2].w).toBe(1);
    expect(r[3].tile).toBe(true);
  });
});

describe('a track must be confirmed by a strong look (12-14)', () => {
  it('kept only by weak (fast-model) looks for > 1.5 s → dropped; a strong look keeps it', () => {
    const run = (strongEvery) => {
      const tr = createBallTracker({ searchTiles: false, confirmEvery: 0, confirmMs: 1500 }); let drops = 0;
      tr.update({ x: 0, y: 0, w: 1, h: 1, mode: 'search' }, [{ x: 0.5, y: 0.5, w: 0.01, h: 0.01, score: 0.9 }], 0, null, { strong: true });
      for (let k = 1; k <= 12; k++) {
        const r = tr.nextRegion(k * 200);
        const got = tr.update(r, [{ x: (0.5 - r.x) / r.w, y: (0.5 - r.y) / r.h, w: 0.02, h: 0.02, score: 0.7 }], k * 200, null, { strong: strongEvery > 0 && k % strongEvery === 0 });
        if (!got) drops += 1;
      }
      return drops;
    };
    expect(run(0)).toBeGreaterThan(0);
    expect(run(3)).toBe(0);
  });
});
