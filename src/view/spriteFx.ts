// อนุภาคเรืองแสงแบบนุ่ม (glow / ประกายยืดตามความเร็ว / วงคลื่น / ควัน / แสงแฉก / ถ่านไฟ)
// วาดด้วย shader ทั้งหมด ไม่ใช้ texture · 2 ชั้น: บวกแสง (ไฟ แสง ประกาย) และผสมปกติ (ควัน ฝุ่น รอยไหม้)
// อนุภาคทุกตัวในชั้นเดียวกันวาดใน draw call เดียว (instanced) จึงเบาพอสำหรับการ์ดจอในตัว
import * as THREE from 'three';

export const SHAPE = { glow: 0, spark: 1, ring: 2, smoke: 3, flare: 4, ember: 5 } as const;
export type ShapeName = keyof typeof SHAPE;
/** billboard = หันหากล้อง · flat = นอนบนพื้น · facing = ตั้งฉากกับทิศ (nx, ny, nz) */
export type Orient = 'billboard' | 'flat' | 'facing';

export interface SpriteOpts {
  x: number; y: number; z: number;
  vx?: number; vy?: number; vz?: number;
  shape?: ShapeName;
  /** ขนาด (เส้นผ่านศูนย์กลาง) ตอนเกิด และตอนหมดอายุ */
  size: number; size1?: number;
  /** สีตอนเกิด และสีตอนหมดอายุ (ไล่สี เช่น ขาว → ส้ม → แดงเข้ม) */
  color: number; color1?: number;
  alpha?: number;
  life: number;
  /** รอกี่วินาทีก่อนโผล่ (ทำลำดับเหตุการณ์ในครั้งเดียว) */
  delay?: number;
  gravity?: number; drag?: number;
  rot?: number; spin?: number;
  /** ประกาย: ยืดตามความเร็ว (วินาที) */
  stretch?: number;
  /** flat/facing: ยืดแนวนอน (เช่น รอยร้าวยาว) */
  aspect?: number;
  orient?: Orient;
  nx?: number; ny?: number; nz?: number;
  /** false = ชั้นผสมปกติ (ควัน ฝุ่น รอยไหม้) */
  additive?: boolean;
  /** สัดส่วนอายุช่วงค่อยๆ ขึ้น */
  fadeIn?: number;
  /** หยุดที่พื้น */
  floor?: boolean;
}

const VERT = /* glsl */ `
attribute vec4 aPosSize;
attribute vec4 aVel;
attribute vec4 aCol;
attribute vec4 aMisc;
varying vec2 vUv;
varying vec4 vCol;
varying float vShape;
varying float vSeed;
void main() {
  vUv = uv;
  vCol = aCol;
  vShape = aMisc.x;
  vSeed = aMisc.w;
  vec3 c = aPosSize.xyz;
  float size = aPosSize.w;
  vec2 q = position.xy;
  float rot = aMisc.y;
  float orient = aMisc.z;
  if (orient > 0.5) {
    float cs = cos(rot), sn = sin(rot);
    float ax = max(aVel.w, 0.001);
    vec2 r2 = vec2(cs * q.x * ax - sn * q.y, sn * q.x * ax + cs * q.y) * size;
    vec3 wp;
    if (orient < 1.5) {
      wp = c + vec3(r2.x, 0.0, r2.y);
    } else {
      vec3 n = normalize(aVel.xyz);
      vec3 t1 = normalize(cross(n, abs(n.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0)));
      vec3 t2 = cross(n, t1);
      wp = c + t1 * r2.x + t2 * r2.y;
    }
    gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
    return;
  }
  vec4 mv = viewMatrix * vec4(c, 1.0);
  vec2 dir = vec2(cos(rot), sin(rot));
  float stretch = 1.0;
  if (aVel.w > 0.0) {
    vec3 vv = (viewMatrix * vec4(aVel.xyz, 0.0)).xyz;
    float l = length(vv.xy);
    if (l > 1e-4) dir = vv.xy / l;
    stretch = 1.0 + l * aVel.w / max(size, 0.01);
  }
  vec2 perp = vec2(-dir.y, dir.x);
  mv.xy += dir * q.x * size * stretch + perp * q.y * size;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
varying vec2 vUv;
varying vec4 vCol;
varying float vShape;
varying float vSeed;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float m;
  if (vShape < 0.5) {                      // glow: แสงนุ่ม
    m = pow(max(0.0, 1.0 - r), 2.0);
  } else if (vShape < 1.5) {               // spark: เส้นประกาย หัวท้ายเรียว
    m = (1.0 - p.x * p.x) * pow(max(0.0, 1.0 - abs(p.y)), 2.5);
  } else if (vShape < 2.5) {               // ring: วงคลื่น
    float d = abs(r - 0.8);
    m = pow(max(0.0, 1.0 - d / 0.2), 2.0) * step(r, 1.0);
  } else if (vShape < 3.5) {               // smoke: ขอบฟุ้งเป็นลาย
    float n = noise(p * 2.2 + vSeed * 13.0) * 0.65 + noise(p * 4.7 - vSeed * 7.0) * 0.35;
    m = smoothstep(1.0, 0.2, r + (n - 0.5) * 0.7);
  } else if (vShape < 4.5) {               // flare: แกนสว่าง + แฉก 4 ทิศ
    float core = pow(max(0.0, 1.0 - r), 3.0);
    float rays = max(0.0, 1.0 - abs(p.x) * 14.0) + max(0.0, 1.0 - abs(p.y) * 14.0);
    m = core + rays * pow(max(0.0, 1.0 - r), 1.5) * 0.8;
  } else {                                 // ember: จุดไฟแข็ง
    m = pow(max(0.0, 1.0 - r), 1.3);
  }
  float a = vCol.a * m;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vCol.rgb, min(a, 1.0));
  #include <colorspace_fragment>
}`;

