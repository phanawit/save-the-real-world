// ภาพหุ่นทุกตัว ท่าทาง (procedural) หลอดเลือด ฉากเปลี่ยนฝั่งและเต้น
import * as THREE from 'three';
import { UNITS, classOf, type UnitClass, type UnitKind } from '../config';
import type { Team } from '../sim/battle';
import { createUnitModel, teamLook, EYE_INTENSITY, VISUAL_SCALE, type EyeLook, type UnitModel } from './models';
import { DeathVfx } from './deathVfx.js';

export interface UnitState {       // SimUnit ใช้แทนได้ตรงๆ
  id: number; kind: UnitKind; team: Team; x: number; y: number; z: number; facing: number;
  hp: number; maxHp: number; alive: boolean; moving: boolean; airborne: boolean;
  sinceAttack: number; sinceHit: number; hitDirX: number; hitDirZ: number; everHit: boolean;
  /** บอส: ท่าที่กำลังออก */
  move?: string;
}

export interface UnitFx {
  dust(x: number, z: number): void;
  sparkle(x: number, y: number, z: number): void;
  /** ก้อนแสงเดี่ยว (ใช้ทำรอยเหวี่ยงอาวุธ) */
  trail(x: number, y: number, z: number, color: number, size: number, life?: number, add?: boolean): void;
}

/** รอยเหวี่ยงอาวุธตอนโจมตี: นานเท่าไร (วินาที) ขนาดแสง และใช้มือไหน (บอส = ใบดาบ) */
const SWING: Partial<Record<UnitKind, { dur: number; size: number; life: number; sword?: boolean }>> = {
  puncher: { dur: 0.36, size: 0.26, life: 0.22 },
  shield: { dur: 0.45, size: 0.3, life: 0.22 },
  giant: { dur: 0.85, size: 0.42, life: 0.26 },
  boss: { dur: 1.1, size: 0.34, life: 0.24, sword: true },
};
const SWING_COLOR = { blue: 0x7fdcff, red: 0xff6a4a, boss: 0xff2a1a } as const;
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

type Mode = 'normal' | 'wait' | 'rise' | 'dance';

interface Pose { q: THREE.Quaternion; p: THREE.Vector3; rot: number; dz: number }

interface View {
  model: UnitModel;
  state: UnitState;
  kind: UnitKind;
  team: Team;
  phase: number;
  freq: number;
  walkT: number;
  yaw: number;
  tiltX: number; tiltZ: number; vTiltX: number; vTiltZ: number;
  spin: number;
  wasAirborne: boolean;
  droneLean: number;
  rotorAngle: number;
  // ล้ม
  dead: boolean;
  fallT: number;          // วินาทีตั้งแต่เริ่มล้ม
  fallP: number;          // 0 = ยืน, 1 = นอนสุด
  fallAxis: THREE.Vector3;
  fallTurns: number;
  /** ตายด้วยท่าจากไฟล์ (ไม่ใช้ท่าล้มกลิ้งแบบเดิม) */
  clipDeath: boolean;
  dropY: number | null;   // ตำแหน่ง y ของโดรนที่ร่วง/ลอยขึ้น
  dropV: number;
  // ฉลอง
  mode: Mode;
  waitT: number;
  riseP: number;
  convert: boolean;
  convertT: number;       // นับถอยหลังเปลี่ยนตาของตัวแดงที่ยังยืน (-1 = ไม่มี)
  danceT: number;
  look: EyeLook;
  // อื่นๆ
  lastSinceAttack: number;
  /** เวลาที่เหลือของรอยเหวี่ยงอาวุธ · ตำแหน่งจุดก่อนหน้า (ให้รอยต่อเนื่อง) */
  swingT: number;
  swingPrev: THREE.Vector3[];
  bones: { l: THREE.Object3D | null; r: THREE.Object3D | null; rf: THREE.Object3D | null } | null;
  punchSide: number;
  flashing: boolean;
  armPose: Pose[];
  rotorPose: Pose[];
  hp: { group: THREE.Group; fill: THREE.Mesh; fillMat: THREE.MeshBasicMaterial; width: number };
}

