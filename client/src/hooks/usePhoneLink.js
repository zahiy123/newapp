// TWO DEVICES LIVE — the connection (owner 2026-12-15).
//   1. DIRECT: a WebRTC data channel, device → device (the frames never touch a server). The one-time handshake (the
//      offer / the answer) is written in the user's own Firestore space users/{uid}/gameLinks/{code} (both devices on
//      the SAME account; the rules already allow it). STUN only.
//   2. THE RELAY (owner 2026-12-15: "the direct link fails between a computer and a phone — add a fallback through the
//      app's server / room"): when the direct link fails, or is not open 15 s after the handshake, or the user asks —
//      the messages go through the app's own Firestore: each side writes its OUTBOX doc (users/{uid}/gameLinks/
//      {code}-p2s / -s2p) about twice a second (the last ~40 messages, each numbered — a listener that skips an update
//      still gets every message); the other side listens. Any network that can open the app can relay. ~2 writes a
//      second while relaying — within Firestore's free daily quota for a test game.
//   THE REASON of a failed direct link is diagnosed from what each side offered (its candidates: a local address, a
//   public one from STUN, an mDNS name) and how far the ICE got — shown on the screen.
// Messages: JSON — 'f' frames, 'ping' / 'pong' (the clock), 'hello' (the role + where the device stands).
import { useCallback, useEffect, useRef, useState } from 'react';
import { db } from '../services/firebase';
import { doc, setDoc, onSnapshot, serverTimestamp } from 'firebase/firestore';

const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];
export const newLinkCode = () => String(Math.floor(100000 + Math.random() * 900000));
const DIRECT_TIMEOUT = 15000;     // ms after the handshake — not open → the relay
const ANSWER_TIMEOUT = 45000;     // ms — the other device never answered
const RELAY_FLUSH = 500;          // ms between two relay writes
const RELAY_KEEP = 40;            // messages kept in an outbox doc

