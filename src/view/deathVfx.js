// VFX ท่าตายของหุ่น 5 ตัว (สไตล์ low-poly สีทึบ) ทุกอย่างวาดรวมใน Mesh เดียว = 1 draw call
//   import * as THREE from 'three'; import { DeathVfx } from './death_vfx.js'
//   const vfx = new DeathVfx(THREE, scene)
//   vfx.start(id, kind, root, height, mats)   ตอนหุ่นเริ่มตาย (พร้อมกับคลิป death)
//   vfx.stop(id)                              ตอนหุ่นลุกขึ้น / ถูกลบ
//   vfx.update(dt)                            ทุกเฟรม หลังอัปเดตหุ่น
//   vfx.shake                                 0..1 ใช้เขย่ากล้อง (ไม่บังคับ)

const R = (a, b) => a + Math.random() * (b - a);
const C = {
  spark: ['#fff6c2', '#ffd23f', '#ff9a1f'], fire: ['#fff0a0', '#ffb52e', '#ff6a1a'], arc: ['#e9fbff', '#6fe3ff', '#2fb4ff'],
  dust: ['#d9c7a7', '#c9b48f', '#e6d8bd'], smoke: ['#4a4e55', '#363a41', '#5d626a'], soot: ['#24272c', '#1a1c20', '#33373d'],
  metal: ['#4b525b', '#2e333a', '#79828d'], brass: ['#e0b04a', '#c08f2e'], crack: ['#2b2a2a'], scorch: ['#1f1d1c'], white: ['#ffffff'],
  red: ['#ff2b2b', '#ff6a5a'],
};

// ---------- รูปทรงพื้นฐาน ----------
const P = (1 + Math.sqrt(5)) / 2;
const ICO = [[-1, P, 0], [1, P, 0], [-1, -P, 0], [1, -P, 0], [0, -1, P], [0, 1, P], [0, -1, -P], [0, 1, -P], [P, 0, -1], [P, 0, 1], [-P, 0, -1], [-P, 0, 1]]
  .map(v => v.map(x => x / Math.hypot(1, P)));
const ICO_I = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
const FLAT = ICO_I.map(i => ICO[i]), FLAT_I = ICO_I.map((_, i) => i);      // แยกหน้า ให้เห็นเหลี่ยมชัด
const FACE_N = []; for (let i = 0; i < 60; i += 3) { const n = [0, 1, 2].map(a => (FLAT[i][a] + FLAT[i + 1][a] + FLAT[i + 2][a]) / 2.4); FACE_N.push(n, n, n); }
const BOX = [], BOX_I = [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5];
for (const z of [-.5, .5]) for (const y of [-.5, .5]) for (const x of [-.5, .5]) BOX.push([x, y, z]);
const SEG = 24, RING = [], RING_I = [];
for (let i = 0; i < SEG; i++) {
  const a = i / SEG * Math.PI * 2, n = (i + 1) % SEG;
  RING.push([Math.cos(a), 0, Math.sin(a)], [Math.cos(a), 1, Math.sin(a)]);      // y: 0 = ขอบใน, 1 = ขอบนอก
  RING_I.push(i * 2, n * 2, i * 2 + 1, n * 2, n * 2 + 1, i * 2 + 1);
}
const SHAPES = { ico: [FLAT, FLAT_I, 340], box: [BOX, BOX_I, 520], ring: [RING, RING_I, 26] };

