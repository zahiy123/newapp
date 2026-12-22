import { parseLimit as p } from './limitParse.mjs';
import { sportsFor } from './eligibility.mjs';
const cases = [
  ['אני קטוע ברגל שמאל מתחת לברך', 'ok', 'קטיעה ברגל שמאל מתחת לברך.'],
  ['קטיעה של רגל ימין מעל הברך', 'ok', 'קטיעה ברגל ימין מעל הברך.'],
  ['חולשה בשתי הרגליים', 'ok', 'מגבלה בשתי הרגליים.'],
  ['קטוע יד ימין מתחת למרפק', 'ok', 'קטיעה ביד ימין מתחת למרפק.'],
  ['left leg amputee below knee', 'ok', 'קטיעה ברגל שמאל מתחת לברך.'],
  ['אין לי שום מגבלה', 'ok', 'לא זוהו קטיעות או מגבלות.'],
  ['קטיעה ברגל', 'unclear', 'ימין או שמאל'],
  ['רגל שמאל', 'unclear', 'קטיעה או מגבלה'],
  ['כואב לי', 'unclear', 'איזה איבר'],
  ['קטיעה ביד שמאל וחולשה ברגל ימין', 'unclear', 'גם על רגל וגם על יד'],
  ['', 'empty', ''],
];
let bad = 0;
for (const [t, st, want] of cases) {
  const r = p(t); const got = r.status === 'ok' ? r.summary : r.reason || '';
  const ok = r.status === st && got.includes(want);
  if (!ok) bad++; console.log((ok ? 'ok  ' : 'FAIL') + ' | ' + t + ' → ' + r.status + ' ' + got);
}
const gk = (t) => sportsFor(p(t).body).includes('footballAmputeeGK');
if (gk('קטוע ברגל שמאל מתחת לברך') || !gk('קטוע יד ימין מתחת למרפק')) { bad++; console.log('FAIL goalkeeper rule'); } else console.log('ok   | goalkeeper: leg → hidden, arm → shown');
process.exit(bad ? 1 : 0);
