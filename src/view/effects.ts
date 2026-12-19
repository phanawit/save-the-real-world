import * as THREE from 'three';
import type { HitCause, Projectile } from '../sim/battle';
import { SpriteFx } from './spriteFx';

/** ฟิลด์ของ projectile ที่ฝั่งภาพต้องใช้ (Projectile ของ sim ใช้แทนได้ตรงๆ) */
export type ProjectileView = Pick<Projectile, 'id' | 'kind' | 'team' | 'x' | 'y' | 'z' | 'tx' | 'ty' | 'tz'>;

const POOL_SIZE = 360;   // ชิ้นแข็ง (เศษหิน) · แสง/ไฟ/ควันใช้ SpriteFx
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

/** คมดาบรูปพระจันทร์เสี้ยว: หนากลาง บางปลาย · flat = นอนราบ (ฟันแนวนอน) ไม่งั้นตั้งขึ้น (ฟันแนวตั้ง) · กึ่งกลางชี้ +X */
function crescentGeo(theta: number, w: number, flat: boolean): THREE.BufferGeometry {
  const N = 48, pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, a = -theta / 2 + theta * t;
    const ri = 1 - w * Math.sin(Math.PI * t);
    const ca = Math.cos(a), sa = Math.sin(a);
    if (flat) pos.push(ca * ri, 0, -sa * ri, ca, 0, -sa);
    else pos.push(ca * ri, sa * ri, 0, ca, sa, 0);
    if (i < N) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

/** ชิ้นคมดาบ/รอยแผลที่ขยับเอง (ไม่ใช่อนุภาคทั่วไป) */
interface Blade {
  mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; on: boolean; age: number; life: number;
  /** หมุนรอบแกนตั้งจาก rot0 ไป rot1 · เลื่อนจาก p0 ไป p1 · ขยายจาก s0 ไป s1 */
  rot0: number; rot1: number; p0: THREE.Vector3; p1: THREE.Vector3; s0: THREE.Vector3; s1: THREE.Vector3; alpha: number;
}

/**
 * เอฟเฟกต์การ์ตูน: กระสุน ระเบิด ควัน ประกาย กระดาษสี
 * อนุภาคทั้งหมดมาจาก pool 420 ตัวที่สร้างไว้ตั้งแต่ต้น ไม่สร้างใหม่ระหว่างเล่น
 * (ไม่มีเลือด ศพ หรือชิ้นส่วนแตก)
 */
export class Effects {
  readonly root = new THREE.Group();
  /** อนุภาคเรืองแสงนุ่ม (แสง ไฟ ประกาย ควัน วงคลื่น) */
  readonly spr: SpriteFx;
  private pool: Particle[] = [];
  private cursor = 0;

  private geoPuff = new THREE.IcosahedronGeometry(1, 1);
  private geoRingFlat: THREE.RingGeometry;
  private geoChunk = new THREE.BoxGeometry(1, 1, 1);
  private geoShard = new THREE.TetrahedronGeometry(1, 0);
  private geoSweep = crescentGeo(Math.PI * 0.78, 0.55, true);
  private geoCleave = crescentGeo(Math.PI * 0.9, 0.5, false);
  private geoScar = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private blades: Blade[] = [];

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
    this.spr = new SpriteFx(this.root);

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
        // ทางแสงกระสุน: เส้นประกายยืดตามทิศ + แสงฟุ้งรอบหัว (สีประจำทีม)
        const col = BULLET_COLORS[p.team === 1 ? 1 : 0], d = this.dir;
        this.spr.spawn({ x: p.x, y: p.y, z: p.z, vx: d.x * 30, vy: d.y * 30, vz: d.z * 30, shape: 'spark', size: 0.14, color: 0xffffff, color1: col, life: 0.09, drag: 60, stretch: 0.012, fadeIn: 0.02 });
        this.spr.spawn({ x: p.x, y: p.y, z: p.z, shape: 'glow', size: 0.55, size1: 0.2, color: col, life: 0.08, alpha: 0.6, fadeIn: 0.02 });
      } else {
        // หางระเบิด: ควันจาง + ถ่านไฟส้ม
        if (Math.random() < 0.6) this.spr.spawn({ x: p.x, y: p.y + 0.25, z: p.z, shape: 'smoke', size: 0.2, size1: 0.6, color: 0x6a6a6a, alpha: 0.4, life: 0.45, additive: false, fadeIn: 0.05 });
        this.spr.spawn({ x: p.x, y: p.y + 0.2, z: p.z, shape: 'glow', size: 0.35, size1: 0.1, color: 0xffa040, life: 0.15, alpha: 0.7, fadeIn: 0.02 });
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
  // เหตุการณ์: อนุภาคเรืองแสงนุ่มจาก SpriteFx (ชิ้นแข็งอย่างเศษหินยังใช้ pool เดิม)

  /** โดนตี: แสงแฉก + แสงฟุ้ง + ประกายยืด */
  hit(x: number, y: number, z: number, cause: HitCause): void {
    const S = this.spr;
    if (cause === 'block') {
      S.spawn({ x, y, z, shape: 'flare', size: 0.5, size1: 1.5, color: 0xe8fbff, color1: 0x3fb4ff, life: 0.18, fadeIn: 0.02 });
      S.spawn({ x, y, z, shape: 'ring', size: 0.4, size1: 2.4, color: 0x9fe4ff, color1: 0x2f8cff, life: 0.32, alpha: 0.9, fadeIn: 0.02 });
      this.sparks(x, y, z, 9, 6, 0x8fd8ff);
      return;
    }
    const big = cause === 'smash' || cause === 'bomb';
    S.spawn({ x, y, z, shape: 'flare', size: big ? 0.7 : 0.45, size1: big ? 1.9 : 1.3, color: 0xffffff, color1: 0xffc04a, life: 0.15, fadeIn: 0.02 });
    S.spawn({ x, y, z, shape: 'glow', size: 0.5, size1: big ? 1.8 : 1.2, color: 0xffe0a0, color1: 0xff6a20, life: 0.22, alpha: 0.7, fadeIn: 0.02 });
    this.sparks(x, y, z, big ? 8 : 6, 5.5, 0xffd36b);
  }

  /** ระเบิดของโดรน: แสงวาบ ลูกไฟ คลื่น ประกาย ถ่านไฟ ควัน เศษ รอยไหม้ร้อนแดง */
  explosion(x: number, z: number, r: number): void {
    this.flash(x, 0.9, z, 0xffe7a0, r * 0.8, 0.2);
    this.fireball(x, 0.6, z, r * 0.95);
    this.shockwave(x, 0.06, z, r * 1.6, 0xffd9a0, 0.45);
    this.shockwave(x, 0.07, z, r * 0.9, 0xffffff, 0.3);
    this.sparks(x, 0.6, z, 18, 8, 0xffc04a);
    this.embers(x, 0.5, z, 12, 0xffd060, 0xff3a10, 4);
    this.smoke(x, 0.6, z, 7, r * 0.55, 1.6, 2.2, 0.08);
    this.debris(x, 0.3, z, 6, 4, 0x5a5048);
    this.crack(x, z, r * 0.9, true);
  }

  /** ยักษ์ทุบ: แสงพื้น คลื่นพื้น 3 ชั้น ฝุ่นพุ่งเป็นวง หินกระเด็น พื้นร้าว */
  smash(x: number, z: number, r: number): void {
    const S = this.spr;
    this.flash(x, 0.4, z, 0xfff0d0, r * 0.6, 0.14);
    S.spawn({ x, y: 0.05, z, shape: 'glow', orient: 'flat', size: r, size1: r * 3, color: 0xffe2b0, color1: 0xff9a40, life: 0.35, alpha: 0.6, fadeIn: 0.02 });
    S.spawn({ x, y: 0.06, z, shape: 'ring', orient: 'flat', size: 0.6, size1: (r + 1) * 2, color: 0xffffff, life: 0.3, fadeIn: 0.02 });
    S.spawn({ x, y: 0.07, z, shape: 'ring', orient: 'flat', size: 0.6, size1: (r + 2.2) * 2, color: 0xf0d8b0, life: 0.5, alpha: 0.8, fadeIn: 0.02 });
    S.spawn({ x, y: 0.08, z, shape: 'ring', orient: 'flat', size: 0.6, size1: (r + 3.4) * 2, color: 0xffffff, life: 0.6, alpha: 0.5, delay: 0.06, fadeIn: 0.02 });
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + rand(-0.2, 0.2), sp = rand(3, 6);
      S.spawn({ x: x + Math.cos(a) * 0.5, y: 0.2, z: z + Math.sin(a) * 0.5, vx: Math.cos(a) * sp, vy: rand(0.4, 1.2), vz: Math.sin(a) * sp,
        shape: 'smoke', size: 0.5, size1: rand(1.6, 2.4), color: 0xd4bf98, color1: 0xb8a580, alpha: 0.6, life: rand(0.9, 1.5), drag: 2.2, additive: false, fadeIn: 0.05 });
    }
    this.sparks(x, 0.4, z, 8, 6);
    this.debris(x, 0.3, z, 10, 5, 0x9a8a70);
    this.crack(x, z, r);
  }

  dust(x: number, z: number): void {
    for (let i = 0; i < 5; i++) {
      const a = Math.random() * Math.PI * 2, sp = rand(0.8, 1.8);
      this.spr.spawn({ x, y: 0.15, z, vx: Math.cos(a) * sp, vy: rand(0.2, 0.6), vz: Math.sin(a) * sp, shape: 'smoke', size: 0.3, size1: rand(0.8, 1.2),
        color: 0xcdb894, alpha: 0.55, life: rand(0.5, 0.8), drag: 3, additive: false });
    }
  }

  /** ตาเปลี่ยนสี/ฉลอง: แสงแฉกฟ้า + ถ่านไฟฟ้าลอยขึ้น */
  sparkle(x: number, y: number, z: number): void {
    this.spr.spawn({ x, y, z, shape: 'flare', size: 0.3, size1: 1.3, color: 0xffffff, color1: 0x8ff0ff, life: 0.45, fadeIn: 0.02 });
    this.embers(x, y, z, 10, 0xbff6ff, 0x3fc4ff, 3);
  }

  // ---------------------------------------------------------------------------
  // ชิ้นส่วนพื้นฐาน

  /** แสงวาบ: แสงฟุ้ง (+ แสงแฉกตรงกลาง) */
  flash(x: number, y: number, z: number, color: number, size: number, life = 0.25, core = true): void {
    this.spr.spawn({ x, y, z, shape: 'glow', size: size * 0.8, size1: size * 2.4, color, life, alpha: core ? 0.95 : 0.6, fadeIn: 0.02 });
    if (core) this.spr.spawn({ x, y, z, shape: 'flare', size: size * 0.5, size1: size * 1.6, color: 0xffffff, color1: color, life: life * 0.7, fadeIn: 0.02 });
  }

  /** ประกายไฟ: เส้นยืดตามความเร็ว ร้อนขาวแล้วเป็นสี */
  sparks(x: number, y: number, z: number, n: number, speed: number, color = 0xffd36b): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, e = rand(-0.2, 1.2);
      const sp = speed * rand(0.5, 1.25);
      this.spr.spawn({ x, y, z, vx: Math.cos(a) * Math.cos(e) * sp, vy: Math.sin(e) * sp, vz: Math.sin(a) * Math.cos(e) * sp,
        shape: 'spark', size: rand(0.07, 0.12), color: 0xffffff, color1: color, life: rand(0.25, 0.55), gravity: 12, drag: 1.8, stretch: 0.05, floor: true, fadeIn: 0.02 });
    }
  }

  /** ถ่านไฟลอยฟุ้ง (ค้างนานกว่าประกาย) */
  embers(x: number, y: number, z: number, n: number, color: number, color1: number, speed = 3): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = rand(0.3, 1) * speed;
      this.spr.spawn({ x: x + rand(-0.3, 0.3), y, z: z + rand(-0.3, 0.3), vx: Math.cos(a) * sp, vy: rand(1.5, 4), vz: Math.sin(a) * sp,
        shape: 'ember', size: rand(0.08, 0.14), size1: 0.03, color, color1, life: rand(0.7, 1.4), gravity: 2.5, drag: 1.4, fadeIn: 0.05 });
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

  /** คลื่นกระแทก: วงบนพื้น (+แสงพื้น) หรือวงตั้งหันตามทิศ (dirX, dirZ) */
  shockwave(x: number, y: number, z: number, r: number, color = 0xffffff, life = 0.5, dirX?: number, dirZ?: number): void {
    const facing = dirX !== undefined && dirZ !== undefined;
    this.spr.spawn({ x, y, z, shape: 'ring', size: r * 0.3, size1: r * 2, color, life, alpha: 0.9, fadeIn: 0.02,
      orient: facing ? 'facing' : 'flat', nx: dirX ?? 0, ny: 0, nz: dirZ ?? 0 });
    if (!facing) this.spr.spawn({ x, y: y + 0.01, z, shape: 'glow', orient: 'flat', size: r * 0.4, size1: r * 1.6, color, life: life * 0.7, alpha: 0.35, fadeIn: 0.02 });
  }

  /** ลูกไฟ: แสงฟุ้งหลายก้อน ไล่สีขาวเหลือง → ส้ม → แดงเข้ม ลอยขึ้น */
  fireball(x: number, y: number, z: number, size: number): void {
    const hot = [0xfff2b0, 0xffd060, 0xffa030], cool = [0xff5a10, 0xc02a08, 0x501008];
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2, d = rand(0, size * 0.4), sp = rand(0.5, 2);
      this.spr.spawn({ x: x + Math.cos(a) * d, y: y + rand(0, size * 0.3), z: z + Math.sin(a) * d,
        vx: Math.cos(a) * sp, vy: rand(1.5, 3.5), vz: Math.sin(a) * sp, shape: 'glow',
        size: size * rand(0.5, 0.8), size1: size * rand(1.2, 1.7), color: hot[i % 3], color1: cool[i % 3],
        life: rand(0.45, 0.9), drag: 2.5, alpha: 0.85, fadeIn: 0.03 });
    }
    this.spr.spawn({ x, y, z, shape: 'flare', size: size * 0.6, size1: size * 1.5, color: 0xffffff, color1: 0xffb040, life: 0.2, fadeIn: 0.02 });
  }

  /** ควันนุ่มมีลาย ลอยขึ้นช้าๆ */
  smoke(x: number, y: number, z: number, n: number, size: number, rise = 2, life = 3, delay = 0): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = rand(0.4, 2);
      const g = Math.floor(rand(0x2e, 0x5e));
      const col = (g << 16) | (g << 8) | (g + 6);
      this.spr.spawn({ x: x + Math.cos(a) * rand(0, size), y: y + rand(0, size * 0.6), z: z + Math.sin(a) * rand(0, size),
        vx: Math.cos(a) * sp, vy: rise * rand(0.6, 1.4), vz: Math.sin(a) * sp, shape: 'smoke',
        size: size * rand(0.8, 1.2), size1: size * rand(2.2, 3.2), color: col, color1: col, alpha: 0.6,
        life: life * rand(0.7, 1.2), drag: 1.2, spin: rand(-0.6, 0.6), additive: false, fadeIn: 0.15, delay: delay * rand(0.5, 1.5) });
    }
  }

  /** พื้นร้าว: รอยไหม้นุ่ม + รอยแตกเป็นแฉก (hot = รอยแตกร้อนแดงก่อนดับ) */
  crack(x: number, z: number, r: number, hot = false): void {
    const S = this.spr;
    S.spawn({ x, y: 0.03, z, shape: 'smoke', orient: 'flat', size: r * 1.7, color: 0x14100c, alpha: 0.62, life: 3.5, additive: false, fadeIn: 0.02 });
    const n = 7;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rand(-0.25, 0.25), len = r * rand(0.7, 1.15), w = 0.14;
      const cx = x + Math.cos(a) * len * 0.5, cz = z + Math.sin(a) * len * 0.5;
      S.spawn({ x: cx, y: 0.035, z: cz, shape: 'spark', orient: 'flat', rot: a, size: w, aspect: len / w, color: 0x0d0a08, alpha: 0.85, life: 3.5, additive: false, fadeIn: 0.02 });
      if (hot) S.spawn({ x: cx, y: 0.04, z: cz, shape: 'spark', orient: 'flat', rot: a, size: w * 0.8, aspect: len / (w * 0.8), color: 0xffb040, color1: 0xa01800, alpha: 0.95, life: 0.9, fadeIn: 0.02 });
    }
  }

  /** ระเบิดใหญ่แบบเวอร์ๆ */
  megaExplosion(x: number, z: number, scale: number, flashLife = 0.35): void {
    this.flash(x, 1.5 * scale, z, 0xffe7a0, 3 * scale, flashLife);
    this.fireball(x, 0.8 * scale, z, 3.2 * scale);
    this.fireball(x, 2.4 * scale, z, 2.4 * scale);
    this.shockwave(x, 0.08, z, 9 * scale, 0xffd9a0, 0.7);
    this.shockwave(x, 0.1, z, 5 * scale, 0xffffff, 0.45);
    this.sparks(x, 1.2, z, 40, 14 * scale);
    this.embers(x, 1, z, 24, 0xffd060, 0xff3a10, 6 * scale);
    this.debris(x, 0.6, z, 24, 6 * scale, 0x5a5048);
    this.smoke(x, 1, z, 20, 1.6 * scale, 2.6, 4, 0.15);
    this.crack(x, z, 3.5 * scale, true);
  }

  /** ประกายดาวบนฟ้า (โดนต่อยลอยหายไป) */
  twinkle(x: number, y: number, z: number): void {
    this.spr.spawn({ x, y, z, shape: 'flare', size: 0.4, size1: 5, color: 0xffffff, color1: 0xbfe8ff, life: 0.7, fadeIn: 0.02 });
    this.spr.spawn({ x, y, z, shape: 'glow', size: 0.4, size1: 4, color: 0xbfe8ff, life: 0.5, alpha: 0.8, fadeIn: 0.02 });
  }

  /** ก้อนแสง/ควันเดี่ยวไว้ทำทางยาว (เรียกทุกเฟรม) */
  trail(x: number, y: number, z: number, color: number, size: number, life = 0.5, add = true): void {
    if (add) this.spr.spawn({ x, y, z, shape: 'glow', size: size * 2, size1: size * 0.4, color, life, alpha: 0.85, fadeIn: 0.02 });
    else this.spr.spawn({ x, y, z, shape: 'smoke', size: size * 1.4, size1: size * 3, color, life, alpha: 0.5, additive: false, fadeIn: 0.05 });
  }

  // ---------------------------------------------------------------------------
  // ท่าโจมตีของหุ่นแต่ละตัว

  /** นักต่อย: หมัดพุ่ง (แสงที่กำปั้น + วงลม + เส้นความเร็ว) */
  punchSwing(x: number, y: number, z: number, dirX: number, dirZ: number, color: number): void {
    const S = this.spr;
    S.spawn({ x, y, z, shape: 'flare', size: 0.3, size1: 0.9, color: 0xffffff, color1: color, life: 0.12, fadeIn: 0.02 });
    S.spawn({ x, y, z, shape: 'ring', orient: 'facing', nx: dirX, nz: dirZ, size: 0.3, size1: 1.4, color, life: 0.22, alpha: 0.9, fadeIn: 0.02 });
    for (let i = 0; i < 3; i++) {
      const sp = rand(6, 10), oy = rand(-0.25, 0.25), os = rand(-0.25, 0.25);
      S.spawn({ x: x - dirZ * os, y: y + oy, z: z + dirX * os, vx: dirX * sp, vy: 0, vz: dirZ * sp, shape: 'spark', size: 0.06, color: 0xffffff, color1: color, life: 0.14, drag: 6, stretch: 0.06, fadeIn: 0.02 });
    }
  }

  /** โล่: กระแทกพลังงานสีฟ้า (วงซ้อน + โดมแสง + ประกายเป็นกรวย + วงพื้น) */
  shieldBash(x: number, y: number, z: number, dirX: number, dirZ: number): void {
    const S = this.spr;
    S.spawn({ x, y, z, shape: 'glow', size: 0.6, size1: 2.6, color: 0x9fe4ff, color1: 0x1f6cff, life: 0.3, alpha: 0.7, fadeIn: 0.02 });
    S.spawn({ x, y, z, shape: 'ring', orient: 'facing', nx: dirX, nz: dirZ, size: 0.4, size1: 3.2, color: 0xbff0ff, color1: 0x3f8cff, life: 0.32, fadeIn: 0.02 });
    S.spawn({ x: x + dirX * 0.4, y, z: z + dirZ * 0.4, shape: 'ring', orient: 'facing', nx: dirX, nz: dirZ, size: 0.3, size1: 2, color: 0xffffff, life: 0.24, delay: 0.04, fadeIn: 0.02 });
    S.spawn({ x, y: 0.05, z, shape: 'ring', orient: 'flat', size: 0.5, size1: 3.2, color: 0x7fd0ff, life: 0.4, alpha: 0.7, fadeIn: 0.02 });
    for (let i = 0; i < 10; i++) {
      const a = rand(-0.6, 0.6), ca = Math.cos(a), sa = Math.sin(a), sp = rand(4, 8);
      S.spawn({ x, y: y + rand(-0.3, 0.3), z, vx: (dirX * ca - dirZ * sa) * sp, vy: rand(-1, 2.5), vz: (dirZ * ca + dirX * sa) * sp,
        shape: 'spark', size: 0.08, color: 0xffffff, color1: 0x3fb4ff, life: rand(0.2, 0.4), drag: 3, gravity: 4, stretch: 0.05, fadeIn: 0.02 });
    }
  }

  /** มือปืน: ไฟปากกระบอก (แสงแฉก + เปลวยาวตามทิศ + ประกาย + ควันจาง) */
  muzzleFlash(x: number, y: number, z: number, dirX: number, dirZ: number, color: number): void {
    const S = this.spr;
    S.spawn({ x, y, z, shape: 'flare', size: 0.4, size1: 1.3, color: 0xffffff, color1: color, life: 0.1, fadeIn: 0.02 });
    // เปลวยาว: ประกายที่ยืดตามทิศยิง แทบไม่เคลื่อน
    S.spawn({ x: x + dirX * 0.35, y, z: z + dirZ * 0.35, vx: dirX * 12, vz: dirZ * 12, shape: 'spark', size: 0.22, color: 0xfff6d0, color1: color, life: 0.07, drag: 30, stretch: 0.05, fadeIn: 0.02 });
    S.spawn({ x, y, z, shape: 'glow', size: 0.6, size1: 1.5, color, life: 0.12, alpha: 0.75, fadeIn: 0.02 });
    S.spawn({ x: x + dirX * 0.2, y, z: z + dirZ * 0.2, shape: 'ring', orient: 'facing', nx: dirX, nz: dirZ, size: 0.2, size1: 0.9, color, life: 0.14, alpha: 0.8, fadeIn: 0.02 });
    for (let i = 0; i < 3; i++) {
      const a = rand(-0.5, 0.5), ca = Math.cos(a), sa = Math.sin(a), sp = rand(5, 9);
      S.spawn({ x, y, z, vx: (dirX * ca - dirZ * sa) * sp, vy: rand(0, 2), vz: (dirZ * ca + dirX * sa) * sp, shape: 'spark', size: 0.05, color: 0xffffff, color1: color, life: 0.18, drag: 4, stretch: 0.04, fadeIn: 0.02 });
    }
    S.spawn({ x: x + dirX * 0.3, y, z: z + dirZ * 0.3, vx: dirX * 0.8, vy: 0.5, vz: dirZ * 0.8, shape: 'smoke', size: 0.25, size1: 0.8, color: 0x8a8a8a, alpha: 0.35, life: 0.6, additive: false, fadeIn: 0.1 });
  }

  /** โดรนปล่อยระเบิด: แสงแดงกะพริบใต้เครื่อง */
  bombRelease(x: number, y: number, z: number): void {
    this.spr.spawn({ x, y, z, shape: 'flare', size: 0.3, size1: 1, color: 0xffd0a0, color1: 0xff3a1a, life: 0.18, fadeIn: 0.02 });
    this.spr.spawn({ x, y, z, shape: 'ring', size: 0.3, size1: 1.6, color: 0xff6a4a, life: 0.25, alpha: 0.7, fadeIn: 0.02 });
  }

  /** บอสง้าง: พลังแดงไหลเข้าหาจุดเดียวภายใน dur วินาที แล้วสว่างวาบ */
  bossCharge(x: number, y: number, z: number, dur: number): void {
    const S = this.spr;
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2, e = rand(-0.6, 0.9), r = rand(1.6, 3.2);
      const px = x + Math.cos(a) * Math.cos(e) * r, py = y + Math.sin(e) * r, pz = z + Math.sin(a) * Math.cos(e) * r;
      const t = dur * rand(0.6, 1);
      S.spawn({ x: px, y: py, z: pz, vx: (x - px) / t, vy: (y - py) / t, vz: (z - pz) / t, shape: 'spark', size: 0.07, color: 0xff6a4a, color1: 0xffffff,
        life: t, stretch: 0.05, fadeIn: 0.3, delay: dur - t });
    }
    S.spawn({ x, y, z, shape: 'glow', size: 0.3, size1: 1.8, color: 0x8a0008, color1: 0xff3a1a, life: dur, alpha: 0.75, fadeIn: 0.6 });
    S.spawn({ x, y, z, shape: 'flare', size: 0.4, size1: 1.8, color: 0xffffff, color1: 0xff2a1a, life: 0.18, delay: dur * 0.9, fadeIn: 0.02 });
  }

  // ---------------------------------------------------------------------------
  // VFX ท่าบอส (แดง เรืองแสง): คมดาบ mesh + อนุภาคเรืองแสงซ้อน

  private blade(geo: THREE.BufferGeometry, color: number, life: number, alpha: number,
    rot0: number, rot1: number, p0: THREE.Vector3, p1: THREE.Vector3, s0: THREE.Vector3, s1: THREE.Vector3, order = 8): void {
    let b = this.blades.find((x) => !x.on);
    if (!b) {
      const mat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      this.root.add(mesh);
      b = { mesh, mat, on: false, age: 0, life: 1, rot0: 0, rot1: 0, p0: new THREE.Vector3(), p1: new THREE.Vector3(), s0: new THREE.Vector3(), s1: new THREE.Vector3(), alpha: 1 };
      this.blades.push(b);
    }
    b.mesh.geometry = geo;
    b.mesh.renderOrder = order;
    b.mat.color.setHex(color);
    b.on = true; b.age = 0; b.life = life; b.alpha = alpha;
    b.rot0 = rot0; b.rot1 = rot1;
    b.p0.copy(p0); b.p1.copy(p1); b.s0.copy(s0); b.s1.copy(s1);
    b.mesh.visible = true;
    this.applyBlade(b, 0);
  }

  private applyBlade(b: Blade, k: number): void {
    const e = 1 - (1 - k) * (1 - k);
    b.mesh.position.lerpVectors(b.p0, b.p1, e);
    b.mesh.scale.lerpVectors(b.s0, b.s1, e);
    b.mesh.rotation.set(0, b.rot0 + (b.rot1 - b.rot0) * e, 0);
    b.mat.opacity = b.alpha * (k < 0.15 ? k / 0.15 : 1 - Math.pow((k - 0.15) / 0.85, 1.6));
  }

  /** ฟันแนวนอน: คมดาบวงโค้งกวาด + แสงแดงตามแนวโค้ง + ประกาย/ถ่านไฟกระเด็น + แสงแดงบนพื้น */
  bossSweep(x: number, y: number, z: number, dirX: number, dirZ: number, radius: number): void {
    const S = this.spr;
    const face = Math.atan2(-dirZ, dirX);
    const c = new THREE.Vector3(x, y, z);
    const layers: [number, number, number, number][] = [
      [0x8a0008, 1.18, 1, 0.5], [0xff1a1a, 1.05, 1, 0.42], [0xff5a3a, 0.97, 0.8, 0.36], [0xffb0a0, 0.92, 0.45, 0.28],
    ];
    for (const [col, k, a, life] of layers) {
      this.blade(this.geoSweep, col, life, a, face + 1.0, face - 0.9, c, c, new THREE.Vector3(radius * 0.55 * k, 1, radius * 0.55 * k), new THREE.Vector3(radius * k, 1, radius * k));
    }
    // แสงแดงไล่ตามแนวกวาด (โผล่ทีละจุดตามจังหวะดาบ)
    for (let i = 0; i < 14; i++) {
      const t = i / 13, a = face + 1.0 - 1.9 * t, rr = radius * 0.85;
      const px = x + Math.cos(a) * rr, pz = z - Math.sin(a) * rr;
      S.spawn({ x: px, y, z: pz, shape: 'glow', size: 0.8, size1: 2.2, color: 0xff5a3a, color1: 0x8a0008, life: 0.35, alpha: 0.75, delay: t * 0.12, fadeIn: 0.05 });
      S.spawn({ x: px, y, z: pz, vx: Math.cos(a) * rand(3, 7), vy: rand(0.5, 3), vz: -Math.sin(a) * rand(3, 7), shape: 'spark', size: 0.09, color: 0xffffff, color1: 0xff2a1a,
        life: rand(0.3, 0.6), gravity: 8, drag: 2, stretch: 0.05, delay: t * 0.12, fadeIn: 0.02 });
    }
    S.spawn({ x, y: 0.05, z, shape: 'glow', orient: 'flat', size: radius, size1: radius * 2.6, color: 0xff2a1a, color1: 0x5a0008, life: 0.5, alpha: 0.55, fadeIn: 0.02 });
    S.spawn({ x, y: 0.06, z, shape: 'ring', orient: 'flat', size: 0.6, size1: radius * 2.8, color: 0xff4a3a, life: 0.5, alpha: 0.9, fadeIn: 0.02 });
    this.embers(x + dirX * radius * 0.5, y, z + dirZ * radius * 0.5, 16, 0xffa080, 0xff1a0a, 4);
    for (let i = 0; i < 4; i++) S.spawn({ x: x + dirX * radius * 0.6 + rand(-1, 1), y: 0.6, z: z + dirZ * radius * 0.6 + rand(-1, 1), vy: rand(0.6, 1.2),
      shape: 'smoke', size: 0.8, size1: 2.4, color: 0x3a1014, alpha: 0.45, life: rand(1, 1.6), drag: 1, additive: false, fadeIn: 0.1, delay: 0.1 });
    this.dust(x + dirX * 1.5, z + dirZ * 1.5);
  }

  /** ฟันแนวตั้ง: คลื่นดาบแดงพุ่ง + เสาแสงแดงไล่ตามคลื่น + รอยแผลเรืองบนพื้น + ร้าวร้อนแดง */
  bossCleave(x: number, z: number, dirX: number, dirZ: number, length: number): void {
    const S = this.spr;
    const face = Math.atan2(-dirZ, dirX);
    const p0 = new THREE.Vector3(x + dirX * 1.2, 0, z + dirZ * 1.2);
    const p1 = new THREE.Vector3(x + dirX * length, 0, z + dirZ * length);
    const layers: [number, number, number, number][] = [
      [0x8a0008, 1.2, 1, 0.5], [0xff1a1a, 1.05, 1, 0.45], [0xff7a4a, 0.92, 0.9, 0.4], [0xfff0e8, 0.85, 1, 0.34],
    ];
    for (const [col, k, a, life] of layers) {
      this.blade(this.geoCleave, col, life, a, face, face, p0, p1, new THREE.Vector3(1.2 * k, 2.6 * k, 1), new THREE.Vector3(1.8 * k, 4.2 * k, 1));
    }
    const mid = new THREE.Vector3((p0.x + p1.x) / 2, 0.06, (p0.z + p1.z) / 2), len = length - 1.2;
    this.blade(this.geoScar, 0xff1a0a, 1.6, 0.9, face, face, mid, mid, new THREE.Vector3(len * 0.3, 1, 0.5), new THREE.Vector3(len, 1, 0.35), 3);
    this.blade(this.geoScar, 0xffd0a0, 0.7, 0.8, face, face, mid, mid, new THREE.Vector3(len * 0.3, 1, 0.16), new THREE.Vector3(len, 1, 0.1), 4);
    // ไล่ตามคลื่นดาบ: เสาแสง ประกายพุ่งขึ้น ถ่านไฟ ควันแดงดำ พื้นร้าวร้อน
    for (let i = 1; i <= 8; i++) {
      const t = i / 8, d = 1.2 + (length - 1.2) * t, delay = t * 0.28;
      const px = x + dirX * d, pz = z + dirZ * d;
      for (const h of [0.9, 2.4]) S.spawn({ x: px, y: h, z: pz, shape: 'glow', size: 1.3, size1: 0.4, color: 0xff6a4a, color1: 0x8a0008, life: 0.35, alpha: 0.7, delay, fadeIn: 0.05 });
      for (let k = 0; k < 3; k++) S.spawn({ x: px + rand(-0.4, 0.4), y: 0.2, z: pz + rand(-0.4, 0.4), vx: rand(-1.5, 1.5), vy: rand(5, 10), vz: rand(-1.5, 1.5),
        shape: 'spark', size: 0.09, color: 0xffffff, color1: 0xff2a1a, life: rand(0.3, 0.6), gravity: 14, drag: 1.5, stretch: 0.05, delay, fadeIn: 0.02 });
      S.spawn({ x: px, y: 0.4, z: pz, vy: rand(0.8, 1.6), shape: 'smoke', size: 0.7, size1: 2, color: 0x2a0a0e, alpha: 0.5, life: rand(1, 1.6), drag: 1, additive: false, fadeIn: 0.1, delay: delay + 0.05 });
      if (i % 2 === 0) this.debris(px, 0.2, pz, 3, 3.5, 0x6a5a50, dirX * 0.4, dirZ * 0.4);
    }
    for (let i = 1; i <= 4; i++) { const d = 1.2 + (length - 1.2) * (i / 4); this.crack(x + dirX * d, z + dirZ * d, 0.9, true); }
    this.embers(p0.x, 1, p0.z, 18, 0xffa080, 0xff1a0a, 3);
    this.flash(p0.x, 2.2, p0.z, 0xff1a0a, 1.3, 0.15, false);
    this.shockwave(p0.x, 2, p0.z, 2.4, 0xff4a3a, 0.35, dirX, dirZ);
  }

  /** หมัดบอส: แสงแฉกแดง วงคลื่นซ้อนพุ่งไปข้างหน้า ประกายเป็นกรวย ถ่านไฟ */
  bossPunch(x: number, y: number, z: number, dirX: number, dirZ: number): void {
    const S = this.spr;
    S.spawn({ x, y, z, shape: 'flare', size: 0.6, size1: 2.4, color: 0xffffff, color1: 0xff2a1a, life: 0.16, fadeIn: 0.02 });
    S.spawn({ x, y, z, shape: 'glow', size: 0.8, size1: 2.8, color: 0xff4a2a, color1: 0x6a0008, life: 0.3, alpha: 0.7, fadeIn: 0.02 });
    for (let i = 0; i < 3; i++) {
      const d = 0.3 + i * 0.55;
      S.spawn({ x: x + dirX * d, y, z: z + dirZ * d, shape: 'ring', orient: 'facing', nx: dirX, nz: dirZ, size: 0.4, size1: 2 + i * 1.2,
        color: i === 0 ? 0xffffff : 0xff3a1a, life: 0.3 + i * 0.06, delay: i * 0.03, fadeIn: 0.02 });
    }
    for (let i = 0; i < 22; i++) {
      const sp = rand(7, 14), a = rand(-0.6, 0.6), ca = Math.cos(a), sa = Math.sin(a);
      S.spawn({ x, y, z, vx: (dirX * ca - dirZ * sa) * sp, vy: rand(-1.5, 3), vz: (dirZ * ca + dirX * sa) * sp, shape: 'spark', size: 0.09,
        color: 0xffffff, color1: 0xff2a1a, life: rand(0.25, 0.45), drag: 2.5, gravity: 6, stretch: 0.05, fadeIn: 0.02 });
    }
    this.embers(x, y, z, 10, 0xffa080, 0xff1a0a, 3);
    this.dust(x, z);
  }

  update(dt: number): void {
    this.spr.update(dt);
    for (const b of this.blades) {
      if (!b.on) continue;
      b.age += dt;
      if (b.age >= b.life) { b.on = false; b.mesh.visible = false; continue; }
      this.applyBlade(b, b.age / b.life);
    }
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
    this.spr.clear();
    for (const b of this.blades) { b.on = false; b.mesh.visible = false; }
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
