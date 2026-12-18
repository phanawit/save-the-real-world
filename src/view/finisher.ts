// ฉากปิดท้าย (finisher): ศัตรูตัวสุดท้ายตายด้วยมือหุ่นตัวไหนของเรา ก็เล่นท่าเด็ดของหุ่นชนิดนั้น
// การต่อสู้จบไปแล้ว ฉากนี้ขยับตำแหน่งหุ่นเอง (แก้ state ของ sim ที่ไม่ใช้แล้ว) คุมกล้อง สโลว์โมชัน และเอฟเฟกต์
import * as THREE from 'three';
import type { SimUnit } from '../sim/battle';
import type { UnitViews } from './units';
import type { Effects } from './effects';
import type { Hud } from '../ui/hud';
import type { Sfx } from '../audio';
import { S } from '../strings';

export interface FinisherDeps {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  units: UnitViews;
  fx: Effects;
  hud: Hud;
  sfx: Sfx;
}

const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
const smooth = (t: number): number => t * t * (3 - 2 * t);
const easeIn = (t: number): number => t * t;
const easeOut = (t: number): number => 1 - (1 - t) * (1 - t);
/** สัดส่วน 0..1 ของเวลา t ในช่วง a..b */
const seg = (t: number, a: number, b: number): number => clamp((t - a) / (b - a), 0, 1);
const ARENA = 15.5;

const _v = new THREE.Vector3();
const AXIS_Y = new THREE.Vector3(0, 1, 0);

export class Finisher {
  /** ความเร็วเวลาของโลก (หุ่น เอฟเฟกต์) 1 = ปกติ */
  timeScale = 1;
  done = false;

  private t = 0;
  private fired = new Set<string>();
  private total: number;
  private script: (t: number, dt: number) => void;
  private shakeAmp = 0;
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private fov = 50;
  private slow: { scale: number; hold: number; end: number } | null = null;
  private extras: THREE.Object3D[] = [];
  /** ทิศจากผู้โจมตีไปหาเหยื่อ (แนวราบ) และทิศตั้งฉาก */
  private d = new THREE.Vector3();
  private p = new THREE.Vector3();
  /** จุดเหยื่อตอนเริ่ม */
  private V = new THREE.Vector3();
  private vh: number;
  /** ตัวคูณระยะกล้อง (เป้าใหญ่ = ถอยออก) */
  private camK: number;
  /** ความสูงหัวเหยื่อตอนโดนยิง (ฉากมือปืน) */
  private headY = 1.6;

  constructor(private deps: FinisherDeps, private killer: SimUnit, private victim: SimUnit, private onDone: () => void) {
    const dx = victim.x - killer.x, dz = victim.z - killer.z;
    const len = Math.hypot(dx, dz) || 1;
    this.d.set(dx / len, 0, dz / len);
    this.p.set(-this.d.z, 0, this.d.x);
    this.V.set(victim.x, victim.y, victim.z);
    this.vh = deps.units.modelOf(victim.id)?.height ?? 1.6;
    // เป้าตัวใหญ่ (บอส): ถอยกล้องออกตามขนาด · เลิกกะพริบขาวที่ค้างจากโดนตีครั้งสุดท้าย
    this.camK = Math.max(1, this.vh / 2.4);
    victim.sinceHit = 99;
    killer.sinceHit = 99;

    deps.units.hideBars = true;
    deps.hud.setTop(null);
    deps.hud.showHelp(false);
    deps.hud.showCinematic(true, false);
    deps.sfx.setDroneHum(0);
    this.fov = deps.camera.fov;

    const scripts: Record<SimUnit['kind'], [number, (t: number, dt: number) => void]> = {
      puncher: [4.0, (t, dt) => this.uppercut(t, dt)],
      shield: [4.1, (t, dt) => this.shieldSlam(t, dt)],
      gunner: [4.8, (t, dt) => this.headshot(t, dt)],
      drone: [4.8, (t, dt) => this.bombRun(t, dt)],
      giant: [4.4, (t, dt) => this.grabSlam(t, dt)],
      boss: [4.4, (t, dt) => this.grabSlam(t, dt)],   // บอสเป็นศัตรูเสมอ ไม่ได้ใช้จริง
    };
    [this.total, this.script] = scripts[killer.kind];
  }

