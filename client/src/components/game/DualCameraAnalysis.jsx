// THE TWO-PHONE ANALYSIS (owner 2026-12-15) — the two phones' camera tracks (each video ran through the assistant
// referee once and saved its track) → synced (their SOUND, or by hand) → one pitch → ONE referee. Also re-judges a
// single track (the single wide / high camera). Everything runs on the device; nothing is uploaded.
import { useState } from 'react';
import { parseTrack, analyseDual, analyseSingle, trackQuality } from '../../engine/game/cameraTrack';
import { PLACEMENTS } from '../../engine/game/cameraFusion';
import { findLag } from '../../engine/game/audioSync';
import { videoOnsets } from '../../utils/audioEnvelope';
import { OFFENCES, RESTARTS } from '../../engine/game/amputeeRules';

const fmt = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const KIND_HE = { goal: '⚽ גול', kick_in: '↔ חוץ (בעיטה)', corner: '⛳ קרן', goal_kick: '🥅 בעיטת שער', penalty: '🎯 פנדל', offence: '🚩 עבירה' };

function TrackPicker({ label, track, onTrack, video, onVideo }) {
  const [err, setErr] = useState('');
  const q = track ? trackQuality(track) : null;
  return (
    <div className="rounded-xl border bg-white p-3 space-y-2 text-sm">
      <div className="font-bold">{label}</div>
      <label className="block text-xs text-gray-600">מסלול מצלמה (JSON מהשופט החכם)
        <input type="file" accept="application/json,.json" className="block text-xs mt-1"
          onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { setErr(''); onTrack(parseTrack(await f.text())); } catch (x) { setErr(x.message); onTrack(null); } }} />
      </label>
      {err && <div className="text-xs text-red-700">{err}</div>}
      {q && (
        <div className="text-xs text-gray-700">
          {`${q.durationS} ש׳ · ${q.samples} רגעים · כדור נראה ב-${q.ballPct}% · ${q.playersAvg} שחקנים בממוצע · נעול על המגרש ${q.lockPct}% מהזמן`}
          {track.meta.placement && <div>{`עמד: ${PLACEMENTS[track.meta.placement]?.he || track.meta.placement}`}</div>}
        </div>
      )}
      {onVideo && (
        <label className="block text-xs text-gray-600">הסרטון עצמו (רק בשביל הסנכרון לפי הקול — לא חובה)
          <input type="file" accept="video/*" className="block text-xs mt-1" onChange={e => onVideo(e.target.files?.[0] || null)} />
          {video && <span className="text-gray-500">{video.name}</span>}
        </label>
      )}
    </div>
  );
}

