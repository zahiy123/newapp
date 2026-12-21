// ============================================================
// COMMUNITY 6.7 — THE VIRTUAL PITCH: who plays, in which format, with which safety limits. Pure.
//
// ⛔ IRON LAW: community only (VIRTUAL_PITCH off).
//   • stage A of the plan (§7.2): 1 v 1 against a BOT, then 2 v 2 and 3 v 3 with friends (a room of up to 6 devices; the
//     host's device is the referee); 4 v 4 – 6 v 6 need the real-time server (a numbers decision — not here)
//   • who: the sport modes' pitch (sports.js / classification.js pitchFor / pitchCompatible, as they are): the same sport
//     family, the same mobility world (a wheelchair court is not a standing pitch); everyone a friend of everyone (the room)
//   • a team short of players is filled with BOTS
//   • SAFETY (the plan §7.3): a WARM-UP before every match (it is also each player's calibration — input.js); the pain
//     window always there (the figure goes to the bench, a bot comes on); a limited match length
// ============================================================

import { SPORT_MODES } from '../sports';

export const STAGE_A = Object.freeze(['1v1', '2v2', '3v3']);
// (6.8) up to 6 v 6 — with up to DEVICES_MAX people on their own devices (the host's star of direct links; the rest bots).
// More people than that need the real-time server (the referee core moves there — the owner's numbers decision, §7.6)
export const FORMATS = Object.freeze(['1v1', '2v2', '3v3', '4v4', '5v5', '6v6']);
export const DEVICES_MAX = 6;
export const MATCH_SEC = 360;               // 6 minutes — the safety limit of a match
export const WARMUP_SEC = 60;               // the mandatory warm-up (= the calibration)
export const sizeOf = (format) => Number(String(format).split('v')[0]) || 1;

/** The formats this player's sport offers in stage A ([] = no pitch for his sport). */
export function formatsFor(mode) {
  const p = SPORT_MODES[mode]?.pitch;
  return p ? FORMATS.filter(f => p.formats.includes(f)) : [];
}
/** The roles of his sport (shown on the pitch; the simulation places a defender + attackers). */
export const rolesFor = (mode) => SPORT_MODES[mode]?.pitch?.roles || [];

/** How many friends a host may invite for a format (2n − 1 people besides him). */
export const maxInvited = (format) => Math.min(sizeOf(format) * 2 - 1, DEVICES_MAX - 1);
/** How many of the format's places are filled by bots when every invited friend comes. */
export const botsIn = (format, humans) => Math.max(0, sizeOf(format) * 2 - humans);

/** The teams for a match: by the joining order, alternating A / B; each team filled with bots up to the format. */
export function teamsFor(members, format) {
  const n = sizeOf(format);
  const A = []; const B = [];
  members.slice(0, n * 2).forEach((u, i) => (i % 2 === 0 ? A : B).push(u));
  let k = 1;
  while (A.length < n) A.push(`bot-A${k++}`);
  k = 1;
  while (B.length < n) B.push(`bot-B${k++}`);
  return { A, B, bots: [...A, ...B].filter(u => u.startsWith('bot-')) };
}

/** 1 v 1 against a bot (on my device only — no one else, no network). */
export const versusBot = (me) => ({ A: [me], B: ['bot-B1'], bots: ['bot-B1'] });

/** A new pitch room. → { ok, doc } | { ok: false, reason } */
export function buildPitchRoom({ host, invited = [], friendsOfHost = [], sport, format }) {
  if (!SPORT_MODES[sport]?.pitch) return { ok: false, reason: 'לענף הזה אין מגרש וירטואלי' };
  if (!formatsFor(sport).includes(format)) return { ok: false, reason: 'פורמט לא זמין לענף הזה' };
  const list = [...new Set(invited)].filter(u => u && u !== host);
  if (!list.length) return { ok: false, reason: 'הזמן לפחות חבר אחד (או שחק מול בוט)' };
  if (list.length > maxInvited(format)) return { ok: false, reason: `ב-${format} מזמינים עד ${maxInvited(format)} חברים` };
  if (list.some(u => !friendsOfHost.includes(u))) return { ok: false, reason: 'אפשר להזמין רק חברים מאושרים' };
  return { ok: true, doc: { host, members: [host], invited: list, status: 'lobby', sport, goal: 'pitch', mode: 'pitch', format } };
}

/** A player's line for the safety rules: may he start? (the warm-up done) */
export function startProblem({ warm, present }) {
  if (!present) return 'לא מחובר';
  if (!warm) return 'עוד לא סיים חימום';
  return null;
}