// a doc to write and to watch: Firestore (the app) — or a BroadcastChannel between two tabs (the local test harness
// only: window.__LINK_SIGNAL = 'broadcast')
function channelDoc(uid, name) {
  if (typeof window !== 'undefined' && window.__LINK_SIGNAL === 'broadcast') {
    const ch = new BroadcastChannel(`gamelink-${name}`);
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
  const ref = doc(db, 'users', uid, 'gameLinks', name);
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

/** What a description offers: { host, mdns, srflx, relay } — the candidate kinds in its SDP. */
export function candidateKinds(sdp) {
  const k = { host: 0, mdns: 0, srflx: 0, relay: 0 };
  for (const line of String(sdp || '').split('\n')) {
    if (!line.startsWith('a=candidate:')) continue;
    const typ = (line.match(/ typ (\w+)/) || [])[1];
    if (typ === 'host') { if (/\.local /.test(line)) k.mdns += 1; else k.host += 1; } else if (typ === 'srflx' || typ === 'prflx') k.srflx += 1; else if (typ === 'relay') k.relay += 1;
  }
  return k;
}

/** The likely reason of a failed direct link, in plain words (Hebrew), from both sides' candidates + how far it got. */
export function failureReason({ local, remote, answered, iceState }) {
  if (!answered) return 'המכשיר השני לא ענה — בדוק שהקוד נכון, ששני המכשירים מחוברים לאותו חשבון, ושבמכשיר השני נבחר "משני" ונלחץ "המשך"';
  if (local && !local.srflx) return 'המכשיר הזה לא קיבל כתובת ציבורית (שרת STUN חסום — חומת אש / VPN / רשת ארגונית): חיבור ישיר אפשרי רק באותה רשת מקומית';
  if (remote && !remote.srflx) return 'המכשיר השני לא קיבל כתובת ציבורית (רשת חסומה / VPN / חיסכון נתונים): חיבור ישיר אפשרי רק באותה רשת מקומית';
  if (local && remote && !local.host && !remote.host && (local.mdns || remote.mdns)) return 'הכתובות המקומיות מוסתרות (mDNS של הדפדפן) והרשת לא מאפשרת חיבור דרך הכתובת הציבורית (NAT סימטרי / חומת אש / בידוד לקוחות ב-Wi-Fi)';
  return `לשני המכשירים יש כתובת ציבורית, אבל הרשת חוסמת חיבור ישיר ביניהם (NAT סימטרי של ספק סלולרי / חומת אש / בידוד לקוחות ב-Wi-Fi)${iceState ? ` — שלב החיבור האחרון: ${iceState}` : ''}`;
}

/**
 * role: 'primary' | 'secondary'. Returns { status, transport, error, reason, diag, send(obj), onMessage (a ref), reconnect(), useRelay() }.
 * status: 'idle' | 'waiting' | 'connecting' | 'connected' | 'disconnected' | 'failed'; transport: 'direct' | 'relay' | null.
 */
export function usePhoneLink({ enabled, role, code, uid }) {
  const [status, setStatus] = useState('idle');
  const [transport, setTransport] = useState(null);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [diag, setDiag] = useState(null);
  const [gen, setGen] = useState(0);
  const dcRef = useRef(null);
  const relayRef = useRef(null);              // { out: [], timer, mine, theirs } while relaying; { manual } before
  const onMessage = useRef(null);
  const counter = useRef(0);

  useEffect(() => {
    if (!enabled || !code || !uid || typeof RTCPeerConnection === 'undefined') return undefined;
    let alive = true;
    const sig = channelDoc(uid, code);
    // (the test harness only: window.__LINK_NO_DIRECT blocks every direct path — the real failure → reason → relay path)
    const pc = new RTCPeerConnection(typeof window !== 'undefined' && window.__LINK_NO_DIRECT ? { iceServers: [], iceTransportPolicy: 'relay' } : { iceServers: ICE });
    const timers = [];
    const later = (fn, ms) => { const id = setTimeout(() => alive && fn(), ms); timers.push(id); return id; };
    const info = { started: Date.now(), steps: [], local: null, remote: null, answered: false, iceState: null };
    const step = (s) => { info.steps.push(`${((Date.now() - info.started) / 1000).toFixed(1)}s ${s}`); if (alive) setDiag({ ...info, steps: [...info.steps] }); };
    let relaying = false; let directTimer = null;
    const unwatch = [];

    // THE RELAY — both sides switch when either writes relay: true in the handshake doc
    const startRelay = (why, reasonText = '') => {
      if (relaying || !alive) return;
      relaying = true; clearTimeout(directTimer);
      step(`מעבר לחיבור דרך השרת (${why})`);
      try { dcRef.current?.close(); } catch { /* closed */ }
      try { pc.close(); } catch { /* closed */ }
      dcRef.current = null;
      setTransport('relay'); setStatus('connecting');
      const mine = channelDoc(uid, `${code}-${role === 'primary' ? 'p2s' : 's2p'}`);
      const theirs = channelDoc(uid, `${code}-${role === 'primary' ? 's2p' : 'p2s'}`);
      const r = { out: [], mine, theirs, lastWrite: 0 };
      relayRef.current = r;
      let lastSeen = -1; let heard = false;
      unwatch.push(theirs.watch((d) => {
        if (!alive || !Array.isArray(d?.msgs)) return;
        if (!heard) { heard = true; setStatus('connected'); setError(''); step('החיבור דרך השרת פעיל'); }
        for (const m of d.msgs) if (m.i > lastSeen) { lastSeen = m.i; try { onMessage.current?.(m.m); } catch { /* a bad message */ } }
      }));
      let sent = -2;
      const flush = () => {
        if (!alive) return;
        const last = r.out.length ? r.out[r.out.length - 1].i : -1;
        // a write only when there is something new (+ an "I am here" every ~3 s)
        if (last !== sent || Date.now() - r.lastWrite > 3000) { sent = last; r.lastWrite = Date.now(); mine.write({ msgs: r.out.slice(-RELAY_KEEP) }).catch(() => {}); }
      };
      r.timer = setInterval(flush, RELAY_FLUSH);
      flush();
      sig.write({ relay: true, ...(reasonText ? { why: reasonText } : {}) }).catch(() => {});
    };

    const wire = (dc) => {
      dcRef.current = dc;
      dc.onopen = () => { if (alive && !relaying) { clearTimeout(directTimer); setTransport('direct'); setStatus('connected'); setError(''); setReason(''); step('חיבור ישיר פתוח'); } };
      dc.onclose = () => { if (alive && !relaying) { setStatus('disconnected'); step('החיבור הישיר נסגר'); } };
      dc.onmessage = (e) => { try { onMessage.current?.(JSON.parse(e.data)); } catch { /* a bad message */ } };
    };
    const directFailed = (why) => {
      if (relaying || !alive) return;
      const text = failureReason(info);
      setReason(text); step(`החיבור הישיר נכשל: ${why}`);
      startRelay('החיבור הישיר נכשל', text);
    };
    pc.oniceconnectionstatechange = () => { info.iceState = pc.iceConnectionState; step(`ICE: ${pc.iceConnectionState}`); if (pc.iceConnectionState === 'failed') directFailed('ICE failed'); };
    pc.onconnectionstatechange = () => {
      if (!alive || relaying) return;
      const s = pc.connectionState;
      if (s === 'failed') directFailed('connection failed');
      if (s === 'disconnected') later(() => { if (!relaying && pc.connectionState !== 'connected') { setStatus('disconnected'); step('החיבור הישיר התנתק'); } }, 2500);
    };
    // the other side switched to the relay (its direct link failed, or its user pressed the button)
    unwatch.push(sig.watch((d) => {
      if (d?.relay && !relaying) startRelay('המכשיר השני עבר לשרת');
      if (d?.why && alive) setReason((r) => r || `(לפי המכשיר השני) ${d.why}`);     // the other side's diagnosis
    }));
    relayRef.current = { manual: () => startRelay('נבחר ידנית') };
    if (typeof window !== 'undefined' && window.__LINK_FORCE_RELAY) later(() => startRelay('נבחר ידנית'), 50);

    (async () => {
      try {
        if (role === 'primary') {
          setStatus('waiting');
          wire(pc.createDataChannel('game', { ordered: false, maxRetransmits: 0 }));
          await pc.setLocalDescription(await pc.createOffer());
          const offer = await gathered(pc);
          if (!alive || relaying) return;
          info.local = candidateKinds(offer.sdp); step(`ההצעה נשלחה (כתובות: מקומית ${info.local.host}, מוסתרת ${info.local.mdns}, ציבורית ${info.local.srflx})`);
          const id = `${Date.now()}`;
          await sig.write({ offer: { type: offer.type, sdp: offer.sdp, id }, answer: null, relay: false });
          later(() => { if (!info.answered && !relaying) { setReason(failureReason(info)); setStatus('failed'); step('אין תשובה מהמכשיר השני'); } }, ANSWER_TIMEOUT);
          unwatch.push(sig.watch(async (d) => {
            if (!alive || relaying || !d?.answer || d.answer.for !== id || pc.currentRemoteDescription) return;
            info.answered = true; info.remote = candidateKinds(d.answer.sdp);
            step(`התקבלה תשובה (כתובות: מקומית ${info.remote.host}, מוסתרת ${info.remote.mdns}, ציבורית ${info.remote.srflx})`);
            setStatus('connecting');
            await pc.setRemoteDescription({ type: d.answer.type, sdp: d.answer.sdp });
            directTimer = later(() => { if (pc.connectionState !== 'connected') directFailed(`לא נפתח תוך ${DIRECT_TIMEOUT / 1000} ש׳`); }, DIRECT_TIMEOUT);
          }));
        } else {
          setStatus('connecting');
          pc.ondatachannel = (e) => wire(e.channel);
          let answered = null;
          unwatch.push(sig.watch(async (d) => {
            if (!alive || relaying || !d?.offer || d.offer.id === answered) return;
            answered = d.offer.id; info.answered = true; info.remote = candidateKinds(d.offer.sdp);
            step(`התקבלה הצעה (כתובות: מקומית ${info.remote.host}, מוסתרת ${info.remote.mdns}, ציבורית ${info.remote.srflx})`);
            await pc.setRemoteDescription({ type: d.offer.type, sdp: d.offer.sdp });
            await pc.setLocalDescription(await pc.createAnswer());
            const ans = await gathered(pc);
            if (!alive || relaying) return;
            info.local = candidateKinds(ans.sdp); step(`התשובה נשלחה (כתובות: מקומית ${info.local.host}, מוסתרת ${info.local.mdns}, ציבורית ${info.local.srflx})`);
            await sig.write({ answer: { type: ans.type, sdp: ans.sdp, for: d.offer.id } });
            directTimer = later(() => { if (pc.connectionState !== 'connected') directFailed(`לא נפתח תוך ${DIRECT_TIMEOUT / 1000} ש׳`); }, DIRECT_TIMEOUT);
          }));
          later(() => { if (!info.answered && !relaying) { setReason('לא נמצא מכשיר ראשי עם הקוד הזה — בדוק את הקוד ושהמכשיר הראשי באותו חשבון ועבר את שלב ההגדרה'); step('אין הצעה מהמכשיר הראשי'); } }, ANSWER_TIMEOUT);
        }
      } catch (e) { if (alive) { setError(`החיבור הישיר נכשל: ${e?.message || e}`); startRelay('שגיאה בחיבור הישיר'); } }
    })();

    return () => {
      alive = false; timers.forEach(clearTimeout); clearTimeout(directTimer); unwatch.forEach(u => u?.());
      const r = relayRef.current; if (r?.timer) clearInterval(r.timer); r?.mine?.close?.(); r?.theirs?.close?.();
      sig.close(); try { dcRef.current?.close(); } catch { /* closed */ } try { pc.close(); } catch { /* closed */ }
      dcRef.current = null; relayRef.current = null;
    };
  }, [enabled, role, code, uid, gen]);

  const send = useCallback((obj) => {
    const r = relayRef.current;
    if (r?.out) {                                                     // the relay: into the outbox (written ~2 a second)
      counter.current += 1;
      r.out.push({ i: counter.current, m: obj });
      if (r.out.length > RELAY_KEEP * 2) r.out.splice(0, r.out.length - RELAY_KEEP);
      return true;
    }
    const dc = dcRef.current;
    if (!dc || dc.readyState !== 'open') return false;
    if (obj.k === 'f' && dc.bufferedAmount > 64 * 1024) return false;  // a congested channel: drop (a late frame is useless)
    try { dc.send(JSON.stringify(obj)); return true; } catch { return false; }
  }, []);
  const reconnect = useCallback(() => { setStatus('idle'); setTransport(null); setError(''); setReason(''); setDiag(null); setGen(g => g + 1); }, []);
  const useRelay = useCallback(() => { relayRef.current?.manual?.(); }, []);
  const unsupported = enabled && typeof RTCPeerConnection === 'undefined';
  return { status: unsupported ? 'failed' : status, transport, error: unsupported ? 'הדפדפן לא תומך בחיבור ישיר' : error, reason, diag, send, onMessage, reconnect, useRelay };
}
