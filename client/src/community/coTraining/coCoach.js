// ============================================================
// THE APP'S COACH FOR TWO (Stage 6.5, owner 2026-12-20) — a SEPARATE community layer.
//
// ⛔ IRON LAW: it never edits the coach. It only builds the FACTS the existing coach already takes and the screen
// sends them to the existing call (utils/aiCoach.js → aiCue, AS IS; the words are Sonnet's, live — no fixed sentences):
//   • MY corrections: each device's existing analyzer finds MY error → facts with MY name → aiCue → spoken on MY device
//     only (the analyzer's own measured line if the AI is late — exactly as the solo coach falls back);
//   • my corrections are SENT to the partner as text → shown on MY video tile on his screen as a SILENT caption;
//   • the JOINT lines (the start, an encouragement together, the finish): made ONCE by the leader's device with BOTH
//     names (the existing modes 'ready' / 'motivate'), sent, and said on both devices at the same synced moment.
// Pacing: never two corrections closer than 3.5 s (the solo coach's own gap), at most one correction per rep.
// ============================================================

export const MIN_GAP_MS = 3500;

export function createCoCoach({ myName, partnerName, sport = '', lang = 'he' }) {
  let lastAt = -Infinity; let lastRep = -1; let lastText = '';
  return {
    /**
     * My analyzer's feedback this frame → the facts of ONE live cue (or null): a warning only, paced.
     * fb = { type: 'warning', text }, rep = my reps so far.
     */
    myCorrection(fb, { exercise, rep, now }) {
      if (!fb || fb.type !== 'warning' || !fb.text) return null;
      if (now - lastAt < MIN_GAP_MS || rep === lastRep || fb.text === lastText) return null;
      lastAt = now; lastRep = rep; lastText = fb.text;
      return { lang, name: myName, exercise, sport, body: '', side: null, rep: rep ?? null, error: { what: fb.text, why: '', how: '', measured: null, target: '', times: null }, recent: [] };
    },
    /** The facts of a JOINT line (the leader only): 'start' → the 'ready' moment; 'together' / 'finish' → 'motivate'. */
    joint(kind, { exercise = '' } = {}) {
      const names = `${myName} ו${partnerName}`;
      const what = { start: 'שני מתאמנים מתחילים עכשיו אימון משותף, כל אחד מהבית שלו, ורואים זה את זה', together: `שני המתאמנים באמצע ${exercise || 'התרגיל'} יחד — עידוד משותף לשניהם`, finish: 'שני המתאמנים סיימו עכשיו אימון משותף שלם' }[kind];
      if (!what) return null;
      return { lang, name: names, exercise, sport, body: '', side: null, rep: null, mode: kind === 'start' ? 'ready' : 'motivate', error: { what, why: '', how: '', measured: null, target: '', times: null }, recent: [] };
    },
    /** My pain stop's facts (the existing 'pain' mode, action 'stop') — spoken on MY device only; the partner sees only "pause". */
    pain() {
      return { lang, name: myName, exercise: '', sport, body: '', side: null, rep: null, mode: 'pain', action: 'stop', error: { what: 'המתאמן דיווח שכואב לו באמצע אימון משותף — האימון המשותף נעצר בשבילו', why: '', how: '', measured: null, target: '', times: null }, recent: [] };
    },
  };
}

/** Where a line goes: my correction → spoken here + a caption on my tile there; a joint line → spoken on both. */
export function route(line) {
  if (line.kind === 'mine') return { speakHere: true, sendAsCaption: true };
  if (line.kind === 'joint') return { speakHere: true, sendAsJoint: true };
  if (line.kind === 'partner') return { speakHere: false, caption: true };     // the partner's correction: SILENT
  return { speakHere: false };
}
