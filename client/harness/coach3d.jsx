// The 3D coach panel on its own (no login, no camera): the real Coach3DPanel + clipFor with a test trainee.
// /harness/coach3d.html?who=crutches&side=L&ex=shadowKick&size=large
//   who: regular | prosthesis | crutches | wheelchair | arm · ex: a catalog pattern or an analyzer cueKey
// window.__h.set({ who, side, ex }) switches it live (the run script uses it); window.__h.fps = the measured frame rate.
import { createRoot } from 'react-dom/client';
import { useState, useEffect } from 'react';
import Coach3DPanel from '../src/components/Coach3DPanel';
import { clipFor } from '../src/engine/coach3d/clipFor';

const ok = { state: 'ok' };
function limbs(who, side) {
  const leg = side === 'R' ? 'right_leg' : 'left_leg', arm = side === 'R' ? 'right_arm' : 'left_arm';
  if (who === 'crutches') return { left_leg: ok, right_leg: ok, [leg]: { state: 'absent', level: 'below_knee' }, crutches: true };
  if (who === 'prosthesis') return { left_leg: ok, right_leg: ok, [leg]: { state: 'prosthetic', level: 'below_knee' } };
  if (who === 'wheelchair') return { wheelchair: true };
  if (who === 'arm') return { [arm]: { state: 'absent', level: 'below_elbow' } };
  return {};
}
const q = new URLSearchParams(location.search);
const t0 = performance.now();
window.__h = { fps: 0, loadedMs: null, errors: [] };

function App() {
  const [st, setSt] = useState({ who: q.get('who') || 'regular', side: q.get('side') || 'L', ex: q.get('ex') || 'squat' });
  useEffect(() => { window.__h.set = (o) => setSt((s) => ({ ...s, ...o })); }, []);
  const isCat = !st.ex.includes('_') && /^[a-z]+[A-Z]/.test(st.ex) && !st.ex.startsWith('crutch') && !st.ex.startsWith('wc');
  const pick = clipFor(st.ex.includes('|') ? { catalogId: st.ex } : { catalogId: st.ex + '|standard|full|both|s3r10', cueKey: st.ex }, limbs(st.who, st.side));
  window.__h.pick = pick;
  useEffect(() => {   // the frame rate over the last second
    let n = 0, last = performance.now(), raf;
    const loop = () => { n++; const now = performance.now(); if (now - last >= 1000) { window.__h.fps = Math.round(n * 1000 / (now - last)); n = 0; last = now; }
      if (window.__h.loadedMs === null && document.querySelector('canvas')) window.__h.loadedMs = Math.round(now - t0); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop); return () => cancelAnimationFrame(raf);
  }, []);
  void isCat;
  return (
    <div style={{ position: 'relative', width: '100vw', height: '100vh' }}>
      {pick ? <Coach3DPanel pick={pick} isHe size={q.get('size') || 'large'} onError={(e) => window.__h.errors.push(String(e))} />
        : <div style={{ padding: 20 }}>אין קליפ מתאים → הצללית</div>}
      <div id="info" style={{ position: 'absolute', right: 8, top: 8, fontSize: 12, background: '#0008', padding: '4px 8px', borderRadius: 8 }}>
        {st.who} {st.side} · {st.ex} → {pick ? pick.clip : 'Ghost'}
      </div>
    </div>
  );
}
createRoot(document.getElementById('root')).render(<App />);
