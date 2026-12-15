// ============================================================
// cameraTrack — what ONE camera saw, saved, and the TWO-PHONE ANALYSIS (owner 2026-12-15)
//
// PURE. While a video (or the live camera) runs in the assistant referee, every engine tick's PITCH FRAME (metres) is
// recorded with the video's own time. The file ("camera track", JSON, ~1–2 MB per half) is what the two-phone analysis
// needs: each phone's footage runs through the app once (its own calibration + kits), then the two tracks are synced
// (the audio — a whistle / a clap — or by hand), turned into camera 1's coordinates, fused and judged by ONE referee.
// The same analysis on ONE track = the single wide / high camera's result, re-judged without the video.
// ============================================================

import { AMPUTEE_PITCH } from './pitch.js';
import { createAmputeeReferee } from './amputeeReferee.js';
import { toMaster, cameraPosition, fuseFrames, teamAgreement, swapTeams, PLACEMENTS } from './cameraFusion.js';
import { dist } from './pitch.js';

export const TRACK_KIND = 'amputee-camera-track';
// the lock of each recorded moment: 0 = no pitch lock (the local metres of the players' heights), 1 = the AUTOMATIC lock,
// 2 = a MANUAL lines calibration
export const LOCK = { none: 0, auto: 1, manual: 2 };
export const OPEN_PITCH = { ...AMPUTEE_PITCH, length: 100000, width: 100000 };

export const CAMERA_MODES = {
  single: { he: 'טלפון אחד על חצובה — זווית רחבה / גבוהה', tips: ['חצובה גבוהה ככל האפשר (2.5 מ׳ ומעלה), באמצע הצד הארוך', 'כל רוחב המגרש בתמונה, הטלפון לרוחב, 1080p ו-30 פריימים לשנייה לפחות', 'בלי זום דיגיטלי ובלי להזיז את הטלפון במהלך המחצית'] },
  dual: { he: 'שני טלפונים בו-זמנית', tips: ['טלפון 1 בצד אחד וטלפון 2 בצד הנגדי (או שניהם באותו צד — כל אחד מול חצי מגרש)', 'שני הטלפונים מתחילים לצלם לפני שריקת הפתיחה — מחיאת כף / שריקה אחת ששניהם שומעים = הסנכרון', 'כל טלפון ננעל על המגרש לבד (אוטומטית — שערים, רחבות, עיגול האמצע); רק רגעים נעולים מאוחדים', 'כל וידאו עובר באפליקציה בנפרד → "שמור מסלול מצלמה" → ניתוח שני טלפונים'] },
  dual_live: { he: 'שני טלפונים בזמן אמת', tips: ['שני הטלפונים מחוברים לאותו חשבון ולאותה רשת Wi-Fi — או טלפון אחד פותח נקודה חמה (Hotspot) והשני מתחבר אליה', 'טלפון ראשי (מאחד ושופט) בצד אחד, טלפון משני בצד הנגדי — כל אחד על חצובה, ננעל על המגרש לבד', 'בראשי: קוד חיבור בן 6 ספרות → מקלידים אותו במשני; השעונים מסתנכרנים לבד (אין צורך במחיאת כף)', 'נותק? הראשי ממשיך לבד ומראה "מנותק"; "התחבר מחדש" מחבר שוב'] },
  broadcast: { he: 'מצלמה שזזה / שידור', tips: ['מצלמה שמסתובבת ומתקרבת (שידור, צילום ביד): בלי נעילת מגרש אוטומטית', 'חוץ / קרן / בעיטת שער / גול — בכפתורים שלך (או כיול ידני)'] },
};

const r2 = (v) => Math.round(v * 100) / 100;
const pt = (q) => (q ? [r2(q.x), r2(q.y)] : null);

