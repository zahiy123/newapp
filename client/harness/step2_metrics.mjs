// STEP 2's yardstick (owner 2026-12-08): from a run_marks.mjs file — the ball (seen %, FROZEN episodes = the same image
// point ≥ 5 s, jumps > 0.25 of the frame between two samples < 0.5 s apart) and the follow-cam's steadiness (its centre's
// mean speed, the jerks = > 0.06 of the frame in 0.5 s, the zoom's changes).
// Usage: node harness/step2_metrics.mjs <run.json>
import { readFileSync } from 'fs';
const R = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const d = R.dbg.filter(x => x.vt != null);
const seen = d.filter(x => x.bi).length / Math.max(1, d.length);
let frozen = 0; let run = null; let jumps = 0; let prev = null;
for (const x of d) {
  if (x.bi) {
    if (run && Math.hypot(x.bi[0] - run.x, x.bi[1] - run.y) < 0.005) { if (!run.counted && x.vt - run.t0 >= 5) { frozen += 1; run.counted = true; } } else run = { x: x.bi[0], y: x.bi[1], t0: x.vt, counted: false };
    if (prev && x.vt - prev.vt < 0.5 && Math.hypot(x.bi[0] - prev.bi[0], x.bi[1] - prev.bi[1]) > 0.25) jumps += 1;
    prev = x;
  }
}
const f = R.follow || [];
let path = 0; let jerks = 0; let zch = 0;
for (let i = 1; i < f.length; i++) path += Math.hypot(f[i][1] - f[i - 1][1], f[i][2] - f[i - 1][2]);
for (let i = 5; i < f.length; i++) { if (Math.hypot(f[i][1] - f[i - 5][1], f[i][2] - f[i - 5][2]) > 0.06) jerks += 1; zch += Math.abs(f[i][3] - f[i - 1][3]); }
const secs = f.length ? (f[f.length - 1][0] - f[0][0]) / 1000 : 0;
console.log(JSON.stringify({ samples: d.length, ballSeenPct: Math.round(seen * 100), frozenEpisodes: frozen, ballJumps: jumps, followSecs: Math.round(secs), followSpeed: secs ? +(path / secs).toFixed(4) : null, followJerks: jerks, zoomChangePerS: secs ? +(zch / secs).toFixed(4) : null }));
