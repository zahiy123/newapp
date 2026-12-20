// CO-TRAINING (Stage 6.5) — the first shared workout: upper body + core, safe seated or standing (crutches / a
// prosthesis / a wheelchair / none), so any two friends can train it together (classification.js decides 'same' or
// 'parallel'; v1 runs this one plan for both). Each step names an EXISTING analyzer of the app (utils/exerciseAnalysis.js,
// used AS IS) — it counts each trainee's reps and finds his errors on his own device.
export const CO_PLAN_V1 = Object.freeze({
  id: 'co-upper-core-v1',
  he: 'פלג גוף עליון וליבה — יחד',
  steps: Object.freeze([
    { kind: 'warmup', id: 'armCircles', he: 'חימום: סיבובי ידיים', analyzer: 'analyzeArmCircles', seconds: 45, reps: null },
    { kind: 'exercise', id: 'armPunches', he: 'אגרופים קדימה', analyzer: 'analyzeArmPunches', seconds: 90, reps: 16 },
    { kind: 'exercise', id: 'coreTwists', he: 'סיבובי גו', analyzer: 'analyzeCoreTwists', seconds: 90, reps: 12 },
    { kind: 'exercise', id: 'lateralRaise', he: 'הרמות צד', analyzer: 'analyzeLateralRaise', seconds: 90, reps: 10 },
    { kind: 'exercise', id: 'frontRaise', he: 'הרמות קדמיות', analyzer: 'analyzeFrontRaise', seconds: 90, reps: 10 },
  ]),
});