/** The recorder — push(tMs, frame, lock) per engine tick (lock: LOCK.none / auto / manual), toJSON() at the end. meta: { mode, phone, placement, sides, teams, video } */
export function createTrackRecorder(meta = {}) {
  const frames = [];
  return {
    push(t, frame, lock = LOCK.none) {
      if (!frame || !Number.isFinite(t)) return;
      frames.push({
        t: Math.round(t), m: lock | 0, b: pt(frame.ball),
        p: (frame.players || []).filter(p => p?.foot).map(p => [r2(p.foot.x), r2(p.foot.y), p.lying ? 1 : 0, p.team || '', p.role === 'gk' || p.role === 'ref' ? p.role : '', (p.crutchTips || []).filter(Boolean).map(pt), (p.stumpTips || []).filter(Boolean).map(pt)]),
      });
    },
    size: () => frames.length,
    lockPct: () => (frames.length ? Math.round((100 * frames.filter(f => f.m).length) / frames.length) : 0),
    toJSON: () => ({ kind: TRACK_KIND, v: 2, savedAt: null, ...meta, metric: frames.some(f => f.m), pitch: meta.pitch || { length: AMPUTEE_PITCH.length, width: AMPUTEE_PITCH.width }, frames }),
  };
}

/** A saved track → { meta, frames:[{ t, ball, players }] } (throws a clear error on a wrong file). */
export function parseTrack(json) {
  const o = typeof json === 'string' ? JSON.parse(json) : json;
  if (!o || o.kind !== TRACK_KIND || !Array.isArray(o.frames)) throw new Error('זה לא קובץ מסלול מצלמה של האפליקציה');
  const P = { ...AMPUTEE_PITCH, ...(o.pitch || {}) };
  const frames = o.frames.map(f => ({
    t: f.t, lock: f.m != null ? f.m : (o.metric ? LOCK.manual : LOCK.none), ball: f.b ? { x: f.b[0], y: f.b[1] } : null,
    players: (f.p || []).map(([x, y, lying, team, role, tips, stumps]) => ({ foot: { x, y }, lying: !!lying, team: team || undefined, role: role || 'field', crutchTips: (tips || []).map(([a, b]) => ({ x: a, y: b })), stumpTips: (stumps || []).map(([a, b]) => ({ x: a, y: b })) })),
  })).sort((a, b) => a.t - b.t);
  const { frames: _f, ...meta } = o;                                                                  
  const locked = frames.filter(f => f.lock).length;
  return { meta: { ...meta, metric: locked > 0, lockPct: frames.length ? Math.round((100 * locked) / frames.length) : 0, pitch: P, placement: PLACEMENTS[o.placement] ? o.placement : 'near_centre' }, frames };
}

/** What a track covers: the duration, the samples, the ball seen, the players per frame. */
export function trackQuality(track) {
  const f = track.frames;
  if (!f.length) return { samples: 0, durationS: 0, ballPct: 0, playersAvg: 0, lockPct: 0, metric: false };
  return {
    samples: f.length, durationS: Math.round((f[f.length - 1].t - f[0].t) / 1000),
    ballPct: Math.round((100 * f.filter(x => x.ball).length) / f.length),
    playersAvg: Math.round((10 * f.reduce((s, x) => s + x.players.length, 0)) / f.length) / 10,
    lockPct: Math.round((100 * f.filter(x => x.lock).length) / f.length),
    metric: f.some(x => x.lock),
  };
}

// the sample of a sorted track nearest to t (within win ms), by binary search
function nearest(frames, t, win) {
  let lo = 0; let hi = frames.length - 1;
  if (hi < 0) return null;
  while (lo < hi) { const m = (lo + hi) >> 1; if (frames[m].t < t) lo = m + 1; else hi = m; }
  const cand = [frames[lo], frames[lo - 1]].filter(Boolean).sort((a, b) => Math.abs(a.t - t) - Math.abs(b.t - t))[0];
  return cand && Math.abs(cand.t - t) <= win ? cand : null;
}

