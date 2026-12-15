// TWO PHONES LIVE — the connection (owner 2026-12-15). A DIRECT phone-to-phone channel (WebRTC data channel: the frames
// go phone → phone, no server in the middle, zero cost). The one-time HANDSHAKE (the offer / the answer) is written in
// the user's own Firestore space — users/{uid}/gameLinks/{code} (the rules already allow it; both phones logged in to
// the SAME account) — 2 writes per connection. STUN only (Google's public server): on the same Wi-Fi / one phone's
// HOTSPOT the link always works; across two mobile networks a strict carrier NAT can block a direct link (no TURN relay
// — it would cost money) → the screen says so and suggests the hotspot.
// The messages: JSON strings — 'f' frames (unordered, no retransmit: a late frame is useless), 'ping' / 'pong' (the
// clock), 'hello' (the role + where the phone stands).
import { useCallback, useEffect, useRef, useState } from 'react';
import { db } from '../services/firebase';
import { doc, setDoc, onSnapshot, serverTimestamp } from 'firebase/firestore';

const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];
export const newLinkCode = () => String(Math.floor(100000 + Math.random() * 900000));

// the signalling transport: Firestore (the app) — or a BroadcastChannel between two tabs (the local test harness only:
// window.__LINK_SIGNAL = 'broadcast')
function signalling(uid, code) {
  if (typeof window !== 'undefined' && window.__LINK_SIGNAL === 'broadcast') {
    const ch = new BroadcastChannel(`gamelink-${code}`);
    const state = {};
    const subs = new Set();
    ch.onmessage = (e) => {
      if (e.data?.__sync) { if (Object.keys(state).length) ch.postMessage(state); return; }   // a late tab asks for the state
      Object.assign(state, e.data); subs.forEach(f => f({ ...state }));
    };
    return {
      write: async (data) => { Object.assign(state, data); ch.postMessage(data); },
      watch: (cb) => { subs.add(cb); if (Object.keys(state).length) cb({ ...state }); ch.postMessage({ __sync: 1 }); return () => subs.delete(cb); },
      close: () => ch.close(),
    };
  }
  const ref = doc(db, 'users', uid, 'gameLinks', code);
  return {
    write: (data) => setDoc(ref, { ...data, at: serverTimestamp() }, { merge: true }),
    watch: (cb) => onSnapshot(ref, (s) => cb(s.exists() ? s.data() : {}), () => {}),
    close: () => {},
  };
}

// the full local description once the ICE gathering is done (or after 3 s with what was found) — one write, no trickle
function gathered(pc) {
  return new Promise((resolve) => {
    if (pc.iceGatheringState === 'complete') { resolve(pc.localDescription); return; }
    const done = () => { pc.removeEventListener('icegatheringstatechange', check); resolve(pc.localDescription); };
    const check = () => { if (pc.iceGatheringState === 'complete') done(); };
    pc.addEventListener('icegatheringstatechange', check);
    setTimeout(done, 3000);
  });
}

/**
 * role: 'primary' (creates the code, merges, runs the referee) | 'secondary' (joins with the code, sends its frames).
 * Returns { status, error, send(obj), onMessage (a ref: set .current = fn), reconnect() }.
 * status: 'idle' | 'waiting' (the primary waits for the other phone) | 'connecting' | 'connected' | 'disconnected' | 'failed'
 */
export function usePhoneLink({ enabled, role, code, uid }) {
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState('');
  const [gen, setGen] = useState(0);
  const pcRef = useRef(null); const dcRef = useRef(null);
  const onMessage = useRef(null);

  useEffect(() => {
    if (!enabled || !code || !uid || typeof RTCPeerConnection === 'undefined') return undefined;
    let alive = true;
    const sig = signalling(uid, code);
    const pc = new RTCPeerConnection({ iceServers: ICE });
    pcRef.current = pc;
    let unwatch = null; let failTimer = null;
    const wire = (dc) => {
      dcRef.current = dc;
      dc.onopen = () => { if (alive) { setStatus('connected'); setError(''); } };
      dc.onclose = () => { if (alive) setStatus('disconnected'); };
      dc.onmessage = (e) => { try { onMessage.current?.(JSON.parse(e.data)); } catch { /* a bad message */ } };
    };
    pc.onconnectionstatechange = () => {
      if (!alive) return;
      const s = pc.connectionState;
      if (s === 'disconnected') { clearTimeout(failTimer); failTimer = setTimeout(() => alive && pc.connectionState !== 'connected' && setStatus('disconnected'), 2000); }
      if (s === 'failed') { setStatus('failed'); setError('החיבור הישיר נכשל — חבר את שני הטלפונים לאותה רשת Wi-Fi או לנקודה חמה (Hotspot) של אחד מהם, ולחץ "התחבר מחדש"'); }
      if (s === 'connected') clearTimeout(failTimer);
    };
    (async () => {
      try {
        if (role === 'primary') {
          setStatus('waiting');
          wire(pc.createDataChannel('game', { ordered: false, maxRetransmits: 0 }));
          await pc.setLocalDescription(await pc.createOffer());
          const offer = await gathered(pc);
          if (!alive) return;
          const id = `${Date.now()}`;
          await sig.write({ offer: { type: offer.type, sdp: offer.sdp, id }, answer: null });
          unwatch = sig.watch(async (d) => {
            if (!alive || !d?.answer || d.answer.for !== id || pc.currentRemoteDescription) return;
            setStatus('connecting');
            await pc.setRemoteDescription({ type: d.answer.type, sdp: d.answer.sdp });
          });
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
    return () => { alive = false; clearTimeout(failTimer); unwatch?.(); sig.close(); try { dcRef.current?.close(); } catch { /* closed */ } pc.close(); pcRef.current = null; dcRef.current = null; };
  }, [enabled, role, code, uid, gen]);

  const send = useCallback((obj) => {
    const dc = dcRef.current;
    if (!dc || dc.readyState !== 'open') return false;
    // a congested channel: drop frames rather than queue them (a late frame is useless)
    if (obj.k === 'f' && dc.bufferedAmount > 64 * 1024) return false;
    try { dc.send(JSON.stringify(obj)); return true; } catch { return false; }
  }, []);
  const reconnect = useCallback(() => { setStatus('idle'); setError(''); setGen(g => g + 1); }, []);
  const unsupported = enabled && typeof RTCPeerConnection === 'undefined';
  return { status: unsupported ? 'failed' : status, error: unsupported ? 'הדפדפן לא תומך בחיבור ישיר בין טלפונים' : error, send, onMessage, reconnect };
}
