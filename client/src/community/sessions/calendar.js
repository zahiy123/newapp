// ============================================================
// COMMUNITY 6.4 — "ADD TO CALENDAR": a standard .ics file (RFC 5545) for Google, iPhone and Outlook, on a phone or a
// computer — made ON the device, sent nowhere (the trainee saves it himself).
//
// PRIVACY: the event says only that it is a co-training, when, how long and the sport. NEVER the invitation's free note,
// pain, physio limits or anything medical. When EITHER side is 14–17 (or the partner's age band is unknown), the
// partner's name is left out too — a calendar is often synced / shared beyond the app. CLASS:PRIVATE.
// ============================================================

import { sportLabel } from '../sports';

const pad = (n) => String(n).padStart(2, '0');
/** UTC "20261221T170000Z". */
export const icsTime = (ms) => { const d = new Date(ms); return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`; };
/** RFC 5545 text: backslash, semicolon, comma and new lines escaped. */
export const icsText = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Fold a content line at 75 octets (UTF-8) — never inside a Hebrew letter's bytes. */
export function foldLine(line) {
  const enc = new TextEncoder(); const out = []; let cur = ''; let bytes = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (bytes + b > (out.length ? 74 : 75)) { out.push(cur); cur = ''; bytes = 0; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join('\r\n ');
}

/** Show the partner's name in my calendar? Only when BOTH are known adults. */
export const nameAllowed = (myBand, partnerBand) => myBand === '18+' && partnerBand === '18+';

/**
 * The .ics text of a SCHEDULED invitation for ME. { inv: { id, start, minutes, sport }, partnerName, myBand, partnerBand, now }
 */
export function toIcs({ inv, partnerName = '', myBand = null, partnerBand = null, now = Date.now() }) {
  const withName = nameAllowed(myBand, partnerBand) && partnerName;
  const title = withName ? `אימון משותף עם ${partnerName}` : 'אימון משותף';
  const desc = [`אימון משותף באפליקציה · ${inv.minutes} דקות`, inv.sport ? `ענף: ${sportLabel(inv.sport)}` : null].filter(Boolean).join('\n');
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//AI Coach//Community 6.4//HE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${icsText(inv.id || `${inv.start}`)}@co-training`,
    `DTSTAMP:${icsTime(now)}`,
    `DTSTART:${icsTime(inv.start)}`,
    `DTEND:${icsTime(inv.start + inv.minutes * 60000)}`,
    `SUMMARY:${icsText(title)}`,
    `DESCRIPTION:${icsText(desc)}`,
    'CLASS:PRIVATE', 'TRANSP:OPAQUE',
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(title)}`, 'TRIGGER:-PT30M', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}

/** Save the .ics on this device (a download — nothing is uploaded). */
export function downloadIcs(text, name = 'co-training.ics') {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