const runReferee = (frames, opts) => {
  const ref = createAmputeeReferee(opts);
  const out = [];
  for (const f of frames) for (const s of ref.update(f)) out.push(s);
  return out;
};

/**
 * ONE camera re-judged from its track (the single wide / high camera). The moments are split into RUNS of the same lock:
 * a locked run (the pitch's metres) → a referee with the line rules (the keeper's area only under a MANUAL lock); an
 * unlocked run (the local metres) → a referee without them. A run never mixes the two coordinate systems.
 */
export function analyseSingle(track, { autoCrutch = false } = {}) {
  const P = track.meta.pitch;
  const sides = track.meta.sides || { A: 'left', B: 'right' };
  const out = [];
  let run = []; let kind = null;
  const flush = () => {
    if (!run.length) return;
    const locked = kind !== LOCK.none;
    out.push(...runReferee(run, { pitch: locked ? P : OPEN_PITCH, sides, autoCrutch, lines: locked, keeperArea: kind === LOCK.manual }));
    run = [];
  };
  for (const f of track.frames) {
    const k = f.lock || LOCK.none;
    if (k !== kind || (run.length && f.t - run[run.length - 1].t > 3000)) { flush(); kind = k; }
    run.push(f);
  }
  flush();
  return { quality: trackQuality(track), suggestions: out };
}

/**
 * TWO PHONES. lagMs: camera 2's video time of a moment − camera 1's video time of the same moment (the audio sync).
 * placement2 overrides the placement saved in track 2; swap: 'auto' | true | false (camera 2's team letters).
 * Returns the fused suggestions (+ whether each single camera made the same call), the coverage and the checks.
 */
