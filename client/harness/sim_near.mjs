// The NEAR-SIDE KICK-IN replayed offline (owner 2026-12-07): the ball track of a harness run (run_marks.mjs — the
// ball in the image, 10/s, with the video time) + the near touch line of the same video (near_lines.mjs, 5/s) →
// nearKickIn exactly as the app wires it → its calls vs the owner's marks.
// (The people's boxes are not in the run's track, so the "held by a person" guard is off here — the app has it.)
// Usage: node --import ./harness/ext-loader.mjs harness/sim_near.mjs <run.json> <lines.jsonl> <marks.json> [k=v params]
import { readFileSync } from 'fs';
import { createNearKickIn, createNearLine } from '../src/engine/game/nearKickIn.js';

const [runF, linesF, marksF, ...kv] = process.argv.slice(2);
const P = Object.fromEntries(kv.map(s => s.split('=')).map(([k, v]) => [k, Number(v)]));
const R = JSON.parse(readFileSync(runF, 'utf8'));
const lines = readFileSync(linesF, 'utf8').trim().split('\n').map(l => JSON.parse(l));
const M = JSON.parse(readFileSync(marksF, 'utf8')).marks;
const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(0).padStart(2, '0')}`;

const nl = createNearLine(P); const k = createNearKickIn(P);
let li = 0; let stable = null; const calls = [];
const dbg = R.dbg.filter(d => d.vt != null).sort((a, b) => a.vt - b.vt);
let lastVt = -1;
for (const d of dbg) {
  if (d.vt < lastVt - 2) { k.reset(); nl.reset(); }                            // a seek
  lastVt = d.vt;
  while (li < lines.length && lines[li].vt <= d.vt) { stable = nl.update({ t: lines[li].vt * 1000, line: lines[li].near }); li += 1; }
  const out = k.update({ t: d.vt * 1000, ball: d.bi ? { x: d.bi[0], y: d.bi[1] } : null, line: stable });
  if (out) calls.push({ vt: d.vt, ...out, lt: d.lt });
}
const lo = dbg[0]?.vt ?? 0; const hi = dbg.at(-1)?.vt ?? 0;
const kis = M.filter(m => m.type === 'kick_in' && m.vt >= lo && m.vt <= hi);
const used = new Set();
console.log(`range ${fmt(lo)}–${fmt(hi)} · near-side calls ${calls.length} · kick-in marks ${kis.length}`);
for (const m of kis) {
  const c = calls.find((x, i) => !used.has(i) && x.vt - m.vt >= -20 && x.vt - m.vt <= 4 && (used.add(i), true));
  console.log(`${m.clock} kick_in → ${m.to}: ${c ? `CALLED at ${fmt(c.vt)} (${(c.vt - m.vt).toFixed(1)} s) last touch ${c.lt || '?'}` : 'missed'}`);
}
const other = calls.filter((_, i) => !used.has(i));
console.log(`other calls (no kick-in mark within −20…+4 s): ${other.length}`);
for (const c of other) {
  const near = M.filter(m => Math.abs(m.vt - c.vt) <= 15).map(m => `${m.clock} ${m.type}`).join(', ');
  console.log(`  ${fmt(c.vt)} x ${c.x.toFixed(2)}${near ? ` (near the marks: ${near})` : ''}`);
}
