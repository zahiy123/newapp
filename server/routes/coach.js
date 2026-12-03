import { Router } from 'express';
import { applySideCorrection } from '../services/anatomyDiagnosis.js';
import { generateWeek, generateTips, analyzeMovement, generateWorkoutSummary, getLocalFallbackWeek, generateRealtimeFeedback, adaptWorkout, analyzeRepFrames, analyzeAnatomy, verifyScan } from '../services/claude.js';
import { analyzeGameFrames, analyzeVARFrame } from '../services/gameAnalysis.js';
import { analyzeEnvironment } from '../services/environmentAnalysis.js';
import { generateCue, generateDebrief, generateBriefing, generatePassVision, generateBodyVision, generateNotebook, aiErrorKind } from '../services/liveCoach.js';

// an Anthropic API failure is LOUD in the log and returned to the screen (never a silent fallback)
const aiFail = (route, error) => { const kind = aiErrorKind(error); console.error(`[AI] ${route} FAILED (${kind}): ${String(error?.message || error).slice(0, 200)}`); return kind; };

const router = Router();

// In-flight request tracking to prevent duplicates
const inFlight = new Set();

// Rate limiting for real-time endpoints
const rateLimits = new Map();

function shouldThrottle(key, minIntervalMs) {
  const now = Date.now();
  const last = rateLimits.get(key);
  if (last && now - last < minIntervalMs) return true;
  rateLimits.set(key, now);
  return false;
}

// Clean up stale rate limit entries every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [key, time] of rateLimits) {
    if (now - time > 300000) rateLimits.delete(key);
  }
}, 300000);

// ─── Profile validation for training endpoints ───
function validateTrainingRequest(req, res, next) {
  const { profile, sport, goals } = req.body;
  const errors = [];

  if (!profile || typeof profile !== 'object') {
    return res.status(400).json({ error: 'Missing profile data' });
  }

  if (!profile.name || typeof profile.name !== 'string' || profile.name.trim().length < 2) {
    errors.push('name must be at least 2 characters');
  }
  if (!['male', 'female', 'other'].includes(profile.gender)) {
    errors.push('gender must be male, female, or other');
  }
  const age = Number(profile.age);
  if (!age || age < 5 || age > 99) {
    errors.push('age must be between 5 and 99');
  }
  const height = Number(profile.height);
  if (!height || height < 50 || height > 250) {
    errors.push('height must be between 50 and 250 cm');
  }
  const weight = Number(profile.weight);
  if (!weight || weight < 10 || weight > 300) {
    errors.push('weight must be between 10 and 300 kg');
  }
  if (!sport || typeof sport !== 'string') {
    errors.push('sport is required');
  }
  if (!Array.isArray(goals) || goals.length === 0) {
    errors.push('at least one goal is required');
  }

  if (errors.length > 0) {
    return res.status(400).json({ error: 'Validation failed', details: errors.join('; ') });
  }

  next();
}

// Generate a single week
router.post('/training-week', validateTrainingRequest, async (req, res) => {
  const { profile, sport, goals, daysPerWeek, location, weekNumber } = req.body;
  const key = `${profile?.name}-w${weekNumber}`;

  if (inFlight.has(key)) {
    return res.status(429).json({ error: 'Request already in progress' });
  }
  inFlight.add(key);

  try {
    console.log('Generating week', weekNumber, 'for:', profile?.name);
    const week = await generateWeek({ profile, sport, goals, daysPerWeek, location, weekNumber, equipment: req.body.equipment, muscleGroupFocus: req.body.muscleGroupFocus, scanData: req.body.scanData, trainingTrack: req.body.trainingTrack, rehabSport: req.body.rehabSport, hasBall: req.body.hasBall, sessionGoals: req.body.sessionGoals });
    console.log('Week', weekNumber, 'generated successfully');
    res.json(week);
  } catch (error) {
    console.error('Week generation error:', error.message);
    res.status(502).json({ error: 'AI generation failed', details: error.message });
  } finally {
    inFlight.delete(key);
  }
});

