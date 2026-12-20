// ============================================================
// THE COMMUNITY — Stage 6.1: the 9 sports / modes (owner 2026-12-20)
//
// ⛔ IRON LAW: community only — nothing here is used by solo training or game mode, and it imports neither.
// One table: for each sport / mode — its Hebrew label, its family, the mobility it assumes, what may be SHARED, how it
// is COMPARED (only against yourself, or against a similar classification), and the rules for CO-TRAINING and the
// VIRTUAL PITCH (COMMUNITY_PLAN.md §2, §4.6, §7). Everything shared stays inside model.js' payload whitelist — a sport
// may only NARROW it (rehab: no exercise names — they can reveal a condition).
// ============================================================

// the metrics a shared card can carry (the same keys as model.js PAYLOAD_FIELDS), with their Hebrew labels
export const METRIC_LABELS = Object.freeze({
  minutes: 'דקות אימון', workouts: 'אימונים', streakWeeks: 'שבועות ברצף', accuracyPct: 'דיוק תנועה',
  periodDays: 'תקופה (ימים)', exercises: 'שמות התרגילים', title: 'כותרת', text: 'טקסט', sport: 'ענף',
});

const ALL_METRICS = ['title', 'text', 'sport', 'minutes', 'workouts', 'streakWeeks', 'accuracyPct', 'periodDays', 'exercises'];
const REHAB_METRICS = ['title', 'text', 'minutes', 'workouts', 'streakWeeks', 'accuracyPct', 'periodDays'];   // no exercise names, no sport

/**
 * compare: 'self' — only against your own past (rehab); 'class' — against yourself OR a similar classification.
 * coTraining: { allowed, max (people), sameWorkoutWith: the modes that can do the SAME workout together } — anything
 *   else that is allowed trains in PARALLEL (each his own workout, together on video with the coach).
 * pitch: the virtual pitch — { phase: 1 / 2 / 3 (the plan's order) or null, formats, roles } ; null = no pitch.
 */
export const SPORT_MODES = Object.freeze({
  football: {
    he: 'כדורגל', en: 'Football', family: 'football', track: 'sport', mobility: ['none'],
    share: ALL_METRICS, compare: 'class',
    coTraining: { allowed: true, max: 6, sameWorkoutWith: ['football', 'footballAmputee', 'fitness'] },
    pitch: { phase: 1, formats: ['1v1', '2v2', '3v3', '4v4', '5v5', '6v6'], roles: ['שוער', 'מגן', 'קשר', 'חלוץ'] },
  },
  footballAmputee: {
    he: 'כדורגל קטועים', en: 'Amputee football', family: 'football', track: 'sport', mobility: ['crutches', 'prosthesis'],
    share: ALL_METRICS, compare: 'class',
    coTraining: { allowed: true, max: 6, sameWorkoutWith: ['footballAmputee', 'football', 'fitness'] },
    pitch: { phase: 1, formats: ['1v1', '2v2', '3v3', '4v4', '5v5', '6v6'], roles: ['שוער (קטוע יד)', 'מגן', 'קשר', 'חלוץ'], laws: 'WAFF' },
  },
  basketball: {
    he: 'כדורסל', en: 'Basketball', family: 'basketball', track: 'sport', mobility: ['none'],
    share: ALL_METRICS, compare: 'class',
    coTraining: { allowed: true, max: 6, sameWorkoutWith: ['basketball', 'fitness'] },
    pitch: { phase: 2, formats: ['1v1', '2v2', '3v3'], roles: ['גארד', 'פורוורד', 'סנטר'] },
  },
  basketballWheelchair: {
    he: 'כדורסל בכיסאות גלגלים', en: 'Wheelchair basketball', family: 'basketball', track: 'sport', mobility: ['wheelchair'],
    share: ALL_METRICS, compare: 'class',
    coTraining: { allowed: true, max: 6, sameWorkoutWith: ['basketballWheelchair', 'tennisWheelchair'] },
    pitch: { phase: 2, formats: ['1v1', '2v2', '3v3'], roles: ['גארד', 'פורוורד', 'סנטר'] },
  },
  tennis: {
    he: 'טניס', en: 'Tennis', family: 'tennis', track: 'sport', mobility: ['none'],
    share: ALL_METRICS, compare: 'class',
    coTraining: { allowed: true, max: 4, sameWorkoutWith: ['tennis', 'fitness'] },
    pitch: { phase: 3, formats: ['1v1', '2v2'], roles: ['יחידים', 'זוגות — רשת', 'זוגות — בסיס'] },
  },
  tennisWheelchair: {
    he: 'טניס בכיסאות גלגלים', en: 'Wheelchair tennis', family: 'tennis', track: 'sport', mobility: ['wheelchair'],
    share: ALL_METRICS, compare: 'class',
    coTraining: { allowed: true, max: 4, sameWorkoutWith: ['tennisWheelchair', 'basketballWheelchair'] },
    pitch: { phase: 3, formats: ['1v1', '2v2'], roles: ['יחידים', 'זוגות — רשת', 'זוגות — בסיס'] },
  },
  fitness: {
    he: 'כושר כללי', en: 'General fitness', family: 'fitness', track: 'fitness', mobility: ['none', 'crutches', 'prosthesis', 'wheelchair'],
    share: ALL_METRICS, compare: 'class',
    coTraining: { allowed: true, max: 6, sameWorkoutWith: ['fitness', 'football', 'footballAmputee', 'basketball', 'tennis'] },
    pitch: null,                                     // (group challenges only — COMMUNITY_PLAN §2.1)
    challengesOnly: true,
  },
  rehabSport: {
    he: 'שיקום דרך ענף ספורט', en: 'Rehab through a sport', family: 'rehab', track: 'rehab_sport', mobility: ['none', 'crutches', 'prosthesis', 'wheelchair'],
    share: REHAB_METRICS, compare: 'self',
    coTraining: { allowed: true, max: 2, sameWorkoutWith: ['rehabSport'] },   // each under his own physio limits
    pitch: { phase: 3, formats: ['1v1', '2v2'], roles: ['תרגילי ענף רכים'], soft: true },
  },
  rehab: {
    he: 'שיקום', en: 'Rehab', family: 'rehab', track: 'rehab_only', mobility: ['none', 'crutches', 'prosthesis', 'wheelchair'],
    share: REHAB_METRICS, compare: 'self',
    coTraining: { allowed: true, max: 2, sameWorkoutWith: ['rehab'] },
    pitch: null,                                     // (a shared training room only)
  },
});
export const SPORT_IDS = Object.freeze(Object.keys(SPORT_MODES));

export const MOBILITY_LABELS = Object.freeze({ none: 'בלי אביזר', crutches: 'קביים', prosthesis: 'תותבת', wheelchair: 'כיסא גלגלים' });
export const LEVEL_LABELS = Object.freeze({ below_knee: 'מתחת לברך', above_knee: 'מעל הברך', below_elbow: 'מתחת למרפק', above_elbow: 'מעל המרפק', partial: 'חלקית' });
export const SIDE_LABELS = Object.freeze({ left: 'שמאל', right: 'ימין', both: 'שני הצדדים' });

/** The Hebrew label of a sport / mode id (or the id itself when unknown). */
export const sportLabel = (id) => SPORT_MODES[id]?.he || id || '—';

/** What a member of this sport / mode may share (a subset of model.js PAYLOAD_FIELDS). */
export const shareableFor = (sportId) => SPORT_MODES[sportId]?.share || REHAB_METRICS;
