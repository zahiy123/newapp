// COMMUNITY 6.7 v2 — the 3D pitch's shapes: a unit box, a unit sphere, a unit cylinder (positions + normals). Pure.
// A whole match is a few thousand triangles — light for any phone's GPU (the pose detector keeps most of it).

export function box() {
  const p = []; const n = [];
  const faces = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 1, 0], [0, 0, -1]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [0, 0, -1], [1, 0, 0]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]]];
  for (const [nn, u, v] of faces) {
    const c = nn.map(x => x * 0.5);
    const corner = (a, b) => [c[0] + (u[0] * a + v[0] * b) * 0.5, c[1] + (u[1] * a + v[1] * b) * 0.5, c[2] + (u[2] * a + v[2] * b) * 0.5];
    const q = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, -1), corner(1, 1), corner(-1, 1)];
    for (const pt of q) { p.push(...pt); n.push(...nn); }
  }
  return { positions: new Float32Array(p), normals: new Float32Array(n) };
}

export function sphere(seg = 12, rings = 8) {
  const p = []; const n = [];
  const pt = (i, j) => { const th = (i / seg) * Math.PI * 2; const ph = (j / rings) * Math.PI; return [Math.sin(ph) * Math.cos(th) * 0.5, Math.cos(ph) * 0.5, Math.sin(ph) * Math.sin(th) * 0.5]; };
  for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) {
    const a = pt(i, j); const b = pt(i + 1, j); const c = pt(i + 1, j + 1); const d = pt(i, j + 1);
    for (const v of [a, b, c, a, c, d]) { p.push(...v); n.push(v[0] * 2, v[1] * 2, v[2] * 2); }
  }
  return { positions: new Float32Array(p), normals: new Float32Array(n) };
}

export function cylinder(seg = 12) {
  const p = []; const n = [];
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2; const a1 = ((i + 1) / seg) * Math.PI * 2;
    const x0 = Math.cos(a0) * 0.5; const z0 = Math.sin(a0) * 0.5; const x1 = Math.cos(a1) * 0.5; const z1 = Math.sin(a1) * 0.5;
    for (const v of [[x0, -0.5, z0], [x1, -0.5, z1], [x1, 0.5, z1], [x0, -0.5, z0], [x1, 0.5, z1], [x0, 0.5, z0]]) { p.push(...v); n.push(v[0] * 2, 0, v[2] * 2); }
    for (const [y, ny] of [[0.5, 1], [-0.5, -1]]) for (const v of [[0, y, 0], [x0, y, z0], [x1, y, z1]]) { p.push(...v); n.push(0, ny, 0); }
  }
  return { positions: new Float32Array(p), normals: new Float32Array(n) };
}

export const MESHES = Object.freeze({ box, sphere, cylinder });
export const triangles = (m) => m.positions.length / 9;
