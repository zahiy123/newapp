// COMMUNITY 6.7 v2 — the 3D pitch's RENDERER: plain WebGL 1 (every phone browser, iPhone Safari included), no library.
// It only DRAWS — nothing about the match is decided here (the plan §7.4). It takes a list of instances (scene3d.js) and
// a view { proj, view } from outside: today the phone's first-person camera (viewer.js); later each EYE of a WebXR
// session (a headset) passes its own { proj, view } to the same draw() — the VR hook (COMMUNITY_PLAN §7.4, layer 5).
import { MESHES } from './meshes';

const VS = `attribute vec3 p; attribute vec3 n; uniform mat4 M; uniform mat4 V; uniform mat4 P;
varying vec3 vn; varying float vd;
void main() { vec4 w = M * vec4(p, 1.0); vn = mat3(M) * n; vec4 e = V * w; vd = -e.z; gl_Position = P * e; }`;
const FS = `precision mediump float; uniform vec3 C; uniform vec3 L; uniform vec3 F; varying vec3 vn; varying float vd;
void main() { float d = max(dot(normalize(vn), L), 0.0); vec3 c = C * (0.45 + 0.6 * d);
  float fog = clamp((vd - 25.0) / 60.0, 0.0, 0.6); gl_FragColor = vec4(mix(c, F, fog), 1.0); }`;

/** → { draw(instances, { proj, view }), size(w, h), lost(), dispose() } or null (no WebGL — the screen says so). */
export function createRenderer(canvas, { sky = [0.55, 0.75, 0.95] } = {}) {
  const gl = canvas.getContext('webgl', { antialias: true, alpha: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  const loc = { p: gl.getAttribLocation(prog, 'p'), n: gl.getAttribLocation(prog, 'n'), M: gl.getUniformLocation(prog, 'M'), V: gl.getUniformLocation(prog, 'V'), P: gl.getUniformLocation(prog, 'P'), C: gl.getUniformLocation(prog, 'C'), L: gl.getUniformLocation(prog, 'L'), F: gl.getUniformLocation(prog, 'F') };
  const buffers = {};
  for (const [name, make] of Object.entries(MESHES)) {
    const m = make(); const pb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, pb); gl.bufferData(gl.ARRAY_BUFFER, m.positions, gl.STATIC_DRAW);
    const nb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, nb); gl.bufferData(gl.ARRAY_BUFFER, m.normals, gl.STATIC_DRAW);
    buffers[name] = { pb, nb, count: m.positions.length / 3 };
  }
  gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
  const light = [0.4, 0.85, 0.35]; const ll = Math.hypot(...light);
  let drawn = 0;
  return {
    size(w, h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); },
    /** Draw one frame: instances [{ mesh, model, color }], view { proj, view }. (A WebXR eye: the same call per eye.) */
    draw(instances, { proj, view }) {
      gl.clearColor(sky[0], sky[1], sky[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(loc.P, false, proj); gl.uniformMatrix4fv(loc.V, false, view);
      gl.uniform3f(loc.L, light[0] / ll, light[1] / ll, light[2] / ll); gl.uniform3f(loc.F, sky[0], sky[1], sky[2]);
      let cur = null;
      for (const it of instances) {
        const b = buffers[it.mesh]; if (!b) continue;
        if (cur !== it.mesh) {
          gl.bindBuffer(gl.ARRAY_BUFFER, b.pb); gl.enableVertexAttribArray(loc.p); gl.vertexAttribPointer(loc.p, 3, gl.FLOAT, false, 0, 0);
          gl.bindBuffer(gl.ARRAY_BUFFER, b.nb); gl.enableVertexAttribArray(loc.n); gl.vertexAttribPointer(loc.n, 3, gl.FLOAT, false, 0, 0);
          cur = it.mesh;
        }
        gl.uniformMatrix4fv(loc.M, false, it.model); gl.uniform3f(loc.C, it.color[0], it.color[1], it.color[2]);
        gl.drawArrays(gl.TRIANGLES, 0, b.count);
      }
      drawn += 1;
    },
    frames: () => drawn,
    lost: () => gl.isContextLost(),
    dispose() { for (const b of Object.values(buffers)) { gl.deleteBuffer(b.pb); gl.deleteBuffer(b.nb); } gl.deleteProgram(prog); },
  };
}
