import * as THREE from 'three';
import type { HitCause, Projectile } from '../sim/battle';

/** ฟิลด์ของ projectile ที่ฝั่งภาพต้องใช้ (Projectile ของ sim ใช้แทนได้ตรงๆ) */
export type ProjectileView = Pick<Projectile, 'id' | 'kind' | 'team' | 'x' | 'y' | 'z' | 'tx' | 'ty' | 'tz'>;

const POOL_SIZE = 720;
const BULLET_COLORS = [0x8ff0ff, 0xffa04d] as const;

interface Particle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  age: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  drag: number;
  spinX: number;
  spinY: number;
  spinZ: number;
  s0: number;
  s1: number;
  alpha: number;
  fade: boolean;
  /** กระดาษสี: หยุดเมื่อถึงพื้น */
  landing: boolean;
}

interface SpawnOpts {
  vx?: number;
  vy?: number;
  vz?: number;
  gravity?: number;
  drag?: number;
  spin?: number;
  alpha?: number;
  fade?: boolean;
  landing?: boolean;
  rx?: number;
  ry?: number;
  rz?: number;
  /** เรืองแสง (บวกสีซ้อนกัน) สำหรับไฟ แสงวาบ ประกาย */
  add?: boolean;
}

const rand = (a: number, b: number): number => a + Math.random() * (b - a);
const UP = new THREE.Vector3(0, 1, 0);

/**
 * เอฟเฟกต์การ์ตูน: กระสุน ระเบิด ควัน ประกาย กระดาษสี
 * อนุภาคทั้งหมดมาจาก pool 420 ตัวที่สร้างไว้ตั้งแต่ต้น ไม่สร้างใหม่ระหว่างเล่น
 * (ไม่มีเลือด ศพ หรือชิ้นส่วนแตก)
 */
export class Effects {
  readonly root = new THREE.Group();
  private pool: Particle[] = [];
  private cursor = 0;

  private geoPuff = new THREE.IcosahedronGeometry(1, 1);
  private geoStar = new THREE.OctahedronGeometry(1, 0);
  private geoRingFlat: THREE.RingGeometry;
  private geoRingUp = new THREE.RingGeometry(0.78, 1, 28);
  private geoChunk = new THREE.BoxGeometry(1, 1, 1);
  private geoShard = new THREE.TetrahedronGeometry(1, 0);
  private geoThinRing = new THREE.RingGeometry(0.93, 1, 48);

  private bulletGeo = new THREE.CapsuleGeometry(0.07, 0.16, 3, 6);
  private bulletMats: [THREE.MeshBasicMaterial, THREE.MeshBasicMaterial] = [
    new THREE.MeshBasicMaterial({ color: BULLET_COLORS[0] }),
    new THREE.MeshBasicMaterial({ color: BULLET_COLORS[1] }),
  ];
  private bombGeo = new THREE.SphereGeometry(0.2, 12, 8);
  private bombMat = new THREE.MeshLambertMaterial({ color: 0x1b1c20 });
  private projMeshes = new Map<number, THREE.Mesh>();
  private freeBullets: THREE.Mesh[] = [];
  private freeBombs: THREE.Mesh[] = [];
  private seen = new Set<number>();
  private dir = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.geoRingFlat = new THREE.RingGeometry(0.78, 1, 32);
    this.geoRingFlat.rotateX(-Math.PI / 2);
    scene.add(this.root);