const FALL_TIME = 0.9;
const RISE_SPEED = 1.6;
const HP_GREEN = new THREE.Color('#4cd964');
const HP_YELLOW = new THREE.Color('#ffcc00');
const HP_RED = new THREE.Color('#ff3b30');
const WHITE = new THREE.Color(1, 1, 1);
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);

const easeOut = (t: number) => 1 - (1 - t) * (1 - t) * (1 - t);
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

let hpGeo: THREE.PlaneGeometry | null = null;
let hpBackMat: THREE.MeshBasicMaterial | null = null;

const _q = new THREE.Quaternion();
const _qYaw = new THREE.Quaternion();
const _qFall = new THREE.Quaternion();

export class UnitViews {
  private views = new Map<number, View>();
  private time = 0;
  private celebrating = false;
  /** ฉากปิดท้าย: id ที่ห้ามล้มเองจนกว่าจะสั่ง killNow · การหมุนเพิ่มของแต่ละตัว */
  private held = new Set<number>();
  private spins = new Map<number, THREE.Quaternion>();
  /** ซ่อนหลอดเลือดทั้งหมด (ระหว่างคัตซีน) */
  hideBars = false;
  /** หุ่นที่ได้บัฟ: มีป้ายคลาสลอยเหนือหัว */
  private buffed = new Set<number>();
  private badges = new Map<number, THREE.Sprite>();

  /** VFX ท่าตายของแต่ละชนิด (ไฟช็อต ควัน ระเบิด พื้นแตก) */
  private deathFx: DeathVfx;

  constructor(private scene: THREE.Scene, private fx: UnitFx) {
    this.deathFx = new DeathVfx(THREE, scene);
  }

  /** แรงเขย่ากล้องจาก VFX ท่าตาย (0..1) */
  get shake(): number { return this.deathFx.shake; }

  /** สร้าง/ลบภาพตาม id ของ states (เก็บ reference ของ state ไว้อ่านทุกเฟรม) */
  sync(states: UnitState[]): void {
    const seen = new Set<number>();
    for (const s of states) {
      seen.add(s.id);
      const v = this.views.get(s.id);
      if (v) v.state = s;
      else this.views.set(s.id, this.create(s));
    }
    for (const [id, v] of this.views) if (!seen.has(id)) this.remove(id, v);
  }

  clear(): void {
    for (const [id, v] of this.views) this.remove(id, v);
    this.deathFx.clear();
    this.buffed.clear();
    this.celebrating = false;
    this.held.clear();
    this.spins.clear();
    this.hideBars = false;
  }

  get count(): number { return this.views.size; }

  /** กำหนดหุ่นที่ได้บัฟ (id ของ state) */
  setBuffed(ids: Iterable<number>): void { this.buffed = new Set(ids); }

  // ---------- ใช้ในคัตซีนปิดท้าย ----------
  holdDeath(id: number, on: boolean): void { if (on) this.held.add(id); else this.held.delete(id); }
  /** ล้มทันที (ท่าตายจากไฟล์) */
  killNow(id: number): void {
    this.held.delete(id);
    const v = this.views.get(id);
    if (v && !v.dead) this.startDie(v);
  }
  /** หมุนเพิ่มจากท่าปกติ (local) · null = เลิก */
  setSpin(id: number, q: THREE.Quaternion | null): void { if (q) this.spins.set(id, q); else this.spins.delete(id); }
  modelOf(id: number): UnitModel | null { return this.views.get(id)?.model ?? null; }
  /** กระดูกหัว (โมเดลที่มีโครงกระดูก) ไม่มี = null */
  headOf(id: number): THREE.Object3D | null {
    let head: THREE.Object3D | null = null;
    this.views.get(id)?.model.root.traverse((o) => { if (!head && /head$/i.test(o.name) && (o as THREE.Bone).isBone) head = o; });
    return head;
  }

