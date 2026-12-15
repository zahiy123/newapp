// ============================================================
// liveLink — TWO PHONES LIVE, DURING THE GAME (owner 2026-12-15: "not only after the game from files — both sides of the
// pitch covered in real time")
//
// PURE (the transport is hooks/usePhoneLink.js — a direct phone-to-phone WebRTC channel). The SECONDARY phone runs its
// own detectors + its own automatic pitch lock and sends its PITCH FRAMES (metres, its own drawing, ~10 a second, with
// its lock). The PRIMARY phone:
//   • CLOCK: ping / pong over the channel → the secondary's clock offset (the lowest round trips win, NTP-style) — every
//     remote frame lands on the primary's own clock (no clap needed live; the clap / the sound stays for the after-game
//     analysis)
//   • ORIENTATION: the secondary's frames turned into the primary's pitch (180° for the opposite touch line —
//     cameraFusion.toMaster)
//   • TEAMS: the players both see → do both call the same kit 'A'? a steady disagreement → the secondary's letters swapped
//   • FUSION: its own frame + the secondary's frame of the same moment (≤ windowMs) → one frame for the ONE referee —
//     only when BOTH frames are in the pitch's metres (both phones locked); otherwise its own frame alone
//   • DISCONNECTS: no remote frame for staleMs → "stale", the channel closed → "disconnected"; the primary goes on alone
// ============================================================

import { toMaster, cameraPosition, fuseFrames, swapTeams } from './cameraFusion.js';
import { dist } from './pitch.js';

const r2 = (v) => Math.round(v * 100) / 100;
const pt = (q) => (q ? [r2(q.x), r2(q.y)] : null);

/** A pitch frame → a small message (the camera-track format) and back. */
export function encodeFrame(t, frame, lock) {
  return {
    k: 'f', t: Math.round(t), m: lock | 0, b: pt(frame?.ball),
    p: (frame?.players || []).filter(p => p?.foot).map(p => [r2(p.foot.x), r2(p.foot.y), p.lying ? 1 : 0, p.team || '', p.role === 'gk' || p.role === 'ref' ? p.role : '', (p.crutchTips || []).filter(Boolean).map(pt), (p.stumpTips || []).filter(Boolean).map(pt)]),
  };
}
export function decodeFrame(msg) {
  return {
    t: msg.t, lock: msg.m | 0, ball: msg.b ? { x: msg.b[0], y: msg.b[1] } : null,
    players: (msg.p || []).map(([x, y, lying, team, role, tips, stumps]) => ({ foot: { x, y }, lying: !!lying, team: team || undefined, role: role || 'field', crutchTips: (tips || []).map(([a, b]) => ({ x: a, y: b })), stumpTips: (stumps || []).map(([a, b]) => ({ x: a, y: b })) })),
  };
}

/**
 * The secondary's clock. Each ping: t0 (primary sends) → t1 (secondary's clock when it answers) → t2 (primary receives).
 * offset = t1 − (t0 + t2) / 2 (the remote clock minus the local one); the samples with the SHORTEST round trips are
 * trusted (a delayed packet skews the estimate). toLocal(tRemote) = tRemote − offset.
 */
export function createClockSync({ keep = 30, best = 5 } = {}) {
  const samples = [];
  let offset = null; let rtt = null;
  return {
    add(t0, t1, t2) {
      if (!(t2 >= t0)) return;
      samples.push({ rtt: t2 - t0, off: t1 - (t0 + t2) / 2 });
      if (samples.length > keep) samples.shift();
      const top = [...samples].sort((a, b) => a.rtt - b.rtt).slice(0, best);
      const offs = top.map(s => s.off).sort((a, b) => a - b);
      offset = offs[offs.length >> 1]; rtt = top[0].rtt;
    },
    ready: () => offset != null && samples.length >= 3,
    offset: () => offset, rtt: () => rtt,
    toLocal: (tRemote) => (offset == null ? null : tRemote - offset),
  };
}

/**
 * The primary's side of the live fusion. placement: where the secondary stands (its frames are turned into the
 * primary's pitch); primaryPlacement: where the primary stands.
 */
