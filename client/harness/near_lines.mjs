// The NEAR TOUCH LINE in the frame, offline (owner 2026-12-07, game 1): frames from harness/../dump.py on stdin
// (5/s, 320×180 RGBA) → the app's own line finder (pitchLines) → one JSON line per frame { vt, near, far, top }.
// Usage: python dump.py <video> <from> <to> | node harness/near_lines.mjs > out.jsonl
import { lineRidges, maskToPitch, pitchTop, findTouchLines } from '../src/engine/game/pitchLines.js';
const W = 320; const H = 180; const FR = 4 + W * H * 4;
let buf = Buffer.alloc(0);
const r3 = (x) => Math.round(x * 1000) / 1000;
process.stdin.on('data', (d) => {
  buf = Buffer.concat([buf, d]);
  while (buf.length >= FR) {
    const vt = buf.readFloatLE(0); const img = new Uint8ClampedArray(buf.subarray(4, FR)); buf = buf.subarray(FR);
    const top = pitchTop(img, W, H);
    const mask = maskToPitch(lineRidges(img, W, H), W, H, top);
    const { near, far } = findTouchLines(mask, top, W, H);
    const L = (l) => (l ? { nx: r3(l.nx), ny: r3(l.ny), c: r3(l.c), spanX: l.spanX, kind: l.kind, n: l.inliers ?? l.n } : null);
    process.stdout.write(JSON.stringify({ vt: Math.round(vt * 10) / 10, near: L(near), far: L(far), top: Array.from(top.filter((_, i) => i % 32 === 0)) }) + '\n');
  }
});