// Generate tips
router.post('/training-tips', validateTrainingRequest, async (req, res) => {
  try {
    const { profile, sport, goals, location } = req.body;
    const tips = await generateTips({ profile, sport, goals, location });
    res.json(tips);
  } catch (error) {
    console.error('Tips error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

router.post('/analyze-movement', async (req, res) => {
  try {
    const { exercise, poseData, sport } = req.body;
    const analysis = await analyzeMovement({ exercise, poseData, sport });
    res.json(analysis);
  } catch (error) {
    console.error('Movement analysis error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

router.post('/workout-summary', async (req, res) => {
  try {
    const { profile, sessionData } = req.body;
    const result = await generateWorkoutSummary({ profile, sessionData });
    res.json({ summary: result.summary, tips: result.tips || [] });
  } catch (error) {
    console.error('Workout summary error:', error.message);
    const name = req.body?.profile?.name || 'שחקן';
    const exercises = req.body?.sessionData?.exercises || [];
    const completed = exercises.filter(e => (e.setsCompleted || 0) >= (e.setsTarget || 1)).length;
    const total = exercises.length;
    const fallback = `${name}, סיימת ${completed} מתוך ${total} תרגילים. ${completed === total ? 'כל הכבוד!' : 'בפעם הבאה ננסה לסיים הכל!'}`;
    res.json({ summary: fallback, tips: [] });
  }
});

router.post('/analyze-game-frames', async (req, res) => {
  try {
    const { frames, sport, batchIndex, totalBatches, previousEvents } = req.body;
    if (!frames || !Array.isArray(frames) || frames.length === 0) {
      return res.status(400).json({ error: 'No frames provided' });
    }
    console.log(`Analyzing game batch ${batchIndex + 1}/${totalBatches} (${frames.length} frames, sport: ${sport})`);
    const events = await analyzeGameFrames({ frames, sport, batchIndex, totalBatches, previousEvents });
    console.log(`Batch ${batchIndex + 1}: ${events.length} events detected`);
    res.json({ events, batchIndex });
  } catch (error) {
    console.error('Game analysis error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

// === VAR SINGLE-FRAME ANALYSIS ===
router.post('/analyze-var', async (req, res) => {
  try {
    const { frame, sport, triggerReason, teamContext, incident, offence } = req.body;
    // a short SEQUENCE for the fast plays (up to 8 frames, each a small JPEG) — or one frame
    const frames = Array.isArray(req.body.frames) ? req.body.frames.filter(f => typeof f === 'string' && f.length > 500 && f.length < 300000).slice(-8) : [];
    if (!frame && !frames.length) {
      return res.status(400).json({ error: 'No frame provided' });
    }
    console.log(`VAR analysis: sport=${sport}, reason="${triggerReason}", frames=${frames.length || 1}`);
    const result = await analyzeVARFrame({ frame, frames, sport, triggerReason, teamContext, incident: incident || null, offence: offence || null });
    console.log(`VAR result: isFoul=${result.isFoul}, reason="${result.reason}"`);
    res.json(result);
  } catch (error) {
    console.error('VAR analysis error:', error.message);
    res.json({ isFoul: false, reason: 'שגיאת ניתוח' });
  }
});

// === REAL-TIME AI COACHING ===

// Rate-limited: 1 request per 15s per player+exercise
const realtimeInFlight = new Set();

router.post('/realtime-feedback', async (req, res) => {
  const { playerName, exercise } = req.body;
  const key = `rt-${playerName}-${exercise}`;
  console.log(`[COACH] /realtime-feedback → ${playerName} | ${exercise} | goodForm=${req.body.goodFormPct}% | reps=${req.body.reps}`);

  if (shouldThrottle(key, 15000)) {
    console.log(`[COACH] /realtime-feedback THROTTLED (${key})`);
    return res.json({ feedback: '', isUrgent: false });
  }

  if (realtimeInFlight.has(key)) {
    return res.json({ feedback: '', isUrgent: false });
  }
  realtimeInFlight.add(key);

  try {
    const result = await generateRealtimeFeedback(req.body);
    console.log(`[COACH] /realtime-feedback ← feedback="${result.feedback?.slice(0, 60)}" urgent=${result.isUrgent}`);
    res.json(result);
  } catch (error) {
    console.error('[COACH] /realtime-feedback ERROR:', error.message);
    res.json({ feedback: '', isUrgent: false });
  } finally {
    realtimeInFlight.delete(key);
  }
});

// === THE COACH'S WORDS, BY CLAUDE, FROM THE MEASURED FACTS (owner, 2026-10-19) ===
// live-cue: one short sideline correction during the set; set-debrief: the rest's expert analysis.
// An empty answer = the device says its own measured line (never silence on a correction).
router.post('/live-cue', async (req, res) => {
  // a guard against floods only — per kind of line (a correction never blocks a positioning / start line)
  // (per error: two different corrections of one pass are never throttled against each other)
  const key = `cue-${String(req.body?.name || '')}-${String(req.body?.mode || 'cue')}-${String(req.body?.error?.what || '').slice(0, 24)}`;
  if (shouldThrottle(key, 400)) return res.json({ cue: null });
  try {
    res.json({ cue: await generateCue(req.body || {}) });
  } catch (error) {
    res.json({ cue: null, aiError: aiFail('/live-cue', error) });
  }
});

// a warm-up ping (the app calls it on load): wakes the server before the first coach line
router.get('/warm', (req, res) => res.json({ ok: true }));

router.post('/briefing', async (req, res) => {
  try {
    res.json({ briefing: await generateBriefing(req.body || {}) });
  } catch (error) {
    res.json({ briefing: null, aiError: aiFail('/briefing', error) });
  }
});

router.post('/pass-vision', async (req, res) => {
  const key = `vision-${String(req.body?.name || '')}`;
  if (shouldThrottle(key, 800)) return res.json({ vision: null });
  try {
    res.json({ vision: await generatePassVision(req.body || {}) });
  } catch (error) {
    res.json({ vision: null, aiError: aiFail('/pass-vision', error) });
  }
});

router.post('/body-vision', async (req, res) => {
  const key = `body-${String(req.body?.name || '')}`;
  if (shouldThrottle(key, 800)) return res.json({ vision: null });
  try {
    res.json({ vision: await generateBodyVision(req.body || {}) });
  } catch (error) {
    res.json({ vision: null, aiError: aiFail('/body-vision', error) });
  }
});

router.post('/notebook', async (req, res) => {
  try {
    res.json({ notebook: await generateNotebook(req.body || {}) });
  } catch (error) {
    res.json({ notebook: null, aiError: aiFail('/notebook', error) });
  }
});

router.post('/set-debrief', async (req, res) => {
  try {
    res.json({ debrief: await generateDebrief(req.body || {}) });
  } catch (error) {
    res.json({ debrief: null, aiError: aiFail('/set-debrief', error) });
  }
});

// === PER-REP HAIKU VISION ANALYSIS ===

const repAnalysisInFlight = new Set();

router.post('/analyze-rep', async (req, res) => {
  const { playerName, exercise, frames, sport, playerProfile, repNumber, jointAngles, telemetry, previousScore } = req.body;
  const safeFallback = { is_correct: true, feedback: '', score: 0 };

  // === CALIBRATION WARM-UP: fast reply to open SSL + wake server ===
  if (exercise === 'calibration') {
    return res.json({ status: 'ready' });
  }

  const key = `rep-${playerName}-${exercise}`;

  const frameCount = frames ? frames.length : 0;
  console.log(`[Server] Rep #${repNumber} | exercise=${exercise} | player=${playerName} | frames=${frameCount}`);

  // Throttle: always enforced (no client bypass)
  if (shouldThrottle(key, 1000)) {
    return res.json(safeFallback);
  }
  if (repAnalysisInFlight.has(key)) {
    return res.json(safeFallback);
  }

  if (!frames || !Array.isArray(frames) || frames.length < 1) {
    console.warn(`[Server] ❌ REJECTED rep #${repNumber}: ${frameCount} frames (need >=1)`);
    return res.json(safeFallback);
  }

  repAnalysisInFlight.add(key);

  // Debug mode: only save frames when DEBUG_VISION env var is set
  const shouldDebug = process.env.DEBUG_VISION === 'true';
  if (shouldDebug) {
    try {
      const { saveDebugFrames } = await import('../services/debugFrames.js');
      await saveDebugFrames(frames, exercise, playerName, repNumber);
    } catch (debugErr) {
      console.warn('[DEBUG_VISION] Save failed:', debugErr.message);
    }
  }

  try {
    const t0 = Date.now();
    const result = await analyzeRepFrames({ frames, sport, exercise, playerProfile, repNumber, jointAngles, telemetry, previousScore });
    const elapsed = Date.now() - t0;
    console.log(`[Server] Rep #${repNumber} score=${result.score} (${elapsed}ms)`);
    res.json(result);
  } catch (error) {
    console.error(`[Server] Rep #${repNumber} error: ${error.message}`);
    res.json(safeFallback);
  } finally {
    repAnalysisInFlight.delete(key);
  }
});

// === ENVIRONMENT SCANNING ===

router.post('/analyze-environment', async (req, res) => {
  try {
    const { frame, cocoDetections, profile, location } = req.body;
    const analysis = await analyzeEnvironment({ frame, cocoDetections, profile, location });
    res.json(analysis);
  } catch (error) {
    console.error('Environment analysis error:', error.message);
    res.json({ hazards: [], equipment: [], assistiveDevices: [], overallSafety: 'unknown', adaptations: [], aiFailed: true });
  }
});

// === DYNAMIC WORKOUT ADAPTATION ===

// Rate-limited: 1 request per 2 minutes per user
router.post('/adapt-workout', async (req, res) => {
  const userName = req.body.profile?.name || 'unknown';
  const key = `adapt-${userName}`;

  if (shouldThrottle(key, 120000)) {
    return res.json({ adapted: false, plan: req.body.remainingPlan, reasoning: 'Rate limited' });
  }

  try {
    const result = await adaptWorkout(req.body);
    res.json(result);
  } catch (error) {
    console.error('Workout adaptation error:', error.message);
    res.json({ adapted: false, plan: req.body.remainingPlan, reasoning: 'Error' });
  }
});

// === QA DEBUG ENDPOINT ===
// GET /api/coach/debug-frames — only available when DEBUG_VISION is enabled
router.get('/debug-frames', async (req, res) => {
  if (process.env.DEBUG_VISION !== 'true') {
    return res.status(404).json({ error: 'Not found' });
  }
  try {
    const { getDebugStats } = await import('../services/debugFrames.js');
    const stats = getDebugStats();
    res.json(stats);
  } catch (error) {
    res.json({ totalFrames: 0, error: error.message });
  }
});

// Anatomical Vision Diagnosis — sends camera frames to Claude for body analysis
router.post('/analyze-anatomy', async (req, res) => {
  try {
    const { frames, kineticHints } = req.body;

    if (!frames || !Array.isArray(frames) || frames.length === 0) {
      return res.status(400).json({ error: 'No frames provided' });
    }
    if (frames.length > 5) {
      return res.status(400).json({ error: 'Too many frames (max 5)' });
    }

    const result = await analyzeAnatomy(frames, kineticHints || null);
    res.json(result);
  } catch (error) {
    console.error('analyze-anatomy error:', error);
    res.json({
      classification: 'NATURAL',
      adaptedTrack: 'NORMAL',
      prostheticSide: null,
      aids: [],
      confidence: 0,
      description: 'No anatomical abnormalities detected',
      description_he: 'לא זוהו חריגות אנטומיות',
      specialProtocol: null,
    });
  }
});

// === ANATOMY DIAGNOSIS CORRECTION ===
// User reports that the AI got the side wrong — log and return corrected result
router.post('/correct-anatomy', (req, res) => {
  const { originalDiagnosis, correctedSide } = req.body;
  if (!originalDiagnosis || !correctedSide) {
    return res.status(400).json({ error: 'Missing originalDiagnosis or correctedSide' });
  }

  console.log('[Coach] Anatomy correction received:',
    `original side="${originalDiagnosis.prostheticSide}"`,
    `corrected side="${correctedSide}"`,
    `classification="${originalDiagnosis.classification}"`);

  // Per-limb diagnosis → rebuild deterministically with the leg findings on the corrected side
  const rebuilt = applySideCorrection(originalDiagnosis, correctedSide);
  if (rebuilt) {
    return res.json(rebuilt);
  }

  // Legacy diagnosis without per-limb data
  const corrected = {
    ...originalDiagnosis,
    prostheticSide: correctedSide,
    correctedByUser: true,
    description_he: originalDiagnosis.description_he
      ? originalDiagnosis.description_he.replace(
          correctedSide === 'left' ? 'ימין' : 'שמאל',
          correctedSide === 'left' ? 'שמאל' : 'ימין'
        )
      : originalDiagnosis.description_he,
  };

  res.json(corrected);
});

// === SCAN VERIFICATION — Final visual + kinetic cross-check ===
// Receives snapshot image + scanData, sends to Claude for verification
router.post('/verify-scan', async (req, res) => {
  try {
    const { snapshot, scanData } = req.body;

    if (!scanData || typeof scanData !== 'object') {
      // Graceful fallback — don't block the user with 400
      return res.json({
        verified: true,
        scanData: scanData || {},
        corrections: null,
        description: 'No scan data provided',
        description_he: 'לא סופקו נתוני סריקה',
        confidence: 0,
        fallback: true,
      });
    }

    const result = await verifyScan(snapshot || null, scanData);
    res.json(result);
  } catch (error) {
    console.error('verify-scan error:', error);
    // Graceful fallback — don't block the user
    res.json({
      verified: true,
      scanData: req.body.scanData || {},
      corrections: null,
      description: 'Verification service unavailable',
      description_he: 'שירות האימות לא זמין',
      confidence: 0,
      fallback: true,
    });
  }
});

export default router;
