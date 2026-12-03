// ============================================================
// readiness — the PRE-GAME LOCK of the assistant referee (owner 2026-12-03): after the calibration and the shirt
// colours, the refereeing starts only when the system really SEES the game — players, crutches and the ball, each
// in a STABLE run of samples (not one lucky frame), and each model loaded and running. The referee may also press
// "start anyway" (the screen's button) when the conditions hide one of them at the kick-off.
//
// PURE (tested). update(sample) every ~0.5 s with sample = {
//   models: { pose, crutch, ball }   — each model loaded AND producing results
//   players: n                       — the poses in the frame
//   crutches: n                      — the crutch boxes of the detector's latest run (fresh)
//   ball: boolean                    — the tracker reports a ball (already inside the calibrated pitch)
// } → { items: { models, players, crutches, ball: { ok, seen, of } }, ready }
// An item is OK when it was true in at least `need` of the last `window` samples.
// ============================================================

const DEFAULTS = { window: 8, need: 6, minPlayers: 2 };

export function createReadiness(opts = {}) {
  const T = { ...DEFAULTS, ...opts };
  const hist = { models: [], players: [], crutches: [], ball: [] };
  const push = (k, v) => { hist[k].push(!!v); if (hist[k].length > T.window) hist[k].shift(); };

  return {
    update(s) {
      const m = s.models || {};
      push('models', m.pose && m.crutch && m.ball);
      push('players', (s.players || 0) >= T.minPlayers);
      push('crutches', (s.crutches || 0) > 0);
      push('ball', !!s.ball);
      const items = {};
      for (const k of Object.keys(hist)) {
        const seen = hist[k].filter(Boolean).length;
        items[k] = { ok: seen >= T.need, seen, of: T.window };
      }
      return { items, ready: Object.values(items).every(i => i.ok) };
    },
    reset() { for (const k of Object.keys(hist)) hist[k] = []; },
  };
}