export function analyseDual(track1, track2, { lagMs = 0, placement2 = null, swap = 'auto', windowMs = 150, autoCrutch = false } = {}) {
  if (!track1.meta.metric || !track2.meta.metric) {
    return { error: 'אחד הטלפונים לא ננעל על המגרש אף פעם (אין שערים / רחבות / עיגול בתמונה) — בלי נעילה אי אפשר לאחד את שתי המצלמות למגרש אחד' };
  }
  const P = track1.meta.pitch;
  const sides = track1.meta.sides || { A: 'left', B: 'right' };
  const pl1 = track1.meta.placement || 'near_centre';
  const pl2 = placement2 || track2.meta.placement || 'far_centre';
  const pos1 = cameraPosition(pl1, P); const pos2 = cameraPosition(pl2, P);
  // only the LOCKED moments are in the pitch's metres — an unlocked moment of one phone is that phone's blind moment
  const A = track1.frames.filter(f => f.lock).map(f => toMaster(f, pl1, P));
  let B = track2.frames.filter(f => f.lock).map(f => ({ ...toMaster(f, pl2, P), t: f.t - lagMs }));          // on camera 1's clock
  const all1 = track1.frames; const all2 = track2.frames.map(f => ({ t: f.t - lagMs }));

  // the analysis runs over the whole OVERLAP (both phones filming) — at each moment whichever phone is locked counts
  const o0 = Math.max(all1[0]?.t ?? Infinity, all2[0]?.t ?? Infinity); const o1 = Math.min(all1[all1.length - 1]?.t ?? -Infinity, all2[all2.length - 1]?.t ?? -Infinity);
  if (!(o1 > o0)) return { error: 'אין חפיפה בזמן בין שני הסרטונים — בדוק את הסנכרון (ההפרש בין הסרטונים)' };
  const t0 = o0; const t1 = o1;
  if (![...A, ...B].some(f => f.t >= t0 && f.t <= t1)) return { error: 'בזמן החפיפה אף טלפון לא נעול על המגרש' };

  // the team letters: do both cameras call the same kit 'A'?
  const teamPairs = [];
  for (const a of A) {
    if (a.t < t0 || a.t > t1) continue;
    const b = nearest(B, a.t, windowMs); if (!b) continue;
    for (const p of a.players) {
      if (!p.team || p.role === 'ref') continue;
      let best = null; let bd = 1.0;
      for (const q of b.players) { const d = dist(p.foot, q.foot); if (q.team && d < bd) { bd = d; best = q; } }
      if (best) teamPairs.push([p.team, best.team]);
    }
  }
  const teams = teamAgreement(teamPairs);
  const doSwap = swap === 'auto' ? teams.swap : !!swap;
  if (doSwap) B = B.map(swapTeams);

  // one timeline: every sample time of either camera inside the overlap (merged within 50 ms)
  const times = [...A.map(f => f.t), ...B.map(f => f.t)].filter(t => t >= t0 && t <= t1).sort((a, b) => a - b);
  const timeline = []; for (const t of times) if (!timeline.length || t - timeline[timeline.length - 1] > 50) timeline.push(t);

  const fused = []; const only1 = []; const only2 = [];
  let prevBall = null; let prevT = null;
  const cov = { moments: 0, ball1: 0, ball2: 0, ballFused: 0, ballOnlyFrom2: 0, ballOnlyFrom1: 0, playersBoth: 0, players1: 0, players2: 0, playersFused: 0 };
  for (const t of timeline) {
    const a = nearest(A, t, windowMs); const b = nearest(B, t, windowMs);
    const f = fuseFrames({ frame: a, pos: pos1 }, { frame: b, pos: pos2 }, { prevBall, dtMs: prevT == null ? 100 : t - prevT });
    f.t = t;
    if (f.ball) prevBall = f.ball;
    prevT = t;
    fused.push(f); only1.push({ t, ball: a?.ball || null, players: a?.players || [] }); only2.push({ t, ball: b?.ball || null, players: b?.players || [] });
    cov.moments += 1;
    if (a?.ball) cov.ball1 += 1; if (b?.ball) cov.ball2 += 1; if (f.ball) cov.ballFused += 1;
    if (f.src.ball === 2 && !a?.ball) cov.ballOnlyFrom2 += 1; if (f.src.ball === 1 && !b?.ball) cov.ballOnlyFrom1 += 1;
    cov.playersBoth += f.src.players.both; cov.players1 += a?.players.length || 0; cov.players2 += b?.players.length || 0; cov.playersFused += f.players.length;
  }
  const pct = (n) => (cov.moments ? Math.round((100 * n) / cov.moments) : 0);
  const avg = (n) => (cov.moments ? Math.round((10 * n) / cov.moments) / 10 : 0);
  const manual = (tr) => tr.frames.some(f => f.lock === LOCK.manual) && !tr.frames.some(f => f.lock === LOCK.auto);
  const opts = { pitch: P, sides, autoCrutch, lines: true, keeperArea: manual(track1) && manual(track2) };
  const s1 = runReferee(only1, opts); const s2 = runReferee(only2, opts); const sf = runReferee(fused, opts);
  const same = (list, s) => list.some(x => (x.kind === s.kind && (x.offence || null) === (s.offence || null)) && Math.abs(x.t - s.t) <= 2000);
  return {
    overlapS: Math.round((o1 - o0) / 1000), lockPct: { cam1: track1.meta.lockPct, cam2: track2.meta.lockPct }, lagMs, placement2: pl2,
    teams: { ...teams, swapped: doSwap },
    coverage: {
      ball: { cam1: pct(cov.ball1), cam2: pct(cov.ball2), fused: pct(cov.ballFused), recoveredFrom2: pct(cov.ballOnlyFrom2), recoveredFrom1: pct(cov.ballOnlyFrom1) },
      players: { cam1: avg(cov.players1), cam2: avg(cov.players2), fused: avg(cov.playersFused), seenByBoth: avg(cov.playersBoth) },
    },
    suggestions: sf.map(s => ({ ...s, byCam1: same(s1, s), byCam2: same(s2, s) })),
    singles: { cam1: s1.length, cam2: s2.length },
  };
}
