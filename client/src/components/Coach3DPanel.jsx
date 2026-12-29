// Coach3DPanel — the 3D coach (Blender → coach.glb) in the demo panel's place. A CANDIDATE behind a flag
// (engine/coach3d/flag.js, OFF by default): the Ghost (WarmupGhostPanel) stays the default and the fallback —
// any failure (no WebGL, the model does not load, no clip) calls onError and the screen goes back to the Ghost.
// The rendering is the preview's (coach_preview/page.html): the stump / prosthesis / arm stump, the rigid
// crutches of the crutch clips, the wheelchair that follows the coach, the sport ball. three.js is loaded
// only when the panel is shown (a separate chunk; the Ghost path does not load it).
import { useEffect, useRef } from 'react';
import IDX from '../engine/coach3d/clipIndex.json';

const MODEL_URL = '/models/coach3d/coach.glb';
let modelPromise = null;          // one download per session (shared by every panel)

export default function Coach3DPanel({ pick, isHe, placement = 'middle', label = null, size = 'small', onError }) {
  const large = size === 'large';
  const boxRef = useRef(null);
  const apiRef = useRef(null);
  const errRef = useRef(onError); errRef.current = onError;

  // the scene: once per mount
  useEffect(() => {
    let disposed = false, raf = 0, renderer = null;
    (async () => {
      try {
        const THREE = await import('three');
        const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
        const { RoomEnvironment } = await import('three/examples/jsm/environments/RoomEnvironment.js');
        const SkeletonUtils = await import('three/examples/jsm/utils/SkeletonUtils.js');
        if (disposed) return;
        const box = boxRef.current;
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        box.appendChild(renderer.domElement);
        Object.assign(renderer.domElement.style, { width: '100%', height: '100%', display: 'block' });
        const scene = new THREE.Scene();
        scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
        scene.add(new THREE.HemisphereLight(0xdbe8ff, 0x1a2333, 0.6));
        const sun = new THREE.DirectionalLight(0xfff1e2, 1.45); sun.position.set(2.5, 5, 3.5); scene.add(sun);
        const fillL = new THREE.DirectionalLight(0xd6e4ff, 0.45); fillL.position.set(-3, 2.5, 2); scene.add(fillL);
        const rimL = new THREE.DirectionalLight(0xffffff, 0.8); rimL.position.set(0, 3, -4); scene.add(rimL);
        const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
        if (!modelPromise) modelPromise = new Promise((res, rej) => new GLTFLoader().load(MODEL_URL, res, undefined, rej));
        const g = await modelPromise;
        if (disposed) return;
        const model = SkeletonUtils.clone(g.scene);   // a clone per panel, skinning kept (a plain clone breaks the skin binding)
        scene.add(model);
        const A = { left: new THREE.Vector3(...IDX.axes.left), fwd: new THREE.Vector3(...IDX.axes.forward), up: new THREE.Vector3(...IDX.axes.up) };
        const sfx = (side) => IDX.sides[side];
        const D = { exercises: IDX.exercises };
        const S = { ex: null, who: 'regular', side: null };
        const bones = {}, rest = {}, meshes = {}, clips = {};
        model.traverse(o => {
        if (o.isMesh && o.material && o.material.isMeshStandardMaterial) {   // MPFB exports every material as BLEND → sorting garbage
          const cut = /short0|hair|eyebrow|eyelash/i.test(o.name);
          o.material.transparent = false; o.material.depthWrite = true; o.material.alphaTest = cut ? 0.5 : 0; o.material.needsUpdate = true;
        }
        });
        model.traverse(o => { if (o.isBone) bones[o.name] = o; if (o.isMesh || /^Coach_Crutch_[LR]$/.test(o.name)) meshes[o.name] = o; if (/^Coach_HipBall_/.test(o.name)) o.visible = false; });
        // the look (stage 1): skin, cloth, eyes and hair as physical materials — soft, not plastic (the textures are MakeHuman's own)
        function upgradeMaterials(root) {
          root.traverse(o => {
            if (!o.isMesh || !o.material || !o.material.isMeshStandardMaterial || /Crutch/.test(o.name)) return;
            const m = o.material, n = o.name;
            if (/male_generic|body/i.test(n)) {          // skin: a warm sheen + a soft specular (light scattering, roughly)
              o.material = new THREE.MeshPhysicalMaterial({ map: m.map, normalMap: m.normalMap || null, roughness: 0.6, metalness: 0,
                sheen: 0.4, sheenRoughness: 0.55, sheenColor: new THREE.Color(0.95, 0.55, 0.45), specularIntensity: 0.35,
                clearcoat: 0.05, clearcoatRoughness: 0.55, envMapIntensity: 0.55 });
            } else if (/suit/i.test(n)) {                // cotton + denim: matte, the folds stronger, a fabric sheen
              o.material = new THREE.MeshPhysicalMaterial({ map: m.map, normalMap: m.normalMap || null, normalScale: new THREE.Vector2(1.4, 1.4),
                roughness: 0.9, metalness: 0, sheen: 0.6, sheenRoughness: 0.8, sheenColor: new THREE.Color(0.85, 0.88, 0.95), envMapIntensity: 0.45 });
            } else if (/low-poly|eye/i.test(n)) { m.roughness = 0.12; m.envMapIntensity = 0.9; }   // wet eyes
            else if (/short0|hair|eyebrow/i.test(n)) { m.roughness = 0.65; m.envMapIntensity = 0.35; }
            else if (/shoes/i.test(n)) { m.roughness = 0.5; }
            o.material.needsUpdate = true;
          });
        }
        upgradeMaterials(model);
        model.updateMatrixWorld(true);
        for (const [n, b] of Object.entries(bones)) rest[n] = { q: b.quaternion.clone(), p: b.position.clone(), worldQ: b.getWorldQuaternion(new THREE.Quaternion()) };
        for (const s of ['L', 'R']) for (const [limb, child] of [['Shin_', 'Foot_'], ['Forearm_', 'Socket_Crutch_']]) {
          const c = bones[child + s]; if (!c) continue; const f = c.position; const a = [Math.abs(f.x), Math.abs(f.y), Math.abs(f.z)]; rest[limb + s].axis = a.indexOf(Math.max(...a));
        }
        for (const c of g.animations) clips[c.name] = c;
        const mixer = new THREE.AnimationMixer(model);
        const yaw = Math.atan2(A.fwd.x, A.fwd.z);
        const metal = new THREE.MeshStandardMaterial({ color: 0xb8c0cc, metalness: .8, roughness: .3 });
        const grey = new THREE.MeshStandardMaterial({ color: 0x8b95a3, metalness: .7, roughness: .35 });
        // the wheelchair (follows the coach's root)
        const chair = new THREE.Group();
        { const m = new THREE.MeshStandardMaterial({ color: 0x2b3447, roughness: .6, metalness: .3 });
          const seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.05, 0.44), m); seat.position.set(0, 0.47, 0.05); chair.add(seat);
          const back = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.45, 0.04), m); back.position.set(0, 0.72, -0.17); chair.add(back);
          for (const x of [-0.29, 0.29]) { const w = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.025, 12, 48), metal); w.rotation.y = Math.PI / 2; w.position.set(x, 0.3, -0.02); chair.add(w); }
          chair.visible = false; scene.add(chair); }
        const prosMat = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, metalness: .75, roughness: .3 });
        const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1, 12), prosMat); pylon.visible = false; scene.add(pylon);
        const socketCup = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.045, 0.12, 16), new THREE.MeshStandardMaterial({ color: 0x3a4250, roughness: .6 })); socketCup.visible = false; scene.add(socketCup);
        const pFoot = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, 0.24), new THREE.MeshStandardMaterial({ color: 0x2b3140, roughness: .7 })); pFoot.visible = false; scene.add(pFoot);
        function prosthesis(side) {   // the leg is already a stump; the pylon goes from the stump end to the real ankle (measured before the stump)
          const on = !!side; pylon.visible = socketCup.visible = pFoot.visible = on; if (!on) return;
          const b = sfx(side), ankle = prosAnkle, end = bones['Foot_' + b].getWorldPosition(new THREE.Vector3());
          const up = new THREE.Vector3(0, 1, 0), dir = end.clone().sub(ankle), len = dir.length();
          pylon.position.copy(end).add(ankle).multiplyScalar(0.5); pylon.scale.set(1, len, 1); pylon.quaternion.setFromUnitVectors(up, dir.normalize());
          socketCup.position.copy(end); socketCup.quaternion.copy(pylon.quaternion);
          const yawQ = bones.Root.getWorldQuaternion(new THREE.Quaternion()).multiply(rest.Root.worldQ.clone().invert());
          pFoot.position.copy(ankle).addScaledVector(A.fwd.clone().applyQuaternion(yawQ), 0.06).setY(Math.max(0.025, ankle.y - 0.04));
          pFoot.rotation.set(0, Math.atan2(A.fwd.x, A.fwd.z) + new THREE.Euler().setFromQuaternion(yawQ, 'YXZ').y, 0);
        }
        let prosAnkle = new THREE.Vector3();
        // the grip: in a crutch clip the fingers wrap the handle (MPFB finger bones; curled about their own X axis), thumb across
        const FINGER_CURL = { '01': 58, '02': 72, '03': 52 }, THUMB_CURL = { '01': 18, '02': 32, '03': 30 };
        const RELAX_CURL = { '01': 16, '02': 22, '03': 16 }, RELAX_THUMB = { '01': 8, '02': 12, '03': 10 };   // a relaxed hand at rest
        let fingerNames = null;
        function grip(on) {
          if (!fingerNames) fingerNames = Object.keys(bones).filter(n => /^(index|middle|ring|pinky|thumb)_0[123]_[lr]$/.test(n));
          for (const n of fingerNames) {
            const b = bones[n]; b.quaternion.copy(rest[n].q);
            const seg = n.split('_')[1], deg = (on ? (n.startsWith('thumb') ? THUMB_CURL : FINGER_CURL) : (n.startsWith('thumb') ? RELAX_THUMB : RELAX_CURL))[seg] * GRIP_SIGN;
            b.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), THREE.MathUtils.degToRad(deg)));
          }
        }
        let GRIP_SIGN = 1;
        let action = null, clipName = '', clipInfo = null;
        const setTint = (names, mat) => { for (const n of names) { const m = meshes[n]; if (!m) continue; m.userData.orig = m.userData.orig || m.material; m.material = mat || m.userData.orig; } };
        function adaptBody() {
          for (const s of ['L', 'R']) { const b = sfx(s); bones['Shin_' + b].scale.set(1, 1, 1); bones['Foot_' + b].scale.set(1, 1, 1); bones['Forearm_' + b].scale.set(1, 1, 1); if (bones['Hand_' + b]) bones['Hand_' + b].scale.set(1, 1, 1); }
          if (S.who === 'crutches' || S.who === 'prosthesis') {
            const b = sfx(S.side);
            if (S.who === 'prosthesis') { model.updateMatrixWorld(true); prosAnkle = bones['Foot_' + b].getWorldPosition(new THREE.Vector3()); }
            bones['Shin_' + b].scale.setComponent(rest['Shin_' + b].axis, 0.45); bones['Foot_' + b].scale.setScalar(0.001);
          }
          if (S.who === 'arm') { const b = sfx(S.side); bones['Forearm_' + b].scale.setComponent(rest['Forearm_' + b].axis, 0.45); if (bones['Hand_' + b]) bones['Hand_' + b].scale.setScalar(0.001); }
          model.updateMatrixWorld(true);
          prosthesis(S.who === 'prosthesis' ? S.side : null);
          { // v3 coach: one shoe per side — the stump side's shoe hides whole (no remnant at the stump)
            const stumpB = (S.who === 'crutches' || S.who === 'prosthesis') ? sfx(S.side) : null;
            model.traverse(o => { const m = o.isMesh && /shoes\d*_([LR])$/.exec(o.name); if (m) o.visible = m[1] !== stumpB; }); }
          grip(S.who === 'crutches' && !!(clipInfo && clipInfo.crutch)); model.updateMatrixWorld(true);
          if (chair.visible) {
            const r = bones.Root, p = r.getWorldPosition(new THREE.Vector3());
            const q = r.getWorldQuaternion(new THREE.Quaternion()).multiply(rest.Root.worldQ.clone().invert());
            chair.position.set(p.x, 0, p.z); chair.rotation.y = yaw + new THREE.Euler().setFromQuaternion(q, 'YXZ').y;
          }
        }
        // ---------- the sport ball (the same code as coach_preview/page.html) ----------
        const BALL_MODE = {
          dribbling: 'footDribble', crutchDribble: 'footDribble', coneDrill: 'footDribble', quickTurns: 'footDribble', shieldBall: 'shield', crutchShield: 'shield',
          shadowKick: 'kick', kick_instep: 'kick', amputeeKick: 'kick', amputeeKick_dribble: 'kick', shadowPass: 'kick', pass_outside: 'kick', crutchPass: 'kick', kick_chip: 'kick', pass_low: 'kick',
          firstTouch: 'receiveFoot', juggle: 'juggle', headers: 'head', crutchHeader: 'head', chestControl: 'chest', crutchChestControl: 'chest',
          gkDive: 'catch', gkDive_one: 'catch', gkDive_low: 'catch', gkCatchHigh: 'catch', gkReaction: 'catch', gkDistribution: 'throw', gkQuickRelease: 'roll',
          handDribble: 'handDribble', dribble_behind: 'handDribble', crossover: 'handDribble', spinMove: 'handDribble', wheelchairDribble: 'handDribble', postMoves: 'hold',
          shooting: 'shoot', shooting_jump: 'shoot', layup: 'shoot', hookShot: 'shoot', wheelchairShooting: 'shoot', wcLayup: 'shoot', wcHookShot: 'shoot', wcRebound: 'catch',
          shadowChestPass: 'pass2', overheadPass: 'pass2', wheelchairPass: 'pass2', bouncePass: 'bounce2', wcBouncePass: 'bounce2',
          shadowStroke: 'stroke', stroke_drop: 'stroke', stroke_slice: 'stroke', volley: 'stroke', wheelchairStroke: 'stroke', wcVolley: 'stroke', wcReturn: 'stroke', wcDropShot: 'stroke',
          serve: 'serve', smash: 'serve', wheelchairServe: 'serve', wcSmash: 'serve',
        };
        function ballKind(key) {
          const sp = D.exercises[key].sports || [];
          if (sp.some(s => s.startsWith('tennis'))) return 'tennis';
          if (sp.some(s => s.startsWith('basketball'))) return 'basketball';
          return 'football';
        }
        function ballTexture(kind) {
          const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d');
          if (kind === 'football') {
            g.fillStyle = '#f4f6f8'; g.fillRect(0, 0, 256, 128); g.fillStyle = '#1b1f27';
            for (let i = 0; i < 12; i++) { const x = (i % 6) * 44 + (i < 6 ? 10 : 32), y = i < 6 ? 34 : 92; g.beginPath();
              for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2 - Math.PI / 2; g.lineTo(x + 11 * Math.cos(a), y + 11 * Math.sin(a)); } g.fill(); }
          } else if (kind === 'basketball') {
            g.fillStyle = '#e7782a'; g.fillRect(0, 0, 256, 128); g.strokeStyle = '#2a1608'; g.lineWidth = 4;
            g.beginPath(); g.moveTo(0, 64); g.lineTo(256, 64); g.moveTo(64, 0); g.lineTo(64, 128); g.moveTo(192, 0); g.lineTo(192, 128); g.stroke();
            g.beginPath(); g.ellipse(128, 64, 40, 64, 0, 0, Math.PI * 2); g.stroke();
          } else {
            g.fillStyle = '#d4f03c'; g.fillRect(0, 0, 256, 128); g.strokeStyle = '#ffffff'; g.lineWidth = 5;
            g.beginPath(); for (let x = 0; x <= 256; x += 4) g.lineTo(x, 64 + 34 * Math.sin(x / 256 * Math.PI * 4)); g.stroke();
          }
          const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
        }
        const BALL_R = { football: 0.11, basketball: 0.12, tennis: 0.034 };
        const ballMats = {}; for (const k of ['football', 'basketball', 'tennis']) ballMats[k] = new THREE.MeshStandardMaterial({ map: ballTexture(k), roughness: .55 });
        const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), ballMats.football);
        ball.castShadow = true; ball.visible = false; scene.add(ball);
        let ballPlan = null;
        const wpos = (b) => (b ? b.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3());
        const handOf = (s) => wpos(bones['Socket_Crutch_' + sfx(s)]);
        const toeOf = (s) => { const b = bones['ball_' + sfx(s).toLowerCase()]; return b ? wpos(b) : wpos(bones['Foot_' + sfx(s)]).addScaledVector(A.fwd, 0.12); };
        const KICK_STYLE = { shadowKick: 'instep', kick_instep: 'instep', amputeeKick: 'instep', shadowPass: 'inside', crutchPass: 'inside', pass_outside: 'outside',
          kick_chip: 'chip', pass_low: 'low', amputeeKick_dribble: 'low' };
        const FLIGHT = { instep: { speed: 9, lift: 2.6, curve: 0 }, inside: { speed: 4.5, lift: 0, curve: 0 }, outside: { speed: 5, lift: 0.4, curve: 1.4 },
          chip: { speed: 4.2, lift: 4.8, curve: 0 }, low: { speed: 8, lift: 0.6, curve: 0 } };
        const headOf = () => wpos(bones.Head).addScaledVector(A.up, 0.12).addScaledVector(A.fwd, 0.06);
        const chestOf = () => wpos(bones.Neck).addScaledVector(A.up, -0.18).addScaledVector(A.fwd, 0.16);
        const workSide = () => (S.who === 'crutches' || S.who === 'prosthesis') ? (S.side === 'L' ? 'R' : 'L') : null;

        function planBall() {
          const mode = BALL_MODE[S.ex];
          ballPlan = null; ball.visible = false;
          if (!mode || !action) return;
          const kind = ballKind(S.ex), r = BALL_R[kind];
          ball.material = ballMats[kind]; ball.scale.setScalar(r);
          // sample the clip: hands, feet, head over the cycle
          const dur = clips[clipName].duration, N = 30, smp = [];
          for (let k = 0; k <= N; k++) {
            action.time = dur * k / N; mixer.update(0); adaptBody();
            smp.push({ t: k / N, hL: handOf('L'), hR: handOf('R'), fL: toeOf('L'), fR: toeOf('R'), head: headOf(), chest: chestOf() });
          }
          action.time = 0; mixer.update(0);
          const fwdOf = (p) => p.dot(A.fwd), argmax = (fn) => smp.reduce((b, s) => (fn(s) > fn(b) ? s : b), smp[0]);
          const ev = Object.fromEntries(clipInfo.events.map(e => [e.name, (e.frame - 1) / Math.max(1, clipInfo.frames - 1)]));
          const plan = { mode, r, smp };
          const sampleAt = (tt) => {   // the limbs at EXACTLY the contact time (the ball goes where the foot / hand / head really is then)
            action.time = dur * tt; mixer.update(0); adaptBody();
            const o = { hL: handOf('L'), hR: handOf('R'), fL: toeOf('L'), fR: toeOf('R'), aL: wpos(bones['Foot_' + sfx('L')]), aR: wpos(bones['Foot_' + sfx('R')]), head: headOf(), chest: chestOf() };
            action.time = 0; mixer.update(0); return o;
          };
          if (mode === 'kick') {   // the striking foot = the one that travels furthest forward
            const side = ['L', 'R'].reduce((b, s) => (Math.max(...smp.map(x => fwdOf(x['f' + s]))) - Math.min(...smp.map(x => fwdOf(x['f' + s]))) > Math.max(...smp.map(x => fwdOf(x['f' + b]))) - Math.min(...smp.map(x => fwdOf(x['f' + b]))) ? s : b), 'R');
            const c = argmax(x => fwdOf(x['f' + side]));
            plan.hitT = ev.contact ?? c.t; plan.side = side;
            const style = KICK_STYLE[S.ex] || (/pass|Pass/.test(S.ex) ? 'inside' : 'instep'), z = sampleAt(plan.hitT);
            const toe = z['f' + side], ank = z['a' + side], med = side === 'R' ? A.left.clone() : A.left.clone().negate();
            let at;   // the part of the foot that strikes
            if (style === 'inside') at = ank.clone().lerp(toe, 0.5).addScaledVector(med, r + 0.04);
            else if (style === 'outside') at = ank.clone().lerp(toe, 0.6).addScaledVector(med, -(r + 0.04));
            else if (style === 'chip') at = toe.clone().addScaledVector(A.fwd, r * 0.7);
            else at = ank.clone().lerp(toe, 0.7).addScaledVector(A.fwd, r * 0.9);   // instep / low: in front of the laces
            plan.at = at.setY(r); plan.style = style;
            const F = FLIGHT[style]; plan.speed = F.speed; plan.lift = F.lift; plan.curve = F.curve * (side === 'R' ? -1 : 1);
          } else if (mode === 'shoot' || mode === 'throw') {
            const side = 'R', top = argmax(x => x['h' + side].y);
            plan.hitT = top.t; plan.side = side; plan.speed = 4.5; plan.lift = 4.2;
          } else if (mode === 'pass2' || mode === 'bounce2') {
            const fr = argmax(x => fwdOf(x.hL) + fwdOf(x.hR)); plan.hitT = fr.t; plan.speed = 4.5; plan.lift = mode === 'bounce2' ? -1 : 0.6;
          } else if (mode === 'stroke' || mode === 'serve') {
            const side = 'R', c = mode === 'serve' ? argmax(x => x.hR.y) : argmax(x => fwdOf(x.hR));
            plan.hitT = c.t; plan.at = c.hR.clone().addScaledVector(A.fwd, 0.12); plan.side = side; plan.speed = 9; plan.lift = mode === 'serve' ? -1.2 : 0.3;
          } else if (mode === 'head' || mode === 'chest' || mode === 'catch' || mode === 'receiveFoot') {
            const key = mode === 'head' ? 'head' : mode === 'chest' ? 'chest' : null;
            const c = key ? argmax(x => fwdOf(x[key]) + x[key].y * 0.2) : mode === 'receiveFoot' ? argmax(x => x.fR.y) : argmax(x => (x.hL.y + x.hR.y) / 2);
            plan.hitT = ev.peak ?? c.t;
            const z = sampleAt(plan.hitT);
            plan.at = key ? z[key].clone().addScaledVector(A.fwd, r) : mode === 'receiveFoot' ? z.fR.clone().addScaledVector(A.fwd, r).setY(r) : z.hL.clone().add(z.hR).multiplyScalar(0.5).addScaledVector(A.fwd, r);
          } else if (mode === 'roll') {
            const c = argmax(x => fwdOf(x.hR)); plan.hitT = c.t; plan.side = 'R'; plan.speed = 3; plan.lift = 0;
          }
          ballPlan = plan; ball.visible = true;
        }

        function crutchSegs() {
          if (!(S.who === 'crutches' && clipInfo && clipInfo.crutch)) return [];
          return ['L', 'R'].map(s => { const h = handOf(s), e = wpos(bones['Forearm_' + sfx(s)]); return [h, h.clone().add(h.clone().sub(e).normalize().multiplyScalar(D.crutchLen || 0.78))]; });
        }
        function keepClear(p, r) {
          // never inside a crutch shaft, the wheelchair or the floor
          for (const [a, b] of crutchSegs()) {
            const ab = b.clone().sub(a), t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / ab.lengthSq())), q = a.clone().addScaledVector(ab, t);
            const d = p.clone().sub(q); d.y = 0; const need = r + 0.03;
            if (d.length() < need) p.add((d.lengthSq() < 1e-6 ? A.fwd.clone() : d.normalize()).multiplyScalar(need - d.length()));
          }
          if (chair.visible) {
            const c = chair.position, d = p.clone().sub(c); d.y = 0;
            if (d.length() < 0.48 + r && p.y < 0.8) p.copy(c.clone().add((d.lengthSq() < 1e-6 ? A.fwd.clone() : d.normalize()).multiplyScalar(0.48 + r)).setY(p.y));
          }
          p.y = Math.max(r, p.y);
          return p;
        }
        function flight(from, t0, t, speed, lift, r) {   // forward flight after the hit; lift < 0 = a bounce on the floor
          const dt = (t - t0) * clips[clipName].duration * (1 / Math.max(0.2, action.timeScale)) * 0.6;
          const p = from.clone().addScaledVector(A.fwd, speed * dt);
          if (lift >= 0) p.y = from.y + lift * dt - 4.9 * dt * dt * (lift > 1 ? 1 : 0.6);
          else { const tb = 0.18; p.y = dt < tb ? from.y - (from.y - r) * (dt / tb) : r + (from.y * 0.7) * Math.sin(Math.min(Math.PI, (dt - tb) * 5)); }
          return p;
        }
        function updateBall() {
          if (!ballPlan || !ball.visible) return;
          const P = ballPlan, r = P.r, dur = clips[clipName].duration, t = (action.time % dur) / dur;
          const hL = handOf('L'), hR = handOf('R'), mid = hL.clone().add(hR).multiplyScalar(0.5).addScaledVector(A.fwd, r + 0.03);
          let p;
          switch (P.mode) {
            case 'footDribble': {
              const ws = workSide(); const s = ws || (toeOf('L').y > toeOf('R').y ? 'L' : 'R');
              p = toeOf(s).addScaledVector(A.fwd, 0.16).setY(r); break;
            }
            case 'shield': p = wpos(bones.Root).addScaledVector(A.fwd, 0.35).addScaledVector(A.left, -0.22).setY(r); break;
            case 'kick':
              if (t < P.hitT) p = P.at.clone();
              else {
                p = flight(P.at, P.hitT, t, P.speed, P.lift, r);
                if (P.curve) { const dt = (t - P.hitT) * clips[clipName].duration * 0.6 / Math.max(0.2, action.timeScale); p.addScaledVector(A.left, P.curve * dt * dt); }
              }
              break;
            case 'juggle': { const f = toeOf('R'); p = f.clone().setY(f.y + r + 0.5 * Math.abs(Math.cos(Math.PI * t))); break; }
            case 'handDribble': {
              const s = S.ex === 'crossover' ? (hL.y < hR.y ? 'L' : 'R') : 'R', h = handOf(s);
              const n = Math.max(1, Math.round(dur / 0.5));
              p = h.clone().addScaledVector(A.fwd, 0.1); p.y = r + (h.y - 0.05 - r) * Math.abs(Math.cos(Math.PI * t * n)); break;
            }
            case 'hold': p = mid; break;
            case 'shoot': case 'throw': {
              const h = handOf(P.side).addScaledVector(A.up, r + 0.02).addScaledVector(A.fwd, 0.04);
              if (t < P.hitT) { p = h; P.rel = h.clone(); } else p = flight(P.rel || h, P.hitT, t, P.speed * 0.5, P.lift, r); break;
            }
            case 'pass2': case 'bounce2':
              if (t < P.hitT) { p = mid; P.rel = mid.clone(); } else p = flight(P.rel || mid, P.hitT, t, P.speed, P.lift, r); break;
            case 'roll':
              if (t < P.hitT) { p = handOf('R').addScaledVector(A.fwd, r); P.rel = p.clone().setY(r); } else p = flight(P.rel, P.hitT, t, P.speed, 0, r).setY(r); break;
            case 'stroke': case 'serve': {
              if (P.mode === 'serve' && t < P.hitT) {   // tossed up by the other hand, met at the top
                const k = Math.min(1, t / P.hitT); p = handOf('L').lerp(P.at, k); p.y += Math.sin(Math.PI * k) * 0.35;
              } else if (t < P.hitT) {
                const k = t / P.hitT; p = P.at.clone().addScaledVector(A.fwd, 4 * (1 - k)); p.y = P.at.y + 0.25 * Math.sin(Math.PI * (1 - k));
              } else p = flight(P.at, P.hitT, t, P.speed, P.lift, r);
              break;
            }
            case 'head': case 'chest': case 'catch': case 'receiveFoot': {
              if (t < P.hitT) { const k = t / P.hitT; p = P.at.clone().addScaledVector(A.fwd, 3.2 * (1 - k)); p.y = P.at.y + 0.9 * Math.sin(Math.PI * (1 - k) * 0.5) * (P.mode === 'receiveFoot' ? 0.3 : 1); }
              else if (P.mode === 'catch') p = mid;
              else if (P.mode === 'receiveFoot') p = toeOf('R').addScaledVector(A.fwd, r + 0.04).setY(r);
              else p = flight(P.at, P.hitT, t, P.mode === 'head' ? 3 : 0.6, P.mode === 'head' ? 1.2 : -1, r);
              break;
            }
            default: p = mid;
          }
          ball.position.copy(keepClear(p, r));
          ball.rotation.x += 0.08 * (P.mode === 'footDribble' || P.mode === 'roll' ? 2 : 1);
        }

        function frame() {   // the camera on the body over the whole clip
          const bx = new THREE.Box3(), v = new THREE.Vector3(), dur = clips[clipName].duration;
          for (let k = 0; k <= 6; k++) { action.time = dur * k / 6; mixer.update(0); adaptBody(); for (const b of Object.values(bones)) bx.expandByPoint(b.getWorldPosition(v)); }
          action.time = 0; mixer.update(0);
          bx.max.y += 0.22; bx.expandByScalar(0.05);   // the head / hair / hands past the bones
          const c = bx.getCenter(new THREE.Vector3()), sz = bx.getSize(new THREE.Vector3());
          const r = Math.max(sz.y * 0.6, sz.z * 0.6, sz.x * 0.55, 0.7) + 0.15;
          const dist = r / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * (camera.aspect < 1 ? 1.05 / Math.max(camera.aspect, .5) : 0.95);
          const d = A.fwd.clone().multiplyScalar(0.55).addScaledVector(A.left, 0.83).addScaledVector(A.up, 0.2).normalize();
          camera.position.copy(c).addScaledVector(d, dist); camera.lookAt(c);
        }
        function play(p) {
          if (!clips[p.clip]) throw new Error('no clip ' + p.clip);
          const next = mixer.clipAction(clips[p.clip]); next.reset(); next.setLoop(THREE.LoopRepeat, Infinity); next.play();
          if (action && action !== next) action.crossFadeTo(next, 0.25, false);
          action = next; clipName = p.clip; clipInfo = IDX.clips[p.clip];
          Object.assign(S, { ex: p.key, who: p.who, side: p.side });
          setTint(['Coach_Shin_L', 'Coach_Sock_L', 'Coach_Shin_R', 'Coach_Sock_R'], null);
          if (S.who === 'prosthesis') setTint(['Coach_Shin_' + sfx(S.side), 'Coach_Sock_' + sfx(S.side)], grey);
          for (const s of ['L', 'R']) { const h = meshes['Coach_Hand_' + sfx(s)]; if (h) h.visible = !(S.who === 'arm' && s === S.side); }
          for (const s of ['L', 'R']) { const c = meshes['Coach_Crutch_' + sfx(s)]; if (c) c.visible = S.who === 'crutches' && !!clipInfo.crutch; }
          chair.visible = S.who === 'wheelchair';
          frame(); planBall();
        }
        const clock = new THREE.Clock();
        const tick = () => {
          const w = box.clientWidth, h = box.clientHeight;
          if (w && h && (renderer.domElement.width !== Math.round(w * renderer.getPixelRatio()) || renderer.domElement.height !== Math.round(h * renderer.getPixelRatio()))) {
            renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); if (action) frame();
          }
          if (action) { mixer.update(Math.min(clock.getDelta(), 0.05)); adaptBody(); updateBall(); }
          renderer.render(scene, camera);
          raf = requestAnimationFrame(tick);
        };
        const pend = apiRef.current?.pending;
        apiRef.current = { play };
        if (pend) play(pend);
        tick();
      } catch (e) {
        if (!disposed && errRef.current) errRef.current(e);
      }
    })();
    return () => { disposed = true; cancelAnimationFrame(raf); if (renderer) { renderer.dispose(); renderer.domElement.remove(); } apiRef.current = null; };
  }, []);

  // the clip: on every change of the exercise / trainee
  useEffect(() => {
    if (!pick) return;
    try {
      if (apiRef.current?.play) apiRef.current.play(pick);
      else apiRef.current = { ...(apiRef.current || {}), pending: pick };
    } catch (e) { if (errRef.current) errRef.current(e); }
  }, [pick?.clip, pick?.who, pick?.side]);

  return (
    <div className={`absolute pointer-events-none flex flex-col items-center gap-1 ${
      large ? 'left-1 top-1/2 -translate-y-1/2 z-[15]'
        : placement === 'top' ? 'left-3 top-3 z-[25]' : 'left-3 top-1/2 -translate-y-1/2 z-[15]'}`}>
      {/* Mirrored like the camera view, as the Ghost panel: the coach moves like the trainee's reflection */}
      <div ref={boxRef}
        className={large ? 'w-[48vw] max-w-[420px] h-[72vh] max-h-[620px]' : 'w-28 h-40 sm:w-36 sm:h-52 rounded-2xl shadow-xl overflow-hidden bg-slate-900/40'}
        style={{ transform: 'scaleX(-1)' }} />
      <div className="text-[11px] font-semibold text-white bg-black/55 rounded-full px-2 py-0.5">
        {label || (isHe ? 'הדגמה · מאמן תלת־ממד' : 'Demo · 3D coach')}
      </div>
    </div>
  );
}
