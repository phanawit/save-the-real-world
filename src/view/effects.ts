import * as THREE from 'three';
import { SIM } from '../config';
import type { HitCause, Projectile } from '../sim/battle';

/** ฟิลด์ของ projectile ที่ฝั่งภาพต้องใช้ (Projectile ของ sim ใช้แทนได้ตรงๆ) */
export type ProjectileView = Pick<Projectile, 'id' | 'kind' | 'team' | 'x' | 'y' | 'z' | 'tx' | 'ty' | 'tz'>;

const POOL_SIZE = 420;
const CONFETTI_RATE = 70;
const CONFETTI_MAX = 420;
const CONFETTI_COLORS = [0xff5a5f, 0xffc93c, 0x4fd18b, 0x4f9cf0, 0xb57cff, 0xffffff];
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
}

const rand = (a: number, b: number): number => a + Math.random() * (b - a);
const pick = <T>(arr: readonly T[], fallback: T): T => arr[Math.floor(Math.random() * arr.length)] ?? fallback;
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
  private confettiOn = false;
  private confettiAcc = 0;

  private geoPuff = new THREE.IcosahedronGeometry(1, 1);
  private geoStar = new THREE.OctahedronGeometry(1, 0);
  private geoRingFlat: THREE.RingGeometry;
  private geoRingUp = new THREE.RingGeometry(0.78, 1, 28);
  private geoPaper = new THREE.PlaneGeometry(1, 0.6);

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

  /**
   * กระดาษสีไม่จาง จึงรวมเป็น InstancedMesh ก้อนเดียว (1 draw call)
   * แยกจาก pool อนุภาค เพราะ 300+ ชิ้นแบบ mesh ละชิ้นทำให้เรนเดอร์ช้าลง ~15 ms
   */
  private confetti: THREE.InstancedMesh;
  /** ต่อชิ้น: x y z vx vy vz rx ry rz srx sry srz age life (14 ค่า) */
  private cf = new Float32Array(CONFETTI_MAX * 14);
  private cfActive = new Uint8Array(CONFETTI_MAX);
  private cfCursor = 0;
  private cfObj = new THREE.Object3D();
  private tmpColor = new THREE.Color();

  constructor(scene: THREE.Scene) {
    this.geoRingFlat = new THREE.RingGeometry(0.78, 1, 32);
    this.geoRingFlat.rotateX(-Math.PI / 2);
    scene.add(this.root);

    this.confetti = new THREE.InstancedMesh(
      this.geoPaper,
      new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }),
      CONFETTI_MAX,
    );
    this.confetti.frustumCulled = false;
    this.confetti.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    const c = new THREE.Color();
    for (let i = 0; i < CONFETTI_MAX; i++) {
      this.confetti.setMatrixAt(i, hidden);
      this.confetti.setColorAt(i, c.setHex(pick(CONFETTI_COLORS, 0xffffff)));
    }
    this.confetti.visible = false;
    this.root.add(this.confetti);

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

  setConfetti(on: boolean): void {
    this.confettiOn = on;
    if (!on) this.confettiAcc = 0;
  }

  update(dt: number): void {
    if (this.confettiOn) {
      this.confettiAcc += dt * CONFETTI_RATE;
      while (this.confettiAcc >= 1) {
        this.confettiAcc -= 1;
        this.spawnConfetti();
      }
    }
    if (this.confetti.visible) this.updateConfetti(dt);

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
    this.confettiOn = false;
    this.confettiAcc = 0;
    for (const p of this.pool) {
      p.active = false;
      p.mesh.visible = false;
    }
    this.clearConfetti();
    for (const [id, mesh] of this.projMeshes) this.releaseProjectile(id, mesh);
  }

  // ---------------------------------------------------------------------------

  private spawnConfetti(): void {
    const hw = SIM.arenaHalfWidth;
    const hl = SIM.arenaHalfLength;
    // หาช่องว่าง ถ้าเต็มใช้ช่องถัดไปแบบวน
    let i = this.cfCursor;
    for (let k = 0; k < CONFETTI_MAX; k++) {
      const j = (this.cfCursor + k) % CONFETTI_MAX;
      if (!this.cfActive[j]) {
        i = j;
        break;
      }
    }
    this.cfCursor = (i + 1) % CONFETTI_MAX;
    const y = rand(14, 18);
    const fall = rand(3.2, 4.2);
    const o = i * 14;
    const f = this.cf;
    f[o] = rand(-hw, hw);
    f[o + 1] = y;
    f[o + 2] = rand(-hl, hl);
    f[o + 3] = rand(-0.4, 0.4);
    f[o + 4] = -fall;
    f[o + 5] = rand(-0.4, 0.4);
    f[o + 6] = Math.random() * Math.PI;
    f[o + 7] = Math.random() * Math.PI;
    f[o + 8] = Math.random() * Math.PI;
    f[o + 9] = rand(-7, 7);
    f[o + 10] = rand(-7, 7);
    f[o + 11] = rand(-7, 7);
    f[o + 12] = 0;
    f[o + 13] = y / fall + 0.6; // ตกถึงพื้นแล้วค้างแป๊บหนึ่ง
    this.cfActive[i] = 1;
    this.confetti.setColorAt(i, this.tmpColor.setHex(pick(CONFETTI_COLORS, 0xffffff)));
    if (this.confetti.instanceColor) this.confetti.instanceColor.needsUpdate = true;
    this.confetti.visible = true;
  }

  private updateConfetti(dt: number): void {
    const f = this.cf;
    const obj = this.cfObj;
    let any = false;
    for (let i = 0; i < CONFETTI_MAX; i++) {
      if (!this.cfActive[i]) continue;
      const o = i * 14;
      f[o + 12]! += dt;
      if (f[o + 12]! >= f[o + 13]!) {
        this.cfActive[i] = 0;
        obj.scale.setScalar(0);
      } else {
        any = true;
        if (f[o + 1]! > 0.03) {
          f[o]! += f[o + 3]! * dt;
          f[o + 1]! += f[o + 4]! * dt;
          f[o + 2]! += f[o + 5]! * dt;
          f[o + 6]! += f[o + 9]! * dt;
          f[o + 7]! += f[o + 10]! * dt;
          f[o + 8]! += f[o + 11]! * dt;
          if (f[o + 1]! <= 0.03) {
            // ถึงพื้น: นอนราบ
            f[o + 1] = 0.03;
            f[o + 6] = -Math.PI / 2;
            f[o + 8] = 0;
          }
        }
        obj.position.set(f[o]!, f[o + 1]!, f[o + 2]!);
        obj.rotation.set(f[o + 6]!, f[o + 7]!, f[o + 8]!);
        obj.scale.setScalar(0.16);
      }
      obj.updateMatrix();
      this.confetti.setMatrixAt(i, obj.matrix);
    }
    this.confetti.instanceMatrix.needsUpdate = true;
    this.confetti.visible = any || this.confettiOn;
  }

  private clearConfetti(): void {
    const hidden = this.cfObj;
    hidden.scale.setScalar(0);
    hidden.updateMatrix();
    for (let i = 0; i < CONFETTI_MAX; i++) {
      this.cfActive[i] = 0;
      this.confetti.setMatrixAt(i, hidden.matrix);
    }
    this.confetti.instanceMatrix.needsUpdate = true;
    this.confetti.visible = false;
  }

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
    m.visible = true;
  }
}
