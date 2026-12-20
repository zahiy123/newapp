// CO-TRAINING (Stage 6.5) — the two trainees' LIVE LINK: the camera's video + a data channel (the session's events,
// the coach's captions / joint lines, the skeleton points, the clock pings), device to device (WebRTC — encrypted,
// nothing stored, nothing on a server). The community's OWN link (game mode's link is not touched or reused).
// The one-time handshake: the community collection communityCoSessions/{code} (the rules: only two ACCEPTED friends)
// — or a BroadcastChannel between two tabs (the local test harness only: window.__LINK_SIGNAL = 'broadcast').
// v1: STUN only — the same Wi-Fi / a hotspot is the reliable way (the screen says so on a failure); a video relay
// (TURN) is a numbers-based decision of the plan (COMMUNITY_PLAN §4.3).
import { useCallback, useEffect, useRef, useState } from 'react';
import { db } from '../../services/firebase';
import { doc, setDoc, onSnapshot, serverTimestamp } from 'firebase/firestore';

const ICE = [{ urls: 'stun:stun.l.google.com:19302' }];
export const newSessionCode = () => String(Math.floor(100000 + Math.random() * 900000));

function signal(code) {
  if (typeof window !== 'undefined' && window.__LINK_SIGNAL === 'broadcast') {
    const ch = new BroadcastChannel(`cotrain-${code}`); const state = {}; const subs = new Set();
    ch.onmessage = (e) => { if (e.data?.__sync) { if (Object.keys(state).length) ch.postMessage(state); return; } Object.assign(state, e.data); subs.forEach(f => f({ ...state })); };
    return { write: async (d) => { Object.assign(state, d); ch.postMessage(d); }, watch: (cb) => { subs.add(cb); ch.postMessage({ __sync: 1 }); return () => subs.delete(cb); }, close: () => ch.close() };
  }
  const ref = doc(db, 'communityCoSessions', code);
  return { write: (d) => setDoc(ref, { ...d, at: serverTimestamp() }, { merge: true }), watch: (cb) => onSnapshot(ref, (s) => cb(s.exists() ? s.data() : {}), () => {}), close: () => {} };
}
const gathered = (pc) => new Promise((res) => {
  if (pc.iceGatheringState === 'complete') { res(pc.localDescription); return; }
  const t = setTimeout(() => res(pc.localDescription), 3000);
  pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(pc.localDescription); } });
});

/**
 * role: 'leader' (opens the session for a friend) | 'partner' (joins with the code). stream: MY camera stream.
 * Returns { status, error, remoteStream, send, onMessage (a ref), setVideoParams, replaceVideoTrack, stats() }.
 */
export function useCoLink({ enabled, role, code, me, partner, stream, onMessageRef }) {
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState('');
  const [remoteStream, setRemoteStream] = useState(null);
  const pcRef = useRef(null); const dcRef = useRef(null); const senderRef = useRef(null);
  const ownHandler = useRef(null);
  const onMessage = onMessageRef || ownHandler;

  useEffect(() => {
    if (!enabled || !code || !stream || typeof RTCPeerConnection === 'undefined') return undefined;
    let alive = true;
    const sig = signal(code);
    const pc = new RTCPeerConnection({ iceServers: ICE }); pcRef.current = pc;
    const track = stream.getVideoTracks()[0];
    if (track) senderRef.current = pc.addTrack(track, stream);
    pc.ontrack = (e) => { if (alive) setRemoteStream(e.streams[0] || new MediaStream([e.track])); };
    const wire = (dc) => {
      dcRef.current = dc;
      dc.onopen = () => { if (alive) { setStatus('connected'); setError(''); } };
      dc.onclose = () => { if (alive) setStatus('disconnected'); };
      dc.onmessage = (e) => { try { onMessage.current?.(JSON.parse(e.data)); } catch { /* a bad message */ } };
    };
    pc.onconnectionstatechange = () => {
      if (!alive) return;
      if (pc.connectionState === 'failed') { setStatus('failed'); setError('החיבור הישיר נכשל — חברו את שני המכשירים לאותה רשת Wi-Fi או לנקודה חמה (Hotspot) של אחד מהם'); }
      if (pc.connectionState === 'disconnected') setStatus('disconnected');
    };
    let unwatch = null;
    (async () => {
      try {
        if (role === 'leader') {
          setStatus('waiting');
          wire(pc.createDataChannel('cotrain', { ordered: true }));
          await pc.setLocalDescription(await pc.createOffer());
          const offer = await gathered(pc); if (!alive) return;
          const id = `${Date.now()}`;
          await sig.write({ leader: me, partner, offer: { type: offer.type, sdp: offer.sdp, id }, answer: null });
          unwatch = sig.watch(async (d) => { if (alive && d?.answer?.for === id && !pc.currentRemoteDescription) { setStatus('connecting'); await pc.setRemoteDescription({ type: d.answer.type, sdp: d.answer.sdp }); } });
        } else {
          setStatus('connecting');
          pc.ondatachannel = (e) => wire(e.channel);
          let answered = null;
          unwatch = sig.watch(async (d) => {
            if (!alive || !d?.offer || d.offer.id === answered) return;
            answered = d.offer.id;
            await pc.setRemoteDescription({ type: d.offer.type, sdp: d.offer.sdp });
            await pc.setLocalDescription(await pc.createAnswer());
            const ans = await gathered(pc);
            if (alive) await sig.write({ answer: { type: ans.type, sdp: ans.sdp, for: d.offer.id } });
          });
        }
      } catch (e) { if (alive) { setStatus('failed'); setError(`החיבור נכשל: ${e?.message || e}`); } }
    })();
    return () => { alive = false; unwatch?.(); sig.close(); try { dcRef.current?.close(); } catch { /* closed */ } pc.close(); pcRef.current = null; dcRef.current = null; senderRef.current = null; };
  }, [enabled, role, code, me, partner, stream, onMessage]);

  const send = useCallback((obj) => {
    const dc = dcRef.current;
    if (!dc || dc.readyState !== 'open') return false;
    try { dc.send(JSON.stringify(obj)); return true; } catch { return false; }
  }, []);
  /** Apply a quality step to the outgoing video (bitrate / size / frame rate). */
  const setVideoParams = useCallback(async ({ maxBitrate, scaleResolutionDownBy, maxFramerate }) => {
    const s = senderRef.current; if (!s?.getParameters) return;
    const p = s.getParameters(); if (!p.encodings?.length) p.encodings = [{}];
    Object.assign(p.encodings[0], { maxBitrate, scaleResolutionDownBy, maxFramerate });
    try { await s.setParameters(p); } catch { /* not supported here */ }
  }, []);
  /** Send another track instead of the camera (the "pause" / "hidden" card), or the camera back. */
  const replaceVideoTrack = useCallback(async (track) => { try { await senderRef.current?.replaceTrack(track); } catch { /* closed */ } }, []);
  /** The outgoing video's loss (%), for the quality ladder. */
  const stats = useCallback(async () => {
    const pc = pcRef.current; if (!pc) return null;
    let lost = 0; let sent = 0;
    (await pc.getStats()).forEach(r => { if (r.type === 'remote-inbound-rtp' && r.kind === 'video') { lost = r.packetsLost || 0; } if (r.type === 'outbound-rtp' && r.kind === 'video') sent = r.packetsSent || 0; });
    return { lossPct: sent ? Math.round((100 * lost) / sent) : 0 };
  }, []);
  return { status, error, remoteStream, send, onMessage, setVideoParams, replaceVideoTrack, stats };
}