const ORIENT: Record<Orient, number> = { billboard: 0, flat: 1, facing: 2 };

class Particle {
  on = false;
  x = 0; y = 0; z = 0; vx = 0; vy = 0; vz = 0;
  age = 0; life = 1;
  s0 = 1; s1 = 1;
  r0 = 1; g0 = 1; b0 = 1; r1 = 1; g1 = 1; b1 = 1; a = 1;
  shape = 0; rot = 0; spin = 0; drag = 0; gravity = 0; stretch = 0; aspect = 1;
  orient = 0; nx = 0; ny = 1; nz = 0; seed = 0; fadeIn = 0.08; floor = false;
}

const _c0 = new THREE.Color();
const _c1 = new THREE.Color();

class Layer {
  readonly mesh: THREE.Mesh;
  private geo: THREE.InstancedBufferGeometry;
  private aPos: THREE.InstancedBufferAttribute;
  private aVel: THREE.InstancedBufferAttribute;
  private aCol: THREE.InstancedBufferAttribute;
  private aMisc: THREE.InstancedBufferAttribute;
  private ps: Particle[] = [];
  private cursor = 0;

  constructor(cap: number, additive: boolean) {
    const base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.getAttribute('position'));
    geo.setAttribute('uv', base.getAttribute('uv'));
    const mk = (): THREE.InstancedBufferAttribute => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.aPos = mk(); this.aVel = mk(); this.aCol = mk(); this.aMisc = mk();
    geo.setAttribute('aPosSize', this.aPos);
    geo.setAttribute('aVel', this.aVel);
    geo.setAttribute('aCol', this.aCol);
    geo.setAttribute('aMisc', this.aMisc);
    geo.instanceCount = 0;
    this.geo = geo;
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 7 : 6;
    for (let i = 0; i < cap; i++) this.ps.push(new Particle());
  }

  take(): Particle {
    const n = this.ps.length;
    for (let k = 0; k < n; k++) {
      const i = (this.cursor + k) % n;
      if (!this.ps[i].on) { this.cursor = (i + 1) % n; return this.ps[i]; }
    }
    const p = this.ps[this.cursor];   // เต็ม: ใช้ตัวที่เก่าที่สุดแทน
    this.cursor = (this.cursor + 1) % n;
    return p;
  }

  update(dt: number): void {
    const P = this.aPos.array as Float32Array, V = this.aVel.array as Float32Array;
    const C = this.aCol.array as Float32Array, M = this.aMisc.array as Float32Array;
    let n = 0;
    for (const p of this.ps) {
      if (!p.on) continue;
      p.age += dt;
      if (p.age >= p.life) { p.on = false; continue; }
      if (p.age < 0) continue;   // ยังไม่ถึงเวลาโผล่
      if (p.drag > 0) { const k = Math.exp(-p.drag * dt); p.vx *= k; p.vy *= k; p.vz *= k; }
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.floor && p.y < 0.04) { p.y = 0.04; if (p.vy < 0) p.vy = 0; p.vx *= 0.7; p.vz *= 0.7; }
      p.rot += p.spin * dt;
      const k = p.age / p.life;
      const sz = p.s0 + (p.s1 - p.s0) * (1 - (1 - k) * (1 - k));
      const fade = k < p.fadeIn ? k / p.fadeIn : 1 - Math.pow((k - p.fadeIn) / (1 - p.fadeIn), 1.6);
      const o = n * 4;
      P[o] = p.x; P[o + 1] = p.y; P[o + 2] = p.z; P[o + 3] = sz;
      if (p.orient === 2) { V[o] = p.nx; V[o + 1] = p.ny; V[o + 2] = p.nz; V[o + 3] = p.aspect; }
      else if (p.orient === 1) { V[o] = 0; V[o + 1] = 1; V[o + 2] = 0; V[o + 3] = p.aspect; }
      else { V[o] = p.vx; V[o + 1] = p.vy; V[o + 2] = p.vz; V[o + 3] = p.stretch; }
      C[o] = p.r0 + (p.r1 - p.r0) * k; C[o + 1] = p.g0 + (p.g1 - p.g0) * k; C[o + 2] = p.b0 + (p.b1 - p.b0) * k;
      C[o + 3] = p.a * Math.max(0, fade);
      M[o] = p.shape; M[o + 1] = p.rot; M[o + 2] = p.orient; M[o + 3] = p.seed;
      n++;
    }
    this.geo.instanceCount = n;
    for (const a of [this.aPos, this.aVel, this.aCol, this.aMisc]) {
      a.clearUpdateRanges();
      if (n > 0) { a.addUpdateRange(0, n * 4); a.needsUpdate = true; }
    }
    this.mesh.visible = n > 0;
  }

  clear(): void {
    for (const p of this.ps) p.on = false;
    this.geo.instanceCount = 0;
    this.mesh.visible = false;
  }
}