  /** แรงสปริงเอียงตามทิศโดนตี */
  onHit(id: number): void {
    const v = this.views.get(id);
    if (!v || v.dead || v.kind === 'boss') return;   // บอสยืนนิ่ง ไม่เอนตามแรงตี
    const s = v.state;
    const imp = v.kind === 'giant' || v.kind === 'drone' ? 1.5 : 5;
    const len = Math.hypot(s.hitDirX, s.hitDirZ) || 1;
    const hx = s.hitDirX / len, hz = s.hitDirZ / len;
    const fwd = hx * Math.sin(v.yaw) + hz * Math.cos(v.yaw);     // ไปทางหน้าหุ่น
    const side = hx * Math.cos(v.yaw) - hz * Math.sin(v.yaw);    // ไปทาง +x ของหุ่น
    v.vTiltX += fwd * imp;
    v.vTiltZ += -side * imp;
  }

  onDie(id: number): void {
    const v = this.views.get(id);
    if (v && !v.dead) this.startDie(v);
  }

  /** ฉากเปลี่ยนฝั่ง: ตัวที่ยืนเต้นทันที ตัวที่ล้มค่อยๆ ลุก (convertRed = ตาแดงเปลี่ยนเป็นฟ้า) */
  startCelebration(convertRed: boolean): void {
    this.celebrating = true;
    let order = 0;
    const list = [...this.views.values()].sort((a, b) => a.state.id - b.state.id);
    for (const v of list) {
      if (v.mode !== 'normal') continue;
      this.setFlash(v, false);
      if (!v.dead) {
        this.beginDance(v);
        if (convertRed && v.team === 1 && v.look === 'red') v.convertT = 0.6 + 0.5;
      } else if (convertRed && v.team === 0) {
        // ชนะ: หุ่นฝั่งเราที่ล้มลุกขึ้นมาฉลอง · ศัตรูที่ล้มนอนต่อ (ชนะศึก ไม่เปลี่ยนฝั่ง)
        v.mode = 'wait';
        v.waitT = 0.6 + order * 0.08;
        v.convert = false;
        order++;
      }
      // แพ้: ตัวที่ล้มนอนต่อทั้งหมด
    }
  }

  /** ฉากจบ: ทุกตัวลุกและเต้นทันที ตาฟ้า สัญลักษณ์วงแหวน */
  danceAll(): void {
    this.celebrating = true;
    for (const v of this.views.values()) {
      this.setFlash(v, false);
      v.fallP = 0;
      v.fallT = FALL_TIME;
      v.tiltX = v.tiltZ = v.vTiltX = v.vTiltZ = 0;
      v.spin = 0;
      v.convertT = -1;
      if (v.kind === 'drone' && v.dead) { v.dropY = 1.8; v.dropV = 0; }
      v.look = 'blue';
      v.model.setEyes('blue', EYE_INTENSITY);
      v.model.setSymbol('blue');
      this.beginDance(v);
    }
  }

  update(dt: number, camera: THREE.Camera): void {
    this.time += dt;
    const camPos = camera.getWorldPosition(new THREE.Vector3());
    for (const v of this.views.values()) this.updateView(v, dt, camPos, camera.quaternion);
    this.deathFx.update(dt);
  }

  // ---------------------------------------------------------------------------

