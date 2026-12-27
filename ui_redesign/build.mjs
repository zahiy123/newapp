// THE UI REDESIGN — page-by-page mockups (owner 2026-12-21). PREVIEW ONLY: writes pages/*.html (plain CSS — kit.css) and
// renders shots/*.png with Playwright. Outside client/ — the live app / its build never see it.
// The labels are the app's REAL ones (client/src/i18n/he.json + the pages' own text) — no invented buttons.
// Run (from the repo root): node ui_redesign/build.mjs            (all pages)   ·   node ui_redesign/build.mjs 09   (one)
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { parseLimit } from './limitParse.mjs';
import { AIMS, rehabGoals } from './goalsFor.mjs';
import { planFor } from './planFor.mjs';
import { checkinFor } from './checkinFor.mjs';
import { painZones, painOutcome } from './painFor.mjs';
import { sportsFor, LABEL, DEMO } from './eligibility.mjs';   // the sport page: only what the trainee CAN do (the app's own rules)

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, '..', 'client', 'package.json'));
const { chromium } = require('playwright');

// ---------- small pieces ----------
// thin line icons (as the reference) — no emoji in the bar
const ICON = {
  'בית': '<svg viewBox="0 0 24 24"><path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/></svg>',
  'אימונים': '<svg viewBox="0 0 24 24"><path d="M6 8v8M18 8v8M3 10v4M21 10v4M6 12h12"/></svg>',
  'המטפל שלי': '<svg viewBox="0 0 24 24"><circle cx="12" cy="7" r="3.5"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5M12 14.5v3M10.5 16h3"/></svg>',
  'התקדמות': '<svg viewBox="0 0 24 24"><path d="M4 20V4M4 20h16M7 15l4-4 3 3 5-6"/></svg>',
  'סטטיסטיקות': '<svg viewBox="0 0 24 24"><path d="M5 20V12M10 20V6M15 20v-9M20 20V9M3 20h18"/></svg>',
  'קהילה': '<svg viewBox="0 0 24 24"><circle cx="8" cy="8" r="3"/><circle cx="16" cy="8" r="3"/><path d="M2 20c0-3.3 2.7-6 6-6s6 2.7 6 6M12 20c0-3.3 1.8-6 4-6s6 2.7 6 6"/></svg>',
  'מצב משחק': '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7l4 3-1.5 4.5h-5L8 10z"/></svg>',
};
// (owner 2026-12-22, the home page) the bottom bar SCROLLS sideways (overflow-x + snap) — five items, statistics added;
// the next item peeks at the far (left) edge with a soft fade, so it is clear there is more; RTL, no mirrored letters
const tabbarScroll = (on) => `<style>
  .tabscroll { position: absolute; bottom: 14px; left: 14px; right: 14px; height: 66px; border-radius: 22px; background: rgba(17,24,39,.92); border: 1px solid var(--line); box-shadow: 0 10px 30px rgba(0,0,0,.4); overflow: hidden; }
  .tabscroll .track { direction: rtl; display: flex; gap: 2px; height: 100%; align-items: center; padding: 0 8px; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none;
    -webkit-mask-image: linear-gradient(to left, #000 82%, transparent); mask-image: linear-gradient(to left, #000 82%, transparent); }
  .tabscroll .track::-webkit-scrollbar { display: none; }
  .tabscroll .track > div { flex: 0 0 72px; scroll-snap-align: start; display: flex; flex-direction: column; align-items: center; gap: 3px; font-size: 11px; color: var(--faint); padding: 6px 4px; border-radius: 14px; white-space: nowrap; }
  .tabscroll .i { width: 22px; height: 22px; display: block; } .tabscroll .i svg { width: 22px; height: 22px; stroke: currentColor; fill: none; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
  .tabscroll .on { color: var(--sky) !important; background: rgba(56,189,248,.1); box-shadow: inset 0 -2px 0 var(--lime); }
</style><div class="tabscroll"><div class="track">${['בית', 'אימונים', 'המטפל שלי', 'התקדמות', 'סטטיסטיקות', 'קהילה', 'מצב משחק']
  .map((t) => `<div class="${t === on ? 'on' : ''}"><span class="i">${ICON[t]}</span>${t}</div>`).join('')}</div></div><script>document.querySelectorAll('.tabscroll .on').forEach(el => { if (el.offsetParent) el.scrollIntoView({ inline: 'nearest', block: 'nearest' }); });</script>`;
const tabbar = (on) => `<div class="tabbar">${['בית', 'אימונים', 'המטפל שלי', 'התקדמות']
  .map((t) => `<div class="${t === on ? 'on' : ''}"><span class="i">${ICON[t]}</span>${t}</div>`).join('')}</div>`;
const steps = (now) => `<div class="steps">${['פרטים', 'סריקה', 'פרופיל', 'ספורט', 'מטרות'].map((t, i) => `<div class="${i < now ? 'done' : i === now ? 'now' : ''}">${t}</div>`).join('')}</div>`;
// a glowing skeleton (the camera's skeleton / the ghost) — lime; a crutch on the left side (the owner's own body: a left-leg amputee)
const skeleton = (h = 300, color = '#a3e635', crutches = true) => `
<svg class="ghost" style="top:${Math.round(h * 0.1)}px" width="${Math.round(h * 0.48)}" height="${Math.round(h * 0.76)}" viewBox="0 0 120 190" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" style="filter:drop-shadow(0 0 6px ${color})">
  <circle cx="60" cy="18" r="11"/><path d="M60 29 V95 M60 42 L34 70 L28 100 M60 42 L86 70 L92 100 M60 95 L74 140 L76 182 M60 95 L48 132"/>
  ${crutches ? `<path d="M28 100 L22 184 M92 100 L98 184" stroke="#9aa4b2" stroke-width="2.4"/>` : ''}
  <g fill="${color}" stroke="none">${[[60, 42], [34, 70], [86, 70], [28, 100], [92, 100], [60, 95], [74, 140], [76, 182], [48, 132]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.6"/>`).join('')}</g>