export default function DualCameraAnalysis({ onExit }) {
  const [t1, setT1] = useState(null); const [t2, setT2] = useState(null);
  const [v1, setV1] = useState(null); const [v2, setV2] = useState(null);
  const [lagS, setLagS] = useState(0);
  const [syncMsg, setSyncMsg] = useState('');
  const [placement2, setPlacement2] = useState('');
  const [swap, setSwap] = useState('auto');
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [autoLimb, setAutoLimb] = useState(true);

  async function autoSync() {
    if (!v1 || !v2) { setSyncMsg('בחר את שני הסרטונים כדי לסנכרן לפי הקול'); return; }
    setBusy(true); setSyncMsg('קורא את הקול משני הסרטונים…');
    try {
      const [a, b] = await Promise.all([videoOnsets(v1), videoOnsets(v2)]);
      const r = findLag(a.onsets, b.onsets, 100, { maxLagS: Math.min(600, Math.max(a.durationS, b.durationS)) });
      setLagS(r.lagMs / 1000);
      setSyncMsg(r.confidence >= 1.3
        ? `נמצא: טלפון 2 מאחר ב-${(r.lagMs / 1000).toFixed(2)} ש׳ (ביטחון ${r.confidence})`
        : `ההתאמה חלשה (ביטחון ${r.confidence}) — ${(r.lagMs / 1000).toFixed(2)} ש׳. מומלץ לבדוק ידנית מול שריקה / מחיאת כף`);
    } catch (x) { setSyncMsg(x.message); }
    setBusy(false);
  }

  function run() {
    if (!t1) return;
    setRes(t2 ? { dual: analyseDual(t1, t2, { lagMs: Math.round(lagS * 1000), placement2: placement2 || null, swap: swap === 'auto' ? 'auto' : swap === 'yes', autoCrutch: autoLimb }) } : { single: analyseSingle(t1, { autoCrutch: autoLimb }) });
  }

  const list = res?.dual?.suggestions || res?.single?.suggestions || [];
  return (
    <div dir="rtl" className="max-w-3xl mx-auto p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-extrabold">{'🎥🎥'} ניתוח שני טלפונים / מצלמה אחת</h2>
        <button onClick={onExit} className="px-3 py-1.5 rounded-lg border text-sm">חזרה</button>
      </div>
      <p className="text-sm text-gray-600">כל סרטון עובר קודם בשופט החכם (הוא ננעל על המגרש לבד) ובסוף נשמר "מסלול מצלמה". כאן מאחדים את שני המסלולים למגרש אחד ומריצים עליהם את חוקי WAFF. עם מסלול אחד בלבד — ניתוח מחדש של מצלמה אחת.</p>
      <div className="grid md:grid-cols-2 gap-3">
        <TrackPicker label="טלפון 1" track={t1} onTrack={setT1} video={v1} onVideo={setV1} />
        <TrackPicker label="טלפון 2 (לא חובה)" track={t2} onTrack={setT2} video={v2} onVideo={setV2} />
      </div>
      {t2 && (
        <div className="rounded-xl border bg-white p-3 space-y-2 text-sm">
          <div className="font-bold">סנכרון ומיקום</div>
          <div className="flex flex-wrap items-end gap-2">
            <label htmlFor="dual-lag" className="text-xs">ההפרש (ש׳): כמה טלפון 2 מאחר
              <input id="dual-lag" type="number" step="0.05" value={lagS} onChange={e => setLagS(Number(e.target.value) || 0)} className="block w-32 border rounded-lg px-2 py-1" />
            </label>
            <button disabled={busy} onClick={autoSync} className="px-3 py-1.5 rounded-lg bg-indigo-700 text-white text-xs font-bold disabled:opacity-50">{'🔊'} סנכרון אוטומטי לפי הקול</button>
            <button onClick={() => setLagS(l => Math.round((l - 0.1) * 100) / 100)} className="px-2 py-1 rounded border text-xs">−0.1</button>
            <button onClick={() => setLagS(l => Math.round((l + 0.1) * 100) / 100)} className="px-2 py-1 rounded border text-xs">+0.1</button>
          </div>
          {syncMsg && <div className="text-xs text-gray-700">{syncMsg}</div>}
          <div className="grid grid-cols-2 gap-2">
            <label htmlFor="dual-place" className="text-xs">איפה עמד טלפון 2
              <select id="dual-place" value={placement2} onChange={e => setPlacement2(e.target.value)} className="block w-full border rounded-lg px-2 py-1">
                <option value="">{`כמו שנשמר (${PLACEMENTS[t2.meta.placement]?.he || '—'})`}</option>
                {Object.entries(PLACEMENTS).map(([id, p]) => <option key={id} value={id}>{p.he}</option>)}
              </select>
            </label>
            <label htmlFor="dual-swap" className="text-xs">אותיות הקבוצות בטלפון 2
              <select id="dual-swap" value={swap} onChange={e => setSwap(e.target.value)} className="block w-full border rounded-lg px-2 py-1">
                <option value="auto">בדיקה אוטומטית</option><option value="no">כמו בטלפון 1</option><option value="yes">הפוכות (א׳↔ב׳)</option>
              </select>
            </label>
          </div>
        </div>
      )}
      <label htmlFor="dual-limb" className="flex items-center gap-2 text-xs"><input id="dual-limb" type="checkbox" checked={autoLimb} onChange={e => setAutoLimb(e.target.checked)} />הצעות אוטומטיות ליד בקב / בגדם ולמכת קב (ניסיוני)</label>
      <button disabled={!t1 || busy} onClick={run} className="w-full py-2.5 rounded-xl bg-emerald-700 text-white font-bold disabled:opacity-50">{t2 ? 'אחד את שתי המצלמות ונתח' : 'נתח מצלמה אחת'}</button>

      {res?.dual?.error && <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-sm text-red-800">{res.dual.error}</div>}
      {res?.dual && !res.dual.error && (
        <div className="rounded-xl border bg-white p-3 text-sm space-y-1">
          <div className="font-bold">כיסוי</div>
          <div>{`כדור: טלפון 1 ${res.dual.coverage.ball.cam1}% · טלפון 2 ${res.dual.coverage.ball.cam2}% · ביחד ${res.dual.coverage.ball.fused}% (טלפון 2 השלים ${res.dual.coverage.ball.recoveredFrom2}% מהזמן, טלפון 1 השלים ${res.dual.coverage.ball.recoveredFrom1}%)`}</div>
          <div>{`שחקנים בממוצע: טלפון 1 ${res.dual.coverage.players.cam1} · טלפון 2 ${res.dual.coverage.players.cam2} · ביחד ${res.dual.coverage.players.fused} (${res.dual.coverage.players.seenByBoth} נראו בשניהם)`}</div>
          <div className="text-xs text-gray-600">{`נעול על המגרש: טלפון 1 ${res.dual.lockPct.cam1}% · טלפון 2 ${res.dual.lockPct.cam2}% · חפיפה ${res.dual.overlapS} ש׳ · קבוצות: ${res.dual.teams.n ? `${Math.round(res.dual.teams.agree * 100)}% התאמה בין הטלפונים` : 'לא נבדק'}${res.dual.teams.swapped ? ' — האותיות של טלפון 2 הוחלפו' : ''} · החלטות כל טלפון לבד: ${res.dual.singles.cam1} / ${res.dual.singles.cam2}`}</div>
        </div>
      )}
      {res?.single && (
        <div className="rounded-xl border bg-white p-3 text-sm">{`מצלמה אחת: כדור נראה ב-${res.single.quality.ballPct}% · ${res.single.quality.playersAvg} שחקנים בממוצע · נעול על המגרש ${res.single.quality.lockPct}% מהזמן (חוץ / קרן / בעיטת שער / גול — רק ברגעים הנעולים; נגיעות ועבירות — כל הזמן)`}</div>
      )}
      {res && !res.dual?.error && (
        <div className="rounded-xl border bg-white p-3 text-sm">
          <div className="font-bold mb-1">{`הצעות השופט (${list.length})`}</div>
          {!list.length && <div className="text-gray-500">אין הצעות.</div>}
          {list.map(s => (
            <div key={s.id} className="border-t py-1.5 flex flex-wrap gap-x-2">
              <span className="tabular-nums text-gray-500">{fmt(s.t)}</span>
              <b>{s.offence ? (OFFENCES[s.offence]?.he || s.offence) : (KIND_HE[s.kind] || s.kind)}</b>
              {s.restart && <span>{RESTARTS[s.restart]?.he}</span>}
              {s.to && <span>{`לקבוצה ${s.to === 'A' ? 'א׳' : 'ב׳'}`}</span>}
              {s.card && <span>{s.card === 'red' ? '🟥' : '🟨'}</span>}
              <span className="text-gray-500">{`ביטחון ${Math.round((s.confidence || 0) * 100)}%`}</span>
              {res.dual && <span className="text-xs text-gray-500">{s.byCam1 && s.byCam2 ? 'שני הטלפונים לבד' : s.byCam1 ? 'גם טלפון 1 לבד' : s.byCam2 ? 'גם טלפון 2 לבד' : 'רק באיחוד'}</span>}
              {s.note && <span className="text-xs text-gray-600 w-full">{s.note}</span>}
            </div>
          ))}
          <div className="text-xs text-gray-500 mt-2">הזמנים לפי השעון של סרטון טלפון 1. ההצעות הן הצעות — השופט מחליט.</div>
        </div>
      )}
    </div>
  );
}