  private create(s: UnitState): View {
    const model = createUnitModel(s.kind, s.team);
    this.scene.add(model.root);
    const pose = (o: THREE.Object3D): Pose => ({ q: o.quaternion.clone(), p: o.position.clone(), rot: 0, dz: 0 });

    hpGeo ??= new THREE.PlaneGeometry(1, 1);
    hpBackMat ??= new THREE.MeshBasicMaterial({ color: '#151a22', transparent: true, opacity: 0.75, depthTest: false, depthWrite: false });
    const width = s.kind === 'giant' ? 1.4 : 0.9;
    const group = new THREE.Group();
    const back = new THREE.Mesh(hpGeo, hpBackMat);
    back.scale.set(width + 0.08, 0.17, 1);
    back.renderOrder = 10;
    const fillMat = new THREE.MeshBasicMaterial({ color: HP_GREEN, depthTest: false, depthWrite: false, transparent: true });
    const fill = new THREE.Mesh(hpGeo, fillMat);
    fill.scale.set(width, 0.11, 1);
    fill.renderOrder = 11;
    group.add(back, fill);
    group.visible = false;
    this.scene.add(group);

    const radius = UNITS[s.kind]?.radius ?? 0.5;
    const v: View = {
      model, state: s, kind: s.kind, team: s.team,
      phase: Math.random() * Math.PI * 2,
      freq: 9 + Math.random() * 3 - radius * 2,
      walkT: Math.random() * Math.PI * 2,
      yaw: s.facing,
      tiltX: 0, tiltZ: 0, vTiltX: 0, vTiltZ: 0,
      spin: 0, wasAirborne: s.airborne, droneLean: 0, rotorAngle: Math.random() * 6,
      swingT: 0, swingPrev: [], bones: null,
      dead: false, fallT: 0, fallP: 0, fallAxis: new THREE.Vector3(1, 0, 0), fallTurns: 1,
      dropY: null, dropV: 0, clipDeath: false,
      mode: this.celebrating ? 'dance' : 'normal', waitT: 0, riseP: 0, convert: false, convertT: -1, danceT: 0,
      look: teamLook(s.team),
      lastSinceAttack: s.sinceAttack, punchSide: 0, flashing: false,
      armPose: model.arms.map(pose), rotorPose: model.rotors.map(pose),
      hp: { group, fill, fillMat, width },
    };
    if (!s.alive) { // เกิดมาตายแล้ว: นอนเลย
      this.startDie(v);
      v.fallT = FALL_TIME;
      v.fallP = 1;
      if (v.kind === 'drone') v.dropY = 0.35;
    }
    return v;
  }

  private remove(id: number, v: View): void {
    const badge = this.badges.get(id);
    if (badge) { badge.removeFromParent(); badge.material.dispose(); this.badges.delete(id); }
    this.deathFx.stop(id);
    this.scene.remove(v.model.root);
    this.scene.remove(v.hp.group);
    v.hp.fillMat.dispose();
    v.model.dispose();
    this.views.delete(id);
  }

  private startDie(v: View): void {
    const s = v.state;
    v.dead = true;
    v.fallT = 0;
    let dx = s.hitDirX, dz = s.hitDirZ;
    if (Math.hypot(dx, dz) < 1e-4) { dx = -Math.sin(v.yaw); dz = -Math.cos(v.yaw); } // ไม่รู้ทิศ: ล้มหงาย
    v.fallAxis.set(dz, 0, -dx).normalize();
    v.fallTurns = v.kind === 'giant' ? 0 : 1;
    if (v.kind === 'drone') { v.dropY = v.model.root.position.y || s.y; v.dropV = 0; }
    v.clipDeath = v.model.anim?.die() ?? false;
    v.model.root.updateMatrixWorld(true);
    this.deathFx.start(s.id, v.kind === 'boss' ? 'giant' : v.kind, v.model.root, v.model.height * VISUAL_SCALE, v.model.paintMats);   // บอสใช้ VFX ตายแบบยักษ์
    v.model.setEyes(v.look, 0.25);
    this.setFlash(v, false);
    v.hp.group.visible = false;
  }

  private beginDance(v: View): void {
    v.mode = 'dance';
    v.danceT = 0;
  }

  private setFlash(v: View, on: boolean): void {
    if (v.flashing === on) return;
    v.flashing = on;
    for (const m of v.model.paintMats) {
      if (on) { m.emissive.copy(WHITE); m.emissiveIntensity = 0.1; }   // กะพริบพอให้รู้ว่าโดน ไม่กลบเอฟเฟกต์
      else {
        m.emissive.copy((m.userData.baseEmissive as THREE.Color | undefined) ?? new THREE.Color(0));
        m.emissiveIntensity = (m.userData.baseEmissiveIntensity as number | undefined) ?? 1;
      }
    }
  }

  private convertEyes(v: View, intensity: number): void {
    v.look = 'blue';
    v.model.setEyes('blue', intensity);
    v.model.setSymbol('blue');
    const s = v.state;
    this.fx.sparkle(s.x, v.model.root.position.y + v.model.height * 0.6, s.z);
  }

