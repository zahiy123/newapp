// ============================================================
// COMMUNITY 6.8 — THE REFEREE CORE: one match, its inputs in, its snapshots out. Pure JS — no browser, no DOM, no network.
// Today it runs on the HOST's device (the star of direct links, up to 6 devices); tomorrow the SAME file runs on a
// real-time server (the owner's numbers decision — COMMUNITY_PLAN §7.6) for up to 12 players on their own devices.
// Every input is checked here, never trusted: only a player of this match, an effort clamped to 0–1, a lean to −1…1,
// booleans for the kick / pass, at most MAX_INPUTS_PER_SEC a player (a flood is dropped).
// ============================================================
import { createMatch, step, substitute, snapshot } from '../sim';

export const MAX_INPUTS_PER_SEC = 20;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v) || 0));

/** A clean input from anything a device sent (or null if it is not one). */
export function cleanInput(i) {
  if (!i || typeof i !== 'object') return null;
  return { effort: clamp(i.effort, 0, 1), lean: clamp(i.lean, -1, 1), power: clamp(i.power ?? 0.6, 0.3, 1), kick: i.kick === true, pass: i.pass === true };
}

/** A referee: { input(id, i, nowMs), out(id), tick() → snapshot, state() }. */
export function createReferee({ teams, bots = [], seconds }) {
  let s = createMatch({ teams, bots, seconds });
  const humans = new Set([...teams.A, ...teams.B].filter(u => !bots.includes(u)));
  const latest = {}; const rate = {};
  return {
    /** A player's input (from his device). false = refused (not his match / a flood / not an input). */
    input(id, raw, now = Date.now()) {
      if (!humans.has(id)) return false;
      const sec = Math.floor(now / 1000); const r = rate[id] || (rate[id] = { sec, n: 0 });
      if (r.sec !== sec) { r.sec = sec; r.n = 0; }
      if (++r.n > MAX_INPUTS_PER_SEC) return false;
      const i = cleanInput(raw); if (!i) return false;
      const prev = latest[id] || {};
      latest[id] = { ...i, kick: i.kick || !!prev.kick, pass: i.pass || !!prev.pass };   // a kick / pass between two steps is kept
      return true;
    },
    /** A player leaves the pitch (the pain window / he left): the bench + a bot on. */
    out(id) { if (humans.has(id)) { s = substitute(s, id); humans.delete(id); } },
    /** One step (0.1 s) → the snapshot to send to everyone. */
    tick() {
      s = step(s, latest);
      for (const id of Object.keys(latest)) latest[id] = { ...latest[id], kick: false, pass: false };
      return snapshot(s);
    },
    state: () => s,
  };
}