  // ===================================================================== เครื่องมือ

  update(dt: number): void {
    if (this.done) return;
    this.t += dt;
    if (this.slow) {
      const s = this.slow;
      this.timeScale = this.t < s.hold ? s.scale : this.t >= s.end ? 1 : s.scale + (1 - s.scale) * smooth(seg(this.t, s.hold, s.end));
      if (this.t >= s.end) this.slow = null;
    }
    this.script(this.t, dt);
    this.applyCamera(dt);
    if (this.t >= this.total) this.finish();
  }

  private finish(): void {
    this.done = true;
    this.timeScale = 1;
    for (const o of this.extras) o.removeFromParent();
    this.deps.units.setSpin(this.killer.id, null);
    this.deps.units.setSpin(this.victim.id, null);
    this.deps.units.killNow(this.victim.id);
    this.deps.units.hideBars = false;
    this.deps.hud.showCinematic(false);
    this.deps.hud.showFinish(null);
    this.onDone();
  }

  /** ทำครั้งเดียวเมื่อถึงเวลา at */
  private once(key: string, at: number, fn: () => void): void {
    if (this.t >= at && !this.fired.has(key)) { this.fired.add(key); fn(); }
  }

  /** สโลว์: ช้าเท่า scale ถึงเวลา hold แล้วค่อยๆ กลับปกติตอน end */
  private slowMo(scale: number, hold: number, end: number): void { this.slow = { scale, hold, end }; this.timeScale = scale; }

  private shake(a: number): void { this.shakeAmp = Math.max(this.shakeAmp, a); }

  private cam(pos: THREE.Vector3, look: THREE.Vector3, fov?: number): void {
    this.camLook.copy(look);
    this.camPos.copy(pos).sub(look).multiplyScalar(this.camK).add(look);
    if (fov !== undefined) this.fov = fov;
  }

  private applyCamera(dt: number): void {
    const c = this.deps.camera;
    c.position.copy(this.camPos);
    if (this.shakeAmp > 0.002) {
      c.position.x += (Math.random() * 2 - 1) * this.shakeAmp;
      c.position.y += (Math.random() * 2 - 1) * this.shakeAmp;
      c.position.z += (Math.random() * 2 - 1) * this.shakeAmp;
      this.shakeAmp *= Math.exp(-7 * dt);
    }
    c.lookAt(this.camLook);
    if (Math.abs(c.fov - this.fov) > 1e-3) { c.fov = this.fov; c.updateProjectionMatrix(); }
  }

  /** จุด = เหยื่อตอนเริ่ม + a ไปทาง d + b ไปทาง p + สูง y */
  private at(a: number, b: number, y: number, out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(this.V).setY(0).addScaledVector(this.d, a).addScaledVector(this.p, b).setY(y);
  }

  private place(u: SimUnit, pos: THREE.Vector3, faceTo?: THREE.Vector3): void {
    u.x = clamp(pos.x, -ARENA - 6, ARENA + 6);
    u.z = clamp(pos.z, -ARENA - 6, ARENA + 6);
    if (faceTo) u.facing = Math.atan2(faceTo.x - u.x, faceTo.z - u.z);
  }

  private attack(u: SimUnit): void { this.deps.units.modelOf(u.id)?.anim?.attack(); }

  private spin(u: SimUnit, axis: THREE.Vector3, angle: number): void {
    this.deps.units.setSpin(u.id, new THREE.Quaternion().setFromAxisAngle(axis, angle));
  }

  private keep<T extends THREE.Object3D>(o: T): T { this.deps.scene.add(o); this.extras.push(o); return o; }

  private impactText(): void { this.deps.hud.showFinish(S.finish); }

  /** แสงวาบที่ยาวตามเวลาจริง ไม่ยืดตามสโลว์โมชัน */
  private fl(x: number, y: number, z: number, color: number, size: number, life = 0.25): void {
    this.deps.fx.flash(x, y, z, color, size, life * this.timeScale);
  }