export class DeathVfx {
  shake = 0; enabled = true;
  constructor(THREE, scene) {
    this.T = THREE; this.live = new Map(); this.cols = new Map(); this.pools = {}; this.tips = new WeakMap();
    let nv = 0; const idx = [];
    for (const [k, [v, ix, cap]] of Object.entries(SHAPES)) {
      const pool = this.pools[k] = { v, items: [], cur: 0 };
      for (let i = 0; i < cap; i++) { pool.items.push({ on: false, at: nv }); for (const j of ix) idx.push(nv + j); nv += v.length; }
    }
    this.pos = new Float32Array(nv * 3); this.col = new Float32Array(nv * 3);
    const g = this.geo = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(35048); this.aCol = new THREE.BufferAttribute(this.col, 3).setUsage(35048);
    g.setAttribute('position', this.aPos); g.setAttribute('color', this.aCol); g.setIndex(new THREE.BufferAttribute(new Uint16Array(idx), 1));
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: 2 }));
    this.mesh.frustumCulled = false; this.mesh.visible = false; scene.add(this.mesh);
  }

  // ---------- API ----------
  start(id, kind, root, height, mats = []) {
    this.stop(id);
    if (!this.enabled || !SCRIPT[kind]) return;
    this.live.set(id, { kind, root, h: height, s: height / 1.7, t: 0, next: {}, bones: {}, mats: mats.map(m => ({ m, c: m.color.clone() })) });
  }
  stop(id) { const e = this.live.get(id); if (e) { for (const { m, c } of e.mats) m.color.copy(c); this.live.delete(id); } }
  clear() { for (const id of [...this.live.keys()]) this.stop(id); for (const p of Object.values(this.pools)) for (const i of p.items) if (i.on) this._off(p, i); this._push(); this.shake = 0; }
  dispose() { this.clear(); this.mesh.removeFromParent(); this.geo.dispose(); this.mesh.material.dispose(); }
  update(dt) {
    this.shake = Math.max(0, this.shake - dt * 2.6);
    for (const e of this.live.values()) {
      if (e.t > 7) continue;                        // จบบทแล้ว เก็บไว้เพื่อคืนสีตอน stop
      const a = e.t, b = e.t = a + dt;
      SCRIPT[e.kind](this, e, t => a <= t && b > t, (t0, t1, rate) => {         // rate = ครั้งต่อวินาที
        if (b < t0 || a > t1) return 0;
        const k = t0 + ':' + rate, n = Math.floor((Math.min(b, t1) - t0) * rate), p = e.next[k] ?? -1; e.next[k] = Math.max(n, p); return Math.max(0, Math.min(4, n - p));
      }, b);
    }
    let any = false;
    for (const p of Object.values(this.pools)) for (const i of p.items) if (i.on) { any = true; this._step(p, i, dt); }
    if (any || this.mesh.visible) this._push();
    this.mesh.visible = any;
  }

  // ---------- แกนกลาง ----------
  _push() { this.aPos.needsUpdate = this.aCol.needsUpdate = true; }
  _off(p, i) { i.on = false; this.pos.fill(0, i.at * 3, (i.at + p.v.length) * 3); }
  _c(hex) { let c = this.cols.get(hex); if (!c) { c = new this.T.Color(hex); this.cols.set(hex, c); } return c; }
  spawn(shape, o) {
    const p = this.pools[shape]; let i = null;
    for (let n = 0; n < p.items.length; n++) { const q = p.items[(p.cur + n) % p.items.length]; if (!q.on) { i = q; p.cur = (p.cur + n + 1) % p.items.length; break; } }
    if (!i) { i = p.items[p.cur]; p.cur = (p.cur + 1) % p.items.length; }
    const ax = [R(-1, 1), R(-1, 1), R(-1, 1)], l = Math.hypot(...ax) || 1, pal = C[o.c] || C.white;
    Object.assign(i, { on: true, age: -(o.delay || 0), life: 1, vx: 0, vy: 0, vz: 0, g: 0, drag: 0, s0: 1, s1: 1, w: .1, dir: null, size: null, floor: null, spin: 0, shade: 0, fade: 1, stretch: 0, gun: null, ahead: 0, disc: false, rough: false }, o);
    i.ax = ax.map(x => x / l); i.a0 = o.angle ?? R(0, 6.28); i.col = this._c(o.hex || pal[Math.floor(Math.random() * pal.length)]); i.col2 = o.c2 ? this._c(C[o.c2][Math.floor(Math.random() * C[o.c2].length)]) : null;
    return i;
  }
  _step(p, i, dt) {
    i.age += dt; if (i.age < 0) { this.pos.fill(0, i.at * 3, (i.at + p.v.length) * 3); return; }
    if (i.age >= i.life) return this._off(p, i);
    if (i.gun) { const g = this.gun(i.gun); if (g) { i.x = g.p.x + g.d.x * i.ahead; i.y = g.p.y + g.d.y * i.ahead; i.z = g.p.z + g.d.z * i.ahead; i.dir = [g.d.x, g.d.y, g.d.z]; } }      // ไฟปากกระบอกติดไปกับปืน
    if (i.drag) { const d = Math.exp(-i.drag * dt); i.vx *= d; i.vy *= d; i.vz *= d; }
    i.vy -= i.g * dt; i.x += i.vx * dt; i.y += i.vy * dt; i.z += i.vz * dt;
    if (i.floor !== null && i.y < i.floor && i.vy < 0) { i.y = i.floor; i.vy *= -.35; i.vx *= .55; i.vz *= .55; i.spin *= .4; if (i.vy < .5) { i.vy = i.vx = i.vz = i.g = i.spin = 0; } }
    const k = i.age / i.life, grow = 1 - (1 - k) * (1 - k), end = k > i.fade ? 1 - ((k - i.fade) / (1 - i.fade)) ** 2 : 1, P0 = this.pos, C0 = this.col, V = p.v;
    const c = i.col, c2 = i.col2, m = c2 ? Math.min(1, k * 2.2) : 0, r = c2 ? c.r + (c2.r - c.r) * m : c.r, g = c2 ? c.g + (c2.g - c.g) * m : c.g, b = c2 ? c.b + (c2.b - c.b) * m : c.b;
    let n = i.at * 3;
    if (V === RING) {
      const r1 = i.s0 + (i.s1 - i.s0) * grow, r0 = Math.max(0, r1 - i.w * (i.disc ? 99 : 1 - k) * end);
      for (const [x, o, z] of V) {
        const q = (o ? r1 : r0) * (i.disc ? end * (i.rough ? 1 + .22 * Math.sin(Math.atan2(z, x) * 3 + i.a0) * .5 + .1 * Math.sin(Math.atan2(z, x) * 7 + i.a0) : 1) : 1);
        P0[n] = i.x + x * q; P0[n + 1] = i.y; P0[n + 2] = i.z + z * q; C0[n] = r; C0[n + 1] = g; C0[n + 2] = b; n += 3;
      }
      return;
    }
    const s = (i.s0 + (i.s1 - i.s0) * grow) * end; let sx = s, sy = s, sz = s;
    if (i.size) { sx *= i.size[0]; sy *= i.size[1]; sz *= i.size[2]; }
    let X, Y, Z, d = i.dir;
    if (i.stretch) { const v = Math.hypot(i.vx, i.vy, i.vz); d = v > .05 ? [i.vx / v, i.vy / v, i.vz / v] : [1, 0, 0]; sx *= 1 + v * i.stretch; }
    if (d) {      // แกน x ของรูปทรงชี้ตามทิศ
      const u = Math.abs(d[1]) > .95 ? [1, 0, 0] : [0, 1, 0]; X = d;
      Z = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]]; const l = Math.hypot(...Z); Z = [Z[0] / l, Z[1] / l, Z[2] / l];
      Y = [Z[1] * d[2] - Z[2] * d[1], Z[2] * d[0] - Z[0] * d[2], Z[0] * d[1] - Z[1] * d[0]];
    } else {
      const a = i.a0 + i.spin * i.age, q = Math.cos(a), t = 1 - q, w = Math.sin(a), [x, y, z] = i.ax;
      X = [q + x * x * t, y * x * t + z * w, z * x * t - y * w]; Y = [x * y * t - z * w, q + y * y * t, z * y * t + x * w]; Z = [x * z * t + y * w, y * z * t - x * w, q + z * z * t];
    }
    for (let q = 0; q < V.length; q++) {
      const v = V[q], N = V === FLAT ? FACE_N[q] : v, x = v[0] * sx, y = v[1] * sy, z = v[2] * sz;
      const l = 1 + i.shade * ((X[1] * N[0] + Y[1] * N[1] + Z[1] * N[2]) * .8 + (X[0] * N[0] + Y[0] * N[1] + Z[0] * N[2]) * .35 - .1);
      P0[n] = i.x + X[0] * x + Y[0] * y + Z[0] * z; P0[n + 1] = i.y + X[1] * x + Y[1] * y + Z[1] * z; P0[n + 2] = i.z + X[2] * x + Y[2] * y + Z[2] * z;
      C0[n] = r * l; C0[n + 1] = g * l; C0[n + 2] = b * l; n += 3;
    }
  }

  // ---------- หาตำแหน่งบนตัวหุ่น ----------
  at(e, name, off) {
    let o = e.bones[name]; if (o === undefined) o = e.bones[name] = e.root.getObjectByName(name) || e.root.getObjectByName('mixamorig' + name) || null;
    const v = new this.T.Vector3(); if (!o) return v.setFromMatrixPosition(e.root.matrixWorld).add({ x: 0, y: e.h * .5, z: 0 });
    o.updateWorldMatrix(true, false); if (off) return v.set(...off).applyMatrix4(o.matrixWorld); return v.setFromMatrixPosition(o.matrixWorld);
  }
  base(e) { const v = new this.T.Vector3().setFromMatrixPosition(e.root.matrixWorld); v.y = .04; return v; }
  gun(e) {        // ปลายกระบอกปืนของ Gunner กับทิศที่ชี้ (ปืนในโมเดลผูกกับ RightForeArm)
    let g = this.tips.get(e.root);
    if (!g) {
      e.root.traverse(o => {
        if (g || !o.isSkinnedMesh) return; const i = o.skeleton.bones.findIndex(b => /RightForeArm$/.test(b.name)); if (i < 0) return;
        g = [[-.255, .24, .33], [-.255, .24, 0]].map(p => new this.T.Vector3(...p).applyMatrix4(o.skeleton.boneInverses[i]).toArray());
      });
      if (!g) return null; this.tips.set(e.root, g);
    }
    const p = this.at(e, 'RightForeArm', g[0]); return { p, d: p.clone().sub(this.at(e, 'RightForeArm', g[1])).normalize() };
  }

  // ---------- ชิ้นเอฟเฟกต์ ----------
  flash(p, s) {
    this.spawn('ico', { x: p.x, y: p.y, z: p.z, c: 'white', life: .07, s0: .13 * s, s1: .2 * s, fade: .3 });
    for (let n = 0; n < 8; n++) { const d = dirRand(); this.spawn('box', { x: p.x + d[0] * .2 * s, y: p.y + d[1] * .2 * s, z: p.z + d[2] * .2 * s, c: 'spark', life: .13, dir: d, size: [.75, .05, .05], s0: .5 * s, s1: 1.1 * s, fade: .2 }); }
  }
  sparks(p, n, s, o = {}) {
    for (; n--;) { const a = R(0, 6.28), v = R(1.5, 5) * s; this.spawn('box', { x: p.x, y: p.y, z: p.z, c: o.c || 'spark', life: R(.3, .75), vx: Math.cos(a) * v, vy: R(.8, 5) * s, vz: Math.sin(a) * v, g: 13, floor: .04, size: [1, .5, .5], s0: .055 * s, s1: .035 * s, stretch: .6, fade: .5, ...o.more }); }
  }
  debris(p, n, s, o = {}) {
    for (; n--;) { const a = R(0, 6.28), v = R(.8, 3.2) * s, q = R(.06, .16) * s; this.spawn('box', { x: p.x, y: p.y, z: p.z, c: o.c || 'metal', life: R(1.6, 2.8), vx: Math.cos(a) * v, vy: R(2, 5.5) * s, vz: Math.sin(a) * v, g: 14, floor: q * .4, size: [1, R(.4, .9), R(.3, .8)], s0: q, s1: q, spin: R(-14, 14), shade: .7, fade: .85 }); }
  }
  puff(p, s, o = {}) { this.spawn('ico', { x: p.x + R(-.08, .08) * s, y: p.y, z: p.z + R(-.08, .08) * s, c: 'smoke', life: R(1, 1.7), vx: R(-.14, .22) * s, vy: R(.4, .75) * Math.sqrt(s), vz: R(-.14, .14) * s, s0: .05 * s, s1: R(.12, .24) * s, spin: R(-1, 1), shade: .55, fade: .45, ...o }); }
  flame(p, s) { this.spawn('ico', { x: p.x + R(-.07, .07) * s, y: p.y, z: p.z + R(-.07, .07) * s, c: 'fire', c2: 'fire', life: R(.28, .5), vy: R(.9, 1.6) * Math.sqrt(s), size: [1, 1.5, 1], s0: .19 * s, s1: .07 * s, shade: .15, angle: 0, spin: R(-1, 1), fade: .3 }); }
  dust(p, n, r, s) {      // ฝุ่นวิ่งออกเป็นวงเตี้ยๆ ไม่บังตัวหุ่น
    n = Math.round(n * 1.5);
    for (let i = 0; i < n; i++) { const a = (i + R(-.6, .6)) / n * 6.28, v = R(1, 3) * r; this.spawn('ico', { x: p.x + Math.cos(a) * r * .55, y: .08 * s, z: p.z + Math.sin(a) * r * .55, c: 'dust', life: R(.5, .85), vx: Math.cos(a) * v, vy: R(.3, .9) * s, vz: Math.sin(a) * v, drag: 3.2, s0: .05 * s, s1: R(.08, .23) * s, size: [1.3, .75, 1.1], angle: 0, shade: .45, fade: .3 }); }
  }
  ring(p, r, s, o = {}) { this.spawn('ring', { x: p.x, y: .045 + (this.ry = ((this.ry || 0) + 1) % 8) * .004, z: p.z, c: 'white', life: .42, s0: .15 * r, s1: r, w: .15 * s, fade: .6, ...o }); }
  scorch(p, r, life = 5, o = {}) { this.spawn('ring', { x: p.x, y: .025, z: p.z, c: 'scorch', life, s0: r * .8, s1: r, disc: true, rough: true, fade: .8, ...o }); }
  cracks(p, n, r, s, life = 4) {
    for (let i = 0; i < n; i++) {
      let a = (i + R(-.25, .25)) / n * 6.28, x = p.x, z = p.z, len = r * R(.22, .34), w = .075 * s;
      for (let k = 0; k < 3; k++) { const dx = Math.cos(a), dz = Math.sin(a); this.spawn('box', { x: x + dx * len / 2, y: .03, z: z + dz * len / 2, c: 'crack', life: life + R(0, .6), dir: [dx, 0, dz], size: [len * 1.08, .015, w], delay: k * .03, fade: .85 }); x += dx * len; z += dz * len; a += R(-.6, .6); w *= .62; }
    }
  }
  arc(a, b, s) {          // สายฟ้าช็อต
    let p = a.clone(); const N = 5, L = a.distanceTo(b), white = Math.random() < .4;
    for (let k = 1; k <= N; k++) {
      const q = a.clone().lerp(b, k / N); if (k < N) { q.x += R(-.22, .22) * L; q.y += R(-.22, .22) * L; q.z += R(-.22, .22) * L; }
      const d = q.clone().sub(p), l = d.length() || 1; this.spawn('box', { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, z: (p.z + q.z) / 2, c: white ? 'white' : 'arc', life: R(.06, .12), dir: [d.x / l, d.y / l, d.z / l], size: [l * 1.05, .03 * s, .03 * s], fade: .6 }); p = q;
    }
  }
  arcOn(e, pairs, off = .13) {
    const [m, n] = pairs[Math.floor(Math.random() * pairs.length)], j = () => R(-off, off) * e.s, a = this.at(e, m), b = this.at(e, n);
    a.x += j(); a.y += j(); a.z += off * e.s * R(.3, 1.3); b.x += j(); b.y += j(); b.z += off * e.s * R(.3, 1.3); this.arc(a, b, e.s);
  }
  muzzle(e, s) {
    const g = this.gun(e); if (!g) return; const { p, d } = g, D = [d.x, d.y, d.z];
    this.spawn('ico', { c: 'white', life: .05, size: [1.5, .8, .8], s0: .1 * s, s1: .13 * s, gun: e, ahead: .1 * s });
    this.spawn('ico', { c: 'fire', life: .07, size: [2.4, .6, .6], s0: .14 * s, s1: .19 * s, gun: e, ahead: .26 * s });
    this.spawn('box', { x: p.x + d.x * .5, y: p.y + d.y * .5, z: p.z + d.z * .5, c: 'spark', life: .3, vx: d.x * 24, vy: d.y * 24, vz: d.z * 24, dir: D, size: [1, .05, .05], s0: .75 * s, s1: .5 * s, fade: .5 });
    const h = this.at(e, 'RightHand'); this.spawn('box', { x: h.x, y: h.y, z: h.z, c: 'brass', life: 1.6, vx: R(-1, 1), vy: R(2, 3.4), vz: R(-1, 1), g: 13, floor: .04, size: [1, .4, .4], s0: .085 * s, s1: .085 * s, spin: 14, shade: .6, fade: .85 });
  }
  trail(e, key, p, w, c = 'white') {      // รอยเหวี่ยงตามอาวุธ เรียกทุกเฟรมช่วงเหวี่ยง
    const q = e[key]; e[key] = p.clone(); if (!q) return; const d = p.clone().sub(q), l = d.length(); if (l < .02) return;
    this.spawn('box', { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, z: (p.z + q.z) / 2, c, life: .16, dir: [d.x / l, d.y / l, d.z / l], size: [l * 1.1, w, w], fade: .1 });
  }
  boom(p, s) {
    this.flash(p, 3.2 * s);
    for (let n = 0; n < 14; n++) { const d = dirRand(), v = R(2, 5.5) * s; this.spawn('ico', { x: p.x, y: p.y, z: p.z, c: 'fire', c2: n % 3 ? 'smoke' : 'fire', life: R(.35, .7), vx: d[0] * v, vy: Math.abs(d[1]) * v, vz: d[2] * v, drag: 4, s0: .2 * s, s1: R(.3, .5) * s, spin: R(-3, 3), shade: .25, fade: .3 }); }
    for (let n = 0; n < 9; n++) { const a = R(0, 6.28), v = R(.3, 1.2) * s; this.spawn('ico', { x: p.x, y: p.y + .2 * s, z: p.z, c: 'soot', delay: R(.12, .3), life: R(1, 1.8), vx: Math.cos(a) * v, vy: R(1.2, 2.8) * s, vz: Math.sin(a) * v, drag: 1.1, s0: .15 * s, s1: R(.28, .46) * s, spin: R(-1, 1), shade: .55, fade: .4 }); }
    this.sparks(p, 34, 1.7 * s); this.ring(p, 3 * s, 1.7 * s, { life: .5 }); this.ring(p, 2 * s, 1.2 * s, { c: 'spark', life: .38 });
  }
  power(e, k) { for (const { m, c } of e.mats) m.color.copy(c).multiplyScalar(k); }      // ไฟในตัวหุ่นกะพริบแล้วดับ
  die(e, t, t0, t1, low = .42) {      // กะพริบช่วง t0-t1 แล้วค่อยๆ มืด
    if (t < t0) return; if (t < t1) return this.power(e, Math.sin(t * 61) + Math.sin(t * 37) > .35 ? .5 : 1);
    this.power(e, low + (1 - low) * Math.max(0, 1 - (t - t1) / .5));
  }
}
function dirRand() { const a = R(0, 6.28), y = R(-1, 1), q = Math.sqrt(1 - y * y); return [Math.cos(a) * q, y, Math.sin(a) * q]; }
const ARMS = [['LeftArm', 'LeftHand'], ['RightArm', 'RightHand'], ['Spine2', 'Head'], ['LeftArm', 'RightArm']];

