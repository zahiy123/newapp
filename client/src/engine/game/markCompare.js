// ============================================================
// markCompare — THE JOINT CHECK (owner 2026-12-06): while a game video plays, the owner marks what really happened
// ("a kick-in here", "a crutch handball here") with the test buttons; the system's own suggestions are compared to
// his marks → matched / missed by the system / suggested by the system without a mark.
// PURE (tested). Times = the video's seconds (or the game clock's on a live camera).
// ============================================================

export const MARK_TYPES = [
  { id: 'kick_in', he: 'חוץ' },
  { id: 'corner', he: 'קרן' },
  { id: 'goal_kick', he: 'בעיטת שער' },
  { id: 'goal', he: 'גול' },
  { id: 'crutch', he: 'יד בקב' },
  { id: 'foul', he: 'עבירה' },
  { id: 'gk', he: 'שוער' },
  { id: 'other', he: 'משהו אחר' },
];

/** The family of a system suggestion, in the marks' terms. */
export function suggestionFamily(s) {
  if (['kick_in', 'corner', 'goal_kick', 'goal'].includes(s.kind)) return s.kind;
  const o = s.offence || '';
  if (o === 'crutch_handball') return 'crutch';
  if (o.startsWith('gk_') || o === 'keeper_endangerment') return 'gk';
  if (s.kind === 'offence' || s.kind === 'penalty') return 'foul';
  return 'other';
}

/**
 * marks: [{ type, vt }], suggestions: [{ kind, offence, vt, ... }] → { matched: [{ mark, sug, dt }], missed: [mark],
 * extra: [sug], score: matched / marks (the 'other' marks are notes — never counted) }.
 * Each suggestion matches at most one mark: the nearest in time of the same family inside the window.
 * The window (owner 2026-12-07, game 1's first half): his mark is a REFERENCE around the play — often the restart,
 * which comes up to ~10 s after the ball left (the system calls at the exit) — so a suggestion may come up to
 * `before` s BEFORE the mark and `after` s after it. A number = the same both ways (the old ±tol).
 * A mark with a `team` ('A' | 'B' — who gets the restart / the free kick) is checked against the suggestion's `to`:
 * matched[].teamOk = true / false (null = one of them does not say).
 */
export const MATCH_WINDOW = { before: 12, after: 4 };
export function compareMarks(marks, suggestions, tol = MATCH_WINDOW) {
  const before = typeof tol === 'number' ? tol : tol.before; const after = typeof tol === 'number' ? tol : tol.after;
  // all (mark, suggestion) pairs of the same family inside the window — assigned nearest first, one-to-one
  const counted = marks.filter(m => m.type !== 'other');
  const pairs = [];
  counted.forEach((m, mi) => suggestions.forEach((s, si) => {
    if (s.vt == null || suggestionFamily(s) !== m.type) return;
    const dt = s.vt - m.vt;
    if (dt >= -before && dt <= after) pairs.push({ mi, si, d: Math.abs(dt) });
  }));
  pairs.sort((a, b) => a.d - b.d);
  const usedM = new Set(); const used = new Set(); const matched = [];
  for (const p of pairs) {
    if (usedM.has(p.mi) || used.has(p.si)) continue;
    usedM.add(p.mi); used.add(p.si);
    const m = counted[p.mi]; const sg = suggestions[p.si];
    const teamOk = m.team && sg.to ? m.team === sg.to : null;
    matched.push({ mark: m, sug: sg, dt: Math.round((sg.vt - m.vt) * 10) / 10, teamOk });
  }
  matched.sort((a, b) => a.mark.vt - b.mark.vt);
  const missed = counted.filter((m, i) => !usedM.has(i)).sort((a, b) => a.vt - b.vt);
  const extra = suggestions.filter((s, i) => !used.has(i) && s.kind !== 'manual');
  return { matched, missed, extra, score: counted.length ? matched.length / counted.length : null };
}