    for (let i = 0; i < POOL_SIZE; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(this.geoPuff, mat);
      mesh.visible = false;
      mesh.matrixAutoUpdate = true;
      this.root.add(mesh);
      this.pool.push({
        mesh,
        mat,
        active: false,
        age: 0,
        life: 1,
        vx: 0,
        vy: 0,
        vz: 0,
        gravity: 0,
        drag: 0,
        spinX: 0,
        spinY: 0,
        spinZ: 0,
        s0: 1,
        s1: 1,
        alpha: 1,
        fade: true,
        landing: false,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // กระสุน / ระเบิด

  syncProjectiles(list: readonly ProjectileView[]): void {
    const seen = this.seen;
    seen.clear();
    for (const p of list) {
      seen.add(p.id);
      let mesh = this.projMeshes.get(p.id);
      if (!mesh) {
        mesh = p.kind === 'bomb' ? this.takeBomb() : this.takeBullet(p.team);
        this.projMeshes.set(p.id, mesh);
      }
      mesh.position.set(p.x, p.y, p.z);
      if (p.kind === 'bullet') {
        this.dir.set(p.tx - p.x, p.ty - p.y, p.tz - p.z);
        if (this.dir.lengthSq() > 1e-8) {
          this.dir.normalize();
          mesh.quaternion.setFromUnitVectors(UP, this.dir);
        }
      }
    }
    for (const [id, mesh] of this.projMeshes) {
      if (!seen.has(id)) this.releaseProjectile(id, mesh);
    }
  }

  private takeBullet(team: number): THREE.Mesh {
    const m = this.freeBullets.pop() ?? this.newBullet();
    m.material = this.bulletMats[team === 1 ? 1 : 0];
    m.visible = true;
    return m;
  }

  private newBullet(): THREE.Mesh {
    const m = new THREE.Mesh(this.bulletGeo, this.bulletMats[0]);
    m.userData.kind = 'bullet';
    this.root.add(m);
    return m;
  }

  private takeBomb(): THREE.Mesh {
    let m = this.freeBombs.pop();
    if (!m) {
      m = new THREE.Mesh(this.bombGeo, this.bombMat);
      m.castShadow = true;
      m.userData.kind = 'bomb';
      this.root.add(m);
    }
    m.visible = true;
    return m;
  }

  private releaseProjectile(id: number, mesh: THREE.Mesh): void {
    mesh.visible = false;
    this.projMeshes.delete(id);
    if (mesh.userData.kind === 'bomb') this.freeBombs.push(mesh);
    else this.freeBullets.push(mesh);
  }

  // ---------------------------------------------------------------------------
  // เหตุการณ์

  hit(x: number, y: number, z: number, cause: HitCause): void {
    const n = cause === 'smash' || cause === 'bomb' ? 3 : 5;
    const block = cause === 'block';
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = rand(2.5, 4.5);
      this.spawn(this.geoStar, block ? 0x8fd8ff : Math.random() < 0.5 ? 0xffffff : 0xfff3a8, x, y, z, 0.28, 0.15, 0.05, {
        vx: Math.cos(a) * sp,
        vy: rand(0.5, 3),
        vz: Math.sin(a) * sp,
        gravity: 4,
        drag: 4,
        spin: 12,
      });
    }
    if (cause === 'punch') {
      this.spawn(this.geoRingUp, 0xffffff, x, y, z + 0.05, 0.15, 0.12, 0.6, { alpha: 0.9 });
    }
  }

  explosion(x: number, z: number, r: number): void {
    // แสงวาบ
    this.spawn(this.geoPuff, 0xffd36b, x, 0.6, z, 0.24, 0.2 * r, 0.9 * r, { alpha: 0.9 });
    // ลูกไฟ
    this.spawn(this.geoPuff, 0xff7a3d, x, 0.5, z, 0.5, 0.25 * r, 0.6 * r, { vy: 1.6, alpha: 0.95 });
    // วงแหวนพื้น
    this.spawn(this.geoRingFlat, 0xffe2a8, x, 0.05, z, 0.45, 0.2 * r, r, { alpha: 0.8 });
    // ควัน 9 ก้อน
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + rand(-0.25, 0.25);
      const sp = rand(3, 5) * Math.max(0.6, r / 2);
      const g = Math.floor(rand(0x7a, 0xa4));
      const col = (g << 16) | ((g + 3) << 8) | (g + 8);
      const size = rand(0.35, 0.5) * Math.max(1, r * 0.8);
      this.spawn(this.geoPuff, col, x + Math.cos(a) * 0.3, rand(0.3, 0.8), z + Math.sin(a) * 0.3, rand(1.1, 1.6), size * 0.5, size * 1.6, {
        vx: Math.cos(a) * sp,
        vy: rand(0.3, 1),
        vz: Math.sin(a) * sp,
        gravity: -2.2, // ลอยขึ้น
        drag: 3.2,
        spin: 1.5,
        alpha: 0.85,
      });
    }
  }

  smash(x: number, z: number, r: number): void {
    this.spawn(this.geoRingFlat, 0xffffff, x, 0.05, z, 0.4, 0.3, r + 0.4, { alpha: 0.85 });
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + rand(-0.3, 0.3);
      const sp = rand(2.5, 4);
      this.spawn(this.geoPuff, 0xd9c7a7, x + Math.cos(a) * 0.4, 0.2, z + Math.sin(a) * 0.4, rand(0.6, 0.9), 0.22, rand(0.5, 0.7), {
        vx: Math.cos(a) * sp,
        vy: rand(0.8, 1.6),
        vz: Math.sin(a) * sp,
        gravity: 2,
        drag: 3,
        spin: 2,
        alpha: 0.85,
      });
    }
  }

