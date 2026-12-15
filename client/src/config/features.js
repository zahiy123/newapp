// ============================================================
// Feature flags — switch a feature OFF completely with one line
// (a safe rollback without reverting code). Owner rule: new risky
// features ship behind a flag, on a feature branch, and fall back
// automatically to the last stable behaviour on any runtime error.
// ============================================================

export const FEATURES = Object.freeze({
  // Full-size transparent Ghost overlay aligned to the trainee's body + progressive range
  // challenge in the warm-up. Off → only the stable Ghost demo panel (checkpoint-stage2-stable).
  GHOST_OVERLAY: true,
  // Stage 3.1 — Expert Execution Profile per exercise: required limbs in the frame before anything
  // counts, kinematic error / danger rules, execution accuracy and a Ghost generated from the same
  // profile. Off → the exercise phase runs exactly as at checkpoint-stage2-final.
  EXPERT_PROFILE: true,
  // Stage 3.1 — exercise catalog (movement pattern × variation, every exercise with a Ghost) and
  // coherent goal-based sessions: the AI decides the week's structure / day focus, each day is
  // filled from the catalog. Off → the AI exercises as before (equipment-fitted).
  CATALOG_PLANS: true,
  // The COACH BRAIN (owner, 2026-10-14): Behavioral AI (fatigue / frustration → pace, rest, mental
  // cues), movement-intent recognition + error forecasting, expert-seeded correction policy that
  // learns per trainee (RLEF). Off → the expert module coaches exactly as before.
  COACH_BRAIN: true,
  // Voice prosody: the trainee's audible effort from the microphone (on the device only, nothing
  // recorded / sent) feeds the coach brain. Off → the brain works without the effort signal.
  VOICE_PROSODY: true,
  // Voice COMMANDS / two-way voice (the trainee speaks to the coach: "תרגיל הבא", "כואב לי", "הפסקה",
  // questions). OFF by the owner (2026-11-03: "it does not work — skip it, only the coach speaks"): the mic
  // does not listen for commands; every action stays on the screen's buttons. On → restore points #85 / #86.
  VOICE_COMMANDS: false,
  // GAME MODE (the assistant referee, the follow-cam, the match analysis — Stage 5): PARKED by the owner (2026-12-14: "put the
  // game mode aside — kept, not deleted, not shown in the app — while we work on the UI / the mobile app; then back to the ball
  // (the 640×360 limit), the players, the people around, the keepers and the referees, no skipping to step 4"). Off → no
  // menu link, /game goes home; all its code, models, tests and the harness stay. On → back exactly as #126.
  // BACK ON (owner 2026-12-15: "bring game mode back with everything built now, reachable on the site and in the app — to try
  // it in a real game"): the automatic pitch lock on a tripod, one phone / two phones, the camera tracks + the two-phone
  // analysis. Off → exactly #127 (no link, /game goes home).
  GAME_MODE: true,
});