export function createLiveFusion({ placement = 'far_centre', primaryPlacement = 'near_centre', P, windowMs = 200, staleMs = 1500, keepMs = 4000 } = {}) {
  const buf = [];                        // the secondary's frames, on the PRIMARY's clock, in the primary's pitch
  let lastAt = null;                     // the primary's clock when the last remote frame arrived
  const team = { pairs: [], swapped: false };
  let prevBall = null; let prevT = null;
  const pos1 = cameraPosition(primaryPlacement, P); const pos2 = cameraPosition(placement, P);
  const stats = { received: 0, fused: 0, alone: 0, remoteOnlyBall: 0, latencyMs: null, lastPlayers: 0, lastBall: false, lastLock: null };
  const queue = [];                      // the primary's own frames waiting for the relay's late remote frames (fuseDelayed)

  function teamPairs(a, b) {
    for (const p of a.players) {
      if (!p.team || p.role === 'ref') continue;
      let best = null; let bd = 1.0;
      for (const q of b.players) { const d = dist(p.foot, q.foot); if (q.team && d < bd) { bd = d; best = q; } }
      if (best) team.pairs.push(p.team === best.team ? 1 : 0);
    }
    while (team.pairs.length > 200) team.pairs.shift();
    // the pairs are judged with the CURRENT letters: a steady < 30 % agreement over ≥ 30 pairs → flip the letters (the
    // stored pairs flip with them — they now read as agreement under the new letters)
    if (team.pairs.length >= 30) {
      const agree = team.pairs.reduce((s, v) => s + v, 0) / team.pairs.length;
      if (agree < 0.3) { team.swapped = !team.swapped; team.pairs = team.pairs.map(v => 1 - v); }
    }
  }

  return {
    /** A frame from the secondary (decoded), already on the primary's clock (tLocal); nowLocal = when it arrived. */
    push(frame, tLocal, nowLocal) {
      stats.received += 1; lastAt = nowLocal;
      // THE TRANSFER MONITOR (works with 🔓 / on a CPU too): how late the frames arrive, what they carry
      const lat = Math.max(0, nowLocal - tLocal);
      stats.latencyMs = stats.latencyMs == null ? lat : Math.round(stats.latencyMs * 0.8 + lat * 0.2);
      stats.lastPlayers = (frame.players || []).length; stats.lastBall = !!frame.ball; stats.lastLock = frame.lock;
      const f = { ...toMaster({ ...frame, t: tLocal }, placement, P), lock: frame.lock };
      buf.push(f);
      while (buf.length && nowLocal - buf[0].t > keepMs) buf.shift();
    },
    /** 'none' (never heard) / 'live' / 'stale' (no frame for staleMs — the relay passes its own, longer limit). */
    state(nowLocal, limit = staleMs) { return lastAt == null ? 'none' : nowLocal - lastAt > limit ? 'stale' : 'live'; },
    /** The secondary's latest lock (for the 🔒 / 🔓 of its side). */
    remoteLock() { return buf.length ? buf[buf.length - 1].lock : null; },
    teams: () => ({ swapped: team.swapped, n: team.pairs.length, agree: team.pairs.length ? Math.round((100 * team.pairs.reduce((s, v) => s + v, 0)) / team.pairs.length) : null }),
    stats: () => ({ ...stats }),
    /** The secondary's frame nearest to t (within windowMs), in the primary's pitch (its own letters) — or null. */
    remoteAt(t) {
      let best = null; let bd = windowMs;
      for (const f of buf) { const d = Math.abs(f.t - t); if (d <= bd) { bd = d; best = f; } }
      return best;
    },
    /**
     * The frame for the referee at the primary's moment t: localLocked = the primary is in the pitch's metres. Both
     * locked → fused; else the primary's own frame. Returns { frame, fused, remote }.
     */
    fuse(local, t, localLocked) {
      const remote = localLocked ? this.remoteAt(t) : null;
      if (!remote || !remote.lock) { stats.alone += 1; prevBall = local.ball || prevBall; prevT = t; return { frame: local, fused: false, remote: null }; }
      teamPairs(local, team.swapped ? swapTeams(remote) : remote);
      const aligned = team.swapped ? swapTeams(remote) : remote;
      const f = fuseFrames({ frame: local, pos: pos1 }, { frame: aligned, pos: pos2 }, { prevBall, dtMs: prevT == null ? 100 : t - prevT });
      if (f.src.ball === 2 && !local.ball) stats.remoteOnlyBall += 1;
      stats.fused += 1;
      prevBall = f.ball || prevBall; prevT = t;
      return { frame: { t, ball: f.ball, players: f.players }, fused: true, remote: aligned, src: f.src };
    },
    /**
     * THE RELAY (the frames arrive ~0.5–1.5 s late): the primary's own frame waits delayMs, then is merged with the remote
     * frames that arrived meanwhile. Returns the merged frames now due (in time order — usually one, none at the start).
     */
    fuseDelayed(local, t, localLocked, delayMs = 1500) {
      queue.push({ local, t, localLocked });
      const out = [];
      while (queue.length && queue[0].t <= t - delayMs) { const q = queue.shift(); out.push(this.fuse(q.local, q.t, q.localLocked)); }
      while (queue.length > 200) queue.shift();
      return out;
    },
  };
}