  /** วาดรอยเหวี่ยง: แสงเรืองตามกำปั้นทั้งสองข้าง (บอส = ตามใบดาบ) ต่อจุดเดิมให้เป็นเส้นต่อเนื่อง */
  private swingTrail(v: View): void {
    const sw = SWING[v.kind];
    if (!sw) return;
    if (!v.bones) {
      const r = v.model.root;
      const find = (n: string): THREE.Object3D | null => r.getObjectByName('mixamorig' + n) ?? r.getObjectByName('mixamorig:' + n) ?? null;
      v.bones = { l: find('LeftHand'), r: find('RightHand'), rf: find('RightForeArm') };
    }
    const b = v.bones;
    const color = v.kind === 'boss' ? SWING_COLOR.boss : v.team === 0 ? SWING_COLOR.blue : SWING_COLOR.red;
    const pts: THREE.Vector3[] = [];
    if (sw.sword) {
      // ใบดาบ: จากมือขวา ยื่นไปตามทิศแขนท่อนล่าง ยาวราวครึ่งตัว
      if (!b.r || !b.rf) return;
      b.r.updateWorldMatrix(true, false);
      b.r.getWorldPosition(_a);
      b.rf.getWorldPosition(_b);
      const dir = _a.clone().sub(_b).normalize();
      const len = v.model.height * 0.55;
      for (let i = 1; i <= 4; i++) pts.push(_a.clone().addScaledVector(dir, (len * i) / 4));
    } else {
      for (const bone of [b.l, b.r]) {
        if (!bone) continue;
        bone.updateWorldMatrix(true, false);
        pts.push(bone.getWorldPosition(new THREE.Vector3()));
      }
    }
    pts.forEach((p, i) => {
      const prev = v.swingPrev[i];
      // ต่อจากจุดก่อนหน้าเป็นช่วงๆ (เหวี่ยงเร็วก็ไม่ขาดเป็นจุด)
      const steps = prev ? Math.min(6, Math.ceil(prev.distanceTo(p) / (sw.size * 0.8))) : 1;
      for (let k = 1; k <= steps; k++) {
        const q = prev ? prev.clone().lerp(p, k / steps) : p;
        this.fx.trail(q.x, q.y, q.z, color, sw.size, sw.life);
        if (sw.sword && k === steps) this.fx.trail(q.x, q.y, q.z, 0xffd0c0, sw.size * 0.4, sw.life * 0.7);   // แกนขาวร้อน
      }
      v.swingPrev[i] = p.clone();
    });
  }

