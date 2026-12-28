// The 3D coach — a feature flag, OFF by default (owner 2026-12-28: a candidate behind a switch; the Ghost stays
// the default and the fallback). On only when one of these says so, on THIS device:
//   ?coach3d=1 in the address (remembered on the device; ?coach3d=0 switches it off again)
//   localStorage 'coach3d' === '1'
//   the build variable VITE_COACH3D === '1' (never set in production unless the owner decides)
export function coach3dEnabled() {
  try {
    const q = new URLSearchParams(window.location.search).get('coach3d');
    if (q === '1') window.localStorage.setItem('coach3d', '1');
    if (q === '0') window.localStorage.removeItem('coach3d');
    if (window.localStorage.getItem('coach3d') === '1') return true;
  } catch { /* no storage (private mode) → the env flag only */ }
  try { return import.meta.env?.VITE_COACH3D === '1'; } catch { return false; }
}