// ---------- บทของแต่ละตัว: on(t) = เกิดครั้งเดียวที่วินาที t, ev(t0,t1,rate) = ปล่อยต่อเนื่อง ----------
const SCRIPT = {
  puncher(v, e, on, ev, t) {          // ลัดวงจร: ไฟช็อตทั่วตัว
    const s = e.s; v.die(e, t, .12, 1.75);
    if (on(.1)) { const p = v.at(e, 'Spine2'); p.z += .2 * s; v.flash(p, .9 * s); v.sparks(p, 14, s); }
    for (let n = ev(.2, .78, 26); n--;) v.arcOn(e, ARMS);
    if (on(.38)) v.sparks(v.at(e, 'RightHand'), 12, .9 * s);
    if (on(.54)) v.sparks(v.at(e, 'LeftHand'), 12, .9 * s);
    for (let n = ev(.8, 1.6, 9); n--;) v.arcOn(e, ARMS);
    if (on(.95)) { v.dust(v.base(e), 9, .5 * s, s); v.shake = Math.max(v.shake, .12); }
    if (on(1.7)) { const p = v.base(e); v.dust(p, 14, .8 * s, s); v.ring(p, 1.5 * s, s); v.sparks(v.at(e, 'Spine2'), 14, s); v.debris(v.at(e, 'Spine2'), 5, .8 * s); v.shake = Math.max(v.shake, .25); }
    for (let n = ev(1.0, 4.6, 10); n--;) { const p = v.at(e, 'Spine2'); p.y += .18 * s; v.puff(p, s); }
    for (let n = ev(2.1, 3.8, 2); n--;) v.arcOn(e, ARMS, .16);
  },
  shield(v, e, on, ev, t) {           // แรงปะทะบนโล่ แขนพัง โล่ทุบตัวเอง
    const s = e.s, RA = [['RightArm', 'RightHand'], ['RightShoulder', 'RightForeArm']]; v.die(e, t, 1.75, 2.2);
    if (on(.12)) { const p = v.at(e, 'RightHand'); p.z += .25 * s; v.flash(p, 1.1 * s); v.sparks(p, 16, s); }
    if (on(.5)) { const p = v.at(e, 'RightForeArm'); v.flash(p, 1.5 * s); v.sparks(p, 24, 1.2 * s); v.debris(p, 9, s); v.ring(v.base(e), 1.3 * s, .8 * s); v.shake = Math.max(v.shake, .3); }
    for (let n = ev(.56, 1.75, 15); n--;) v.arcOn(e, RA, .1);
    for (let n = ev(.6, 1.7, 15); n--;) v.puff(v.at(e, 'RightArm'), .75 * s);
    if (on(1.04)) v.dust(v.base(e), 9, .5 * s, s);
    if (on(1.3) || on(1.5)) v.sparks(v.at(e, 'RightForeArm'), 9, .8 * s);
    if (on(1.83)) { v.dust(v.base(e), 12, .8 * s, s); v.shake = Math.max(v.shake, .2); }
    if (on(2.12)) { const p = v.at(e, 'Spine2'); p.y += .2 * s; v.flash(p, 1.6 * s); v.sparks(p, 30, 1.35 * s); v.debris(p, 8, s); const b = v.at(e, 'Spine2'); v.ring(b, 2 * s, 1.3 * s); v.dust(b, 16, s, s); v.cracks(b, 6, 1.3 * s, s); v.shake = Math.max(v.shake, .45); }
    for (let n = ev(2.3, 5, 10); n--;) { const p = v.at(e, 'Spine2'); p.x += R(-.3, .3) * s; p.y += .12 * s; v.puff(p, s); }
    for (let n = ev(2.4, 3.8, 3); n--;) v.arcOn(e, RA, .12);
  },
  gunner(v, e, on, ev, t) {           // ปืนร้อน ยิงมั่ว ปลอกกระสุนกระเด็น
    const s = e.s * .78; v.die(e, t, 2.3, 2.45);
    if (on(.1)) { const p = v.at(e, 'Spine2'); p.z += .15 * s; v.flash(p, s); v.sparks(p, 14, s); }
    for (let n = ev(.28, .62, 30); n--;) { const g = v.gun(e); if (g) v.puff(g.p, .7 * s, { c: 'dust' }); }
    if (on(.38) || on(.54)) v.sparks(v.at(e, 'RightHand'), 8, .8 * s);
    for (let n = ev(.64, 1.42, 19); n--;) v.muzzle(e, s);
    for (let n = ev(1.4, 2.2, 27); n--;) { const g = v.gun(e); if (g) v.puff(g.p, s); }
    for (let n = ev(.7, 2, 9); n--;) v.arcOn(e, ARMS, .1);
    if (on(2.04)) { v.dust(v.base(e), 13, .8 * s, s); const p = v.at(e, 'Spine2'); p.y = .25; v.flash(p, 1.3 * s); v.sparks(p, 20, 1.1 * s); v.debris(p, 6, .9 * s); v.shake = Math.max(v.shake, .25); }
    for (let n = ev(2.04, 3.4, 20); n--;) { const p = v.at(e, 'Spine2'); p.y = .18; p.z -= .25 * s; v.flame(p, s); }
    if (on(2.2) || on(2.27) || on(2.34)) v.muzzle(e, s);
    for (let n = ev(2.45, 5.2, 11); n--;) { const g = v.gun(e); if (g) v.puff(g.p, .75 * s); }
    for (let n = ev(2.5, 4.6, 8); n--;) { const p = v.at(e, 'Spine2'); p.y += .1; v.puff(p, s); }
  },
  giant(v, e, on, ev, t) {            // หนัก: พื้นแตก ฝุ่นคลุ้ง ควันดำ
    const s = e.s * .85, RE = [['Spine1', 'Spine2'], ['LeftArm', 'Spine2'], ['RightArm', 'Spine2'], ['Spine2', 'Head']]; v.die(e, t, 2.2, 3.1);
    const foot = (b, k) => { const p = v.at(e, b); v.dust(p, 8, .45 * s, .8 * s); v.ring(p, .9 * s * k, .6 * s); v.cracks(p, 5, .75 * s * k, .75 * s, 3.4); v.shake = Math.max(v.shake, .22 * k); };
    if (on(.14)) { const p = v.at(e, 'Spine2'); p.z += .3 * s; v.flash(p, 1.2 * s); v.sparks(p, 22, 1.1 * s); v.debris(p, 5, .8 * s); }
    if (on(.5)) foot('LeftFoot', 1);
    if (on(1)) foot('RightFoot', 1.1);
    if (on(1.58)) { foot('LeftLeg', 1.3); v.sparks(v.at(e, 'Spine2'), 12, .9 * s); }
    for (let n = ev(1.0, 2.7, 10); n--;) v.arcOn(e, RE, .16);
    for (let n = ev(.6, 2.7, 13); n--;) { const p = v.at(e, 'Spine2'); p.z -= .25 * s; p.y += .2 * s; v.puff(p, .9 * s); }
    if (on(2.75)) {
      const p = v.at(e, 'Spine1'); v.ring(p, 3 * s, 1.8 * s, { life: .55 }); v.ring(p, 2.1 * s, 1.1 * s, { c: 'dust', life: .75, delay: .06 });
      v.dust(p, 26, 1.35 * s, 1.35 * s); v.cracks(p, 10, 2.1 * s, 1.3 * s, 5); v.debris(p, 16, 1.1 * s, { c: 'dust' }); v.debris(p, 9, s); v.sparks(p, 24, 1.2 * s); v.shake = 1;
    }
    if (on(3.05)) { const p = v.at(e, 'Spine2'); v.dust(p, 14, s, s); v.sparks(p, 12, s); v.shake = Math.max(v.shake, .4); }
    if (on(3.35)) { const p = v.at(e, 'Spine2'); p.y += .25 * s; v.flash(p, 1.4 * s); v.sparks(p, 18, s); v.debris(p, 5, .9 * s); }
    for (let n = ev(3.35, 5.8, 22); n--;) { const p = v.at(e, 'Spine2'); p.y += .2 * s; v.flame(p, .9 * s); }
    for (let n = ev(3.35, 6.6, 15); n--;) { const p = v.at(e, 'Spine2'); p.y += .35 * s; v.puff(p, 1.25 * s, { c: 'soot', life: R(1.2, 2) }); }
  },
  drone(v, e, on, ev, t) {            // ไฟไหม้ร่วงลงมา ไฟเตือนแดงถี่ขึ้น แล้วระเบิดใหญ่
    const core = () => v.at(e, 'p_core_back'), fans = ['p_fan_fl', 'p_fan_fr', 'p_fan_bl', 'p_fan_br'], s = 1; if (t > 1.2) v.die(e, t, 1.25, 1.26, .35);
    if (on(.05)) { const p = core(); v.flash(p, 1.1); v.sparks(p, 14, s); v.debris(p, 3, .8); }
    for (let n = ev(.05, .74, 65); n--;) { const p = core(); v.flame(p, 1.2); v.puff(p, 1.1, { c: 'soot', vy: R(.1, .4), life: R(.7, 1.2) }); }
    if (on(.71)) { const p = v.base(e); v.dust(p, 12, .65, 1); v.sparks(core(), 18, s); v.debris(core(), 5, .9); v.ring(p, 1.3, .9); v.shake = Math.max(v.shake, .25); }
    for (let n = ev(.74, 1.22, 23); n--;) v.puff(core(), .9);
    for (let n = ev(.78, 1.22, 22); n--;) v.arc(v.at(e, fans[Math.floor(R(0, 4))]), v.at(e, 'p_bomb_front'), 1);
    for (const x of [.8, .95, 1.06, 1.14, 1.2]) if (on(x)) { const p = v.at(e, 'p_bomb_front'); v.ring(p, .95, .5, { c: 'red', life: .16 }); for (let n = 0; n < 6; n++) { const a = n / 6 * 6.28 + x * 9, d = [Math.cos(a), .25, Math.sin(a)]; v.spawn('box', { x: p.x + d[0] * .42, y: p.y + .1, z: p.z + d[2] * .42, c: 'red', life: .11, dir: d, size: [1, .12, .12], s0: .16, s1: .3, fade: .4 }); } }
    if (on(1.25)) { const p = v.base(e); v.scorch(p, .85); v.cracks(p, 7, 1.7, 1, 4.6); p.y = .5; v.boom(p, 1.15); v.debris(p, 16, 1.4); v.dust(p, 18, 1.1, 1.2); v.shake = 1; }
    for (let n = ev(1.27, 2, 24); n--;) for (const f of fans) { const p = v.at(e, f); v.spawn('ico', { x: p.x, y: p.y, z: p.z, c: 'fire', c2: 'soot', life: R(.3, .55), s0: .13, s1: .08, shade: .3, fade: .3 }); }
    for (const [x, f] of [[1.96, 'p_fan_br'], [2.04, 'p_fan_fl'], [2.12, 'p_fan_fr'], [2.2, 'p_fan_bl']]) if (on(x)) { const p = v.at(e, f); v.dust(p, 6, .3, .7); v.sparks(p, 5, .7); }
    for (let n = ev(1.9, 5, 20); n--;) v.flame(v.at(e, 'p_core_front'), .95);
    for (let n = ev(1.9, 5.6, 11); n--;) { const p = v.at(e, 'p_core_front'); p.y += .2; v.puff(p, 1.15, { c: 'soot' }); }
    for (let n = ev(1.9, 4.2, 13); n--;) v.flame(v.at(e, 'p_core_back'), .6);
  },

  // ---------- ท่าสังหารเป็นคู่ (เวลาเริ่มพร้อมกันทั้งสองตัว) ----------
  kill_puncher(v, e, on, ev, t) {     // Shield คนฆ่า: ก้าวเหยียบ เหวี่ยงโล่
    const s = e.s;
    if (on(.375)) { const p = v.at(e, 'LeftFoot'); v.dust(p, 6, .4 * s, .8 * s); }
    if (t > .44 && t < .65) for (const [k, o] of [['ta', [0, .55, 0]], ['tb', [0, .3, 0]], ['tc', [0, .05, 0]]]) v.trail(e, k, v.at(e, 'RightForeArm', o), .035 * s, k === 'tb' ? 'spark' : 'white');
  },
  death_shield(v, e, on, ev, t) {     // Puncher ถูกโล่อัดลงพื้น
    const s = e.s; v.die(e, t, .6, 1.42);
    if (on(.565)) { const p = v.at(e, 'Head'); v.flash(p, 1.7 * s); v.sparks(p, 26, 1.2 * s); }
    if (on(.635)) {
      const p = v.at(e, 'Spine1'), b = v.base(e); p.y = .25; v.ring(p, 2.6 * s, 1.7 * s, { life: .5 }); v.ring(p, 1.8 * s, 1 * s, { c: 'dust', life: .7, delay: .05 });
      v.dust(p, 22, 1.15 * s, 1.25 * s); v.cracks(p, 10, 2 * s, 1.25 * s, 5); v.debris(p, 14, 1.1 * s, { c: 'dust' }); v.debris(p, 9, s); v.sparks(p, 20, 1.3 * s); v.shake = Math.max(v.shake, .85);
    }
    if (on(.82)) v.dust(v.base(e), 8, .7 * s, .8 * s);
    for (let n = ev(.7, 1.45, 14); n--;) v.arcOn(e, ARMS);
    for (let n = ev(1.05, 4.6, 9); n--;) { const p = v.at(e, 'Spine2'); p.y += .12 * s; v.puff(p, s); }
    if (on(1.42)) v.sparks(v.at(e, 'Head'), 8, .7 * s);
    for (let n = ev(1.9, 3.6, 2); n--;) v.arcOn(e, ARMS, .16);
  },
};