  private updateView(v: View, dt: number, camPos: THREE.Vector3, camQuat: THREE.Quaternion): void {
    const s = v.state;
    const m = v.model;
    const k = dt > 0 ? Math.min(1, dt * 10) : 0;

    if (!s.alive && !v.dead && v.mode === 'normal' && !this.held.has(s.id)) this.startDie(v);

    // ---- ล้ม / รอ / ลุก ----
    if (v.dead && v.fallT < FALL_TIME && v.mode !== 'rise' && v.mode !== 'dance') {
      v.fallT = Math.min(FALL_TIME, v.fallT + dt);
      v.fallP = easeOut(v.fallT / FALL_TIME);
    }
    if (v.mode === 'wait') {
      v.waitT -= dt;
      if (v.waitT <= 0 && v.fallT >= FALL_TIME) {
        if (v.convert) this.convertEyes(v, 3);
        else m.setEyes(v.look, EYE_INTENSITY);
        v.mode = 'rise';
        v.riseP = 1;
        if (v.clipDeath) m.anim?.revive(1 / RISE_SPEED);   // เล่นท่าตายย้อนกลับ = ลุกขึ้น
        this.deathFx.stop(s.id);                              // เลิกไฟช็อต/ควัน คืนสีตัว
      }
    } else if (v.mode === 'rise') {
      v.riseP = Math.max(0, v.riseP - RISE_SPEED * dt);
      v.fallP = easeInOut(v.riseP);
      if (v.riseP <= 0) {
        v.fallP = 0;
        m.setEyes(v.look, EYE_INTENSITY);
        this.beginDance(v);
      }
    }
    if (v.convertT >= 0) {
      v.convertT -= dt;
      if (v.convertT < 0) this.convertEyes(v, EYE_INTENSITY);
    }

    // ---- หันหน้า ----
    const dancing = v.mode === 'dance';
    if (dancing) {
      const target = Math.atan2(camPos.x - s.x, camPos.z - s.z);
      v.yaw += wrapAngle(target - v.yaw) * k;
    } else if (!v.dead) {
      v.yaw += wrapAngle(s.facing - v.yaw) * k;
    }

    // ---- ความสูง ----
    let y = s.y;
    if (v.kind === 'drone') {
      if (v.dead && v.dropY !== null) {
        if (v.mode === 'normal' || v.mode === 'wait') {           // ร่วงลงพื้น
          v.dropV -= 22 * dt;
          const floor = v.clipDeath ? 0 : 0.35;   // ท่าตายจากไฟล์: ชิ้นส่วนตกถึงพื้นเอง
          v.dropY = Math.max(floor, v.dropY + v.dropV * dt);
          if (v.dropY <= floor) v.dropV = 0;
        } else {                                                    // ลอยขึ้นมาที่ 1.8
          v.dropY += (1.8 - v.dropY) * Math.min(1, dt * 3);
        }
        y = v.dropY;
      }
      if (!v.dead || v.mode === 'rise' || dancing) y += Math.sin(this.time * 2.5 + v.phase) * 0.15;
    }
    const turns = v.kind === 'drone' ? 0.08 : v.fallTurns; // โดรนตกแล้วเอียงพิงขอบ ไม่ตีลังกาเต็มรอบ
    // ท่าตายจากไฟล์ล้มเองอยู่แล้ว: ไม่หมุนตัว ไม่เด้ง
    const fallAngle = v.clipDeath ? 0 : v.fallP * (Math.PI / 2 + Math.PI * 2 * turns);
    const lieLift = v.kind === 'drone' || v.clipDeath ? 0 : v.fallP * m.height * 0.14;
    y += (v.clipDeath ? 0 : Math.sin(v.fallP * Math.PI) * 0.6) + lieLift;
    m.root.position.set(s.x, y, s.z);

    _qYaw.setFromAxisAngle(Y, v.yaw);
    _qFall.setFromAxisAngle(v.fallAxis, fallAngle);
    m.root.quaternion.copy(_qFall).multiply(_qYaw);
    const spin = this.spins.get(s.id);
    if (spin) m.root.quaternion.multiply(spin);

    // ---- ท่าของ body และแขน ----
    let bx = 0, by = 0, bz = 0, rx = 0, ry = 0, rz = 0;
    const armRot = v.armPose.map(() => 0);
    const armDz = v.armPose.map(() => 0);
    let rotorsOn = !v.dead || v.mode === 'rise' || dancing;

    if (dancing) {
      v.danceT += dt;
      const d = v.danceT * 6 + v.phase;
      by = Math.abs(Math.sin(d)) * 0.45;
      rz = Math.sin(d / 2) * 0.25;
      ry = Math.sin(d / 2 + 0.7) * 0.35;
      for (let i = 0; i < armRot.length; i++) armRot[i] = -1.6 + Math.sin(d + (i % 2 ? Math.PI : 0)) * 0.8;
      if (v.kind === 'shield') armRot[0] *= 0.25; // โล่ใหญ่ ยกแค่นิดเดียว
    } else if (!v.dead) {
      if (v.kind === 'drone') {
        v.droneLean += ((s.moving ? 0.18 : 0) - v.droneLean) * Math.min(1, dt * 4);
        rx += v.droneLean;
      } else if (s.moving) {
        v.walkT += dt * v.freq;
        const t = v.walkT;
        const clipWalk = !!m.anim;   // มีท่าเดินจากไฟล์แล้ว เด้ง/เอียงแค่นิดเดียว
        by = Math.abs(Math.sin(t)) * 0.13 * (v.kind === 'giant' ? 1.6 : 1) * (clipWalk ? 0.15 : 1);
        rz = Math.sin(t) * 0.13 * (clipWalk ? 0.3 : 1);
        rx = 0.08;
        for (let i = 0; i < armRot.length; i++) {
          const amp = (v.kind === 'shield' || (v.kind === 'gunner' && i === 0)) ? 0.15 : 0.5;
          armRot[i] = Math.sin(t + (i % 2 ? Math.PI : 0)) * amp;
        }
      } else {
        by = Math.sin(this.time * 2 + v.phase) * 0.02;
      }

      // โจมตี
      if (s.sinceAttack < v.lastSinceAttack - 1e-6) v.punchSide ^= 1;
      const a = s.sinceAttack;
      if (a >= 0 && a < 0.3) {
        const ka = Math.sin((a / 0.3) * Math.PI);
        switch (v.kind) {
          case 'puncher': {
            bz += 0.35 * ka;
            const i = v.punchSide % Math.max(1, armRot.length);
            if (armRot.length) { armDz[i] = 0.3 * ka; armRot[i] = -0.35 * ka; }
            break;
          }
          case 'shield': bz += 0.4 * ka; rx += 0.18 * ka; break;
          case 'gunner': bz -= 0.15 * ka; rx -= 0.14 * ka; break;
          case 'giant':
            for (let i = 0; i < armRot.length; i++) armRot[i] = -2.2 + 2.6 * ka;
            rx += 0.22 * ka;
            break;
          case 'drone': by += 0.25 * ka; break;
        }
      }

      // กระเด็นลอย: ตีลังกา แล้วลงพื้นมีฝุ่น
      if (s.airborne) {
        v.spin += 9 * dt;
      } else {
        if (v.wasAirborne) this.fx.dust(s.x, s.z);
        const target = Math.round(v.spin / (Math.PI * 2)) * Math.PI * 2;
        v.spin += (target - v.spin) * Math.min(1, dt * 14);
        if (Math.abs(v.spin - target) < 1e-3) v.spin = 0;
      }

      // กะพริบขาวตอนโดนตี
      this.setFlash(v, v.kind !== 'boss' && s.sinceHit >= 0 && s.sinceHit < 0.1);   // บอสโดนยิงตลอด ไม่กะพริบขาว
    } else {
      rotorsOn = rotorsOn && v.mode !== 'wait';
    }
    if (m.anim) {
      if (!v.dead && s.sinceAttack < v.lastSinceAttack - 1e-6) m.anim.attack(s.move);
      m.anim.update(dt, !v.dead && !dancing && s.moving, !v.dead && !dancing);
    }
    // รอยเหวี่ยงอาวุธ: เริ่มตอนออกท่า วาดตามกระดูกมือ (หลังอัปเดตท่าแล้ว)
    if (!v.dead && s.sinceAttack < v.lastSinceAttack - 1e-6) { const sw = SWING[v.kind]; if (sw) { v.swingT = sw.dur; v.swingPrev = []; } }
    if (v.swingT > 0) {
      v.swingT -= dt;
      if (v.dead || dancing) v.swingT = 0; else this.swingTrail(v);
    }
    v.lastSinceAttack = s.sinceAttack;
    v.wasAirborne = s.airborne;

    // สปริงเอียง (เด้งกลับตั้งเอง)
    v.vTiltX += (-60 * v.tiltX - 7 * v.vTiltX) * dt;
    v.vTiltZ += (-60 * v.tiltZ - 7 * v.vTiltZ) * dt;
    v.tiltX += v.vTiltX * dt;
    v.tiltZ += v.vTiltZ * dt;

    m.body.position.set(bx, by, bz);
    m.body.rotation.set(rx + v.tiltX + v.spin, ry, rz + v.tiltZ);

    // แขน: เข้าหาท่าเป้าหมายแบบนุ่ม (ไม่กระตุก) หมุนรอบแกน x ของตัวเอง
    const ak = Math.min(1, dt * 18);
    for (let i = 0; i < v.armPose.length; i++) {
      const p = v.armPose[i];
      p.rot += (armRot[i] - p.rot) * ak;
      p.dz += (armDz[i] - p.dz) * ak;
      const o = m.arms[i];
      o.quaternion.copy(p.q).multiply(_q.setFromAxisAngle(X, p.rot));
      o.position.copy(p.p);
      o.position.z += p.dz;
    }
    if (rotorsOn) v.rotorAngle += 35 * dt;
    for (let i = 0; i < v.rotorPose.length; i++) {
      m.rotors[i].quaternion.copy(v.rotorPose[i].q).multiply(_q.setFromAxisAngle(Y, v.rotorAngle + i * 0.7));
    }

    // ---- ป้ายบัฟเหนือหัว ----
    const wantBadge = this.buffed.has(s.id) && s.alive && !v.dead && !this.hideBars;
    let badge = this.badges.get(s.id);
    if (wantBadge && !badge) {
      badge = new THREE.Sprite(new THREE.SpriteMaterial({ map: badgeTexture(classOf(v.kind)), depthTest: false, transparent: true }));
      badge.renderOrder = 12;
      this.scene.add(badge);
      this.badges.set(s.id, badge);
    }
    if (badge) {
      badge.visible = wantBadge;
      if (wantBadge) {
        const hpOn = s.everHit && !this.celebrating;
        const bob = Math.sin(this.time * 3 + v.phase) * 0.06;
        badge.position.set(s.x, m.root.position.y + m.height + (hpOn ? 0.95 : 0.6) + bob, s.z);
        badge.scale.setScalar(1.05 * (1 + Math.sin(this.time * 5 + v.phase) * 0.05));
      }
    }

    // ---- หลอดเลือด ----
    const show = s.everHit && s.alive && !v.dead && !this.celebrating && !this.hideBars;
    v.hp.group.visible = show;
    if (show) {
      const ratio = THREE.MathUtils.clamp(s.maxHp > 0 ? s.hp / s.maxHp : 0, 0, 1);
      v.hp.group.position.set(s.x, m.root.position.y + m.height + 0.35, s.z);
      v.hp.group.quaternion.copy(camQuat);
      v.hp.fill.scale.x = Math.max(0.001, v.hp.width * ratio);
      v.hp.fill.position.x = -(v.hp.width * (1 - ratio)) / 2;
      v.hp.fillMat.color.copy(ratio > 0.5 ? HP_GREEN : ratio > 0.25 ? HP_YELLOW : HP_RED);
    }
  }
}