  // ===================================================================== นักต่อย: อัปเปอร์คัตส่งลอยฟ้า

  private uppercut(t: number, _dt: number): void {
    const { fx, hud, sfx } = this.deps;
    const K = this.killer, Vu = this.victim;
    const chest = this.vh * 0.55;
    // 0–1.0 ตั้งการ์ดมวย ขยับเท้าเข้าหากัน
    if (t < 1.05) {
      const sway = Math.sin(t * 9) * 0.12;
      this.place(K, this.at(-3.0 + 0.4 * smooth(seg(t, 0, 1)), sway, 0), this.V);
      this.place(Vu, this.at(0, -sway * 0.7, 0), this.at(-3, 0, 0));
      this.cam(this.at(-6.2 + 0.7 * t, 1.5, 2.1), this.at(0, 0, chest + 0.2), 44);
      this.once('jab', 0.45, () => { this.attack(K); sfx.melee(); fx.hit(this.V.x, chest, this.V.z, 'punch'); });
    }
    // 1.05–1.3 พุ่งเข้าอัปเปอร์คัต
    if (t >= 1.05 && t < 1.3) {
      const u = easeIn(seg(t, 1.05, 1.3));
      this.place(K, this.at(-2.6 + 1.75 * u, 0, 0), this.V);
      this.cam(this.at(-1.4, 4.2 - 0.6 * u, 1.3), this.at(-1.2 + 0.6 * u, 0, chest), 46 - 6 * u);
      this.once('swing', 1.08, () => { this.attack(K); sfx.whoosh(); });
    }
    // 1.3 โดนเต็มๆ
    this.once('hit', 1.3, () => {
      this.slowMo(0.12, 1.75, 2.05);
      const c = this.at(0, 0, chest);
      this.fl(c.x, c.y, c.z, 0xfff0a0, 3.2, 0.35);
      fx.sparks(c.x, c.y, c.z, 46, 10);
      fx.shockwave(c.x, c.y, c.z, 3.2, 0xffffff, 0.5, this.d.x, this.d.z);
      fx.shockwave(c.x, c.y + 0.2, c.z, 2.2, 0xffd36b, 0.45, this.d.x, this.d.z);
      fx.shockwave(this.V.x, 0.06, this.V.z, 3, 0xffffff, 0.5);
      hud.flashScreen('#ffffff', 220, 0.85);
      sfx.impact(); sfx.hit();
      this.shake(0.35);
      this.deps.units.killNow(Vu.id);
      this.impactText();
    });
    // 1.3–3.4 ลอยขึ้นฟ้า หมุนติ้ว ทิ้งทางแสง
    if (t >= 1.3) {
      const u = seg(t, 1.3, 3.4);
      const rise = 2.2 * u + 70 * Math.pow(u, 2.6);
      Vu.y = rise;
      this.place(Vu, this.at(1.5 * u, 0, 0));
      this.spin(Vu, this.p, -u * 26);
      if (t < 3.4 && Math.random() < 0.8) fx.trail(Vu.x, rise + chest, Vu.z, Math.random() < 0.5 ? 0xffe9a8 : 0xffffff, 0.35 + u * 0.6, 0.55);
      // กล้องต่ำมองตามขึ้นฟ้า
      this.cam(this.at(-4.2, 4.0, 0.7), _v.set(Vu.x, rise + chest, Vu.z), 58);
      this.place(K, this.at(-0.85, 0, 0), this.V);
    }
    this.once('ping', 3.4, () => {
      fx.twinkle(Vu.x, Vu.y + chest, Vu.z);
      sfx.place();
      const m = this.deps.units.modelOf(Vu.id);
      if (m) m.root.visible = false;
    });
  }

  // ===================================================================== โล่: กระโดดหมุนกระแทก ใส่กำแพง

