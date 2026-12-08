// THE JOINT CHECK, the comparison (owner 2026-12-07): the owner's marks (harness/marks/*.json) against a harness run
// (run_marks.mjs) — matched / missed / extra per family, the team, and for every mark what the ball track shows in
// its window (seen? where in the image? beyond the grass edge? near the frame's bottom = the near touch line?).
// Usage: node harness/compare_marks.mjs <marks.json> <run.json> [greenTeam=A|B]
import { readFileSync } from 'fs';
import { compareMarks, suggestionFamily } from '../src/engine/game/markCompare.js';

const [marksFile, runFile, greenArg] = process.argv.slice(2);
const M = JSON.parse(readFileSync(marksFile, 'utf8'));
const R = JSON.parse(readFileSync(runFile, 'utf8'));
const lo = R.vt0 ?? R.startAt; const hi = R.dbg.reduce((a, d) => Math.max(a, d.vt ?? 0), 0);
const green = greenArg || 'B'; const teamOf = (c) => (c === 'green' ? green : c === 'gray' ? (green === 'A' ? 'B' : 'A') : null);
const marks = M.marks.filter(m => m.vt >= lo && m.vt <= hi).map(m => ({ ...m, team: teamOf(m.to) }));
const skipped = M.marks.filter(m => m.vt < lo || m.vt > hi);
const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.round(s % 60)).padStart(2, '0')}`;

const c = compareMarks(marks, R.sug);
console.log(`run ${fmt(lo)}–${fmt(hi)} · marks in range ${marks.length} (outside: ${skipped.map(m => m.clock).join(', ') || 'none'}) · suggestions ${R.sug.length} · VAR blocked ${R.varBlocked} · page errors ${R.errors.length}`);
console.log(`matched ${c.matched.length} · missed ${c.missed.length} · extra ${c.extra.length}`);
const byFam = {}; for (const s of R.sug) { const f = suggestionFamily(s); byFam[f] = (byFam[f] || 0) + 1; }
console.log('suggestions by family:', JSON.stringify(byFam));

// the ball in each mark's window (12 s before → 6 s after)
const win = (m, a = -12, b = 6) => R.dbg.filter(d => d.vt != null && d.vt >= m.vt + a && d.vt <= m.vt + b);
console.log('\nmark | type | to | result | ball seen | lowest y | beyond edge | at bottom (y>0.85) | x range');
for (const m of marks) {
  const mt = c.matched.find(x => x.mark === m);
  const w = win(m); const seen = w.filter(d => d.bi);
  const ys = seen.map(d => d.bi[1]); const xs = seen.map(d => d.bi[0]);
  const beyond = seen.filter(d => d.edge != null && d.bi[1] < d.edge - 0.012).length;
  const bottom = seen.filter(d => d.bi[1] > 0.85).length;
  const res = mt ? `MATCH dt ${mt.dt}s${mt.teamOk == null ? '' : mt.teamOk ? ' team ✓' : ' team ✗'}` : 'MISS';
  console.log(`${m.clock} | ${m.type} | ${m.to || '-'} | ${res} | ${w.length ? Math.round(100 * seen.length / w.length) : 0}% | ${ys.length ? Math.max(...ys).toFixed(2) : '-'} | ${beyond} | ${bottom} | ${xs.length ? `${Math.min(...xs).toFixed(2)}–${Math.max(...xs).toFixed(2)}` : '-'}`);
}
console.log('\nEXTRA (suggested, no mark):');
for (const s of c.extra) console.log(`${fmt(s.vt)} ${suggestionFamily(s)} ${s.kind}${s.offence ? ' ' + s.offence : ''} → ${s.to || '-'} conf ${s.confidence}`);