// ---------- ป้ายบัฟ: วงทองเรืองแสง + ไอคอนคลาส (วาดลง canvas ครั้งเดียวต่อคลาส) ----------
const BADGE_ICON: Record<UnitClass, string> = { fighter: 'class-fighter.png', tank: 'class-tank.png', range: 'class-range.png' };
const badgeTex = new Map<UnitClass, THREE.CanvasTexture>();
function badgeTexture(cl: UnitClass): THREE.CanvasTexture {
  let tex = badgeTex.get(cl);
  if (tex) return tex;
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d')!;
  const glow = c.createRadialGradient(S / 2, S / 2, S * 0.2, S / 2, S / 2, S / 2);
  glow.addColorStop(0, 'rgba(255, 210, 63, 0.9)');
  glow.addColorStop(0.7, 'rgba(255, 180, 40, 0.35)');
  glow.addColorStop(1, 'rgba(255, 180, 40, 0)');
  c.fillStyle = glow;
  c.fillRect(0, 0, S, S);
  c.beginPath(); c.arc(S / 2, S / 2, S * 0.34, 0, Math.PI * 2);
  c.fillStyle = '#10182a'; c.fill();
  c.lineWidth = 6; c.strokeStyle = '#ffd23f'; c.stroke();
  tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  badgeTex.set(cl, tex);
  const img = new Image();
  img.onload = () => { c.drawImage(img, S * 0.22, S * 0.22, S * 0.56, S * 0.56); tex!.needsUpdate = true; };
  img.src = `${import.meta.env.BASE_URL}ui/units/${BADGE_ICON[cl]}`;
  return tex;
}
