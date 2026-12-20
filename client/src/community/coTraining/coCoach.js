// ============================================================
// THE APP'S COACH FOR TWO (Stage 6.5 v3, owner 2026-12-20) — a SEPARATE community layer.
//
// v3: the PROFESSIONAL level of the solo workout — each device runs the app's own expert coach (hooks/training/
// useExpertExecution, AS IS) on ITS OWN trainee: his body / level / standing or seated, his measured execution. The hook
// speaks through a voice function it is given; the screen gives it one that says the line HERE and — by the line's own
// kind (correction / stop = to improve, praise = good) — sends the partner the silent caption (lineKind below). The
// analyzer-based lines (myLine) remain only for an exercise the expert coach has no profile for (as the solo app).
//
// ⛔ IRON LAW: it never edits the coach. It only builds the FACTS the existing coach already takes; the screen sends
// them to the existing call (utils/aiCoach.js → aiCue, AS IS — Sonnet's live words, no fixed sentences):
//   • for EACH trainee, by HIS name, both sides of the feedback: what to IMPROVE (a correction — his own analyzer's
//     measured error) and what is GOOD (the existing 'praise' mode — his own measured good point / a rep milestone);
//     a correction always comes first; never two lines closer than 3.5 s; one per rep
//   • my lines are SPOKEN on my device only, and SENT to the partner as a SILENT caption with my name on my tile
//     ({ name, kind: 'good' | 'fix', text }) — never a pain / medical word (the pain stop is never captioned)
//   • the JOINT lines (start / together / finish): made ONCE by the leader with both names ('ready' / 'motivate'), said
//     on both devices at the same synced moment
// ============================================================

export const MIN_GAP_MS = 3500;
export const PRAISE_EVERY = 5;          // a rep milestone praise every 5 good reps (when nothing needs fixing)
export const QUIET_AFTER_FIX_MS = 6000; // no praise this soon after a correction

const facts = (lang, name, exercise, sport, rep, what, mode, body = '') => ({
  lang, name, exercise, sport, body, side: null, rep: rep ?? null, ...(mode ? { mode } : {}),
  error: { what, why: '', how: '', measured: null, target: '', times: null }, recent: [],
});

export function createCoCoach({ myName, partnerName, sport = '', lang = 'he', body = '' }) {
  let lastAt = -Infinity; let lastRep = -1; let lastText = ''; let lastFixAt = -Infinity; let lastPraisedRep = 0;
  return {
    /**
     * My analyzer's feedback this frame → ONE line's facts (or null): { kind: 'fix' | 'good', facts, fallback }.
     * A correction ('warning') first; else a praise — his measured good point ('good' with a text) or every 5th rep.
     */
    myLine(fb, { exercise, rep = 0, now }) {
      if (now - lastAt < MIN_GAP_MS) return null;
      if (fb?.type === 'warning' && fb.text && rep !== lastRep && fb.text !== lastText) {
        lastAt = now; lastRep = rep; lastText = fb.text; lastFixAt = now;
        return { kind: 'fix', facts: facts(lang, myName, exercise, sport, rep, fb.text, null, body), fallback: fb.text };
      }
      if (now - lastFixAt < QUIET_AFTER_FIX_MS) return null;
      const milestone = rep > 0 && rep % PRAISE_EVERY === 0 && rep !== lastPraisedRep;
      const good = fb?.type === 'good' && fb.text && fb.text !== lastText;
      if (good || milestone) {
        lastAt = now; lastPraisedRep = milestone ? rep : lastPraisedRep; if (good) lastText = fb.text;
        const what = good ? fb.text : `${rep} חזרות נמדדו נכונות ב${exercise}`;
        return { kind: 'good', facts: facts(lang, myName, exercise, sport, rep, what, 'praise', body), fallback: good ? fb.text : null };
      }
      return null;
    },
    /** The facts of a JOINT line (the leader only): 'start' → 'ready'; 'together' / 'finish' → 'motivate'. */
    joint(kind, { exercise = '' } = {}) {
      const names = `${myName} ו${partnerName}`;
      const what = { start: 'שני מתאמנים מתחילים עכשיו אימון משותף, כל אחד את האימון שלו מהבית שלו, ורואים זה את זה', together: 'שני המתאמנים באמצע האימון המשותף — עידוד משותף לשניהם', finish: 'שני המתאמנים סיימו עכשיו אימון משותף' }[kind];
      if (!what) return null;
      return facts(lang, names, exercise, sport, null, what, kind === 'start' ? 'ready' : 'motivate');
    },
    /** My pain stop (the existing 'pain' mode, action stop) — spoken on MY device only; never captioned to the partner. */
    pain() { return { ...facts(lang, myName, '', sport, null, 'המתאמן דיווח שכואב לו באמצע אימון משותף — האימון המשותף נעצר בשבילו', 'pain'), action: 'stop' }; },
  };
}

/** The silent caption sent to the partner for one of my lines (never for a pain line). */
export const captionFor = (myName, line, text) => (line?.kind === 'fix' || line?.kind === 'good') && text ? { k: 'cap', name: myName, kind: line.kind, text } : null;

/** How a received caption is shown on the partner's tile: "דני: ✓ …" (good) / "דני: ↺ …" (to improve). */
export const captionText = (c) => (c?.name && c?.text ? `${c.name}: ${c.kind === 'good' ? '✓' : '↺'} ${c.text}` : '');

/** The expert coach's spoken line → its caption kind: a correction / a stop-and-explain = to improve, a praise = good;
 *  a positioning / start line (no kind) is mine only — not captioned. */
export const lineKind = (opts) => (opts?.kind === 'praise' ? 'good' : opts?.kind === 'correction' || opts?.kind === 'stop' ? 'fix' : null);

/** MY trainee data for MY coach (stays on my device — never sent): the level, the classification, standing / seated. */
export function myTraineeData(profile, cls, lp) {
  const level = { beginner: 'מתחיל', intermediate: 'בינוני', advanced: 'מתקדם' }[profile?.skillLevel] || '';
  const stance = lp?.wheelchair ? 'יושב (כיסא גלגלים)' : lp?.crutches ? 'עומד עם קביים' : 'עומד';
  return { level, stance, seated: !!lp?.wheelchair, classification: cls?.he || '', body: [cls?.he, level && `רמה: ${level}`].filter(Boolean).join(' · ') };
}