  dust(x: number, z: number): void {
    for (let i = 0; i < 4; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = rand(0.8, 1.6);
      this.spawn(this.geoPuff, 0xd9c7a7, x, 0.12, z, rand(0.5, 0.7), 0.18, rand(0.4, 0.55), {
        vx: Math.cos(a) * sp,
        vy: rand(0.3, 0.8),
        vz: Math.sin(a) * sp,
        gravity: 1,
        drag: 3,
        spin: 1.5,
        alpha: 0.8,
      });
    }
  }

  sparkle(x: number, y: number, z: number): void {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + rand(-0.3, 0.3);
      const sp = rand(0.8, 2);
      this.spawn(this.geoStar, i % 2 === 0 ? 0x8ff0ff : 0xffffff, x, y, z, rand(0.9, 1.2), 0.14, 0.08, {
        vx: Math.cos(a) * sp,
        vy: rand(3.5, 5),
        vz: Math.sin(a) * sp,
        gravity: 9,
        drag: 0.6,
        spin: 10,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // เอฟเฟกต์ฉากปิดท้าย (ใหญ่ เรืองแสง)

  /** แสงวาบทรงกลมขยายเร็ว */
  flash(x: number, y: number, z: number, color: number, size: number, life = 0.25): void {
    this.spawn(this.geoPuff, color, x, y, z, life, size * 0.2, size, { alpha: 1, add: true });
    this.spawn(this.geoPuff, 0xffffff, x, y, z, life * 0.6, size * 0.1, size * 0.5, { alpha: 1, add: true });
  }

  /** ประกายไฟกระจาย */
  sparks(x: number, y: number, z: number, n: number, speed: number, color = 0xffd36b): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, e = rand(-0.3, 1.2);
      const sp = speed * rand(0.5, 1.2);
      this.spawn(this.geoStar, Math.random() < 0.3 ? 0xffffff : color, x, y, z, rand(0.35, 0.8), rand(0.06, 0.14), 0.02, {
        vx: Math.cos(a) * Math.cos(e) * sp, vy: Math.sin(e) * sp, vz: Math.sin(a) * Math.cos(e) * sp,
        gravity: 14, drag: 1.5, spin: 20, add: true,
      });
    }
  }

  /** เศษชิ้นส่วน (ก้อนปูน/เหล็ก) ตกลงพื้น */
  debris(x: number, y: number, z: number, n: number, speed: number, color = 0x8a8478, dirX = 0, dirZ = 0): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * rand(0.4, 1.1);
      const s = rand(0.08, 0.28);
      const shade = rand(0.75, 1.15);
      const c = new THREE.Color(color).multiplyScalar(shade).getHex();
      this.spawn(Math.random() < 0.5 ? this.geoChunk : this.geoShard, c, x + rand(-0.3, 0.3), y + rand(-0.2, 0.3), z + rand(-0.3, 0.3), rand(1.6, 2.6), s, s, {
        vx: Math.cos(a) * sp + dirX * speed, vy: rand(2.5, 7), vz: Math.sin(a) * sp + dirZ * speed,
        gravity: 18, drag: 0.4, spin: 9, fade: false, landing: true,
      });
    }
  }

  /** คลื่นกระแทก: วงแหวนบนพื้น หรือแนวตั้งหันตามทิศ (dirX, dirZ) */
  shockwave(x: number, y: number, z: number, r: number, color = 0xffffff, life = 0.5, dirX?: number, dirZ?: number): void {
    if (dirX === undefined || dirZ === undefined) {
      this.spawn(this.geoRingFlat, color, x, y, z, life, 0.3, r, { alpha: 0.9, add: true });
    } else {
      this.spawn(this.geoThinRing, color, x, y, z, life, 0.2, r, { alpha: 0.95, add: true, ry: Math.atan2(dirX, dirZ) });
    }
  }

  /** ลูกไฟซ้อนหลายชั้น */
  fireball(x: number, y: number, z: number, size: number): void {
    const cols = [0xfff2b0, 0xffc04a, 0xff7a2a, 0xe0401a];
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2, d = rand(0, size * 0.5);
      this.spawn(this.geoPuff, cols[i % cols.length], x + Math.cos(a) * d, y + rand(0, size * 0.4), z + Math.sin(a) * d,
        rand(0.45, 0.9), size * 0.25, size * rand(0.6, 1.0), { vy: rand(1, 3), drag: 2, spin: 1, alpha: 0.9, add: true });
    }
  }

  /** ควันก้อนใหญ่ลอยขึ้นช้าๆ */
  smoke(x: number, y: number, z: number, n: number, size: number, rise = 2, life = 3): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = rand(0.5, 2.5);
      const g = Math.floor(rand(0x38, 0x6a));
      this.spawn(this.geoPuff, (g << 16) | (g << 8) | (g + 6), x + Math.cos(a) * rand(0, size), y + rand(0, size * 0.6), z + Math.sin(a) * rand(0, size),
        life * rand(0.7, 1.2), size * 0.4, size * rand(1.2, 2), { vx: Math.cos(a) * sp, vy: rise * rand(0.6, 1.4), vz: Math.sin(a) * sp, drag: 1.2, spin: 0.6, alpha: 0.8 });
    }
  }

  /** รอยแตกบนพื้น (วงมืดค้างนาน) */
  crack(x: number, z: number, r: number): void {
    this.spawn(this.geoRingFlat, 0x16120e, x, 0.04, z, 3.5, r * 0.9, r, { alpha: 0.75, fade: true });
    this.spawn(this.geoRingFlat, 0x2a2018, x, 0.035, z, 3.5, r * 0.45, r * 0.55, { alpha: 0.6, fade: true });
  }

  /** ระเบิดใหญ่แบบเวอร์ๆ */
  megaExplosion(x: number, z: number, scale: number, flashLife = 0.35): void {
    this.flash(x, 1.5 * scale, z, 0xffe7a0, 6 * scale, flashLife);
    this.fireball(x, 0.8 * scale, z, 3.2 * scale);
    this.fireball(x, 2.4 * scale, z, 2.4 * scale);
    this.shockwave(x, 0.08, z, 9 * scale, 0xffd9a0, 0.7);
    this.shockwave(x, 0.1, z, 5 * scale, 0xffffff, 0.45);
    this.sparks(x, 1.2, z, 40, 14 * scale);
    this.debris(x, 0.6, z, 24, 6 * scale, 0x5a5048);
    this.smoke(x, 1, z, 22, 1.8 * scale, 2.6, 4);
    this.crack(x, z, 3.5 * scale);
  }

  /** ประกายดาวบนฟ้า (โดนต่อยลอยหายไป) */
  twinkle(x: number, y: number, z: number): void {
    this.spawn(this.geoStar, 0xffffff, x, y, z, 0.7, 0.2, 2.6, { alpha: 1, add: true, spin: 3 });
    this.spawn(this.geoPuff, 0xbfe8ff, x, y, z, 0.5, 0.2, 3.5, { alpha: 0.8, add: true });
  }

  /** ก้อนควัน/แสงเดี่ยวไว้ทำทางยาว (เรียกทุกเฟรม) */
  trail(x: number, y: number, z: number, color: number, size: number, life = 0.5, add = true): void {
    this.spawn(this.geoPuff, color, x, y, z, life, size, size * 0.2, { alpha: 0.85, add });
  }

  update(dt: number): void {
    for (const p of this.pool) {
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      const m = p.mesh;
      if (p.drag > 0) {
        const k = Math.exp(-p.drag * dt);
        p.vx *= k;
        p.vy *= k;
        p.vz *= k;
      }
      p.vy -= p.gravity * dt;
      m.position.x += p.vx * dt;
      m.position.y += p.vy * dt;
      m.position.z += p.vz * dt;
      if (p.landing && m.position.y <= 0.06 && p.vy < 0) {
        // เศษชิ้นส่วนตกถึงพื้น: หยุดนิ่ง
        m.position.y = 0.06; p.vy = 0; p.vx *= 0.3; p.vz *= 0.3; p.drag = 6;
        p.spinX = p.spinY = p.spinZ = 0;
      }
      m.rotation.x += p.spinX * dt;
      m.rotation.y += p.spinY * dt;
      m.rotation.z += p.spinZ * dt;

      const t = p.age / p.life;
      const e = 1 - (1 - t) * (1 - t); // ease-out
      m.scale.setScalar(p.s0 + (p.s1 - p.s0) * e);
      p.mat.opacity = p.fade ? p.alpha * (1 - t * t) : p.alpha;
    }
  }

  clear(): void {
    for (const p of this.pool) {
      p.active = false;
      p.mesh.visible = false;
    }
    for (const [id, mesh] of this.projMeshes) this.releaseProjectile(id, mesh);
  }

  // ---------------------------------------------------------------------------

  /** หยิบอนุภาคว่างจาก pool (ถ้าเต็ม ใช้ตัวถัดไปแบบวน) */
  private take(): Particle {
    const n = this.pool.length;
    for (let k = 0; k < n; k++) {
      const i = (this.cursor + k) % n;
      const p = this.pool[i]!;
      if (!p.active) {
        this.cursor = (i + 1) % n;
        return p;
      }
    }
    const p = this.pool[this.cursor]!;
    this.cursor = (this.cursor + 1) % n;
    return p;
  }

  private spawn(
    geo: THREE.BufferGeometry,
    color: number,
    x: number,
    y: number,
    z: number,
    life: number,
    s0: number,
    s1: number,
    o: SpawnOpts = {},
  ): void {
    const p = this.take();
    const m = p.mesh;
    m.geometry = geo;
    p.mat.color.setHex(color);
    p.active = true;
    p.age = 0;
    p.life = life;
    p.vx = o.vx ?? 0;
    p.vy = o.vy ?? 0;
    p.vz = o.vz ?? 0;
    p.gravity = o.gravity ?? 0;
    p.drag = o.drag ?? 0;
    const sp = o.spin ?? 0;
    p.spinX = sp ? rand(-sp, sp) : 0;
    p.spinY = sp ? rand(-sp, sp) : 0;
    p.spinZ = sp ? rand(-sp, sp) : 0;
    p.s0 = s0;
    p.s1 = s1;
    p.alpha = o.alpha ?? 1;
    p.fade = o.fade ?? true;
    p.landing = o.landing ?? false;
    m.position.set(x, y, z);
    m.rotation.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0);
    m.scale.setScalar(s0);
    p.mat.opacity = p.alpha;
    p.mat.blending = o.add ? THREE.AdditiveBlending : THREE.NormalBlending;
    m.visible = true;
  }
}