export class SpriteFx {
  private add: Layer;
  private alpha: Layer;

  constructor(parent: THREE.Object3D) {
    this.add = new Layer(2200, true);
    this.alpha = new Layer(1200, false);
    parent.add(this.alpha.mesh, this.add.mesh);
  }

  spawn(o: SpriteOpts): void {
    const p = (o.additive === false ? this.alpha : this.add).take();
    p.on = true;
    p.x = o.x; p.y = o.y; p.z = o.z;
    p.vx = o.vx ?? 0; p.vy = o.vy ?? 0; p.vz = o.vz ?? 0;
    // อายุติดลบ = ยังรอโผล่ · เริ่มนับ 0 ตอนโผล่จริง
    p.age = -(o.delay ?? 0); p.life = o.life;
    p.s0 = o.size; p.s1 = o.size1 ?? o.size;
    _c0.setHex(o.color); _c1.setHex(o.color1 ?? o.color);
    p.r0 = _c0.r; p.g0 = _c0.g; p.b0 = _c0.b; p.r1 = _c1.r; p.g1 = _c1.g; p.b1 = _c1.b;
    p.a = o.alpha ?? 1;
    p.shape = SHAPE[o.shape ?? 'glow'];
    p.rot = o.rot ?? Math.random() * Math.PI * 2;
    p.spin = o.spin ?? 0;
    p.drag = o.drag ?? 0; p.gravity = o.gravity ?? 0;
    p.stretch = o.stretch ?? 0; p.aspect = o.aspect ?? 1;
    p.orient = ORIENT[o.orient ?? 'billboard'];
    p.nx = o.nx ?? 0; p.ny = o.ny ?? 1; p.nz = o.nz ?? 0;
    p.seed = Math.random();
    p.fadeIn = o.fadeIn ?? 0.08;
    p.floor = o.floor ?? false;
  }

  update(dt: number): void {
    this.add.update(dt);
    this.alpha.update(dt);
  }

  clear(): void {
    this.add.clear();
    this.alpha.clear();
  }
}