  private shieldSlam(t: number, _dt: number): void {
    const { fx, hud, sfx } = this.deps;
    const K = this.killer, Vu = this.victim;
    const wallA = 6.2;   // กำแพงอยู่ห่างจากเหยื่อไปทางเดิม
    // กำแพงคอนกรีตกั้นถนน (แตกตอนโดนชน)
    this.once('wall', 0, () => {
      const g = new THREE.Group();
      const mat = new THREE.MeshLambertMaterial({ color: 0x8b8680 });
      const stripe = new THREE.MeshLambertMaterial({ color: 0xc23a2a });
      const body = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.4, 0.6), mat);
      body.position.y = 1.2; body.castShadow = true; body.receiveShadow = true;
      const band = new THREE.Mesh(new THREE.BoxGeometry(4.62, 0.3, 0.62), stripe);
      band.position.y = 2.0;
      g.add(body, band);
      g.position.copy(this.at(wallA, 0, 0));
      g.rotation.y = Math.atan2(this.d.x, this.d.z);
      g.name = 'finisher-wall';
      this.keep(g);
    });
    // 0–0.75 วิ่งเข้าใส่
    if (t < 0.75) {
      const u = easeIn(seg(t, 0, 0.75));
      K.moving = true;
      this.place(K, this.at(-6.5 + 4.1 * u, 0, 0), this.V);
      this.place(Vu, this.V, this.at(-5, 0, 0));
      this.cam(_v.set(K.x, 0, K.z).addScaledVector(this.p, 5.2).addScaledVector(this.d, -0.6).setY(1.7), new THREE.Vector3(K.x, 1.1, K.z).addScaledVector(this.d, 2.2), 50);
      this.once('steps', 0.05, () => sfx.whoosh());
    }
    // 0.75–1.25 กระโดดหมุนตัว
    if (t >= 0.75 && t < 1.25) {
      K.moving = false;
      const u = seg(t, 0.75, 1.25);
      this.place(K, this.at(-2.4 + 1.5 * u, 0, 0), this.V);
      K.y = Math.sin(u * Math.PI) * 2.3;
      this.spin(K, AXIS_Y, u * Math.PI * 2);
      this.cam(this.at(-1.4, 5.6, 0.6), this.at(-0.9, 0, 1.5 + K.y * 0.5), 52);
      this.once('bash', 1.0, () => { this.attack(K); sfx.whoosh(); });
    }
    // 1.25 กระแทก
    this.once('slam', 1.25, () => {
      this.slowMo(0.15, 1.55, 1.75);
      K.y = 0;
      this.deps.units.setSpin(K.id, null);
      const c = this.at(-0.3, 0, 1.1);
      this.fl(c.x, c.y, c.z, 0xbfe8ff, 3, 0.3);
      fx.sparks(c.x, c.y, c.z, 50, 11, 0x8fd8ff);
      fx.shockwave(c.x, c.y, c.z, 3.4, 0x9fe4ff, 0.5, this.d.x, this.d.z);
      fx.shockwave(c.x, c.y, c.z, 2.0, 0xffffff, 0.4, this.d.x, this.d.z);
      fx.dust(K.x, K.z);
      hud.flashScreen('#cfefff', 200, 0.8);
      sfx.impact(); sfx.hit();
      this.shake(0.4);
    });
    // 1.25–1.95 เหยื่อปลิวไปชนกำแพง
    if (t >= 1.25 && t < 1.95) {
      const u = seg(t, 1.25, 1.95);
      this.place(Vu, this.at((wallA - 0.6) * easeOut(u), 0, 0));
      Vu.y = Math.sin(u * Math.PI) * 1.2;
      this.spin(Vu, this.p, -u * 5);
      if (Math.random() < 0.5) fx.trail(Vu.x, Vu.y + 1, Vu.z, 0x9fe4ff, 0.16, 0.35);
      this.cam(this.at(wallA - 3.8, 7.6, 2.3), this.at(wallA - 2.4 * (1 - u) - 0.6, 0, 1.0), 52);
    }
    // 1.95 ชนกำแพงแตกกระจาย
    this.once('crash', 1.95, () => {
      this.slowMo(0.2, 2.35, 2.7);
      const w = this.at(wallA, 0, 1.2);
      this.extras.find((o) => o.name === 'finisher-wall')?.removeFromParent();
      this.fl(w.x, w.y, w.z, 0xffd9a0, 3.6, 0.35);
      fx.debris(w.x, w.y, w.z, 46, 5, 0x8b8680, this.d.x * 0.8, this.d.z * 0.8);
      fx.debris(w.x, w.y + 0.6, w.z, 10, 4, 0xc23a2a, this.d.x * 0.6, this.d.z * 0.6);
      fx.smoke(w.x, 0.5, w.z, 16, 1.2, 1.6, 2.6);
      fx.shockwave(w.x, w.y, w.z, 4.5, 0xffffff, 0.5, this.d.x, this.d.z);
      fx.shockwave(w.x, 0.06, w.z, 5, 0xffe2a8, 0.6);
      fx.sparks(w.x, w.y, w.z, 30, 9);
      fx.crack(w.x, w.z, 2.2);
      hud.flashScreen('#fff3d6', 260, 0.9);
      sfx.impact(); sfx.explode();
      this.shake(0.7);
      this.deps.units.killNow(Vu.id);
      this.deps.units.setSpin(Vu.id, null);
      Vu.y = 0;
      this.impactText();
    });
    if (t >= 1.95) {
      const u = seg(t, 1.95, 4.1);
      this.place(Vu, this.at(wallA - 0.5, 0, 0));
      this.cam(this.at(wallA - 3.8 - 1.2 * u, 7.6 + 0.8 * u, 2.3 + 0.6 * u), this.at(wallA - 0.6, 0, 1.0), 52);
    }
  }

  // ===================================================================== มือปืน: สโลว์โมชันยิงหัว

  private headshot(t: number, _dt: number): void {
    const { fx, hud, sfx } = this.deps;
    const K = this.killer, Vu = this.victim;
    const flying = Vu.y > 1;
    const head = this.deps.units.headOf(Vu.id);
    const target = (): THREE.Vector3 => {
      if (head) return head.getWorldPosition(new THREE.Vector3());
      return new THREE.Vector3(Vu.x, Vu.y + (flying ? 0.3 : this.vh * 0.85), Vu.z);
    };
    const gunDist = 8.5;
    this.once('setup', 0, () => {
      this.place(K, this.at(-gunDist, 0, 0), this.V);
      this.place(Vu, this.V, this.at(-gunDist, 0, 0));
      // กระสุน: แท่งเรืองแสง
      const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.32, 4, 8),
        new THREE.MeshBasicMaterial({ color: 0xfff0b0, blending: THREE.AdditiveBlending, transparent: true }));
      b.name = 'finisher-bullet';
      b.visible = false;
      this.keep(b);
    });
    const muzzle = this.at(-gunDist + 1.35, 0.2, 1.78);
    // 0–0.9 ระยะใกล้หน้ามือปืน (ยกปืนเล็ง)
    if (t < 0.9) {
      const u = seg(t, 0, 0.9);
      this.cam(this.at(-gunDist + 3.4 - 0.5 * u, 1.7, 1.9), this.at(-gunDist + 0.4, 0, 1.7), 42 - 4 * u);
      this.once('aim', 0.12, () => this.attack(K));
    }
    // 0.9–1.4 ภาพนิ้วเหนี่ยวไก (ข้างปืน)
    if (t >= 0.9 && t < 1.4) {
      const u = seg(t, 0.9, 1.4);
      this.cam(this.at(-gunDist + 2.1 - 0.15 * u, 0.95, 2.0), this.at(-gunDist + 0.8, 0.15, 1.8), 34);
    }
    // 1.3 ยิง!
    this.once('fire', 1.3, () => {
      this.slowMo(0.04, 3.5, 3.9);
      this.fl(muzzle.x, muzzle.y, muzzle.z, 0xffb347, 0.3, 0.2);
      fx.sparks(muzzle.x, muzzle.y, muzzle.z, 18, 4, 0xffd36b);
      fx.shockwave(muzzle.x, muzzle.y, muzzle.z, 0.9, 0xffffff, 0.4, this.d.x, this.d.z);
      hud.flashScreen('#fff2c0', 120, 0.35);
      sfx.shoot();
      this.shake(0.08);
    });
    // 1.3–3.5 กระสุนพุ่งช้าๆ กล้องตามกระสุน
    const bullet = this.extras.find((o) => o.name === 'finisher-bullet');
    if (t >= 1.3 && t < 3.5 && bullet) {
      const u = seg(t, 1.3, 3.5);
      const H = target();
      bullet.visible = true;
      bullet.position.copy(muzzle).lerp(H, u);
      bullet.quaternion.setFromUnitVectors(AXIS_Y, _v.copy(H).sub(muzzle).normalize());
      // คลื่นอากาศรอบกระสุน + ทางแสง
      // อายุอนุภาคคิดเป็นเวลาจริง (ไม่งั้นสโลว์ 0.04 จะค้างนานเป็นท่อยาว)
      const ts = this.timeScale;
      if (Math.floor(t * 6) !== Math.floor((t - _dt) * 6)) fx.shockwave(bullet.position.x, bullet.position.y, bullet.position.z, 0.5, 0xffffff, 0.6 * ts, this.d.x, this.d.z);
      fx.trail(bullet.position.x, bullet.position.y, bullet.position.z, 0xffd36b, 0.06, 0.25 * ts);
      if (u < 0.78) {
        this.cam(_v.copy(bullet.position).addScaledVector(this.d, -1.3).addScaledVector(this.p, 0.45).setY(bullet.position.y + 0.22),
          new THREE.Vector3().copy(bullet.position).addScaledVector(this.d, 2.5), 42);
      } else {
        // ช็อตสุดท้าย: ใกล้หัวเป้า รอกระสุนเข้ามา
        this.cam(new THREE.Vector3().copy(H).addScaledVector(this.p, 2.8).addScaledVector(this.d, 1.1).setY(H.y + 0.2), H, 40);
      }
      this.once('fly', 1.35, () => sfx.whoosh());
    }
    // 3.5 หัวระเบิด
    this.once('boom', 3.5, () => {
      const H = target();
      this.headY = H.y;
      if (bullet) bullet.visible = false;
      if (head) head.scale.setScalar(0.001);
      this.fl(H.x, H.y, H.z, 0xffe0a0, 1.2, 0.25);
      fx.sparks(H.x, H.y, H.z, 60, 9);
      fx.debris(H.x, H.y, H.z, 18, 4, 0x4d525c, this.d.x * 0.7, this.d.z * 0.7);
      fx.smoke(H.x, H.y, H.z, 8, 0.5, 1.4, 1.8);
      fx.shockwave(H.x, H.y, H.z, 2.2, 0xffffff, 0.45, this.d.x, this.d.z);
      if (flying) fx.megaExplosion(Vu.x, Vu.z, 0.5, 0.3 * this.timeScale);
      hud.flashScreen('#ffffff', 160, 0.55);
      sfx.impact(); sfx.explode();
      this.shake(0.3);
      this.deps.units.killNow(Vu.id);
      this.impactText();
    });
    if (t >= 3.5) {
      // หลังหัวระเบิด: มองที่ตัว (ราวอก) ตามความสูงหัวจริง เห็นทั้งตัวที่ล้มลง
      const u = seg(t, 3.5, 4.8);
      const hy = flying ? 1 : Math.max(1, this.headY * 0.55);
      const H = this.at(0, 0, hy);
      this.cam(this.at(0.5 + 1.5 * u, 2.2 + 1.2 * u, hy + 0.2 + 0.6 * u), H, 44 + 8 * u);
    }
  }

  // ===================================================================== โดรน: ทิ้งระเบิดจากมุมสูง แล้วบินผ่านกล้อง

  private bombRun(t: number, dt: number): void {
    const { fx, hud, sfx } = this.deps;
    const K = this.killer, Vu = this.victim;
    const alt = 7.5;
    this.once('setup', 0, () => {
      const bomb = new THREE.Group();
      const shell = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.5, 4, 10), new THREE.MeshLambertMaterial({ color: 0x2a2c30 }));
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.18, 0.04), new THREE.MeshLambertMaterial({ color: 0xc23a2a }));
      fin.position.y = 0.42;
      const fin2 = fin.clone(); fin2.rotation.y = Math.PI / 2;
      bomb.add(shell, fin, fin2);
      bomb.name = 'finisher-bomb';
      bomb.visible = false;
      this.keep(bomb);
      this.place(Vu, this.V);
      sfx.setDroneHum(1);
    });
    const bomb = this.extras.find((o) => o.name === 'finisher-bomb');
    // 0–1.4 มุมสูง โดรนบินเข้ามาเหนือเป้า
    if (t < 1.85) {
      const u = seg(t, 0, 1.4);
      this.place(K, this.at(-14 + 14.2 * smooth(u), 0, 0), this.at(10, 0, 0));
      K.y = alt;
      K.moving = true;
    }
    if (t < 1.4) {
      this.cam(this.at(-3.5, 6, 19), this.at(-2.5 * (1 - seg(t, 0, 1.4)), 0, 0.5), 52);
    }
    // 1.2 ปล่อยระเบิด
    this.once('drop', 1.2, () => { if (bomb) bomb.visible = true; sfx.whoosh(); });
    if (bomb && t >= 1.2 && t < 1.85) {
      const tau = t - 1.2;
      const y0 = alt - 0.5;
      bomb.position.set(this.V.x, Math.max(0.1, y0 - 0.5 * 34 * tau * tau), this.V.z);
      bomb.rotation.z += dt * 2;
      if (Math.random() < 0.7) fx.trail(bomb.position.x, bomb.position.y + 0.5, bomb.position.z, 0x9a9a9a, 0.18, 0.4, false);
    }
    // 1.4–1.85 กล้องต่ำ เห็นระเบิดตกลงมา
    if (t >= 1.4 && t < 1.85) {
      this.cam(this.at(-10, 3.5, 2.2), this.at(0, 0, 3.4), 54);
    }
    // 1.85 ตูม!
    this.once('boom', 1.85, () => {
      this.slowMo(0.35, 2.3, 2.7);
      if (bomb) bomb.visible = false;
      fx.megaExplosion(this.V.x, this.V.z, 1.0, 0.3 * this.timeScale);
      fx.fireball(this.V.x, 3.0, this.V.z, 2.0);
      hud.flashScreen('#ffe7a0', 380, 0.95);
      sfx.impact(); sfx.explode();
      this.shake(1.0);
      this.deps.units.killNow(Vu.id);
      this.impactText();
    });
    if (t >= 1.85 && t < 2.5) {
      const u = easeOut(seg(t, 1.85, 2.5));
      this.cam(this.at(-10 - 3 * u, 3.5 * (1 - u), 2.2 + 0.6 * u), this.at(0, 0, 2.6 + 1.5 * u), 54);
      // ควันต่อเนื่อง
      if (Math.random() < 0.15) fx.smoke(this.V.x, 0.5, this.V.z, 1, 1.0, 2.4, 3);
    }
    // 2.5–4.8 โดรนบินผ่านกล้องในกลุ่มควัน
    if (t >= 2.5) {
      const u = seg(t, 2.5, 4.8);
      const camP = this.at(-13, 2.2, 1.8);
      if (Math.random() < 0.12) fx.smoke(this.V.x, 0.5, this.V.z, 1, 1.0, 2.4, 3);
      // เส้นทาง: จากด้านหลังกล้อง เฉียดเหนือกล้อง พุ่งออกไปทางควัน
      const from = this.at(-22, 3, 4.6), mid = this.at(-13, 1.1, 3.1), to = this.at(4, -2.2, 7.5);
      const a = smooth(seg(t, 2.5, 4.4));
      const q = a < 0.5 ? from.clone().lerp(mid, a * 2) : mid.clone().lerp(to, (a - 0.5) * 2);
      this.place(K, q, to);
      K.y = q.y;
      const look = this.at(0, 0, 2.6).lerp(q, smooth(seg(t, 2.9, 3.6)) * 0.85);
      this.cam(camP, look, 60);
      this.once('flyby', 2.95, () => { sfx.whoosh(); this.shake(0.12); });
      if (u > 0.92) sfx.setDroneHum(0);
    }
  }

  // ===================================================================== ยักษ์: พุ่งเข้าคว้า ยกลอย จับฟาดพื้น

  private grabSlam(t: number, _dt: number): void {
    const { fx, hud, sfx } = this.deps;
    const K = this.killer, Vu = this.victim;
    // 0–0.9 พุ่งชาร์จ ฝุ่นตลบทุกก้าว
    if (t < 0.9) {
      const u = easeIn(seg(t, 0, 0.9));
      K.moving = true;
      this.place(K, this.at(-7.5 + 5.6 * u, 0, 0), this.V);
      this.place(Vu, this.V, this.at(-7, 0, 0));
      if (Math.floor(t * 5.5) !== Math.floor((t - _dt) * 5.5)) { fx.dust(K.x, K.z); this.shake(0.12); sfx.melee(); }
      this.cam(_v.set(K.x, 0, K.z).addScaledVector(this.p, 5.8).addScaledVector(this.d, 1.8).setY(1.0), new THREE.Vector3(K.x, 2.2, K.z).addScaledVector(this.d, 1), 52);
    }
    // 0.9–1.7 คว้าแล้วยกชูเหนือหัว
    const Kpos = this.at(-1.9, 0, 0);
    if (t >= 0.9 && t < 1.7) {
      K.moving = false;
      this.place(K, Kpos, this.V);
      const u = smooth(seg(t, 0.9, 1.7));
      const start = this.at(0, 0, 0), peak = this.at(-1.3, 0, 4.9);
      const pos = start.clone().lerp(peak, u);
      pos.y = 4.9 * Math.sin(u * Math.PI / 2);
      this.place(Vu, pos);
      Vu.y = pos.y;
      this.spin(Vu, this.p, -u * 1.4);
      this.once('grab', 0.92, () => { sfx.hit(); fx.hit(this.V.x, 1.2, this.V.z, 'punch'); this.shake(0.15); });
      this.cam(this.at(2.6, 2.4, 0.35), this.at(-1.6, 0, 3.0 + 0.8 * u), 60);
    }
    // 1.7–2.0 ฟาดลงพื้นแรงๆ
    const S = this.at(0.7, 0, 0);
    if (t >= 1.7 && t < 2.0) {
      const u = easeIn(seg(t, 1.7, 2.0));
      const peak = this.at(-1.3, 0, 4.9);
      const pos = peak.clone().lerp(S, u);
      this.place(Vu, pos);
      Vu.y = 4.9 * (1 - u);
      this.spin(Vu, this.p, -1.4 - u * 2.4);
      this.once('smash', 1.62, () => { this.attack(K); sfx.whoosh(); });
      this.cam(this.at(2.6, 2.4, 0.35), this.at(-0.4, 0, 1.4 + 2 * (1 - u)), 60);
    }
    this.once('slam', 2.0, () => {
      this.slowMo(0.12, 2.45, 2.85);
      Vu.y = 0;
      this.deps.units.setSpin(Vu.id, null);
      this.fl(S.x, 0.8, S.z, 0xffe9c0, 4, 0.35);
      fx.shockwave(S.x, 0.08, S.z, 7, 0xffffff, 0.55);
      fx.shockwave(S.x, 0.1, S.z, 4.5, 0xffd9a0, 0.7);
      fx.shockwave(S.x, 0.12, S.z, 10, 0xd9c7a7, 0.9);
      fx.crack(S.x, S.z, 3.4);
      fx.debris(S.x, 0.3, S.z, 48, 6.5, 0x9a8a70);
      fx.smoke(S.x, 0.3, S.z, 20, 1.6, 1.2, 2.8);
      fx.sparks(S.x, 0.6, S.z, 30, 9);
      hud.flashScreen('#ffffff', 240, 0.9);
      sfx.impact(); sfx.smash(); sfx.explode();
      this.shake(1.2);
      this.deps.units.killNow(Vu.id);
      this.impactText();
    });
    if (t >= 2.0) {
      const u = seg(t, 2.0, 4.4);
      this.place(Vu, S);
      this.place(K, Kpos, S);
      this.cam(_v.copy(S).addScaledVector(this.p, 6.5 + 1.5 * u).addScaledVector(this.d, 2.4).setY(1.3 + 1.2 * u), new THREE.Vector3(S.x, 0.9, S.z), 56);
    }
  }
}