</svg>`;

// ---------- the goals questionnaire's shared pieces (page-local styles — no other page changes) ----------
const WIZ_CSS = `<style>
  .wz-top { display: flex; flex-direction: column; gap: 8px; }
  .wz-back { color: var(--muted); font-size: 14px; display: inline-flex; align-items: center; gap: 6px; }
  .wz-meta { display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: var(--faint); }
  .wz-prog { height: 4px; border-radius: 4px; background: rgba(255,255,255,.08); overflow: hidden; } .wz-prog > i { display: block; height: 100%; border-radius: 4px; background: linear-gradient(270deg, var(--sky), var(--lime)); }
  .wz-card { margin-top: 18px; display: flex; flex-direction: column; align-items: center; text-align: center; gap: 14px; padding: 28px 20px; border-radius: 26px; background: var(--card); border: 1px solid var(--line); }
  .wz-icon { width: 92px; height: 92px; border-radius: 28px; display: grid; place-items: center; font-size: 46px; background: radial-gradient(circle at 50% 40%, rgba(163,230,53,.2), rgba(56,189,248,.06)); border: 1px solid rgba(163,230,53,.35); box-shadow: 0 0 30px rgba(163,230,53,.15); }
  .wz-q { font-size: 24px; font-weight: 800; line-height: 1.3; }
  .wz-hint { font-size: 14px; color: var(--muted); }
  .wz-yn { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .wz-yn > div { height: 64px; border-radius: 18px; display: grid; place-items: center; font-size: 22px; font-weight: 800; }
  .wz-yes { background: var(--cta); color: #0b111e; box-shadow: 0 0 22px rgba(163,230,53,.3); }
  .wz-no { background: var(--card2); border: 1px solid var(--line); color: var(--text); }
  .wz-auto { text-align: center; font-size: 12px; color: var(--faint); }
  .wz-sum { display: flex; align-items: center; gap: 10px; height: 40px; padding: 0 10px; border-radius: 12px; color: var(--muted); font-size: 15px; }
  .wz-sum .e { font-size: 18px; } .wz-sum .v { margin-inline-start: auto; font-size: 13px; }
  .wz-sum.on { color: var(--text); background: rgba(163,230,53,.07); border: 1px solid rgba(163,230,53,.35); } .wz-sum.on .v { color: var(--lime); font-weight: 800; }
  .g8-list { display: flex; flex-direction: column; gap: 8px; }
  .g8-row { display: flex; align-items: center; gap: 12px; height: 54px; padding: 0 14px; border-radius: 16px; border: 1px solid var(--line); background: rgba(255,255,255,.03); font-size: 16px; }
  .g8-row .ico { width: 34px; height: 34px; border-radius: 11px; display: grid; place-items: center; background: var(--card2); color: var(--muted); flex: none; }
  .g8-row .ico svg { width: 20px; height: 20px; stroke: currentColor; fill: none; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
  .g8-row .box { margin-inline-start: auto; width: 24px; height: 24px; border-radius: 8px; border: 1.5px solid rgba(255,255,255,.22); display: grid; place-items: center; font-size: 14px; font-weight: 800; color: transparent; }
  .g8-row.on { border-color: rgba(163,230,53,.55); background: rgba(163,230,53,.07); } .g8-row.on .ico { color: var(--lime); background: rgba(163,230,53,.12); }
  .g8-row.on .box { background: var(--lime); border-color: var(--lime); color: #0b111e; box-shadow: 0 0 10px var(--lime-glow); }
</style>`;
// back + "question n of total" + a subtle bar
const wizTop = (n, total, label = null) => `<div class="wz-top" dir="rtl"><div class="wz-meta"><span class="wz-back">→ חזור</span><span>${label || `שאלה ${n} מתוך ${total}`}</span></div><div class="wz-prog"><i style="width:${Math.round((n / total) * 100)}%"></i></div></div>`;
// the muscle groups (the app's five — sportLogic.js getAvailableMuscleGroups; he.json labels) with a small line icon each
const MUSCLES = [
  ['כל הגוף', 0, '<svg viewBox="0 0 24 24"><circle cx="12" cy="4.5" r="2.2"/><path d="M12 7v7M7 9.5l5-1.5 5 1.5M12 14l-3 7M12 14l3 7"/></svg>'],
  ['פלג גוף עליון', 0, '<svg viewBox="0 0 24 24"><path d="M9 4h6l5 3.5-2.5 3-1.5-1V20H8V9.5l-1.5 1L4 7.5z"/></svg>'],
  ['פלג גוף תחתון', 1, '<svg viewBox="0 0 24 24"><path d="M6 4h12l1.5 9-4 1-1.5-5h-4l-1.5 5-4-1zM12 4v5"/></svg>'],
  ['ליבה', 1, '<svg viewBox="0 0 24 24"><rect x="7" y="4" width="10" height="16" rx="3"/><path d="M12 4v16M7 9.5h10M7 14.5h10"/></svg>'],
  ['כתפיים וידיים', 0, '<svg viewBox="0 0 24 24"><path d="M3 12h2M19 12h2M5 8v8M19 8v8M8 9.5v5M16 9.5v5M8 12h8"/></svg>'],
];

// ---------- the scan's possible outcomes (the demo simulates them; the texts = client ScanFindings: getScanSummary + AID_HE,
// AnatomicScan's posture lines) — each with the limbs the sport filter uses (eligibility.mjs) ----------
export const SCAN_SIMS = {
  dani: { label: 'קטיעת רגל שמאל מתחת לברך · קביים', summary: 'קטיעה ברגל שמאל מתחת לברך.', aid: 'קביים', posture: 'זיהיתי שאתה נעזר בקביים',
    rows: [['רגל שמאל', 'קטיעה מתחת לברך', 'amber'], ['רגל ימין', 'בריא · טווח תנועה מלא', 'lime'], ['יד שמאל', 'בריא', 'lime'], ['יד ימין', 'בריא', 'lime']],
    body: { limbs: { left_leg: { canTrain: false }, right_leg: { canTrain: true }, left_arm: { canTrain: true }, right_arm: { canTrain: true } }, wheelchair: false } },
  arm: { label: 'קטיעת יד ימין מתחת למרפק', summary: 'קטיעה ביד ימין מתחת למרפק.', aid: null, posture: 'זיהיתי שאתה עומד עם כל הגוף גלוי',
    rows: [['רגל שמאל', 'בריא', 'lime'], ['רגל ימין', 'בריא', 'lime'], ['יד שמאל', 'בריא', 'lime'], ['יד ימין', 'קטיעה מתחת למרפק', 'amber']],
    body: { limbs: { left_leg: { canTrain: true }, right_leg: { canTrain: true }, left_arm: { canTrain: true }, right_arm: { canTrain: false } }, wheelchair: false } },
  chair: { label: 'כיסא גלגלים (שתי הרגליים)', summary: 'מגבלה בשתי הרגליים.', aid: 'כיסא גלגלים', posture: 'זיהיתי שאתה יושב בכיסא גלגלים',
    rows: [['רגל שמאל', 'חלש / מוגבל', 'amber'], ['רגל ימין', 'חלש / מוגבל', 'amber'], ['יד שמאל', 'בריא', 'lime'], ['יד ימין', 'בריא', 'lime']],
    body: { limbs: { left_leg: { canTrain: false }, right_leg: { canTrain: false }, left_arm: { canTrain: true }, right_arm: { canTrain: true } }, wheelchair: true } },
  none: { label: 'ללא מגבלה', summary: 'לא זוהו קטיעות או מגבלות.', aid: null, posture: 'זיהיתי שאתה עומד עם כל הגוף גלוי',
    rows: [['רגל שמאל', 'בריא', 'lime'], ['רגל ימין', 'בריא', 'lime'], ['יד שמאל', 'בריא', 'lime'], ['יד ימין', 'בריא', 'lime']],
    body: { limbs: { left_leg: { canTrain: true }, right_leg: { canTrain: true }, left_arm: { canTrain: true }, right_arm: { canTrain: true } }, wheelchair: false } },
};

// ---------- the "דווח על טעות" window of the scan's result (06). Demo only — nothing goes to a server:
//  • on top: what the scan found NOW (findings · posture · mobility aid)
//  • "תקן את הבעיה שלי": the limitation type + the mobility aid (or ↺ reset to the scan's result) — "שמור והחל" updates the
//    demo's local simulation (06 / 06p / 07 / 08a), as if the scan had found it
//  • a free text box (what exactly is wrong); after sending — an acknowledgement line kept on 06 (demo only)
//  • "שמור והחל" · "סריקה חוזרת" (→ 05) · "ביטול" ----------
export const FIX_LIMITS = [['dani', 'קטיעת רגל מתחת לברך'], ['arm', 'קטיעת יד'], ['chair', 'מגבלה בשתי הרגליים'], ['none', 'ללא מגבלה']];
export const FIX_AIDS = ['ללא', 'קביים', 'פרוטזה', 'כיסא גלגלים'];
export const POSTURE_OF = { 'ללא': 'זיהיתי שאתה עומד עם כל הגוף גלוי', 'קביים': 'זיהיתי שאתה נעזר בקביים', 'פרוטזה': 'זיהיתי שאתה עומד עם פרוטזה', 'כיסא גלגלים': 'זיהיתי שאתה יושב בכיסא גלגלים' };
// what the system understood from the trainee's words (the demo's local reading — limitParse.mjs); one view for the shot + the demo
export const PARSE_VIEW = (r, current) => r.status === 'ok'
  ? `<div style="padding:8px 10px;border-radius:12px;background:rgba(163,230,53,.08);border:1px solid rgba(163,230,53,.4)"><div style="font-size:13px;font-weight:700;color:var(--lime)">✓ המערכת הבינה: ${r.summary}</div><div class="tiny" style="margin-top:3px">${r.parts.join(' · ')}</div></div>`
  : r.status === 'unclear'
  ? `<div style="padding:8px 10px;border-radius:12px;background:rgba(245,158,11,.08);border:1px solid rgba(245,158,11,.45)"><div style="font-size:13px;font-weight:700;color:var(--amber)">⚠ לא ברור — יישלח לבדיקה</div><div class="tiny" style="margin-top:3px">${r.reason} · הממצאים לא ישתנו עד הבדיקה</div></div>`
  : `<div class="tiny" style="color:var(--faint)">השאר ריק כדי לא לשנות (כרגע: ${current})</div>`;
export const REPORT_MODAL = (open = false, sim = 'dani', ex = null) => { const v = SCAN_SIMS[sim]; const aid = v.aid || 'ללא';
  const chip = (attr, val, txt, on) => `<span class="chip ${on ? 'lime' : ''}" ${attr}="${val}" style="cursor:pointer;justify-content:center">${txt}</span>`;
  return `<div class="rm-back" style="position:absolute;inset:0;background:rgba(5,8,15,.72);backdrop-filter:blur(3px);display:${open ? 'flex' : 'none'};align-items:center;justify-content:center;padding:14px;z-index:20" dir="rtl">
  <div class="card col rm-card" style="gap:10px;width:100%;max-height:100%;overflow:auto;background:var(--bg2);border-color:rgba(245,158,11,.45);box-shadow:0 0 30px rgba(245,158,11,.15)">
    <div class="row between"><b style="font-size:17px">דווח על טעות בסריקה</b><span class="rm-x" style="color:var(--muted);font-size:20px;cursor:pointer">✕</span></div>
    <div class="col" style="gap:4px;padding:10px 12px;border-radius:14px;background:rgba(255,255,255,.04);border:1px solid var(--line)">
      <div class="tiny" style="color:var(--muted)">🔎 מה זיהתה הסריקה כרגע</div>
      <div style="font-size:14px;font-weight:700" class="rm-sum">${v.summary}</div>
      <div class="tiny">📐 <span class="rm-pos">${v.posture}</span></div>
      <div class="tiny">🦯 עזר ניידות: <span class="rm-aid">${aid}</span></div>
    </div>
    <div class="row between"><b style="font-size:14px">תקן את הבעיה שלי</b><span class="link rm-reset" style="font-size:12px;cursor:pointer">↺ איפוס לתוצאת הסריקה</span></div>
    <div class="tiny" style="color:var(--muted)">המגבלה שלי — במילים שלך</div>
    <div class="input rm-limtext" style="height:46px;${ex ? '' : 'color:var(--faint)'}">${ex ? ex.text : 'למשל: קטיעה ברגל שמאל מתחת לברך'}</div>
    <div class="rm-parse">${ex ? PARSE_VIEW(ex.parsed, v.summary) : PARSE_VIEW({ status: 'empty' }, v.summary)}</div>
    <div class="tiny" style="color:var(--muted)">עזר ניידות</div>
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px" class="rm-aids">${FIX_AIDS.map(a => chip('data-aid', a, a, a === aid)).join('')}</div>
    <div class="tiny rm-err" style="color:var(--amber);display:none">תאר את המגבלה או שנה את עזר הניידות לפני השמירה</div>
    <div style="display:grid;grid-template-columns:1.25fr 1fr 1fr;gap:6px"><div class="cta rm-send" style="height:46px;font-size:15px">שמור והחל</div><div class="btn rm-rescan" style="font-size:13px">סריקה חוזרת</div><div class="btn rm-cancel" style="font-size:13px">ביטול</div></div>
  </div>
</div>`; };

// the acknowledgement on 06 after a report (hidden until one is sent — demo only)
export const REPORT_ACK = `<div class="card col rm-ack" style="gap:4px;display:none;border-color:rgba(163,230,53,.45)"><b style="font-size:14px">📝 הדיווח שלך נקלט</b><div class="tiny rm-ack-txt"></div><div class="tiny" style="color:var(--faint)">נשמר בדמו בלבד — לא נשלח לשרת</div></div>`;

// ---------- page 07's list: the sports the body can do + "שיקום עם ענף" (rehab + an adapted sport — the app's rehab_sport track).
// Choosing it opens a small WINDOW (RS_MODAL) with the SAME filtered sports, without fitness / rehab (the app's RehabSelection
// NON_SPORT_KEYS); confirm is refused until a sport is picked; ✕ / ביטול / the backdrop / Esc close it ----------
export function SPORT_LIST(list, aid, sel, L, rsSport = null) {
  const card = (k, ic, name, sub) => '<div class="opt ' + (k === sel ? 'on' : '') + '" data-sport="' + k + '"><div class="ic">' + ic + '</div><div><b>' + name + '</b>' + (sub ? '<div class="tiny' + (k === 'rehab_sport' ? ' rs-chosen' : '') + '">' + sub + '</div>' : '') + '</div></div>';
  return list.map(k => card(k, L[k][0], L[k][1], k === 'footballAmputee' && aid === 'קביים' ? 'על קביים · הרגל המתפקדת' : '')).join('')
    + card('rehab_sport', '🏅', 'שיקום עם ענף', rsSport ? 'שיקום + ' + L[rsSport][1] + ' · לשינוי לחץ שוב' : 'שיקום קודם, עם כלי הענף שלך');
}
/** The rehab-with-a-sport window: the sports this body can do (no fitness / rehab), one pick, אישור / ביטול / ✕. */
export function RS_MODAL(list, L, open = false, pick = null, nonSport = ['fitness', 'rehab']) {
  const sports = list.filter(k => !nonSport.includes(k));
  return '<div class="rs-back" style="position:absolute;inset:0;background:rgba(5,8,15,.72);backdrop-filter:blur(3px);display:' + (open ? 'flex' : 'none') + ';align-items:center;justify-content:center;padding:16px;z-index:20" dir="rtl">'
    + '<div class="card col rs-card" style="gap:10px;width:100%;max-height:100%;overflow:auto;background:var(--bg2);border-color:rgba(56,189,248,.45);box-shadow:0 0 30px rgba(56,189,248,.15)">'
    + '<div class="row between"><b style="font-size:17px">🏅 באיזה ענף לשלב בשיקום?</b><span class="rs-x" style="color:var(--muted);font-size:20px;cursor:pointer">✕</span></div>'
    + '<div class="tiny">רק ענפים שמתאימים למגבלה שלך, לפי הסריקה. השיקום קודם, ותנועות הענף משתלבות בו בצורה בטוחה.</div>'
    + '<div class="col rs-list" style="gap:8px">' + sports.map(k => '<div class="opt ' + (k === pick ? 'on' : '') + '" data-rs="' + k + '" style="height:56px"><div class="ic">' + L[k][0] + '</div><div><b>' + L[k][1] + '</b></div></div>').join('') + '</div>'
    + '<div class="tiny rs-err" style="color:var(--amber);display:none">בחר ענף לפני האישור</div>'
    + '<div class="grid2"><div class="cta rs-ok" style="height:48px;font-size:16px">אישור</div><div class="btn rs-cancel">ביטול</div></div>'
    + '</div></div>';
}

// ---------- page 11 — the full training plan (a demo simulation — planFor.mjs): what it was built from (the sport / track,
// the aid, the days, the place, the limitation — incl. a manual fix), then a card a day; today's card starts the training ----------
export function PLAN_VIEW(plan) {
  const chip = (t, c) => '<span class="chip ' + (c || '') + '">' + t + '</span>';
  return '<div><h1>תוכנית האימונים שלי</h1><div class="sub">שבוע 1 · נבנתה לפי הענף, המטרות והסריקה שלך</div></div>'
    + '<div class="card col plan-basis" style="gap:8px"><div class="row" style="flex-wrap:wrap;gap:6px">' + plan.chips.map((t, i) => chip(t, i === 0 ? 'lime' : '')).join('') + '</div>'
    + (plan.limit ? '<div class="tiny">🔎 ' + plan.limit + '</div>' : '') + (plan.aim ? '<div class="tiny">🎚️ ' + plan.aim + '</div>' : '') + '</div>'
    + plan.week.map(d => '<div class="card col plan-day' + (d.today ? ' hero' : '') + '" style="gap:8px">'
      + '<div class="row between"><b style="font-size:15px">יום ' + d.day + '</b>' + (d.today ? chip('היום', 'lime') : chip('⏱ ' + d.minutes + ' דק׳')) + '</div>'
      + '<div style="font-size:19px;font-weight:800">' + d.icon + ' ' + d.title + '</div>'
      + (d.note ? '<div class="tiny" style="color:var(--amber)">' + d.note + '</div>' : '')
      + '<div class="tiny plan-ex">' + d.exercises.map(e => '• ' + e).join('<br>') + '</div>'
      + (d.today ? '<div class="cta plan-start">▶ התחל אימון · ' + d.minutes + ' דק׳</div>' : '') + '</div>').join('')
    + '<div class="tiny" style="text-align:center;color:var(--faint)">דמו: התוכנית האמיתית נבנית בשרת לפי אותם נתונים</div><div style="height:84px;flex:none"></div>';
}
export const DEMO_PLAN_INPUT = { track: 'sport', sport: 'footballAmputee', sportName: 'כדורגל קטועים', goals: ['technique', 'power', 'strength', 'weightLoss', 'flexibility'],
  muscles: ['פלג גוף תחתון', 'ליבה'], aid: 'קביים', limitSummary: 'קטיעה ברגל שמאל מתחת לברך.', body: DEMO, days: 3, place: 'בית' };

// ---------- page 10b — the check-in's step 2 "הכנה לאימון" (the app's DailyCheckIn step 2): where (from 10, changeable), the ball
// (ball sports only — never rehab only / general fitness), the aids today (by the body — checkinFor.mjs), who coaches; "התחל אימון" ----------
export function CK_VIEW(q, place = 'בית', ball = true, coach = 'מאמן', last = 'בית · כדור · קביים · מאמן') {
  const seg = (opts, on, cls) => '<div class="seg ' + cls + '">' + opts.map(o => '<div class="' + (o === on ? 'on' : '') + '">' + o + '</div>').join('') + '</div>';
  return '<div><h1>הכנה לאימון</h1><div class="sub">האימון של היום נבנה בדיוק לפי התשובות האלה</div></div>'
    + '<div class="opt ck-same" style="padding:11px 14px"><span>✓</span><b>כמו בפעם הקודמת</b><span class="tiny ck-last" style="margin-inline-start:auto">' + last + '</span></div>'
    + '<div class="card col" style="gap:10px"><b>📍 איפה מתאמנים היום?</b>' + seg(['בית', 'חצר', 'מגרש', 'חדר כושר'], place, 'ck-place') + '</div>'
    + (q.ball ? '<div class="card col" style="gap:10px"><b>⚽ יש כדור זמין היום?</b>' + seg(['כן', 'לא'], ball ? 'כן' : 'לא', 'ck-ball') + '</div>' : '')
    + (q.aids ? '<div class="card col" style="gap:10px"><b>🦯 עם איזה עזרים אנחנו היום?</b>' + seg(q.aids, q.pick, 'ck-aid')
      + '<div class="tiny ck-note" style="color:var(--amber);' + (q.notes[q.pick] ? '' : 'display:none') + '">' + (q.notes[q.pick] || '') + '</div></div>' : '')
    + '<div class="card col" style="gap:10px"><b>🗣️ איך המאמן ידבר היום?</b><div class="seg ck-style">' + [['אנרגטי', 'דוחף וחד'], ['מאוזן', 'תומך ודורש'], ['רגוע', 'סבלני ושקט']].map(([t, h], i) => '<div class="' + (i === 1 ? 'on' : '') + '" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;height:auto;min-height:58px;padding:8px 4px"><b style="font-size:14px">' + t + '</b><span class="tiny" style="font-size:11px">' + h + '</span></div>').join('') + '</div></div>'
    + '<div class="card col" style="gap:10px"><b>🎽 מי מאמן אותך?</b>' + seg(['מאמן', 'מאמנת', 'בלי דמות'], coach, 'ck-coach') + '</div>'
    + '<div style="flex:1"></div><div class="cta ck-start">▶ התחל אימון</div><span class="link ck-back" style="text-align:center">→ חזרה</span>';
}

// ---------- THE TRAINING ITSELF (the start of 12–19): 15 the warm-up (counts down — the owner's red line), 16 the exercise.
// The camera view with the Ghost (the lime dashed figure — the right movement) over the trainee (sky), the coach's line
// (in the app: live from the AI coach — never a fixed sentence; here a demo text), "כואב לי" always there ----------
export function TRAIN_VIEW(stage, t) {
  // (owner 2026-12-22) no coach switch on the screen — the coach chosen on 10b stays the whole session (shown on the caption);
  // the Ghost toggle OUTSIDE the camera; the coach's caption ABOVE the camera (the camera a bit lower); under the camera the NEXT
  // exercise and what it is; the title = the exercise being done NOW (never a general name like "a strength circuit")
  const aid = t.aid || ''; const chair = aid.includes('כיסא'); const crutches = aid === 'קביים'; const gm = t.ghostMode || 'normal';   // the Ghost toggle: normal (the start) → small → large → hidden → small …
  const fig = (cls, dx) => {
    const g = '<g class="' + cls + '" transform="translate(' + dx + ',0)">';
    const head = '<circle cx="60" cy="30" r="12"/>';
    if (chair) return g + head + '<path d="M60 42v55M60 55l-22 28M60 55l22 28M60 97h30v40"/><circle cx="58" cy="140" r="34"/></g>';
    const legs = crutches ? '<path d="M60 105l-10 50v36"/>' : '<path d="M60 105l-12 50v36M60 105l12 50v36"/>';
    const sticks = crutches ? '<path d="M38 88l-8 104M82 88l8 104"/>' : '';
    return g + head + '<path d="M60 42v63M60 55l-22 33M60 55l22 33"/>' + legs + sticks + '</g>';
  };
  const css = '<style>.gh{stroke:#a3e635;stroke-width:4;stroke-dasharray:7 6;opacity:.75}.me{stroke:#38bdf8;stroke-width:5}</style>';
  const svg = (cls, inner, style) => '<svg viewBox="0 0 120 200" class="' + cls + '" style="fill:none;stroke-linecap:round;stroke-linejoin:round;' + style + '">' + css + inner + '</svg>';
  // the trainee (sky) stays the same size; the Ghost (lime, dashed): normal = over the trainee, small = a thumbnail in the
  // camera's corner, large = bigger than the trainee, hidden = not drawn
  const ghostSvg = gm === 'hidden' ? ''
    : gm === 'small' ? '<div class="tr-ghost-box" style="position:absolute;left:12px;top:52px;padding:6px 8px;border-radius:12px;background:rgba(11,17,30,.75);border:1px solid rgba(163,230,53,.4)">' + svg('tr-gh', fig('gh', 0), 'height:84px;display:block') + '</div>'
    : svg('tr-gh', fig('gh', 0), 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);height:' + (gm === 'big' ? 262 : 230) + 'px');
  const figs = svg('tr-fig', fig('me', 5), 'height:230px') + ghostSvg;
  const ex = t.exercises || []; const i = t.i || 0; const target = t.target || 8; const rep = t.rep || 0;
  const WARM = 'סיבובי כתפיים ונשימות';
  const now = stage === 'warm' ? WARM : (ex[i] || '');
  const next = stage === 'warm' ? ex[0] : ex[i + 1];
  const who = t.coach === 'מאמנת' ? 'המאמנת' : t.coach === 'בלי דמות' ? 'המאמן (קול בלבד)' : 'המאמן';
  const say = stage === 'warm' ? 'נתחיל בחימום קל — סיבובי כתפיים ונשימות, בקצב שלך.' : rep >= target ? 'סט מצוין. נשימה, ונמשיך.' : 'יפה — שומרים על הגב ישר, עוד אחת כזו.';
  const top = '<div class="row between"><span class="chip ' + (stage === 'warm' ? 'amber' : 'lime') + '">' + (stage === 'warm' ? '🔥 חימום · 5 דק׳' : 'תרגיל ' + (i + 1) + ' מתוך ' + ex.length + (t.sets ? ' · סט ' + t.set + ' מתוך ' + t.sets : '')) + '</span>'
    + '<span class="chip tr-ghost" data-mode="' + gm + '" style="cursor:pointer;' + (gm !== 'hidden' ? 'border-color:rgba(163,230,53,.5);color:var(--lime)' : '') + '">👻 צללית: ' + ({ normal: 'רגילה', small: 'קטנה', big: 'גדולה', hidden: 'מוסתרת' })[gm] + '</span></div>'
    + '<div class="tr-title" style="font-size:21px;font-weight:800">' + (stage === 'warm' ? 'חימום: ' : '') + now + '</div>';
  const caption = '<div class="card col" style="gap:3px;padding:10px 14px"><div class="tiny" style="color:var(--sky)">🗣 ' + who + '</div><div style="font-size:15px" class="tr-say">' + say + '</div><div class="tiny" style="color:var(--faint)">בדמו טקסט לדוגמה — באפליקציה המאמן מדבר חי</div></div>';
  const hud = stage === 'warm'
    ? '<div class="hud" style="bottom:12px;justify-content:flex-end"><div style="width:84px;height:84px;border-radius:50%;display:grid;place-items:center;background:rgba(11,17,30,.8);border:3px solid var(--amber);font-size:24px;font-weight:800" class="tr-clock">' + (t.clock || '0:30') + '</div></div>'
    : '<div class="hud" style="bottom:12px"><div style="background:rgba(11,17,30,.8);border-radius:14px;padding:6px 12px"><span class="tiny">חזרות</span><div style="font-size:24px;font-weight:800"><span class="tr-rep">' + rep + '</span> <span style="font-size:15px;font-weight:600">מתוך ' + target + '</span></div></div><div style="background:rgba(11,17,30,.8);border-radius:14px;padding:6px 12px"><span class="tiny">דיוק</span><div style="font-size:21px;font-weight:800;color:var(--lime)">' + (t.acc || 86) + '%</div></div></div>';
  const cam = '<div class="cam" style="height:270px;margin-top:4px;display:grid;place-items:center;position:relative"><div class="hud" style="top:10px"><span class="chip" style="background:rgba(239,68,68,.15);border-color:rgba(239,68,68,.5)">● מצלמה</span></div>' + figs + hud + '</div>';
  const nextCard = '<div class="card row tr-nextup" style="gap:10px;padding:10px 14px;align-items:center"><span style="font-size:20px">' + (next ? '⏭' : '🏁') + '</span><div class="col" style="gap:2px"><span class="tiny">' + (next ? 'התרגיל הבא' : 'אחרי זה') + '</span><b style="font-size:15px">' + (next || 'סיום האימון וסיכום') + '</b>' + (next ? '<span class="tiny">' + target + ' חזרות · לפי הצללית</span>' : '') + '</div></div>';
  return top + caption + cam + nextCard
    + '<div style="flex:1"></div>'
    + (stage === 'ex' ? '<div class="cta tr-next" style="display:' + (rep >= target ? 'grid' : 'none') + '">' + '✓ הסט הושלם' + '</div>' : '')
    + '<div class="grid2"><div class="btn tr-pain" style="border-color:rgba(245,158,11,.6);color:var(--amber)">🚦 כואב לי</div><div class="btn tr-pause">⏸ הפסקה</div></div>'
    + (stage === 'warm' ? '<span class="link tr-skip" style="text-align:center;font-size:12px">דמו: דלג לסוף הספירה</span>' : '');
}
// ---------- 12p — THE PHYSIOTHERAPIST'S NOTES before the training (only when the trainee has a physio's notes; none → straight
// to the warm-up). In the app the physio's word sits on each exercise (clinicianPlan.js clinicianNote, ≤ 200 chars) — here the
// key notes are gathered once, before starting; "▶ התחל אימון" is the only way in ----------
export function PHYSIO_NOTES(aid) {
  const chair = (aid || '').includes('כיסא');
  const base = chair
    ? ['העברות מהכיסא — רק עם בלמים נעולים.', 'דחיפות כיסא: עד 3 סטים, מנוחה של דקה ביניהם.']
    : aid === 'קביים' || aid === 'פרוטזה'
      ? ['השבוע בלי עמידה על הגדם — רק על הרגל המתפקדת' + (aid === 'קביים' ? ', בתמיכת הקביים.' : '.'), 'בעיטות: עד 15 בסט, בעוצמה בינונית.']
      : ['חימום מלא לפני כל תרגיל כוח.', 'קפיצות: עד 10 בסט, נחיתה רכה.'];
  return [...base, 'כאב מעל 3 מתוך 10 — עוצרים ומדווחים ב"כואב לי".'];
}
export function PHYSIO_VIEW(notes) {
  return '<div><h1>🧑‍⚕️ הערות הפיזיותרפיסט</h1><div class="sub">לפני שמתחילים — מה שהמטפל שלך ביקש להקפיד עליו</div></div>'
    + '<div class="card col" style="gap:10px;border-color:rgba(56,189,248,.45)"><div class="row between"><b>מיכל · פיזיותרפיסטית</b><span class="chip sky">עודכן לפני יומיים</span></div>'
    + '<div class="col ph-notes" style="gap:8px">' + notes.map((n, i) => '<div class="row" style="gap:10px;align-items:flex-start"><span class="chip ' + (i === 0 ? 'amber' : '') + '" style="flex:none">' + (i + 1) + '</span><span style="font-size:15px;line-height:1.45">' + n + '</span></div>').join('') + '</div></div>'
    + '<div class="tiny">ההערות יופיעו גם ליד כל תרגיל במהלך האימון.</div>'
    + '<div style="flex:1"></div><div class="cta ph-start">▶ התחל אימון</div><div class="btn ph-back">→ חזרה להכנה</div>';
}
// ---------- 17 — THE PAIN WINDOW ("🚦 כואב לי" on 15 / 16; the training pauses while it is open): how much (0–10, the app's
// traffic-light colours) + where (the app's zones, by the body / the aid) → "שמור" → a short feedback (continue / a lower load /
// stop the exercise — the app's own rule) → "חזרה לאימון". ✕ / ביטול / Esc / the backdrop close it without a report ----------
export function PAIN_VIEW(zones, p) {
  const col = (n) => (n <= 3 ? '163,230,53' : n <= 5 ? '245,158,11' : '239,68,68');
  const wrap = (inner) => '<div class="pm-back" style="position:absolute;inset:0;background:rgba(5,8,15,.74);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center;padding:14px;z-index:30;border-radius:36px" dir="rtl">'
    + '<div class="card col pm-card" style="gap:10px;width:100%;max-height:100%;overflow:auto;background:var(--bg2);border-color:rgba(245,158,11,.55);box-shadow:0 0 30px rgba(245,158,11,.18)">' + inner + '</div></div>';
  if (p.out) {
    const o = p.out; const c = o.light === 'green' ? '163,230,53' : o.light === 'yellow' ? '245,158,11' : '239,68,68';
    return wrap('<div class="row between"><b style="font-size:17px">🚦 הדיווח נשמר</b><span class="tiny">' + p.level + ' מתוך 10</span></div>'
      + '<div class="col pm-out" style="gap:6px;padding:12px;border-radius:14px;background:rgba(' + c + ',.1);border:1px solid rgba(' + c + ',.5)"><b style="font-size:16px">' + o.title + '</b><div style="font-size:14px;line-height:1.5">' + o.msg + '</div></div>'
      + '<div class="tiny pm-tip" style="line-height:1.5">💡 ' + o.tip + '</div>'
      + '<div class="cta pm-resume" style="height:48px;font-size:16px">' + (o.action === 'stop' ? 'לתרגיל הבא ←' : 'חזרה לאימון') + '</div>');
  }
  const lv = Array.from({ length: 11 }, (_, n) => '<div class="pm-lv' + (p.level === n ? ' on' : '') + '" data-lvl="' + n + '" style="height:42px;border-radius:12px;display:grid;place-items:center;font-weight:800;cursor:pointer;border:1px solid rgba(' + col(n) + ',' + (p.level === n ? '1' : '.35') + ');background:rgba(' + col(n) + ',' + (p.level === n ? '.28' : '.07') + ');color:' + (p.level === n ? '#fff' : 'rgb(' + col(n) + ')') + '">' + n + '</div>').join('');
  const light = p.level == null ? 'בחר מספר: 0 בלי כאב, 10 הכי חזק' : p.level <= 3 ? '🟢 0 עד 3: ממשיכים' : p.level <= 5 ? '🟡 4 עד 5: ממשיכים בעומס נמוך יותר' : '🔴 6 עד 10: עוצרים את התרגיל';
  return wrap('<div class="row between"><b style="font-size:18px">🚦 כואב לי</b><span class="pm-x" style="color:var(--muted);font-size:20px;cursor:pointer">✕</span></div>'
    + '<div class="tiny" style="color:var(--amber)">⏸ האימון מושהה עד שתסיים</div>'
    + '<b style="font-size:14px">כמה כואב?</b><div style="display:grid;grid-template-columns:repeat(6,1fr);gap:6px" class="pm-levels">' + lv + '</div>'
    + '<div class="tiny pm-light">' + light + '</div>'
    + '<b style="font-size:14px">איפה כואב?</b><div style="display:flex;flex-wrap:wrap;gap:6px" class="pm-zones">' + zones.map(([id, he]) => '<span class="chip' + (p.zone === id ? ' lime' : '') + '" data-zone="' + id + '" style="cursor:pointer">' + he + '</span>').join('') + '</div>'
    + '<div class="tiny pm-err" style="color:var(--amber);display:none">בחר כמה כואב לפני השמירה</div>'
    + '<div class="grid2"><div class="cta pm-save" style="height:48px;font-size:16px">שמור</div><div class="btn pm-cancel">ביטול</div></div>');
}
// ---------- 18 / 18d / 19 — AS THE APP IS TODAY (Training.jsx + coachBrain/debrief.js + WorkoutSummary.jsx — read, never changed),
// in the preview's look. 18 = the rest BETWEEN SETS ("מנוחה בין סטים": the seconds, "סט X/Y סט הושלם!", the set's analysis card —
// first "המאמן מנתח את הסט…", then the app's items: 🔧 "הדבר המרכזי לתיקון" (+ why + how) · ✅ "מה היה טוב" · 🎯 "בסט הבא — מטרה
// אחת", "דלג על מנוחה ▶"). 18d = the exercise done ("כל הסטים הושלמו!", the last set's card with "על זה נעבוד בפעם הבאה", a mark
// per set, "תרגיל הבא" / "סיים אימון" — only when the trainee is ready). The texts are demo texts in the app's own structure ----------
export function DEBRIEF(t) {
  const crutches = t.aid === 'קביים'; const chair = String(t.aid || '').includes('כיסא');
  const f = crutches ? ['הקביים היו קרובים מדי לגוף', 'בסיס רחב שומר על שיווי המשקל ועל הכתפיים', 'מניחים את הקביים ברוחב הכתפיים, מעט לפני הגוף', 'קביים ברוחב הכתפיים']
    : chair ? ['הגו נשען לאחור בדחיפה', 'גו יציב מעביר את הכוח לידיים', 'מקרבים את החזה מעט קדימה בכל דחיפה', 'חזה מעט קדימה']
    : ['הגב נטה קדימה', 'גב זקוף מגן על הגב התחתון', 'מסתכלים קדימה ולא לרצפה', 'גב זקוף'];
  const good = crutches ? 'המשקל היה מעל רגל התמיכה, וקו הגוף נשאר ישר' : chair ? 'הגוף היה יציב, והקצב היה נכון' : 'הגב נשאר יציב וזקוף, והברכיים נשארו בקו האצבעות';
  const reps = t.reps || 8;
  const items = [];
  if (t.stopped) items.push({ kind: 'note', title: 'התרגיל נעצר בגלל כאב — הדיווח נשמר ביומן הכאב' });
  items.push({ kind: 'fix', title: 'הדבר המרכזי לתיקון: ' + f[0] + '. זה קרה ב-' + Math.min(3, reps) + ' מתוך ' + reps + ' חזרות', detail: ['למה זה חשוב: ' + f[1], 'איך מתקנים: ' + f[2]] });
  items.push({ kind: 'good', title: 'מה היה טוב: ' + good });
  items.push({ kind: 'focus', title: t.lastSet ? 'על זה נעבוד בפעם הבאה: ' + f[3] : 'בסט הבא — מטרה אחת: ' + f[3] });
  return items;
}
export function DEBRIEF_CARD(items, pending) {
  const C = { fix: ['🔧 ', '245,158,11'], good: ['✅ ', '52,211,153'], focus: ['🎯 ', '56,189,248'], note: ['', '226,232,240'] };
  return '<div class="card col rest-debrief" style="gap:9px;padding:12px 14px">'
    + (pending ? '<div class="rest-item" style="font-size:14px;color:var(--muted)">המאמן מנתח את הסט…</div>'
      : items.map(it => '<div class="rest-item"><div style="font-size:14px;font-weight:700;line-height:1.45;color:rgb(' + C[it.kind][1] + ')">' + C[it.kind][0] + it.title + '</div>' + (it.detail || []).map(d => '<div class="tiny" style="margin-top:2px;line-height:1.45">' + d + '</div>').join('') + '</div>').join(''))
    + '<div class="tiny" style="color:var(--faint)">ניתוח הסט — באפליקציה מהמדידה ומהמאמן החכם; בדמו טקסט לדוגמה</div></div>';
}
export function REST_VIEW(t) {
  return '<div class="row between"><span class="chip sky">😮‍💨 מנוחה בין סטים</span><span class="chip lime">סט ' + t.set + '/' + t.sets + ' סט הושלם!</span></div>'
    + '<div class="tr-title" style="font-size:21px;font-weight:800">' + (t.done || '') + '</div>'
    + '<div class="card col" style="align-items:center;gap:6px;padding:14px"><div class="rest-clock" style="width:120px;height:120px;border-radius:50%;display:grid;place-items:center;font-size:40px;font-weight:800;border:4px solid var(--sky);box-shadow:0 0 24px rgba(56,189,248,.25)">' + (t.clock == null ? 60 : t.clock) + '</div>'
    + '<div class="tiny">שניות מנוחה' + (t.extra ? ' · <span style="color:var(--amber)">עוד 15 שניות אחרי הדיווח על כאב</span>' : '') + '</div></div>'
    + DEBRIEF_CARD(t.items || [], t.pending)
    + (t.notes && t.notes.length ? '<div class="col rest-notes" style="gap:5px">' + t.notes.map(n => '<div class="row" style="gap:8px;font-size:13px;padding:7px 10px;border-radius:10px;background:rgba(56,189,248,.07);border:1px solid rgba(56,189,248,.3)"><span>📝</span><span style="flex:1;min-width:0">' + String(n).replace(/</g, '&lt;') + '</span><span class="tiny" style="flex:none">נשמר</span></div>').join('') + '</div>' : '')
    + '<div class="card col rest-note" style="display:' + (t.noteOpen ? 'flex' : 'none') + ';gap:8px;border-color:rgba(56,189,248,.5)"><b style="font-size:14px">📝 הערה למאמן</b>'
    + '<textarea class="input rest-note-in" dir="rtl" rows="3" maxlength="300" placeholder="למשל: הקביים החליקו בסט הזה, או להאט בסט הבא" style="height:auto;min-height:72px;padding:10px 14px;resize:none;font:inherit;width:100%;line-height:1.5"></textarea>'
    + '<div style="display:grid;grid-template-columns:2fr 1fr;gap:8px"><div class="cta rest-note-save" style="width:auto;height:44px;font-size:15px">שמור הערה</div><div class="btn rest-note-cancel" style="width:auto;height:44px">ביטול</div></div><span class="tiny">⏸ המנוחה מושהית בזמן הכתיבה</span></div>'
    + '<div style="flex:1"></div><div class="cta rest-skip">דלג על מנוחה ▶</div>'
    + '<div class="btn rest-note-btn" style="border-color:rgba(56,189,248,.5);color:var(--sky)">📝 הערה למאמן</div>';
}
export function DONE_VIEW(t) {
  const Q = { perfect: ['★', '163,230,53'], good: ['✓', '56,189,248'], needs: ['~', '245,158,11'] };
  return '<div class="row between"><span class="chip ' + (t.stopped ? 'amber' : 'lime') + '">' + (t.stopped ? '🚦 התרגיל נעצר' : '🎉 כל הסטים הושלמו!') + '</span><span class="chip">תרגיל ' + (t.i + 1) + ' מתוך ' + t.n + '</span></div>'
    + '<div class="tr-title" style="font-size:21px;font-weight:800">' + (t.exercise || '') + '</div>'
    + DEBRIEF_CARD(t.items || [], false)
    + '<div class="row done-sets" style="justify-content:center;gap:10px">' + (t.sets || []).map(s => '<div style="width:44px;height:44px;border-radius:50%;display:grid;place-items:center;font-size:20px;font-weight:800;background:rgba(' + Q[s.q][1] + ',.18);border:2px solid rgb(' + Q[s.q][1] + ');color:rgb(' + Q[s.q][1] + ')">' + Q[s.q][0] + '</div>').join('') + '</div>'
    + '<div style="flex:1"></div><div class="cta done-next">' + (t.last ? 'סיים אימון' : 'תרגיל הבא') + '</div>'
    + '<div class="tiny" style="text-align:center">ממשיכים רק כשאתה מוכן</div>'
    + '<div class="btn tr-pain" style="border-color:rgba(245,158,11,.6);color:var(--amber)">🚦 כואב לי</div>';
}
// ---------- 19 — THE WORKOUT SUMMARY (the app's WorkoutSummary.jsx, in order): 🏆 "אימון הושלם!" + the overall badge; reps /
// calories ("⌚ דרוש חיבור לשעון") / minutes; "ביצועים לפי תרגיל" (target vs done); "דוח האימון" (accuracy per set, the trend,
// a lighter load, the repeated problem or "בלי טעויות חוזרות", the pain reports); "פירוט תרגילים"; "🤖 סיכום המאמן" + "טיפים לאימון
// הבא"; "📈 למסך ההתקדמות"; "חזרה לתוכנית" ----------
export function SUMMARY_VIEW(s) {
  // (owner 2026-12-22) the title "<name>, אימון מושלם!" (no name → "אימון מושלם!"); the tiles: reps + minutes always, calories ONLY
  // with a connected watch (no "needs a watch" tag); a normal-height phone whose content scrolls; the coach's summary above the
  // exercise cards; a card's details open as a FLOATING POPOVER above it (a caret points down to the card, the card's ▲ shows it
  // is open) — the page never moves; our bottom bar
  const ex = s.exercises || []; const total = ex.reduce((a, e) => a + (e.repsActual || 0), 0);
  const avg = ex.length ? ex.reduce((a, e) => a + (e.quality === 'perfect' ? 3 : e.quality === 'good' ? 2 : 1), 0) / ex.length : 1;
  const pains = s.pain || [];
  const warmPain = pains.filter(p => !ex.some(e => e.name === p.exercise));
  const exCard = (e, idx) => {
    const acc = e.acc || []; const pe = pains.filter(p => p.exercise === e.name); const open = idx === s.openIdx;
    const trend = acc.length > 1 && acc[acc.length - 1] !== acc[0] ? (acc[acc.length - 1] > acc[0] ? '↑ ' : '↓ ') + Math.abs(acc[acc.length - 1] - acc[0]) + '% מהסט הראשון לאחרון' : '';
    const row = (k, v) => '<div class="row between" style="font-size:13px"><span style="color:var(--muted)">' + k + '</span><span>' + v + '</span></div>';
    const flags = [pe.length ? '🚦 כאב ' + pe.map(p => p.level).join(', ') : '', e.stopped ? '🚦 נעצר' : '', e.lighter && !e.stopped ? 'עומס מופחת' : ''].filter(Boolean);
    return '<div class="card col sum-ex' + (open ? ' open' : '') + '" style="gap:8px;position:relative;' + (open ? 'border-color:rgba(56,189,248,.6)' : '') + '">'
      + '<div class="row between sum-head" style="cursor:pointer;gap:10px" role="button" aria-expanded="' + open + '"><span style="font-size:20px;flex:none">' + (e.quality === 'perfect' ? '⭐' : e.quality === 'good' ? '👍' : '💪') + '</span>'
      + '<div class="col" style="gap:2px;flex:1;min-width:0"><b style="font-size:15px">' + e.name + '</b><span class="tiny sum-brief">' + e.repsActual + ' מתוך ' + e.repsTarget + ' חזרות · ' + e.setsDone + ' מתוך ' + e.setsTarget + ' סטים'
      + (flags.length ? ' · <span style="color:var(--amber)">' + flags.join(' · ') + '</span>' : '') + '</span></div>'
      + '<span class="sum-arrow" style="flex:none;width:30px;height:30px;border-radius:10px;display:grid;place-items:center;background:' + (open ? 'rgba(56,189,248,.18)' : 'var(--card2)') + ';color:' + (open ? 'var(--sky)' : 'var(--muted)') + ';font-size:14px">' + (open ? '▲' : '▼') + '</span></div>'
      + '<div class="sum-pop" style="display:' + (open ? 'block' : 'none') + ';position:absolute;left:0;right:0;bottom:calc(100% + 12px);z-index:15">'
      + '<div class="col sum-pop-in" style="gap:8px;padding:12px;border-radius:18px;background:var(--bg2);border:1px solid rgba(56,189,248,.55);box-shadow:0 14px 36px rgba(0,0,0,.6);max-height:360px;overflow:auto">'
      + '<div class="row between"><b style="font-size:14px">' + e.name + '</b><span class="sum-x" style="color:var(--muted);font-size:18px;cursor:pointer">✕</span></div>'
      + '<div class="col sum-data" style="gap:4px;padding:8px 10px;border-radius:12px;background:rgba(255,255,255,.03);border:1px solid var(--line)">'
      + row('חזרות', e.repsActual + ' מתוך ' + e.repsTarget) + row('סטים', e.setsDone + ' מתוך ' + e.setsTarget)
      + (acc.length ? row('דיוק', acc.map((a, k) => 'סט ' + (k + 1) + ': ' + a + '%').join(' · ')) : '')
      + (trend ? row('מגמה', trend) : '')
      + (e.lighter ? row('עומס', '<span style="color:var(--amber)">🚦 עומס מופחת</span>') : '') + (e.stopped ? row('מצב', '<span style="color:#f87171">🚦 התרגיל נעצר</span>') : '')
      + pe.map(p => row('כאב', '<span style="color:var(--amber)">🚦 ' + p.level + ' מתוך 10' + (p.zone ? ' · ' + p.zone : '') + '</span>')).join('') + '</div>'
      + '<div class="col sum-good" style="gap:3px;padding:8px 10px;border-radius:12px;background:rgba(52,211,153,.07);border:1px solid rgba(52,211,153,.35)"><b style="font-size:13px;color:#34d399">✅ מה היה טוב</b><span style="font-size:14px;line-height:1.45">' + (e.good || 'עבודה יציבה לאורך הסטים') + '</span></div>'
      + '<div class="col sum-fix" style="gap:3px;padding:8px 10px;border-radius:12px;background:rgba(245,158,11,.07);border:1px solid rgba(245,158,11,.35)"><b style="font-size:13px;color:var(--amber)">🔧 מה לשפר</b><span style="font-size:14px;line-height:1.45">' + (e.problem ? e.problem + ' (' + (e.times === 1 ? 'פעם אחת' : e.times + ' פעמים') + ')' : 'בלי טעויות חוזרות — להמשיך כך') + '</span></div>'
      + '</div><span class="sum-caret" style="position:absolute;bottom:-7px;right:26px;width:14px;height:14px;background:var(--bg2);border-right:1px solid rgba(56,189,248,.55);border-bottom:1px solid rgba(56,189,248,.55);transform:rotate(45deg)"></span></div>'
      + '</div>';
  };
  const tile = (v, label, c) => '<div class="card col" style="align-items:center;gap:2px;padding:12px 6px"><b style="font-size:24px;color:' + c + '">' + v + '</b><span class="tiny">' + label + '</span></div>';
  return '<div class="col" style="align-items:center;gap:6px;text-align:center"><div class="row" style="gap:10px;justify-content:center"><span style="font-size:34px">🏆</span><h1 class="sum-title" style="margin:0;font-size:24px">' + (s.name ? s.name + ', אימון מושלם!' : 'אימון מושלם!') + '</h1></div></div>'
    + '<div style="display:grid;grid-template-columns:repeat(' + (s.watch ? 3 : 2) + ',1fr);gap:8px" class="sum-stats">'
    + tile(total, 'חזרות', 'var(--sky)') + (s.watch ? tile(s.kcal || 0, 'קלוריות ⌚', 'var(--amber)') : '') + tile(s.minutes || 0, 'דקות', 'var(--lime)') + '</div>'
    + '<div class="card col sum-coach-card" style="gap:10px;border-color:rgba(56,189,248,.4)"><b style="font-size:15px">🤖 סיכום המאמן</b><div style="font-size:14px;line-height:1.55" class="sum-coach">' + (s.summary || '') + '</div><b style="font-size:13px">טיפים לאימון הבא</b>'
    + (s.tips || []).slice(0, 3).map((t, k) => '<div class="row" style="gap:8px;align-items:flex-start"><span style="color:var(--sky);font-weight:800">' + (k + 1) + '.</span><span style="font-size:14px">' + t + '</span></div>').join('')
    + '<div class="tiny" style="color:var(--faint)">באפליקציה הסיכום מגיע מהמאמן החכם; בדמו טקסט לדוגמה</div></div>'
    + '<h2 style="margin:4px 0 0">פירוט תרגילים</h2>'
    + (warmPain.length ? '<div class="tiny sum-warm" style="color:var(--amber)">🚦 בחימום: ' + warmPain.map(p => p.level + ' מתוך 10' + (p.zone ? ' · ' + p.zone : '')).join(' / ') + '</div>' : '')
    + ex.map(exCard).join('')
    + '<div style="height:84px;flex:none"></div>';
}
/** The demo's summary data from the recorded session (one self-contained function). */
export function SUMMARY_DATA(sess, painLog) {
  const q = (a) => (a >= 90 ? 'perfect' : a >= 75 ? 'good' : 'needs');
  const exercises = sess.ex.map(e => {
    const acc = e.sets.map(s => s.acc); const avg = acc.length ? acc.reduce((x, y) => x + y, 0) / acc.length : 0;
    return { name: e.name, repsTarget: e.target * e.setsTarget, repsActual: e.sets.reduce((x, s) => x + s.reps, 0), setsTarget: e.setsTarget, setsDone: e.sets.length, acc, lighter: e.lighter, stopped: e.stopped,
      quality: q(avg) === 'needs' ? 'needs_work' : q(avg), problem: e.problem, good: e.good, times: e.sets.length };
  });
  const lighter = exercises.find(e => e.lighter || e.stopped);
  return { exercises, minutes: Math.max(1, Math.round((Date.now() - sess.start) / 60000)), pain: painLog.map(p => ({ level: p.level, zone: p.zoneHe, exercise: p.exercise })),
    summary: 'עבודה טובה היום: ' + exercises.filter(e => !e.stopped).length + ' מתוך ' + exercises.length + ' תרגילים הושלמו עד הסוף.' + (lighter ? ' שמנו לב לכאב ב"' + lighter.name + '" — המשכנו בעומס מותאם.' : ' הדיוק נשמר יציב לאורך הסטים.'),
    tips: ['להתחיל כל סט בחזרה איטית ומבוקרת', exercises[0] && exercises[0].problem ? 'לעבוד על: ' + exercises[0].problem : 'לשמור על אותו קצב', 'מנוחה מלאה בין הסטים'] };
}

export const DEMO_TRAIN = { exercises: ['מסירות לקיר על קביים', 'שליטה בכדור ברגל המתפקדת', 'בעיטה לשער מעמידה על הקביים'], aid: 'קביים', coach: 'מאמן' };

// ---------- 20 — "המטפל שלי" (the app's MyCare.jsx — read, never changed: the linked clinician's name + "רואה את הנתונים שלך מאז",
// what the clinician can see; (owner 2026-12-22) trimmed: no audit log, no unlink, no clinician-exercises block — they are in the plan).
// What has NO source in the app today is tagged "דמו": the profession line, a general list of active guidelines (the app keeps a
// note per exercise only), "עודכן לפני…", and sending a message ----------
export const CARE_SHARED = ['ההתקדמות שלך: דיוק בכל תרגיל ומה תוקן', 'טווחי התנועה', 'היסטוריית הכאב (כולל מצב בטוח)', 'דוחות האימונים והתאמות העומס', 'מחברת המאמן'];
export function CARE_VIEW(c) {
  const demo = '<span class="chip" style="align-self:flex-start;font-size:10px;padding:1px 7px;border-color:rgba(148,163,184,.4);color:var(--faint)">דמו</span>';
  const act = (cls, ic, t, sub, isDemo) => '<div class="card col ' + cls + '" role="button" style="gap:4px;padding:12px;cursor:pointer;' + (cls.includes(' open') ? 'border-color:rgba(56,189,248,.6);background:rgba(56,189,248,.08)' : '') + '"><span style="font-size:20px">' + ic + '</span><b style="font-size:14px">' + t + '</b><span class="tiny">' + sub + '</span>' + (isDemo ? demo : '') + '</div>';
  return '<h1 style="margin:0">🧑‍⚕️ המטפל שלי</h1>'
    + '<div class="card col ct-who" style="gap:10px;border-color:rgba(56,189,248,.45)"><div class="row" style="gap:12px">'
    + '<div style="width:52px;height:52px;border-radius:16px;display:grid;place-items:center;font-size:22px;font-weight:800;background:rgba(56,189,248,.15);color:var(--sky);flex:none">' + c.name[0] + '</div>'
    + '<div class="col" style="gap:3px;flex:1;min-width:0"><b style="font-size:17px">' + c.name + '</b><span class="tiny">פיזיותרפיסטית · שיקום ספורט ' + demo + '</span></div><span class="chip lime">מחובר ✓</span></div>'
    + '<div class="tiny">רואה את הנתונים שלך מאז ' + c.since + '</div></div>'
    + (c.kudos ? '<div class="card col ct-kudos" style="gap:8px;padding:16px;border:1.5px solid rgba(163,230,53,.6);background:linear-gradient(135deg,rgba(163,230,53,.14),rgba(56,189,248,.08));box-shadow:0 0 24px rgba(163,230,53,.18)">'
      + '<div class="row between"><b style="font-size:15px;color:var(--lime)">💚 חיזוק ממיכל</b><span class="row" style="gap:8px;align-items:center"><span class="tiny">' + c.kudos.when + '</span>' + demo + '</span></div>'
      + '<div style="font-size:17px;font-weight:700;line-height:1.55">' + String(c.kudos.text).replace(/</g, '&lt;') + '</div><span class="tiny">חיזוק שבועי מהמטפל שלך</span></div>' : '')
    + '<div class="card col ct-notes" style="gap:9px"><div class="row between"><b style="font-size:15px">📌 הנחיות פעילות</b><span class="tiny">עודכן לפני יומיים ' + demo + '</span></div>'
    + c.notes.map((n, i) => '<div class="row" style="gap:10px;align-items:flex-start"><span class="chip ' + (i === 0 ? 'amber' : '') + '" style="flex:none">' + (i + 1) + '</span><span style="font-size:14px;line-height:1.45">' + n + '</span></div>').join('')
    + '<div class="tiny" style="color:var(--faint)">באפליקציה ההערות של המטפל צמודות לכל תרגיל; רשימה כללית — דמו</div></div>'
    // (owner 2026-12-23) back to the two-button row; "הודעה למטפל" opens the writing area + the list (closed by default, no space taken)
    + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px" class="ct-actions">'
    + act('ct-shared', '👁', 'מה המטפל רואה', 'רשימת הנתונים המשותפים', false)
    + act('ct-msg' + (c.msgOpen ? ' open' : ''), '✉️', 'הודעה למטפל', (c.msgs || []).length ? (c.msgs.length === 1 ? 'הודעה אחת' : c.msgs.length + ' הודעות') + ' · ' + (c.msgOpen ? 'לחץ לסגירה ▲' : 'לחץ לפתיחה ▼') : (c.msgOpen ? 'לחץ לסגירה ▲' : 'שאלה או עדכון למטפל ▼'), true)
    + '</div>'
    + '<div class="card col ct-msgpanel" style="display:' + (c.msgOpen ? 'flex' : 'none') + ';gap:8px;border-color:rgba(56,189,248,.5)">'
    + '<div class="row between"><b style="font-size:15px">✉️ הודעה למטפל</b><span class="row" style="gap:10px;align-items:center">' + demo + '<span class="ct-msg-x" role="button" aria-label="סגור" style="color:var(--muted);font-size:18px;cursor:pointer">✕</span></span></div>'
    + '<textarea class="input ct-msg-in" dir="rtl" rows="3" maxlength="500" placeholder="שאלה, עדכון או משהו שהמטפל צריך לדעת…" style="height:auto;min-height:84px;padding:10px 14px;resize:none;font:inherit;width:100%;line-height:1.5"></textarea>'
    + '<div class="tiny ct-msg-err" style="color:var(--amber);display:none">כתוב משהו לפני השליחה</div>'
    + '<div class="row" style="gap:8px"><div class="cta ct-send" style="flex:1;height:46px;font-size:15px">שלח</div><div class="btn ct-cancel-edit" style="display:none;flex:none;padding:0 14px">ביטול</div></div>'
    + '<div class="tiny" style="color:var(--faint)">בדמו ההודעה נשמרת רק במכשיר שלך; באפליקציה אין עדיין ערוץ הודעות למטפל</div>'
    + '<div class="col ct-msglist" style="gap:8px">' + (c.msgs || []).map(m => '<div class="col ct-msg-item" data-mid="' + m.id + '" style="gap:6px;padding:10px 12px;border-radius:14px;background:rgba(255,255,255,.03);border:1px solid var(--line)"><div style="font-size:14px;line-height:1.5;white-space:pre-wrap">' + m.text.replace(/</g, '&lt;') + '</div>'
      + '<div class="row between"><span class="tiny">נשלח ' + m.when + (m.edited ? ' · נערך' : '') + '</span><span class="row" style="gap:12px"><span class="link ct-edit" style="font-size:13px;cursor:pointer">ערוך</span><span class="link ct-del" style="font-size:13px;cursor:pointer;color:#f87171">מחק</span></span></div></div>').join('') + '</div>'
    + '</div>'
    + '<div class="tiny" style="color:var(--faint)">"דמו" = אין לזה מקור באפליקציה היום</div>'
    + '<div class="ct-sheet card col" style="display:none;gap:8px;border-color:rgba(56,189,248,.45)"></div>'
    + '<div style="height:84px;flex:none"></div>';
}
export const DEMO_CARE = { name: 'מיכל לוי', since: '14.12 בשעה 10:30' };
// the shot's sent messages (the demo keeps the real ones in its memory / the browser)
export const DEMO_MSGS = [{ id: 'm1', text: 'הברך הימנית קצת רגישה אחרי הבעיטות. להוריד עוצמה?', when: 'היום בשעה 10:12' }];

// ---------- 25 — "ההתקדמות שלי" (the app's Progress.jsx — read, never changed — in the preview's look): "every number was measured
// in your workouts, compared only with you"; the exercise complexity level; EXERCISES (accuracy over the workouts — a small line, the
// change since the first, "עוד חוזר — המיקוד", "✅ תוקן"); RANGE OF MOTION (from the scan / the reference / the best); PAIN HISTORY;
// MY WORKOUTS (a row each, a tap opens its short report). The numbers are demo data ----------
export function PROGRESS_VIEW(p) {
  const spark = (v) => { const w = 120, h = 34, mn = Math.min(...v) - 2, mx = Math.max(...v) + 2; const pts = v.map((x, i) => (i * (w / (v.length - 1))).toFixed(1) + ',' + (h - (x - mn) / (mx - mn) * h).toFixed(1));
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '" style="flex:none;overflow:visible" aria-hidden="true"><polyline points="' + pts.join(' ') + '" fill="none" stroke="#38bdf8" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="' + pts[pts.length - 1].split(',')[0] + '" cy="' + pts[pts.length - 1].split(',')[1] + '" r="3.5" fill="#a3e635"/></svg>'; };
  const light = (n) => (n <= 3 ? '163,230,53' : n <= 5 ? '245,158,11' : '239,68,68');
  const section = (t, inner, cls) => '<div class="col ' + cls + '" style="gap:8px"><h2 style="margin:0">' + t + '</h2>' + inner + '</div>';
  return '<div class="col" style="gap:4px"><h1 style="margin:0">📈 ההתקדמות שלי</h1><span class="tiny">כל מספר כאן נמדד באימונים שלך — ומושווה רק אליך.</span></div>'
    + '<div class="card row pg-level" style="gap:10px;padding:10px 14px;align-items:center"><span style="font-size:18px">📈</span><div class="col" style="gap:2px"><b style="font-size:14px">רמת מורכבות התרגילים: שלב ' + p.level + '</b><span class="tiny">עולה שלב אחרי 2 אימונים ברצף בקלות, בדיוק של 90% ומעלה ובלי כאב</span></div></div>'
    + section('תרגילים', p.exercises.map(e => { const d = e.acc[e.acc.length - 1] - e.acc[0];
      return '<div class="card col pg-ex" style="gap:8px"><div class="row between" style="gap:10px"><div class="col" style="gap:2px;min-width:0"><b style="font-size:15px">' + e.name + '</b><span class="tiny">' + e.acc.length + ' אימונים · דיוק אחרון ' + e.acc[e.acc.length - 1] + '%</span>'
        + (d ? '<span class="tiny" style="color:' + (d > 0 ? 'var(--lime)' : 'var(--amber)') + ';font-weight:700">' + (d > 0 ? '↑ ' : '↓ ') + Math.abs(d) + '% מהאימון הראשון</span>' : '') + '</div>' + spark(e.acc) + '</div>'
        + (e.focus ? '<div class="row between" style="font-size:13px;padding:7px 10px;border-radius:10px;background:rgba(245,158,11,.07);border:1px solid rgba(245,158,11,.3)"><span><b style="color:var(--amber)">🔧 עוד חוזר — המיקוד:</b> ' + e.focus[0] + '</span><span class="tiny">ב-' + e.focus[1] + ' אימונים</span></div>' : '')
        + (e.fixed ? '<div class="row between" style="font-size:13px;padding:7px 10px;border-radius:10px;background:rgba(52,211,153,.07);border:1px solid rgba(52,211,153,.3)"><span><b style="color:#34d399">✅ תוקן:</b> ' + e.fixed[0] + '</span><span class="tiny">לא חזר ב-' + e.fixed[1] + ' אימונים</span></div>' : '')
        + '</div>'; }).join(''), 'pg-exs')
    + section('טווחי תנועה', '<div class="card col pg-rom" style="gap:12px">' + p.rom.map(r => { const ch = r.now - r.start; const pct = Math.min(100, Math.round(r.now / r.ref * 100));
      return '<div class="col" style="gap:5px"><div class="row between"><b style="font-size:14px">' + r.joint + '</b><span style="font-size:14px;font-weight:800">' + r.now + '°</span></div>'
        + '<div style="height:8px;border-radius:6px;background:rgba(255,255,255,.08);overflow:hidden"><div style="height:100%;width:' + pct + '%;border-radius:6px;background:linear-gradient(270deg,#38bdf8,#a3e635)"></div></div>'
        + '<div class="row between tiny"><span>' + (r.fromScan ? 'בסריקה' : 'אימון ראשון') + ': ' + r.start + '° · נקודת ייחוס: ' + r.ref + '° · הכי גבוה: ' + r.best + '°</span><span style="color:' + (ch >= 0 ? 'var(--lime)' : 'var(--amber)') + ';font-weight:700">' + (ch >= 0 ? '↑ ' : '↓ ') + Math.abs(ch) + '°</span></div></div>'; }).join('') + '</div>', 'pg-roms')
    + section('היסטוריית כאב', '<div class="card col pg-pain" style="gap:8px">' + (p.pain.length ? p.pain.map(x => '<div class="row" style="gap:10px;align-items:center;font-size:13px"><span style="width:10px;height:10px;border-radius:50%;flex:none;background:rgb(' + light(x.level) + ')"></span><b style="flex:none">' + x.level + ' מתוך 10</b><span>' + (x.zone || 'לא צוין') + '</span><span class="tiny" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + x.exercise + '</span><span class="tiny" style="flex:none">' + x.date + '</span></div>').join('') : '<span class="tiny">לא דווח כאב.</span>') + '</div>', 'pg-pains')
    + section('האימונים שלי', p.workouts.map((w, i) => '<div class="card col pg-w" data-w="' + i + '" style="gap:8px;padding:12px 14px"><div class="row between pg-w-head" style="cursor:pointer"><b style="font-size:14px">' + w.date + ' · ' + w.n + ' תרגילים</b><span class="tiny">דוח מלא <span class="pg-w-arrow">▼</span></span></div>'
      + '<div class="col pg-w-body" style="display:none;gap:5px">' + w.report.map(([k, v]) => '<div class="row between" style="font-size:13px"><span style="color:var(--muted)">' + k + '</span><span>' + v + '</span></div>').join('') + '</div></div>').join(''), 'pg-ws')
    + '<div class="tiny" style="color:var(--faint)">נתוני דמו; באפליקציה הכול מחושב מהאימונים השמורים (progress.js, rom.js)</div>'
    + '<div style="height:84px;flex:none"></div>';
}
export const DEMO_PROGRESS = { level: 2,
  exercises: [{ name: 'מסירות לקיר על קביים', acc: [76, 79, 83, 82, 88, 91], focus: ['הקביים היו קרובים מדי לגוף', 3], fixed: ['הגב נטה קדימה', 4] },
    { name: 'שליטה בכדור ברגל המתפקדת', acc: [81, 84, 86, 90, 93], fixed: ['הכדור התרחק יותר מצעד', 2] },
    { name: 'סקוואט על רגל אחת לכיסא', acc: [70, 74, 73, 79, 82], focus: ['הברך נכנסה פנימה', 2] }],
  rom: [{ joint: 'ברך ימין (כיפוף)', start: 95, ref: 130, best: 114, now: 112, fromScan: true }, { joint: 'ירך שמאל (פשיטה)', start: 8, ref: 20, best: 15, now: 14, fromScan: true }, { joint: 'כתף ימין (הרמה)', start: 150, ref: 170, best: 166, now: 165, fromScan: false }],
  pain: [{ level: 5, zone: 'גדם', exercise: 'מסירות לקיר על קביים', date: '20.12' }, { level: 2, zone: 'גב', exercise: 'בחימום', date: '18.12' }],
  workouts: [{ date: '20.12', n: 3, report: [['חזרות', '46 מתוך 48'], ['דיוק ממוצע', '87%'], ['כאב', '5 מתוך 10 · גדם'], ['עומס', '🚦 עומס מופחת בתרגיל אחד']] },
    { date: '18.12', n: 3, report: [['חזרות', '48 מתוך 48'], ['דיוק ממוצע', '84%'], ['כאב', '2 מתוך 10 · גב']] },
    { date: '16.12', n: 3, report: [['חזרות', '44 מתוך 48'], ['דיוק ממוצע', '81%'], ['כאב', 'לא דווח']] }] };

// ---------- 26 — "סטטיסטיקות" (the app's Stats.jsx — read, never changed — in the preview's look): the tabs "אימון" / "מצב משחק";
// training: tiles (total workouts — completed / partial, the average duration, the streak; calories ONLY with a connected watch, as on
// 19), "גרפי התקדמות" (reps / duration as small bars, the AI rating as a line + its average), "שיאים אישיים", "סיכומי המאמן";
// game mode (FROZEN at #130 — demo numbers): games / goals / fouls / the average duration + the game history. Demo data ----------
export function STATS_VIEW(s, tab = 'train', watch = false) {
  const tile = (v, label, sub, c) => '<div class="card col" style="align-items:center;gap:2px;padding:12px 6px;text-align:center"><b style="font-size:24px;color:' + c + '">' + v + '</b><span class="tiny">' + label + '</span>' + (sub ? '<span class="tiny" style="font-size:11px">' + sub + '</span>' : '') + '</div>';
  const bars = (vals, labels, unit, c) => { const mx = Math.max(...vals);
    return '<div class="row" style="align-items:flex-end;gap:6px;height:96px;padding-top:16px">' + vals.map((v, i) => '<div class="col" style="flex:1;align-items:center;gap:4px;justify-content:flex-end;height:100%">'
      + (i === vals.length - 1 ? '<span class="tiny" style="color:' + c + ';font-weight:800">' + v + unit + '</span>' : '')
      + '<div style="width:100%;max-width:22px;border-radius:6px 6px 3px 3px;background:' + (i === vals.length - 1 ? c : 'rgba(255,255,255,.14)') + ';height:' + Math.max(6, Math.round(v / mx * 62)) + 'px"></div><span class="tiny" style="font-size:10px">' + labels[i] + '</span></div>').join('') + '</div>'; };
  const line = (vals) => { const w = 300, h = 60, mn = Math.min(...vals) - .5, mx = Math.max(...vals) + .5; const pts = vals.map((x, i) => (i * (w / (vals.length - 1))).toFixed(1) + ',' + (h - (x - mn) / (mx - mn) * h).toFixed(1));
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:60px;overflow:visible" aria-hidden="true"><polyline points="' + pts.join(' ') + '" fill="none" stroke="#a3e635" stroke-width="2.4" stroke-linejoin="round"/>' + pts.map(p => '<circle cx="' + p.split(',')[0] + '" cy="' + p.split(',')[1] + '" r="3" fill="#a3e635"/>').join('') + '</svg>'; };
  const chart = (t, inner) => '<div class="card col st-chart" style="gap:4px"><b style="font-size:14px">' + t + '</b>' + inner + '</div>';
  const tabs = '<div class="seg st-tabs"><div class="' + (tab === 'train' ? 'on' : '') + '" data-st="train">אימון</div><div class="' + (tab === 'game' ? 'on' : '') + '" data-st="game">מצב משחק (' + s.games.length + ')</div></div>';
  const head = '<h1 style="margin:0">📊 סטטיסטיקות</h1>' + tabs;
  if (tab === 'game') {
    const goals = s.games.reduce((a, g) => a + g.goals, 0), fouls = s.games.reduce((a, g) => a + g.fouls, 0), avg = Math.round(s.games.reduce((a, g) => a + g.min, 0) / s.games.length);
    return head + '<div class="tiny" style="color:var(--amber)">❄ מצב משחק מוקפא כרגע — מספרי דמו</div>'
      + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px" class="st-tiles">' + tile(s.games.length, 'סה"כ משחקים', '', 'var(--sky)') + tile(goals, 'גולים', '', 'var(--lime)') + tile(fouls, 'עבירות', '', 'var(--amber)') + tile(avg, 'משך ממוצע (דק\')', '', 'var(--violet)') + '</div>'
      + chart('גולים למשחק', bars(s.games.map(g => g.goals), s.games.map(g => g.date), '', '#a3e635'))
      + '<h2 style="margin:4px 0 0">היסטוריית משחקים</h2>' + s.games.slice().reverse().map(g => '<div class="card row between st-game" style="padding:10px 14px"><div class="col" style="gap:2px"><b style="font-size:14px">' + g.date + '</b><span class="tiny">קבוצה א׳ ' + g.a + ' · קבוצה ב׳ ' + g.b + '</span></div><span class="tiny">' + g.goals + ' גולים · ' + g.fouls + ' עבירות · ' + g.min + ' דק\'</span></div>').join('')
      + '<div style="height:84px;flex:none"></div>';
  }
  const w = s.workouts; const done = w.filter(x => x.done).length; const avgMin = Math.round(w.reduce((a, x) => a + x.min, 0) / w.length);
  const q = w.map(x => x.q); const avgQ = (q.reduce((a, x) => a + x, 0) / q.length).toFixed(1);
  return head
    + '<div style="display:grid;grid-template-columns:repeat(' + (watch ? 2 : 3) + ',1fr);gap:8px" class="st-tiles">' + tile(w.length, 'סה"כ אימונים', done + ' הושלמו' + (w.length - done ? ' · ' + (w.length - done) + ' חלקי' : ''), 'var(--sky)')
      + (watch ? tile(w.reduce((a, x) => a + x.kcal, 0), 'קלוריות ⌚', '', 'var(--amber)') : '') + tile(avgMin, 'משך ממוצע', 'דקות', 'var(--lime)') + tile(s.streak, 'רצף', 'ימים', 'var(--amber)') + '</div>'
    + '<h2 style="margin:4px 0 0">גרפי התקדמות</h2>'
    + chart('חזרות לאורך זמן', bars(w.map(x => x.reps), w.map(x => x.date), '', '#38bdf8'))
    + chart('משך אימון לאורך זמן (דקות)', bars(w.map(x => x.min), w.map(x => x.date), '', '#a3e635'))
    + chart('ציון AI לאורך זמן', line(q) + '<span class="tiny">ציון ממוצע: ' + avgQ + ' מתוך 10</span>')
    + '<h2 style="margin:4px 0 0">שיאים אישיים</h2><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px" class="st-pbs">' + s.bests.map(p => '<div class="card col" style="align-items:center;gap:3px;padding:12px 8px;text-align:center;border-color:rgba(245,158,11,.35)"><span style="font-size:22px">🏆</span><b style="font-size:20px;color:var(--amber)">' + p[0] + '</b><span class="tiny" style="color:var(--text)">' + p[1] + '</span><span class="tiny">' + p[2] + '</span></div>').join('') + '</div>'
    + '<h2 style="margin:4px 0 0">סיכומי המאמן</h2>' + w.slice(-3).reverse().map(x => '<div class="card col st-sum" style="gap:5px;padding:12px 14px"><div class="row between"><b style="font-size:14px">' + x.date + '</b><span class="chip ' + (x.done ? 'lime' : 'amber') + '" style="font-size:11px">' + (x.done ? 'הושלם' : 'חלקי') + '</span></div><span class="tiny">' + x.min + ' דק׳ · ' + x.n + ' תרגילים</span><span style="font-size:14px;line-height:1.5">' + x.sum + '</span></div>').join('')
    + '<div class="tiny" style="color:var(--faint)">נתוני דמו; סיכומי המאמן — טקסט לדוגמה</div>'
    + '<div style="height:84px;flex:none"></div>';
}
export const DEMO_STATS = { streak: 4,
  workouts: [{ date: '08.12', reps: 36, min: 22, q: 6.8, done: true, n: 3, kcal: 160, sum: 'התחלה טובה; הקביים קרובים מדי לגוף.' },
    { date: '10.12', reps: 40, min: 24, q: 7.1, done: true, n: 3, kcal: 175, sum: 'קצב יציב יותר בסט השני.' },
    { date: '12.12', reps: 28, min: 15, q: 6.5, done: false, n: 2, kcal: 110, sum: 'האימון נעצר באמצע; נשלים בפעם הבאה.' },
    { date: '14.12', reps: 44, min: 26, q: 7.6, done: true, n: 3, kcal: 190, sum: 'הבעיטות מדויקות יותר; לשמור על גב זקוף.' },
    { date: '16.12', reps: 44, min: 25, q: 7.8, done: true, n: 3, kcal: 185, sum: 'שיפור בשליטה בכדור.' },
    { date: '18.12', reps: 48, min: 27, q: 8.2, done: true, n: 3, kcal: 205, sum: 'אימון מלא בלי עצירות — כל הכבוד.' },
    { date: '20.12', reps: 46, min: 24, q: 8.0, done: true, n: 3, kcal: 195, sum: 'כאב קל בגדם — המשכנו בעומס מותאם.' }],
  bests: [['48', 'הכי הרבה חזרות באימון', '18.12'], ['27 דק׳', 'האימון הארוך ביותר', '18.12'], ['93%', 'הדיוק הגבוה ביותר', '16.12'], ['4 ימים', 'הרצף הארוך ביותר', '20.12']],
  games: [{ date: '05.12', a: 2, b: 1, goals: 3, fouls: 2, min: 18 }, { date: '12.12', a: 1, b: 1, goals: 2, fouls: 4, min: 20 }, { date: '19.12', a: 3, b: 2, goals: 5, fouls: 1, min: 22 }] };

// ---------- (owner 2026-12-23) the remaining pages, in the preview's minimal look ----------
export const pTop = (t, sub) => '<div class="col" style="gap:4px"><h1 style="margin:0">' + t + '</h1>' + (sub ? '<span class="tiny">' + sub + '</span>' : '') + '</div>';
export const pRow = (k, v) => '<div class="row between" style="font-size:14px;gap:10px"><span style="color:var(--muted);flex:none">' + k + '</span><span style="text-align:left">' + v + '</span></div>';
export const pDemo = '<span class="chip" style="align-self:flex-start;font-size:10px;padding:1px 7px;border-color:rgba(148,163,184,.4);color:var(--faint)">דמו</span>';
/** A stub page for a bar item that is not built (community / game mode — frozen). */
export function STUB_VIEW(title, icon, text) {
  return pTop(icon + ' ' + title) + '<div class="card col" style="align-items:center;gap:10px;padding:28px 16px;text-align:center"><span style="font-size:44px">' + icon + '</span><b style="font-size:16px">' + text + '</b><span class="tiny">❄ מוקפא כרגע · עמוד דמה בלבד</span></div><div style="height:84px;flex:none"></div>';
}
/** pf — the trainee's profile (the avatar): everything set for the trainee + edit + log out. */
export function PROFILE_VIEW(p) {
  const card = (t, rows) => '<div class="card col" style="gap:7px"><b style="font-size:14px">' + t + '</b>' + rows + '</div>';
  return '<div class="row" style="gap:12px;align-items:center"><div class="avatar" style="width:56px;height:56px;font-size:22px">' + p.name[0] + '</div><div class="col" style="gap:2px"><h1 style="margin:0;font-size:24px">' + p.name + '</h1><span class="tiny">' + p.email + '</span></div></div>'
    + card('👤 פרטים', pRow('מגדר', p.gender) + pRow('גיל', p.age) + pRow('גובה', p.height + ' ס"מ') + pRow('משקל', p.weight + ' ק"ג'))
    + card('🔎 מה זיהתה הסריקה', '<span style="font-size:14px">' + p.scan + '</span>' + (p.aid ? '<span class="tiny">עזר ניידות: ' + p.aid + '</span>' : ''))
    + card('🏅 ענף ומטרות', pRow('מסלול', p.track) + pRow('מטרות', p.goals))
    + card('📅 אימונים', pRow('רמה', p.level) + pRow('ימים בשבוע', p.days) + pRow('מקום', p.place) + pRow('ציוד', p.equipment))
    + card('🧑‍⚕️ מטפל', pRow('מחובר ל', p.clinician))
    + '<div class="cta pf-edit">✏️ עריכת פרופיל</div><div class="btn pf-logout" style="border-color:rgba(239,68,68,.5);color:#f87171">התנתקות</div>'
    + '<div style="height:84px;flex:none"></div>';
}
export const DEMO_PROFILE = { name: 'דני כהן', email: 'dani@example.com', gender: 'זכר', age: 34, height: 178, weight: 74, scan: 'קטיעה ברגל שמאל מתחת לברך.', aid: 'קביים',
  track: 'כדורגל קטועים', goals: 'טכניקה · כוח מתפרץ · כוח · ירידה במשקל · גמישות', level: 'בינוני', days: 3, place: 'בית', equipment: 'משקל גוף בלבד · גומיות התנגדות', clinician: 'מיכל לוי' };
/** 02r — the password reset (03ב): the email → "שלחנו…"; three sends → a short block (as the app). */
export function RESET_VIEW(s) {
  return pTop('🔑 איפוס סיסמה', 'נשלח אליך קישור לבחירת סיסמה חדשה')
    + (s === 'sent' ? '<div class="card col rs-sent" style="gap:8px;border-color:rgba(163,230,53,.45)"><b style="font-size:15px">📧 שלחנו לך קישור</b><span style="font-size:14px;line-height:1.5">בדוק את תיבת הדואר (וגם את הספאם). הקישור בתוקף לשעה.</span></div><div class="btn rs-again">לא קיבלתי — שלח שוב</div>'
      : s === 'blocked' ? '<div class="card col rs-blocked" style="gap:8px;border-color:rgba(245,158,11,.5)"><b style="font-size:15px;color:var(--amber)">⏳ יותר מדי ניסיונות</b><span style="font-size:14px">נסה שוב בעוד 15 דקות.</span></div>'
      : '<div class="field"><label>אימייל</label><input class="input rs-email" type="email" dir="ltr" placeholder="name@example.com" style="text-align:right;font:inherit"></div><div class="tiny rs-err" style="color:var(--amber);display:none">כתוב אימייל תקין</div><div class="cta rs-send">שלח אימייל איפוס</div>')
    + '<span class="link rs-back" style="text-align:center">→ חזרה להתחברות</span>';
}
/** th — the clinician's entry (03ג): log in, or ask for a clinician account → "pending approval" → "בדוק שוב" (as the app). */
export function THERAPIST_VIEW(s) {
  const tabs = '<div class="seg th-tabs"><div class="' + (s !== 'request' && s !== 'pending' ? 'on' : '') + '" data-th="login">כניסה</div><div class="' + (s === 'request' || s === 'pending' ? 'on' : '') + '" data-th="request">בקשת חשבון מטפל</div></div>';
  if (s === 'pending') return pTop('🩺 פורטל המטפלים') + tabs + '<div class="card col th-pending" style="gap:8px;border-color:rgba(245,158,11,.5)"><b style="font-size:16px">⏳ הבקשה שלך ממתינה לאישור</b><span style="font-size:14px;line-height:1.5">מנהל המערכת יאשר את החשבון כחשבון מטפל. אחרי האישור לחץ "בדוק שוב".</span><div class="cta th-check">בדוק שוב</div></div><span class="tiny">דמו: הבדיקה השנייה מאשרת</span>';
  if (s === 'request') return pTop('🩺 פורטל המטפלים') + tabs + '<div class="card col" style="gap:10px"><b style="font-size:15px">בקשה לפתיחת חשבון מטפל</b><div class="field"><label>שם מלא</label><input class="input th-name" style="font:inherit" placeholder="מיכל לוי"></div><div class="field"><label>אימייל</label><input class="input" dir="ltr" style="text-align:right;font:inherit" placeholder="name@clinic.co.il"></div><div class="field"><label>מספר רישיון (לא חובה)</label><input class="input" dir="ltr" style="text-align:right;font:inherit"></div><div class="tiny th-err" style="color:var(--amber);display:none">כתוב שם מלא</div><div class="cta th-send">שלח בקשה</div></div>';
  return pTop('🩺 פורטל המטפלים', 'כניסה לפיזיותרפיסטים') + tabs + '<div class="card col" style="gap:10px"><div class="field"><label>אימייל</label><input class="input" dir="ltr" style="text-align:right;font:inherit" placeholder="name@clinic.co.il"></div><div class="field"><label>סיסמה</label><input class="input" type="password" dir="ltr" style="text-align:right;font:inherit"></div><div class="cta th-login">כניסה לפורטל</div></div><span class="link th-trainee" style="text-align:center">אני מתאמן — לאפליקציית האימון</span>';
}
/** 12 — today's workout before the start: the exercises, sets × reps, the time. */
export function TODAY_VIEW(d, sets = 2) {
  return pTop('📋 האימון של היום', d.title + ' · ' + d.minutes + ' דק׳')
    + '<div class="card col td-list" style="gap:0;padding:4px 14px">' + d.exercises.map((e, i) => '<div class="row between" style="padding:11px 0;' + (i ? 'border-top:1px solid var(--line);' : '') + 'gap:10px"><div class="row" style="gap:10px;min-width:0"><span class="chip" style="flex:none">' + (i + 1) + '</span><span style="font-size:14px">' + (e.startsWith('חימום') ? 'חימום' : e) + '</span></div><span class="tiny" style="flex:none">' + (e.startsWith('חימום') ? '5 דק׳' : sets + ' סטים · 8 חזרות') + '</span></div>').join('') + '</div>'
    + '<div class="tiny">⏱ כולל מנוחות · אפשר לעצור בכל רגע ב"🚦 כואב לי"</div>'
    + '<div style="flex:1"></div><div class="cta td-start">▶ מתחילים</div><span class="link td-back" style="text-align:center">→ חזרה</span>';
}
/** 13 — the equipment + space check (after the physio's notes, before the warm-up). */
export function CHECK_VIEW(items, ready) {
  return pTop('📷 בדיקת ציוד ומרחב', 'כמה שניות — כדי שהמאמן יראה אותך טוב')
    + '<div class="cam" style="height:250px;display:grid;place-items:center"><div class="hud" style="top:10px"><span class="chip" style="background:rgba(239,68,68,.15);border-color:rgba(239,68,68,.5)">● מצלמה</span></div><div style="width:120px;height:200px;border:2px dashed rgba(163,230,53,.7);border-radius:18px;display:grid;place-items:center;color:var(--lime);font-size:12px">כל הגוף בתוך המסגרת</div></div>'
    + '<div class="card col ec-list" style="gap:8px">' + items.map(([t, ok]) => '<div class="row" style="gap:10px;font-size:14px"><span class="ec-i" style="width:22px;height:22px;border-radius:50%;display:grid;place-items:center;flex:none;font-size:12px;' + (ok ? 'background:var(--lime);color:#0b111e' : 'border:2px solid rgba(255,255,255,.25)') + '">' + (ok ? '✓' : '') + '</span><span>' + t + '</span></div>').join('') + '</div>'
    + '<div class="tiny">📱 הטלפון בגובה המותניים, כ-2.5 מטר ממך, במצב לאורך</div>'
    + '<div style="flex:1"></div><div class="cta ec-next" style="' + (ready ? '' : 'opacity:.45;pointer-events:none') + '">' + (ready ? 'הכול מוכן — המשך' : 'בודק…') + '</div>';
}
/** 14 — the briefing over the camera with the Ghost, right after 13 (the app's "מטרת האימון של היום"). */
export function BRIEF_VIEW(d, aid) {
  const crutches = aid === 'קביים'; const chair = String(aid || '').includes('כיסא');
  const body = chair ? '<circle cx="60" cy="30" r="12"/><path d="M60 42v55M60 55l-22 28M60 55l22 28M60 97h30v40"/><circle cx="58" cy="140" r="34"/>'
    : '<circle cx="60" cy="30" r="12"/><path d="M60 42v63M60 55l-22 33M60 55l22 33"/>' + (crutches ? '<path d="M60 105l-10 50v36M38 88l-8 104M82 88l8 104"/>' : '<path d="M60 105l-12 50v36M60 105l12 50v36"/>');
  return '<div class="cam" style="height:430px;display:grid;place-items:center"><div class="hud" style="top:10px"><span class="chip" style="background:rgba(239,68,68,.15);border-color:rgba(239,68,68,.5)">● מצלמה</span><span class="chip">👻 צללית</span></div>'
    + '<div style="position:absolute;top:56px;left:16px;right:16px;padding:12px 14px;border-radius:16px;background:rgba(16,185,129,.9);color:#fff;text-align:center"><div style="font-size:12px;font-weight:600;opacity:.9">מטרת האימון של היום</div><div style="font-size:19px;font-weight:800">🎯 ' + d.title + '</div></div>'
    + '<svg viewBox="0 0 120 200" style="height:220px;margin-top:80px;fill:none;stroke:#a3e635;stroke-width:4;stroke-dasharray:7 6;stroke-linecap:round;stroke-linejoin:round;opacity:.85">' + body + '</svg></div>'
    + '<div class="card col" style="gap:4px"><span class="tiny">התרגיל הראשון</span><b style="font-size:15px">' + (d.exercises.find(e => !e.startsWith('חימום')) || '') + '</b><span class="tiny">הצללית מראה את התנועה הנכונה — עמוד כך שתראה אותה מעליך</span></div>'
    + '<div style="flex:1"></div><div class="cta br-start">מוכן — מתחילים בחימום</div>';
}
/** 21 — the clinician portal: invite a patient (a code) + "המטופלים שלי"; a tap opens 22. */
export function PORTAL_VIEW(c) {
  return '<div class="row between"><b style="font-size:15px">🩺 פורטל המטפלים</b><span class="row" style="gap:12px"><span class="tiny">' + c.name + '</span><span class="link pt-out" style="font-size:13px">יציאה</span></span></div>'
    + '<div class="card col pt-invite" style="gap:8px"><b style="font-size:15px">הזמנת מטופל</b>' + (c.code ? '<div class="row between" style="padding:10px 12px;border-radius:12px;background:rgba(56,189,248,.08);border:1px dashed rgba(56,189,248,.6)"><b class="pt-code" style="font-size:22px;letter-spacing:3px;direction:ltr">' + c.code + '</b><span class="tiny">בתוקף 7 ימים</span></div><span class="tiny">המטופל מכניס את הקוד ב"המטפל שלי" ומאשר שיתוף.</span>' : '<span class="tiny">צור קוד ושלח אותו למטופל</span>') + '<div class="cta pt-newcode" style="height:44px;font-size:15px">' + (c.code ? 'צור קוד חדש' : 'צור קוד הזמנה') + '</div></div>'
    + '<h2 style="margin:4px 0 0">המטופלים שלי</h2>' + c.patients.map((p, i) => '<div class="card row between pt-patient" data-p="' + i + '" style="cursor:pointer;gap:10px"><div class="col" style="gap:3px;min-width:0"><b style="font-size:15px">' + p.name + '</b><span class="tiny">אימון אחרון ' + p.last + ' · ' + p.week + ' השבוע</span>' + (p.flag ? '<span class="tiny" style="color:var(--amber)">' + p.flag + '</span>' : '') + '</div><span style="color:var(--muted);flex:none">←</span></div>').join('')
    + '<span class="tiny" style="color:var(--faint)">נתוני דמו</span>';
}
/** 22 — a patient: tabs — range of motion, pain history, workout reports, the coach's notebook, and (23) plan, limits + notes. */
export function PATIENT_VIEW(p, tab = 'rom') {
  const T = [['rom', 'טווחי תנועה'], ['pain', 'כאב'], ['reports', 'דוחות'], ['notebook', 'יומן המאמן'], ['kudos', '💚 חיזוק'], ['plan', 'תוכנית ומגבלות']];
  const tabs = '<div class="row pv-tabs" style="gap:6px;flex-wrap:wrap;flex:none">' + T.map(([k, t]) => '<span class="chip' + (k === tab ? ' lime' : '') + '" data-pv="' + k + '" style="cursor:pointer;flex:none">' + t + '</span>').join('') + '</div>';
  let inner = '';
  if (tab === 'rom') inner = '<div class="card col" style="gap:12px">' + p.rom.map(r => '<div class="col" style="gap:4px"><div class="row between"><b style="font-size:14px">' + r[0] + '</b><span style="font-weight:800">' + r[2] + '°</span></div><div style="height:7px;border-radius:6px;background:rgba(255,255,255,.08)"><div style="height:100%;width:' + Math.round(r[2] / r[3] * 100) + '%;border-radius:6px;background:linear-gradient(270deg,#38bdf8,#a3e635)"></div></div><span class="tiny">בסריקה ' + r[1] + '° · ייחוס ' + r[3] + '°</span></div>').join('') + '</div>';
  if (tab === 'pain') inner = '<div class="card col" style="gap:8px">' + p.pain.map(x => '<div class="row" style="gap:10px;font-size:13px;align-items:center"><span style="width:10px;height:10px;border-radius:50%;flex:none;background:' + (x[0] <= 3 ? '#a3e635' : x[0] <= 5 ? '#f59e0b' : '#ef4444') + '"></span><b>' + x[0] + ' מתוך 10</b><span>' + x[1] + '</span><span class="tiny" style="flex:1;min-width:0">' + x[2] + '</span><span class="tiny">' + x[3] + '</span></div>').join('') + '</div>';
  if (tab === 'reports') inner = p.reports.map(r => '<div class="card col" style="gap:5px"><div class="row between"><b style="font-size:14px">' + r[0] + '</b><span class="tiny">' + r[1] + '</span></div><span class="tiny">' + r[2] + '</span></div>').join('');
  if (tab === 'kudos') inner = '<div class="card col pv-kudos" style="gap:8px;border-color:rgba(163,230,53,.45)"><div class="row between"><b style="font-size:15px">💚 חיזוק והעצמה למטופל</b>' + pDemo + '</div>'
      + '<span class="tiny">מילה טובה שיראה בבולט בעמוד "המטפל שלי" ובהתראות</span>'
      + '<div class="row" style="gap:6px;flex-wrap:wrap">' + ['כל הכבוד על ההתמדה השבוע', 'רואים שיפור גדול בטכניקה', 'אני גאה בך — ממשיכים כך'].map(t => '<span class="chip pv-kq" style="cursor:pointer">' + t + '</span>').join('') + '</div>'
      + '<textarea class="input pv-kudos-in" dir="rtl" rows="3" maxlength="300" placeholder="כתוב למטופל משהו מחזק…" style="height:auto;min-height:72px;padding:10px 14px;resize:none;font:inherit;width:100%;line-height:1.5"></textarea>'
      + '<div class="tiny pv-kudos-err" style="color:var(--amber);display:none">כתוב משהו לפני השליחה</div><div class="cta pv-kudos-send" style="height:44px;font-size:15px">שלח חיזוק</div></div>'
      + '<b style="font-size:14px">נשלחו</b>' + ((p.kudos || []).length ? p.kudos.map(k => '<div class="card col" style="gap:3px;padding:10px 14px"><span style="font-size:14px;line-height:1.5">' + String(k.text).replace(/</g, '&lt;') + '</span><span class="tiny">' + k.when + '</span></div>').join('') : '<span class="tiny">עוד לא נשלחו חיזוקים</span>');
  if (tab === 'notebook') inner = '<div class="card col" style="gap:9px">' + p.notebook.map(n => '<div class="col" style="gap:2px"><span class="tiny">' + n[0] + '</span><span style="font-size:14px;line-height:1.5">' + n[1] + '</span></div>').join('') + '</div>';
  if (tab === 'plan') {
    // (owner 2026-12-23) three ways to build the plan (all DEMO): "משולבת עם AI" — an AI draft the clinician edits (sets / reps / rest,
    // add / remove); "AI בלבד" — an automatic plan from the patient's data, a read-only suggestion with a demo score; "ידנית מלאה" —
    // the clinician writes every exercise (name, sets, reps, rest). In every mode each exercise has a clinician note + a clinical limit
    const mode = p.mode || 'mixed';
    const M = [['mixed', 'משולבת עם AI'], ['ai', 'AI בלבד'], ['manual', 'ידנית מלאה']];
    const step = (k, v) => '<div class="col" style="flex:1;gap:2px;align-items:center"><span class="tiny">' + { sets: 'סטים', reps: 'חזרות', rest: 'מנוחה (שנ׳)' }[k] + '</span><div class="row" style="gap:6px;align-items:center"><span class="pv-step" data-k="' + k + '" data-d="-1" style="cursor:pointer;width:24px;height:24px;border-radius:8px;display:grid;place-items:center;background:var(--card2)">−</span><b class="pv-v" style="min-width:24px;text-align:center">' + v + '</b><span class="pv-step" data-k="' + k + '" data-d="1" style="cursor:pointer;width:24px;height:24px;border-radius:8px;display:grid;place-items:center;background:var(--card2)">+</span></div></div>';
    const esc = (t) => String(t || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    const fields = (e, ro) => ro
      ? (e.note ? '<span class="tiny">💬 ' + esc(e.note) + '</span>' : '') + (e.limit ? '<span class="tiny" style="color:var(--amber)">⛔ ' + esc(e.limit) + '</span>' : '')
      : '<input class="input pv-note" style="height:38px;font:inherit;font-size:13px" placeholder="הערת מטפל לתרגיל (לא חובה)" value="' + esc(e.note) + '">'
        + '<div class="row" style="gap:6px;align-items:center"><input class="input pv-lim" style="height:38px;font:inherit;font-size:13px;flex:1;border-color:rgba(245,158,11,.35)" placeholder="⛔ מגבלה קלינית (למשל: עד 90° בברך, לעצור בכאב מעל 3)" value="' + esc(e.limit) + '">' + pDemo + '</div>';
    const list = mode === 'ai' ? p.aiPlan : mode === 'manual' ? p.manual : p.plan;
    const exRow = (e, i) => '<div class="col pv-ex" data-i="' + i + '" style="gap:6px;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.03);border:1px solid ' + (mode === 'ai' ? 'rgba(56,189,248,.35)' : 'var(--line)') + '">'
      + '<div class="row between" style="gap:8px">' + (mode === 'manual' ? '<input class="input pv-name" style="height:38px;font:inherit;font-size:14px;font-weight:700;flex:1" placeholder="שם התרגיל" value="' + esc(e.name) + '">' : '<b style="font-size:14px">' + esc(e.name) + '</b>')
      + (mode === 'mixed' && e.ai ? '<span class="chip sky" style="font-size:11px;flex:none">✨ הצעת AI</span>' : '') + (mode === 'ai' ? '' : '<span class="link pv-rm" style="font-size:12px;color:#f87171;cursor:pointer;flex:none">הסר</span>') + '</div>'
      + (mode === 'ai' ? '<span class="tiny">' + e.sets + ' סטים · ' + e.reps + ' חזרות · מנוחה ' + e.rest + ' שנ׳</span>' : '<div class="row" style="gap:8px">' + step('sets', e.sets) + step('reps', e.reps) + step('rest', e.rest) + '</div>')
      + fields(e, mode === 'ai') + '</div>';
    inner = '<div class="card col pv-plan" style="gap:8px"><div class="row between"><b style="font-size:15px">🗂 בניית תוכנית</b>' + pDemo + '</div>'
      + '<div class="seg pv-mode">' + M.map(([k, t]) => '<div class="' + (k === mode ? 'on' : '') + '" data-mode="' + k + '" style="font-size:13px">' + t + '</div>').join('') + '</div>'
      + (mode === 'mixed' ? '<span class="tiny">טיוטה: ה-AI הציע תרגילים לפי הסריקה, הכאב והדוחות. ערוך, הוסף או הסר</span>'
        : mode === 'ai' ? '<div class="row between" style="padding:8px 10px;border-radius:12px;background:rgba(56,189,248,.08);border:1px solid rgba(56,189,248,.35)"><span style="font-size:13px">✨ נוצר אוטומטית מנתוני המטופל</span><span class="chip sky pv-score">ציון התאמה ' + p.aiScore + ' מתוך 100 · דמו</span></div><span class="tiny">הצעה בלבד — לא ניתן לעריכה במצב הזה</span>'
        : '<span class="tiny">בנה מאפס: רשום כל תרגיל — שם, סטים, חזרות ומנוחה</span>')
      + (list.length ? list.map(exRow).join('') : '<div class="tiny pv-empty" style="text-align:center;padding:14px">עוד אין תרגילים — הוסף את הראשון</div>')
      + (mode === 'ai' ? '<div class="btn pv-adopt">אמץ כטיוטה לעריכה (משולבת)</div>' : '<div class="btn pv-add">' + (mode === 'manual' ? '+ הוסף תרגיל' : '+ הוסף תרגיל מהקטלוג') + '</div>')
      + '<div class="tiny pv-err" style="color:var(--amber);display:none">לכל תרגיל צריך שם</div></div>'
      + '<div class="card col pv-limits" style="gap:8px"><b style="font-size:15px">⛔ מגבלות קליניות כלליות</b><span class="tiny">טווח מקסימלי למפרק (מעלות) או חסימה מלאה</span>'
      + p.limits.map(l => '<div class="row between" style="font-size:14px"><span>' + l[0] + '</span><span class="chip ' + (l[1] === 'חסום' ? 'amber' : '') + '">' + l[1] + '</span></div>').join('')
      + '<span class="tiny">תנועות אסורות</span><div class="row" style="gap:6px;flex-wrap:wrap">' + p.forbidden.map(f => '<span class="chip amber">' + f + '</span>').join('') + '</div></div>'
      + '<div class="card col" style="gap:8px"><b style="font-size:15px">📝 הערה כללית למטופל</b><textarea class="input pv-gnote" dir="rtl" rows="3" style="height:auto;min-height:72px;padding:10px 14px;resize:none;font:inherit;width:100%" placeholder="יופיע לו ב&quot;המטפל שלי&quot; ובהערות לפני האימון">' + (p.gnote || '') + '</textarea></div>'
      + '<div class="cta pv-save">שמירה — ייכנס לתוקף באימון הבא</div><span class="tiny" style="text-align:center;color:var(--faint)">דמו: ההצעות, הציון והשמירה נשארים בדף בלבד</span>';
  }
  return '<div class="row between"><span class="link pv-back" style="font-size:14px">→ חזרה לרשימה</span><span class="link pt-out" style="font-size:13px">יציאה</span></div>'
    + '<div class="col" style="gap:2px"><h1 style="margin:0;font-size:24px">' + p.name + '</h1><span class="tiny">גיל ' + p.age + ' · ' + p.cond + '</span></div>' + tabs + inner + '<span class="tiny" style="color:var(--faint)">נתוני דמו</span>';
}
export const DEMO_PORTAL = { name: 'מיכל לוי', patients: [
  { name: 'דני כהן', age: 34, cond: 'קטיעה ברגל שמאל מתחת לברך · כדורגל קטועים', last: '20.12', week: 3, flag: '🚦 דיווח כאב 5 מתוך 10 · גדם',
    rom: [['ברך ימין', 95, 112, 130], ['ירך שמאל', 8, 14, 20], ['כתף ימין', 150, 165, 170]],
    pain: [[5, 'גדם', 'מסירות לקיר על קביים', '20.12'], [2, 'גב', 'בחימום', '18.12']],
    reports: [['20.12 · 3 תרגילים', 'דיוק 87%', 'עומס מופחת בתרגיל אחד אחרי כאב'], ['18.12 · 3 תרגילים', 'דיוק 84%', 'אימון מלא'], ['16.12 · 3 תרגילים', 'דיוק 81%', 'אימון מלא']],
    notebook: [['20.12', 'המיקוד הבא: קביים ברוחב הכתפיים. לשאול: האם הגדם רגיש אחרי בעיטות?'], ['18.12', 'שיפור בשליטה בכדור; הגב נשאר זקוף.']],
    kudos: [{ text: 'דני, שבוע מצוין! 3 אימונים מלאים, והקביים כבר ברוחב הנכון. אני גאה בך 💪', when: '21.12' }],
    plan: [{ name: 'מסירות לקיר על קביים', sets: 2, reps: 8, rest: 60, note: 'קביים ברוחב הכתפיים', limit: 'לעצור בכאב בגדם מעל 3', ai: true }, { name: 'הרמות ברך בישיבה', sets: 3, reps: 10, rest: 45, limit: 'ברך ימין עד 110°', ai: true }, { name: 'גשר ישבן על רגל אחת', sets: 3, reps: 8, rest: 45 }],
    aiPlan: [{ name: 'מסירות לקיר על קביים', sets: 2, reps: 8, rest: 60, note: 'קצב איטי בסט הראשון', limit: 'לעצור בכאב בגדם מעל 3' }, { name: 'שליטה בכדור ברגל המתפקדת', sets: 2, reps: 10, rest: 45 }, { name: 'הרמות ברך בישיבה', sets: 3, reps: 10, rest: 45, limit: 'ברך ימין עד 110°' }, { name: 'פלאנק על הברכיים', sets: 3, reps: 20, rest: 40, note: 'שניות, לא חזרות' }], aiScore: 86, manual: [],
    limits: [['ברך ימין', 'עד 110°'], ['ירך שמאל', 'ללא'], ['גדם — עמידה', 'חסום']], forbidden: ['קפיצות', 'עמידה על הגדם'], gnote: '' },
  { name: 'נועה ברק', age: 27, cond: 'שיקום אחרי ניתוח ברך · כושר כללי', last: '19.12', week: 2,
    rom: [['ברך שמאל', 60, 95, 135]], pain: [[3, 'ברך', 'סקוואט', '19.12']], reports: [['19.12 · 2 תרגילים', 'דיוק 79%', 'אימון מלא']], notebook: [['19.12', 'טווח הכיפוף משתפר.']],
    plan: [{ name: 'כיפוף ברך בישיבה', sets: 3, reps: 12, rest: 40, limit: 'ברך שמאל עד 100°', ai: true }],
    aiPlan: [{ name: 'כיפוף ברך בישיבה', sets: 3, reps: 12, rest: 40, limit: 'ברך שמאל עד 100°' }, { name: 'הרמת רגל ישרה', sets: 3, reps: 10, rest: 40 }], aiScore: 79, manual: [], limits: [['ברך שמאל', 'עד 100°']], forbidden: ['ריצה'], gnote: '' }] };

// ---------- the pages (batch 1: entry → onboarding → home) ----------
export const PAGES = [
  { id: '01', name: 'כניסה — בחירה', flow: 'הרשמה וכניסה', bar: false, body: `
    <div style="height:40px"></div>
    <div class="col" style="align-items:center;gap:14px;text-align:center">
      <div style="width:84px;height:84px;border-radius:26px;background:var(--cta);display:grid;place-items:center;font-size:40px;box-shadow:0 0 34px rgba(163,230,53,.35)">🦾</div>
      <h1>מאמן אישי AI</h1>
      <div class="sub">אימון, שיקום וספורט מותאם — עם מאמן שרואה אותך דרך המצלמה</div>
    </div>
    <div style="flex:1"></div>
    <div class="card hero col" style="gap:12px">
      <div class="cta" dir="rtl"><span aria-hidden="true">🏋️</span><span>כניסה כמתאמן</span></div>
      <div class="btn" dir="rtl"><span aria-hidden="true">🧑‍⚕️</span><span>כניסה כפיזיותרפיסט / מטפל</span></div>
    </div>
    <div class="row" dir="rtl" style="gap:10px"><div class="divider" style="flex:1"></div><span class="tiny">או</span><div class="divider" style="flex:1"></div></div>
    <div class="btn" dir="rtl" style="font-weight:800">אין לך חשבון? הרשמה</div>
    <div class="tiny" style="text-align:center">המידע הרפואי שלך נשאר אצלך ואצל המטפל שלך בלבד</div>` },

  { id: '02', name: 'כניסת מתאמן', flow: 'הרשמה וכניסה', bar: false, body: `
    <div class="row between"><span class="link" style="color:var(--muted)">→ חזרה</span><span class="chip">מתאמן</span></div>
    <h1>התחברות</h1><div class="sub">טוב לראות אותך שוב</div>
    <div class="card col" style="gap:14px">
      <div class="field"><label>אימייל</label><div class="input focus">dani@example.com</div></div>
      <div class="field"><label>סיסמה</label><div class="input">••••••••</div></div>
      <span class="link" style="font-size:13px">שכחתי סיסמה</span>
      <div class="cta">התחבר</div>
    </div>
    <div class="sub" style="text-align:center">אין לך חשבון? <span class="link">הירשם</span></div>` },

  { id: '03', name: 'הרשמה', flow: 'הרשמה וכניסה', bar: false, body: `
    <div class="row between"><span class="link" style="color:var(--muted)">→ חזרה</span><span class="chip">מתאמן</span></div>
    <h1>הרשמה</h1><div class="sub">דקה אחת — ואחר כך סריקה קצרה שבונה את האימון שלך</div>
    <div class="card col" style="gap:12px">
      <div class="field"><label>שם מלא</label><div class="input">דני כהן</div></div>
      <div class="field"><label>אימייל</label><div class="input">dani@example.com</div></div>
      <div class="field"><label>סיסמה</label><div class="input">••••••••</div></div>
      <div class="field"><label>אימות סיסמה</label><div class="input focus">••••••••</div></div>
      <div class="cta">הרשם</div>
    </div>
    <div class="sub" style="text-align:center">כבר יש חשבון? <span class="link">התחבר</span></div>` },

  // 04 — the REAL first step (client ProfileGate → OnboardingForm): full name · gender · age · height · weight, then the scan.
  // (No disability / amputation / aid here — in the app they come ONLY from the scan: ScanFindings on the profile step, 06p.)
  { id: '04', name: 'פרופיל אישי (פרטים)', flow: 'פרופיל', bar: false, body: `
    ${steps(0)}
    <h1>!ברוכים הבאים</h1><div class="sub">ספרו לנו קצת על עצמכם כדי להתחיל</div>
    <div class="card col" style="gap:14px">
      <div class="field"><label>שם מלא</label><div class="input">דני כהן</div></div>
      <div class="field"><label>מגדר</label><div class="seg"><div class="on">זכר</div><div>נקבה</div><div>אחר</div></div></div>
      <div class="grid2" style="grid-template-columns:1fr 1fr 1fr">
        <div class="field"><label>גיל</label><div class="input">34</div></div>
        <div class="field"><label>גובה (ס"מ)</label><div class="input">178</div></div>
        <div class="field"><label>משקל (ק"ג)</label><div class="input">74</div></div>
      </div>
    </div>
    <div class="card" style="padding:10px 14px"><div class="note">📷 <span>בשלב הבא סריקה קצרה מול המצלמה — היא מזהה לבד קטיעות, מגבלות ועזרי תנועה. אין שאלון ידני.</span></div></div>
    <div style="flex:1"></div>
    <div class="cta">הבא – התחל סריקה</div>` },

  { id: '05', name: 'סריקה אנטומית', flow: 'סריקה', bar: false, body: `
    ${steps(1)}
    <div class="row between"><h2>סריקה אנטומית</h2><span class="chip lime"><span class="dot"></span>מודד עכשיו</span></div>
    <div class="cam" style="height:420px">
      ${skeleton(420)}
      <div class="hud" style="top:10px"><span class="chip sky">00:38</span><span class="chip">ניתוח תנועה</span></div>
    </div>
    <div class="card" style="padding:10px 14px;text-align:center;border-color:rgba(163,230,53,.35)"><b>מודד עכשיו — בצע את התנועה</b><div class="tiny">הרם את היד הימנית לאט עד הסוף</div></div>
    <div class="col" style="gap:6px"><div class="row between"><span class="sub">התקדמות הסריקה</span><span class="sub">64%</span></div><div class="bar"><i style="width:64%"></i></div></div>
    <div class="btn">ביטול</div>` },

  { id: '06', name: 'תוצאות הסריקה', flow: 'סריקה', bar: false, body: `
    ${steps(1)}
    <div class="row between"><h2>✨ אבחון אנטומי</h2><span class="chip lime">הסריקה הושלמה!</span></div>
    <div class="card col" style="gap:10px">
      <div class="note">🦯 <span>עזרים שזוהו: <b class="scan-aid">קביים</b></span></div>
      <div class="note">📐 <span class="scan-posture">זיהיתי שאתה נעזר בקביים</span></div>
      <div class="divider"></div>
      <div class="col scan-rows" style="gap:10px">${SCAN_SIMS.dani.rows.map(([l, s, c]) => `<div class="row between"><span>${l}</span><span class="chip ${c}">${s}</span></div>`).join('')}</div>
    </div>
    <div class="card col pz-card" style="gap:8px;border-color:rgba(56,189,248,.4)"><b style="font-size:14px">📐 האם זה נכון?</b><span class="tiny">זיהיתי שאתה <span class="pz-now">נעזר בקביים</span>. אם לא — בחר:</span><div class="seg pz-seg"><div>עמידה</div><div>כיסא גלגלים</div><div class="on">קביים</div></div></div>
    <div class="card" style="border-color:rgba(163,230,53,.35)"><div class="note">✓ <span><b>ניתוח תנועה מאשר את האבחנה</b><br>הנתונים נשמרים בפרופיל שלך ומשמשים לבניית האימון</span></div></div>
    <div class="card col" style="gap:8px" dir="rtl">
      <div class="field"><label style="font-size:13px;color:var(--text);font-weight:700">פציעה או מגבלה נוספת <span class="tiny" style="font-weight:400">(לא חובה)</span></label>
        <div class="input extra-in" style="height:64px;align-items:flex-start;padding-top:10px;color:var(--faint)">למשל: פציעה ישנה בכתף שמאל, או משהו שהסריקה לא זיהתה</div></div>
    </div>
    <div class="card col" style="gap:10px"><b>האם האבחנה מדויקת?</b><div class="grid2"><div class="btn lime">מאשר</div><div class="btn">דווח על טעות</div></div></div>` },

  // 06r — the result screen with the "דווח על טעות" window open (the shot; in the demo it opens on the tap)
  { id: '06r', name: 'דווח על טעות (חלון)', flow: 'סריקה', bar: false, body: '' },

  // 06p — the profile step after the scan (client ProfileGate step 3 → Profile.jsx, in its order) — WITHOUT the five details
  // (the owner 2026-12-22: asked once on 04, not twice; the app's Profile.jsx shows them again — a gap) · (the owner 2026-12-22: NO "מה זיהתה הסריקה" block and NO notes here — the findings are shown + corrected on 06 / 06r,
  // the extra injury field moved to 06) · was: "מה זיהתה הסריקה" (ScanFindings; "משהו לא נכון? סריקה
  // חוזרת") · skill level · training days · location · equipment · "שמור" → the sport. + NOTES right under the findings
  // ("הערות על ממצאי הסריקה או בעיות נוספות" — NEW in the preview; the app has no notes field — a gap, demo/GAPS.md;
  // not a pain report: pain in training stays the pain window, "כואב לי").
  { id: '06p', name: 'סיום פרופיל', flow: 'פרופיל', bar: false, tall: 760, body: `
    ${steps(2)}
    <h1>פרופיל אישי</h1>
    <div class="card col" style="gap:12px">
      <div class="field"><label>רמה בספורט</label><div class="seg"><div>מתחיל</div><div class="on">בינוני</div><div>מתקדם/מקצועי</div></div></div>
      <div class="field"><label>כמה ימי אימון בשבוע?</label><div class="seg"><div>2</div><div class="on">3</div><div>4</div><div>5</div><div>6</div></div></div>
      <div class="field"><label>מקום אימון</label><div class="seg"><div class="on">בית</div><div>חצר</div><div>מגרש</div><div>חדר כושר</div></div></div>
      <div class="field"><label>ציוד זמין</label><div class="row eq" style="flex-wrap:wrap;gap:6px"><span class="chip lime">משקל גוף בלבד</span><span class="chip">משקולות</span><span class="chip lime">גומיות התנגדות</span></div></div>
    </div>
    <div class="cta">שמור</div>` },

    { id: '07', name: 'בחירת ענף', flow: 'פרופיל', bar: false, body: `
    ${steps(3)}
    <h1>בחירת ענף ספורט</h1><div class="sub">בחר את ענף הספורט שלך</div>
    <div class="card" style="padding:10px 14px"><div class="note">🔎 <span>הסריקה הקינטית זיהתה את המצב הפיזי שלך. מוצגים רק ענפים שמתאימים לך.</span></div></div>
    <div class="col sport-list" style="gap:9px">
      ${SPORT_LIST(sportsFor(DEMO), 'קביים', sportsFor(DEMO)[0], LABEL)}
    </div>
    <div style="flex:1"></div><div class="cta">המשך</div>` },

  // 07r — "שיקום עם ענף" tapped: the window of the sports the scan allows (the shot; in the demo it opens on the tap)
  { id: '07r', name: 'בחירת ענף — שיקום עם ענף (חלון)', flow: 'פרופיל', bar: false, body: '' },

  // 08 — THE GOALS as a step-by-step questionnaire (owner 2026-12-21): one question a screen, yes / no moves on by itself,
  // strength → (yes) the muscle groups (multi-select, a small icon each) / (no) skip; back, a subtle progress bar, a summary.
  // The goals = the app's own six (sportLogic.js GOALS; he.json labels); a goal the body cannot train is skipped (not shown).
  ...[
    // (the sport he already chose on page 07 — the same source: the first sport he can do, selected there)
    // a REAL sport → technique + explosive power (08x); rehab WITH a sport → technique + the rehab goals (08r); general fitness →
    // 'muscle mass or toning' first (08m); rehab only → the rehab goals; a wheelchair sport → 'speed with the wheelchair' (goalsFor.mjs)
    ['08a', 'technique', '🎯', `האם אתה רוצה שיפור טכניקה ב${LABEL[sportsFor(DEMO)[0]][1]}?`, 'דיוק, תזמון ותנועה נכונה בענף שלך', 1],
    ['08x', 'power', '🚀', `האם אתה רוצה לשפר כוח מתפרץ ב${LABEL[sportsFor(DEMO)[0]][1]}?`, 'האצות, קפיצות ותנועות חזקות ומהירות', 2],
    ['08b', 'strength', '💪', 'האם אחת המטרות שלך היא כוח?', 'ב"כן" נבחר יחד אילו קבוצות שרירים לחזק', 3],
    ['08d', 'aerobic', '🫁', 'האם אחת המטרות שלך היא כושר אירובי?', 'סיבולת, נשימה ויכולת להחזיק לאורך זמן', 4],
    ['08e', 'weightLoss', '⚖️', 'האם אחת המטרות העיקריות שלך היא ירידה במשקל? ואם כן, כמה היית רוצה לרדת (<span dir="ltr" style="unicode-bidi:isolate">1–5</span>)?', 'אימונים שמעלים את ההוצאה האנרגטית', 5],
    ['08f', 'speed', '⚡', 'האם אחת המטרות שלך היא מהירות?', 'זריזות, תגובה ושינויי כיוון', 6],
    ['08g', 'flexibility', '🤸', 'האם אחת המטרות שלך היא גמישות?', 'טווחי תנועה וגמישות במפרקים', 7],
  ].map(([id, , icon, q, hint, n]) => ({ id, name: `מטרות — שאלה ${n}`, flow: 'פרופיל', bar: false, body: `${WIZ_CSS}
    ${steps(4)}
    ${wizTop(n, 7)}
    <div class="wz-card" dir="rtl">
      <div class="wz-icon">${icon}</div>
      <div class="wz-q">${q}</div>
      <div class="wz-hint">${hint}</div>
    </div>
    <div style="flex:1"></div>
    <div class="wz-yn" dir="rtl"><div class="wz-yes">כן</div><div class="wz-no">לא</div></div>
    <div class="wz-auto">הבחירה עוברת אוטומטית לשאלה הבאה</div>` })),

  // 08m — GENERAL FITNESS ONLY, the first question: muscle mass or toning — it steers the next ones (mass → no weight-loss
  // question; toning → weight loss is part of it); the regular strength question stays
  { id: '08m', name: 'מטרות — מסת שריר או חיטוב', flow: 'פרופיל', bar: false, body: `${WIZ_CSS}
    ${steps(4)}
    ${wizTop(1, 6)}
    <div class="wz-card" dir="rtl">
      <div class="wz-icon">🎚️</div>
      <div class="wz-q">עלייה במסת שריר או חיטוב?</div>
      <div class="wz-hint">התשובה מכוונת את השאלות הבאות</div>
    </div>
    <div style="flex:1"></div>
    <div class="col wz-aims" style="gap:10px" dir="rtl">${AIMS.map(([k, e, t], i) => `<div class="opt ${i === 0 ? 'on' : ''}" data-aim="${k}" style="height:58px"><div class="ic">${e}</div><div><b>${t}</b></div></div>`).join('')}</div>
    <div class="wz-auto">הבחירה עוברת אוטומטית לשאלה הבאה</div>` },

  // 08r — REHAB goals (rehab only / rehab with a sport — the app's REHAB_GOALS; with a sport: + the sport's movements in rehab)
  { id: '08r', name: 'מטרות — שיקום', flow: 'פרופיל', bar: false, body: `${WIZ_CSS}
    ${steps(4)}
    ${wizTop(2, 7, 'מטרות השיקום')}
    <div dir="rtl"><div class="wz-q" style="text-align:right;font-size:22px">מה חשוב לך בשיקום?</div><div class="sub">ניתן לבחור כמה</div></div>
    <div class="g8-list r8-list" dir="rtl">
      ${rehabGoals('rehab_sport', LABEL[sportsFor(DEMO)[0]][1]).map((t, i) => `<div class="g8-row ${i !== 2 ? 'on' : ''}"><span class="ico">${['💪', '⚖️', '🔄', '🏅'][i]}</span><span>${t}</span><span class="box">✓</span></div>`).join('')}
    </div>
    <div style="flex:1"></div>
    <div class="cta">המשך</div>
    <div class="wz-auto">נבחרו 3 מטרות שיקום</div>` },

  { id: '08c', name: 'מטרות — קבוצות שרירים', flow: 'פרופיל', bar: false, body: `${WIZ_CSS}
    ${steps(4)}
    ${wizTop(3, 7, 'כוח · בחירת שרירים')}
    <div dir="rtl"><div class="wz-q" style="text-align:right;font-size:22px">אילו שרירים תרצה לחזק?</div><div class="sub">ניתן לבחור כמה</div></div>
    <div class="g8-list" dir="rtl">
      ${MUSCLES.map(([t, on, svg]) => `<div class="g8-row ${on ? 'on' : ''}"><span class="ico">${svg}</span><span>${t}</span><span class="box">✓</span></div>`).join('')}
    </div>
    <div style="flex:1"></div>
    <div class="cta">המשך</div>
    <div class="wz-auto">נבחרו 2 קבוצות שרירים</div>` },

  { id: '08h', name: 'מטרות — סיכום', flow: 'פרופיל', bar: false, body: `${WIZ_CSS}
    ${steps(4)}
    ${wizTop(7, 7, 'סיכום')}
    <div dir="rtl"><h1>המטרות שלך</h1><div class="sub">אפשר לחזור ולשנות כל תשובה</div></div>
    <div class="card col" style="gap:8px" dir="rtl">
      ${[['🎯', 'שיפור טכניקה', 1], ['🚀', 'כוח מתפרץ', 1], ['💪', 'כוח', 1], ['🫁', 'כושר אירובי', 0], ['⚖️', 'ירידה במשקל', 0], ['⚡', 'מהירות', 1], ['🤸', 'גמישות', 0]]
        .map(([e, t, on]) => `<div class="wz-sum ${on ? 'on' : ''}"><span class="e">${e}</span><span>${t}</span><span class="v">${on ? '✓ כן' : 'לא'}</span></div>`).join('')}
      <div class="divider" style="margin:4px 0"></div>
      <div class="row" style="flex-wrap:wrap;gap:6px"><span class="tiny">שרירים לחיזוק:</span><span class="chip lime">פלג גוף תחתון</span><span class="chip lime">ליבה</span></div>
    </div>
    <div style="flex:1"></div>
    <div class="cta">המשך לתוכנית האימונים שלי</div>` },

  // 11 — the full plan (08h "המשך לתוכנית האימונים שלי" / 09 "לתוכנית האימונים המלאה" / the bar's "אימונים"); the home bar, "אימונים" on
  { id: '11', name: 'תוכנית האימונים', flow: 'אימונים', bar: 'אימונים', scrollBar: true, tall: 1060, body: PLAN_VIEW(planFor(DEMO_PLAN_INPUT)) },

  // 20 — the clinician page (the bar's "המטפל שלי")
  { id: '20', name: 'המטפל שלי', flow: 'המטפל שלי', bar: 'המטפל שלי', scrollBar: true, scroll: true, body: CARE_VIEW({ ...DEMO_CARE, notes: PHYSIO_NOTES('קביים'), msgs: DEMO_MSGS, kudos: { text: 'דני, שבוע מצוין! 3 אימונים מלאים, והקביים כבר ברוחב הנכון. אני גאה בך 💪', when: '21.12' } }) },
  { id: '20m', name: 'המטפל שלי — הודעה למטפל', flow: 'המטפל שלי', bar: 'המטפל שלי', scrollBar: true, scroll: true, body: CARE_VIEW({ ...DEMO_CARE, notes: PHYSIO_NOTES('קביים'), msgs: DEMO_MSGS, msgOpen: true }) },

  // (owner 2026-12-23) profile (the avatar), the community / game-mode stubs, the reset, the clinician entry, 12 / 13 / 14, the portal
  { id: 'pf', name: 'הפרופיל שלי', flow: 'בית', bar: 'פרופיל', scrollBar: true, scroll: true, body: PROFILE_VIEW(DEMO_PROFILE) },
  { id: 'cm', name: 'קהילה (stub)', flow: 'קהילה', bar: 'קהילה', scrollBar: true, body: STUB_VIEW('קהילה', '👥', 'הקהילה תגיע בהמשך') },
  { id: 'gm', name: 'מצב משחק (stub)', flow: 'מצב משחק', bar: 'מצב משחק', scrollBar: true, body: STUB_VIEW('מצב משחק', '⚽', 'מצב משחק תגיע בהמשך') },
  { id: '02r', name: 'איפוס סיסמה', flow: 'הרשמה וכניסה', bar: false, body: RESET_VIEW('form') },
  { id: 'th', name: 'כניסת מטפל', flow: 'הרשמה וכניסה', bar: false, body: THERAPIST_VIEW('login') },
  { id: 'thp', name: 'כניסת מטפל — בקשה ממתינה', flow: 'הרשמה וכניסה', bar: false, body: THERAPIST_VIEW('pending') },
  { id: '12', name: 'האימון של היום', flow: 'אימונים', bar: false, body: TODAY_VIEW(planFor(DEMO_PLAN_INPUT).week[0]) },
  { id: '13', name: 'בדיקת ציוד ומרחב', flow: 'אימונים', bar: false, body: CHECK_VIEW([['מצלמה פועלת', 1], ['כל הגוף בתוך המסגרת', 1], ['מרחב פנוי של כ-2 על 2 מטר', 1], ['כדור בהישג יד', 0], ['קביים מוכנים', 0]], false) },
  { id: '14', name: 'תדריך', flow: 'אימונים', bar: false, body: BRIEF_VIEW(planFor(DEMO_PLAN_INPUT).week[0], 'קביים') },
  { id: '21', name: 'פורטל המטפלים', flow: 'פורטל המטפל', bar: false, scroll: true, body: PORTAL_VIEW({ ...DEMO_PORTAL, code: 'K7Q-4M2' }) },
  { id: '22', name: 'מטופל', flow: 'פורטל המטפל', bar: false, scroll: true, body: PATIENT_VIEW(DEMO_PORTAL.patients[0], 'rom') },
  { id: '22k', name: 'מטופל — חיזוק', flow: 'פורטל המטפל', bar: false, scroll: true, body: PATIENT_VIEW(DEMO_PORTAL.patients[0], 'kudos') },
  { id: '23', name: 'מטופל — תוכנית משולבת עם AI', flow: 'פורטל המטפל', bar: false, scroll: true, body: PATIENT_VIEW(DEMO_PORTAL.patients[0], 'plan') },
  { id: '23a', name: 'מטופל — תוכנית AI בלבד', flow: 'פורטל המטפל', bar: false, scroll: true, body: PATIENT_VIEW({ ...DEMO_PORTAL.patients[0], mode: 'ai' }, 'plan') },
  { id: '23m', name: 'מטופל — תוכנית ידנית מלאה', flow: 'פורטל המטפל', bar: false, scroll: true, body: PATIENT_VIEW({ ...DEMO_PORTAL.patients[0], mode: 'manual', manual: [{ name: 'הליכה עם קביים במסדרון', sets: 2, reps: 10, rest: 60, note: 'צעדים קצרים', limit: 'בלי עומס על הגדם' }, { name: '', sets: 2, reps: 10, rest: 45 }] }, 'plan') },

  // 26 — the statistics page (the bar's "סטטיסטיקות"); 26g — its game-mode tab (a shot)
  { id: '26', name: 'סטטיסטיקות', flow: 'סטטיסטיקות', bar: 'סטטיסטיקות', scrollBar: true, scroll: true, body: STATS_VIEW(DEMO_STATS) },
  { id: '26g', name: 'סטטיסטיקות — מצב משחק', flow: 'סטטיסטיקות', bar: 'סטטיסטיקות', scrollBar: true, scroll: true, body: STATS_VIEW(DEMO_STATS, 'game') },

  // 25 — the progress page (the bar's "התקדמות")
  { id: '25', name: 'ההתקדמות שלי', flow: 'התקדמות', bar: 'התקדמות', scrollBar: true, scroll: true, body: PROGRESS_VIEW(DEMO_PROGRESS) },

  { id: '09', name: 'בית', flow: 'בית', bar: 'בית', scrollBar: true, scroll: true, tall: 960, body: `
    <div class="topbar"><div class="row"><div class="avatar">ד</div><div><b style="font-size:17px;white-space:nowrap">בוקר טוב, דני 👋</b><div class="tiny">האימון הבא שלך מוכן</div></div></div>
      <div class="row"><span class="chip amber">🔥 4 שבועות ברצף</span><div class="bell">🔔</div></div></div>
    <h2><span class="spark">✦</span> הסיכום שלך</h2>
    <div class="card col" style="gap:12px">
      <div class="row hm-prog" style="gap:16px;align-items:center"><div class="ring" style="--p:42;width:96px;height:96px;flex:none"><div><b style="font-size:26px">42%</b></div></div>
        <div class="col" style="gap:5px;flex:1;min-width:0"><b style="font-size:16px">ההתקדמות שלך בתוכנית</b><span class="tiny">שבוע 2 מתוך 4 · 5 מתוך 12 אימונים</span><div class="bar"><i style="width:42%"></i></div></div></div>
      <div class="divider"></div>
      <div class="row" style="justify-content:space-around">
        <div class="col" style="align-items:center;gap:8px"><div class="ring" style="--p:75"><div><b>11</b><span>אימונים</span></div></div><span class="chip lime">3 השבוע · יעד: 4</span></div>
        <div class="col" style="align-items:center;gap:8px"><div class="ring sky" style="--p:25"><div><b>2.5</b><span>שעות</span></div></div><span class="chip sky">יעד חודשי: 10 שעות</span></div>
      </div>
    </div>
    <h2><span style="color:var(--amber)">➤</span> האימון הבא שלך</h2>
    <div class="card hero col" style="gap:10px">
      <div class="row"><span class="chip">⏱ 25 דק׳</span><span class="chip lime">מותאם לפיזיותרפיה</span></div>
      <div style="font-size:21px;font-weight:800">שיווי משקל וליבה</div>
      <div class="sub">5 תרגילים · דגש על יציבות על הרגל המתפקדת</div>
      <div class="tiny">• רוטציות גו · גשר ישבן · שכיבות סמיכה · פלאנק · מסירה בכדור לקיר</div>
      <div class="cta">▶ התחל אימון</div>
      <span class="link" style="text-align:center">לתוכנית האימונים המלאה ←</span>
    </div>`, },

  // 10b — THE ONE prep screen before training (owner 2026-12-22: the separate 10 removed): like last time, where, the ball,
  // the aids, the coach (the shot: the owner's body — amputee football on crutches)
  { id: '10b', name: 'הכנה לאימון', flow: 'אימונים', bar: false, body: CK_VIEW(checkinFor({ track: 'sport', sport: 'footballAmputee', body: DEMO, aid: 'קביים' })) },

  // 12p — the physio's notes (only when there are any; the shot: the owner's body on crutches)
  { id: '12p', name: 'הערות הפיזיותרפיסט', flow: 'אימונים', bar: false, body: PHYSIO_VIEW(PHYSIO_NOTES('קביים')) },

  // 15 / 16 — the training itself (10b "▶ התחל אימון" → [12p] → the warm-up → the exercises)
  { id: '15', name: 'אימון — חימום', flow: 'אימונים', bar: false, body: TRAIN_VIEW('warm', { ...DEMO_TRAIN, clock: '0:24' }) },
  { id: '16', name: 'אימון — תרגיל', flow: 'אימונים', bar: false, body: TRAIN_VIEW('ex', { ...DEMO_TRAIN, i: 0, rep: 3, target: 8, acc: 86 }) },
  // 17 — the pain window open over the exercise (the shot: 5 of 10, the residual limb), and its feedback (17f)
  { id: '17', name: 'כואב לי', flow: 'אימונים', bar: false, body: TRAIN_VIEW('ex', { ...DEMO_TRAIN, i: 0, rep: 3, target: 8, acc: 86 }) + PAIN_VIEW(painZones({ body: DEMO, aid: 'קביים' }), { level: 5, zone: 'stump' }) },
  { id: '17f', name: 'כואב לי — משוב', flow: 'אימונים', bar: false, body: TRAIN_VIEW('ex', { ...DEMO_TRAIN, i: 0, rep: 3, target: 8, acc: 86 }) + PAIN_VIEW([], { level: 5, out: painOutcome(5, { target: 8, zone: 'גדם' }) }) },
  // 18 — the rest between sets (the shot: set 1 of 2 done, a yellow report → +15 s); 18d — the exercise done; 19 — the summary
  { id: '18', name: 'מנוחה בין סטים', flow: 'אימונים', bar: false, scroll: true, body: REST_VIEW({ set: 1, sets: 2, done: DEMO_TRAIN.exercises[0], clock: 52, extra: true, items: DEBRIEF({ aid: 'קביים', reps: 6 }) }) },
  { id: '18n', name: 'מנוחה — הערה למאמן', flow: 'אימונים', bar: false, scroll: true, body: REST_VIEW({ set: 1, sets: 2, done: DEMO_TRAIN.exercises[0], clock: 52, items: DEBRIEF({ aid: 'קביים', reps: 8 }), noteOpen: true, notes: ['הקביים החליקו קצת בסט הראשון'] }) },
  { id: '18d', name: 'כל הסטים הושלמו', flow: 'אימונים', bar: false, body: DONE_VIEW({ exercise: DEMO_TRAIN.exercises[0], i: 0, n: 3, sets: [{ q: 'good' }, { q: 'perfect' }], items: DEBRIEF({ aid: 'קביים', reps: 8, lastSet: true }) }) },
  { id: '19', name: 'סיכום האימון', flow: 'אימונים', bar: 'אימונים', scrollBar: true, scroll: true, body: SUMMARY_VIEW({ name: 'דני', minutes: 24,
    exercises: [{ name: DEMO_TRAIN.exercises[0], repsTarget: 16, repsActual: 14, setsTarget: 2, setsDone: 2, acc: [82, 91], quality: 'good', lighter: true, problem: 'הקביים היו קרובים מדי לגוף', good: 'המשקל היה מעל רגל התמיכה, וקו הגוף נשאר ישר', times: 2 },
      { name: DEMO_TRAIN.exercises[1], repsTarget: 16, repsActual: 16, setsTarget: 2, setsDone: 2, acc: [88, 93], quality: 'perfect', good: 'הכדור נשאר קרוב, והקצב היה קבוע' },
      { name: DEMO_TRAIN.exercises[2], repsTarget: 16, repsActual: 16, setsTarget: 2, setsDone: 2, acc: [79, 85], quality: 'good', problem: 'הקביים היו קרובים מדי לגוף', good: 'המגע היה עם פנים כף הרגל', times: 2 }],
    pain: [{ level: 5, zone: 'גדם', exercise: DEMO_TRAIN.exercises[0] }],
    summary: 'עבודה טובה היום: 3 מתוך 3 תרגילים הושלמו עד הסוף. שמנו לב לכאב ב"' + DEMO_TRAIN.exercises[0] + '" — המשכנו בעומס מותאם.',
    tips: ['להתחיל כל סט בחזרה איטית ומבוקרת', 'לעבוד על: הקביים היו קרובים מדי לגוף', 'מנוחה מלאה בין הסטים'] }) },
  // 19p — the same summary with an exercise card's details open as a floating popover (the shot)
  { id: '19p', name: 'סיכום האימון — פרטי תרגיל', flow: 'אימונים', bar: 'אימונים', scrollBar: true, scroll: true, body: SUMMARY_VIEW({ name: 'דני', openIdx: 0, minutes: 24,
    exercises: [{ name: DEMO_TRAIN.exercises[0], repsTarget: 16, repsActual: 14, setsTarget: 2, setsDone: 2, acc: [82, 91], quality: 'good', lighter: true, problem: 'הקביים היו קרובים מדי לגוף', good: 'המשקל היה מעל רגל התמיכה, וקו הגוף נשאר ישר', times: 2 },
      { name: DEMO_TRAIN.exercises[1], repsTarget: 16, repsActual: 16, setsTarget: 2, setsDone: 2, acc: [88, 93], quality: 'perfect', good: 'הכדור נשאר קרוב, והקצב היה קבוע' },
      { name: DEMO_TRAIN.exercises[2], repsTarget: 16, repsActual: 16, setsTarget: 2, setsDone: 2, acc: [79, 85], quality: 'good', problem: 'הקביים היו קרובים מדי לגוף', good: 'המגע היה עם פנים כף הרגל', times: 2 }],
    pain: [{ level: 5, zone: 'גדם', exercise: DEMO_TRAIN.exercises[0] }],
    summary: 'עבודה טובה היום: 3 מתוך 3 תרגילים הושלמו עד הסוף. שמנו לב לכאב ב"' + DEMO_TRAIN.exercises[0] + '" — המשכנו בעומס מותאם.',
    tips: ['להתחיל כל סט בחזרה איטית ומבוקרת', 'לעבוד על: הקביים היו קרובים מדי לגוף', 'מנוחה מלאה בין הסטים'] }) },
  // the Ghost toggle's other states (shots only): small (a thumbnail in the camera corner) and large
  { id: '16s', name: 'אימון — צללית קטנה', flow: 'אימונים', bar: false, body: TRAIN_VIEW('ex', { ...DEMO_TRAIN, i: 0, rep: 3, target: 8, acc: 86, ghostMode: 'small' }) },
  { id: '16l', name: 'אימון — צללית גדולה', flow: 'אימונים', bar: false, body: TRAIN_VIEW('ex', { ...DEMO_TRAIN, i: 0, rep: 3, target: 8, acc: 86, ghostMode: 'big' }) },
];

// 08e — the 1–5 scale under the weight-loss question (dim until "כן"; the shot shows it lit, 3 chosen)
export const WL_SCALE = (on, pick) => '<div class="col wz-scale" style="gap:8px;padding:12px 14px;border-radius:18px;background:var(--card);border:1px solid ' + (on ? 'rgba(163,230,53,.5)' : 'var(--line)') + ';opacity:' + (on ? 1 : .45) + ';transition:opacity .2s" dir="rtl">'
  + '<span style="font-size:14px;font-weight:700">כמה היית רוצה לרדת? <span class="tiny" style="font-weight:400">(בק״ג)</span></span>'
  + '<div style="display:grid;grid-template-columns:repeat(5,1fr);gap:8px">' + [1, 2, 3, 4, 5].map(n => '<div class="wl-n" data-n="' + n + '" style="height:48px;border-radius:14px;display:grid;place-items:center;font-size:20px;font-weight:800;cursor:pointer;border:1px solid ' + (n === pick ? 'var(--lime)' : 'var(--line)') + ';background:' + (n === pick ? 'rgba(163,230,53,.18)' : 'var(--card2)') + ';color:' + (n === pick ? 'var(--lime)' : 'var(--text)') + '">' + n + '</div>').join('') + '</div></div>';
{ const e8 = PAGES.find(p => p.id === '08e'); e8.body = e8.body.replace('<div style="flex:1"></div>', WL_SCALE(true, 3) + '<div style="flex:1"></div>'); }
{ const r7 = PAGES.find(p => p.id === '07r'); const seven = PAGES.find(p => p.id === '07'); r7.body = seven.body.replace(SPORT_LIST(sportsFor(DEMO), 'קביים', sportsFor(DEMO)[0], LABEL), SPORT_LIST(sportsFor(DEMO), 'קביים', 'rehab_sport', LABEL)) + RS_MODAL(sportsFor(DEMO), LABEL, true, 'footballAmputee'); }
{ const r = PAGES.find(p => p.id === '06r'); const six = PAGES.find(p => p.id === '06'); const text = 'אני קטוע ברגל ימין מעל הברך'; r.body = six.body + REPORT_MODAL(true, 'dani', { text, parsed: parseLimit(text) }); }

// ---------- write + render ----------
/** One screen's phone (shared by the shots and the interactive demo — demo.mjs). */
export const renderPhone = (p) => `<div class="phone"${p.tall ? ` style="height:${p.tall}px"` : ''}><div class="notch"></div><div class="screen ${p.bar ? '' : 'nobar'}${p.scroll ? ' scroll' : ''}">${p.body}</div>${p.bar ? (p.scrollBar ? tabbarScroll(p.bar) : tabbar(p.bar)) : ''}</div>`;
const page = (p) => `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>${p.id} · ${p.name}</title><link rel="stylesheet" href="../kit.css"></head>
<body>${renderPhone(p)}</body></html>`;

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const only = process.argv[2];
  mkdirSync(join(here, 'pages'), { recursive: true }); mkdirSync(join(here, 'shots'), { recursive: true });
  const list = PAGES.filter(p => !only || p.id === only || p.id.startsWith(only));
  for (const p of list) writeFileSync(join(here, 'pages', `${p.id}.html`), page(p));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 460, height: 900 }, deviceScaleFactor: 2 });
  const pg = await ctx.newPage();
  for (const p of list) {
    await pg.goto(pathToFileURL(join(here, 'pages', `${p.id}.html`)).href, { waitUntil: 'networkidle' });
    await pg.locator('.phone').screenshot({ path: join(here, 'shots', `${p.id}_${p.name.replace(/[\s/()׳'"]+/g, '_')}.png`) });
    console.log('shot', p.id, p.name);
  }
  await browser.close();
}
