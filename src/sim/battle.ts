// ตรรกะการต่อสู้ (ห้าม import three) — timestep คงที่ SIM.dt สุ่มจาก seed ผลซ้ำได้
import { BOSS_MOVES, SIM, UNITS, type BossMove, type UnitKind, type UnitStats } from '../config';

export type Team = 0 | 1;
export type Outcome = 'blue' | 'red' | 'draw';
/** stats = ค่าหลังบัฟ (ไม่ใส่ = ค่าปกติของชนิดนั้น) */
export interface SpawnSpec { kind: UnitKind; team: Team; x: number; z: number; stats?: UnitStats }
export interface SimUnit {
  id: number; kind: UnitKind; team: Team; stats: UnitStats;
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  hp: number; maxHp: number; alive: boolean; facing: number; moving: boolean; airborne: boolean;
  sinceAttack: number; sinceHit: number; hitDirX: number; hitDirZ: number; everHit: boolean;
  /** บอส: ท่าที่เริ่มออกล่าสุด (ภาพใช้เลือกท่าจากไฟล์) */
  move?: BossMove;
}
export interface Projectile { id: number; kind: 'bullet' | 'bomb'; team: Team; x: number; y: number; z: number; tx: number; ty: number; tz: number }
export type HitCause = 'punch' | 'bullet' | 'smash' | 'bomb' | 'block';
export type SimEvent =
  | { type: 'attack'; id: number }
  | { type: 'hit'; id: number; x: number; y: number; z: number; cause: HitCause }
  | { type: 'explode'; x: number; z: number; r: number }
  | { type: 'smash'; x: number; z: number; r: number }
  /** บอสออกท่าโดนแล้ว (จังหวะที่ดาบ/หมัดกระทบ) ไว้ทำ VFX */
  | { type: 'bossHit'; id: number; move: BossMove; x: number; z: number; dirX: number; dirZ: number }
  /** by = id ของหุ่นที่ตีครั้งสุดท้ายจนตาย */
  | { type: 'die'; id: number; by: number };

export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** สถานะภายในที่ภาพไม่ต้องรู้ */
interface Brain {
  target: SimUnit | null;
  retarget: number;      // นับถอยหลังก่อนหาเป้าใหม่
  stun: number;          // วินาทีที่ยังขยับเองไม่ได้ (ลอย/ล้มจากแรงกระแทก)
  wanderX: number; wanderZ: number;
  /** บอส: ท่าที่กำลังง้าง และคูลดาวน์ท่าใหญ่ */
  wind?: { move: BossMove; left: number; target: SimUnit };
  cdSweep?: number;
  cdCleave?: number;
}
interface Shot extends Projectile {
  owner: SimUnit;
  targetUnit: SimUnit | null;
  damage: number;
  /** ระเบิด: ความเร็วแนวราบ (เหวี่ยงไปตกที่เป้า) */
  vx?: number;
  vz?: number;
}

const BULLET_HIT_DIST = 0.35;
const BULLET_LOW_Y = 3;       // กระสุนที่สูงกว่านี้ (ยิงโดรน) โล่กันไม่ได้
const DRONE_KNOCK = 0;

export class Battle {
  units: SimUnit[] = [];
  projectiles: Projectile[] = [];
  time = 0;
  outcome: Outcome | null = null;
  private events: SimEvent[] = [];
  private brains = new Map<SimUnit, Brain>();
  private shots: Shot[] = [];
  private nextShotId = 1;
  private rng: () => number;

  constructor(spawns: SpawnSpec[], seed: number) {
    this.rng = makeRng(seed);
    let id = 1;
    for (const s of spawns) {
      const stats = s.stats ?? UNITS[s.kind];
      const u: SimUnit = {
        id: id++, kind: s.kind, team: s.team, stats,
        x: s.x, y: stats.flying ? SIM.droneHeight : 0, z: s.z, vx: 0, vy: 0, vz: 0,
        hp: stats.hp, maxHp: stats.hp, alive: true, facing: s.team === 0 ? Math.PI : 0, moving: false, airborne: false,
        sinceAttack: 99, sinceHit: 99, hitDirX: 0, hitDirZ: 0, everHit: false,
      };
      this.units.push(u);
      // แต่ละตัวเริ่มนับต่างกันนิดหน่อย ไม่ให้ตีพร้อมกันเป๊ะ
      this.brains.set(u, { target: null, retarget: this.rng() * SIM.retargetInterval, stun: 0, wanderX: s.x, wanderZ: s.z });
      u.sinceAttack = stats.interval * (0.5 + this.rng() * 0.5);
    }
  }

  // ---------------------------------------------------------------- step

  step(): void {
    if (this.outcome) return;
    const dt = SIM.dt;
    this.time += dt;

    for (const u of this.units) {
      if (!u.alive) { this.physics(u, dt); continue; }
      u.sinceAttack += dt;
      u.sinceHit += dt;
      this.think(u, dt);
      this.physics(u, dt);
    }
    this.separate(dt);
    this.updateShots(dt);
    this.projectiles = this.shots;
    this.checkEnd();
  }

  takeEvents(): SimEvent[] { const e = this.events; this.events = []; return e; }
  getUnit(id: number): SimUnit | undefined { return this.units.find((u) => u.id === id); }
  aliveCount(team: Team): number { return this.units.filter((u) => u.team === team && u.alive).length; }
  hpRatio(team: Team): number {
    const us = this.units.filter((u) => u.team === team);
    const max = us.reduce((s, u) => s + u.maxHp, 0);
    return max ? us.reduce((s, u) => s + Math.max(0, u.hp), 0) / max : 0;
  }
  runToEnd(): Outcome {
    while (!this.outcome) this.step();
    return this.outcome;
  }

  // ---------------------------------------------------------------- AI

  private canAttack(a: SimUnit, b: SimUnit): boolean {
    if (!b.alive || a.team === b.team) return false;
    if (a.stats.flying) return !b.stats.flying;          // โดรนทิ้งระเบิดได้แค่เป้าบนพื้น
    if (b.stats.flying) return a.stats.canHitAir;        // ยิงโดรนได้แค่มือปืน
    return true;
  }

  private findTarget(u: SimUnit): SimUnit | null {
    let best: SimUnit | null = null;
    let bestD = Infinity;
    for (const o of this.units) {
      if (!this.canAttack(u, o)) continue;
      const d = (o.x - u.x) ** 2 + (o.z - u.z) ** 2;
      if (d < bestD) { bestD = d; best = o; }
    }
    return best;
  }

  private reach(u: SimUnit, t: SimUnit): number {
    if (u.stats.flying) return u.stats.range;           // ต้องอยู่เหนือเป้า
    if (u.kind === 'gunner') return u.stats.range;
    return u.stats.range + u.stats.radius + t.stats.radius;
  }

  private think(u: SimUnit, dt: number): void {
    const br = this.brains.get(u)!;
    u.moving = false;
    if (br.stun > 0) {
      if (!u.airborne) br.stun -= dt;
      return;
    }
    if (u.kind === 'boss') {
      br.cdSweep = (br.cdSweep ?? 0) - dt;
      br.cdCleave = (br.cdCleave ?? 0) - dt;
      if (br.wind) {   // กำลังง้าง: ยืนนิ่ง หันทางเดิม แล้วปล่อยท่า
        br.wind.left -= dt;
        if (br.wind.left <= 0) { const w = br.wind; br.wind = undefined; this.bossStrike(u, w.move, w.target); }
        return;
      }
    }
    br.retarget -= dt;
    if (!br.target || !br.target.alive || br.retarget <= 0) {
      br.target = this.findTarget(u);
      br.retarget = SIM.retargetInterval;
    }
    const t = br.target;
    if (!t) { this.wander(u, br, dt); return; }

    const dx = t.x - u.x, dz = t.z - u.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 1e-6) u.facing = Math.atan2(dx, dz);

    if (dist > this.reach(u, t)) {
      const step = Math.min(u.stats.speed * dt, dist - this.reach(u, t) * 0.9);
      u.x += (dx / dist) * step;
      u.z += (dz / dist) * step;
      u.moving = true;
      return;
    }
    if (u.sinceAttack >= u.stats.interval) {
      if (u.kind === 'boss') { this.bossStart(u, t, br); return; }
      u.sinceAttack = 0;
      this.events.push({ type: 'attack', id: u.id });
      this.attack(u, t);
    }
  }

  // ---------------------------------------------------------------- บอส 3 ท่า

  /** ศัตรูของบอสที่อยู่ในวงโค้งหน้า (ฟันแนวนอน) */
  private inSweep(u: SimUnit, o: SimUnit): boolean {
    if (!o.alive || o.team === u.team || o.stats.flying) return false;
    const M = BOSS_MOVES.sweep;
    const dx = o.x - u.x, dz = o.z - u.z, d = Math.hypot(dx, dz);
    if (d > M.radius + o.stats.radius) return false;
    if (d < u.stats.radius + o.stats.radius) return true;   // ชิดตัว โดนแน่
    const a = Math.atan2(dx, dz) - u.facing;
    return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) <= M.arc / 2;
  }

  /** ศัตรูที่อยู่ในแนวคลื่นดาบ (ฟันแนวตั้ง) รวมโดรน */
  private inCleave(u: SimUnit, o: SimUnit): boolean {
    if (!o.alive || o.team === u.team) return false;
    const M = BOSS_MOVES.cleave;
    const fx = Math.sin(u.facing), fz = Math.cos(u.facing);
    const dx = o.x - u.x, dz = o.z - u.z;
    const along = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx);
    return along > -u.stats.radius && along <= M.length + o.stats.radius && side <= M.width + o.stats.radius;
  }

  /** เลือกท่าแล้วเริ่มง้าง: โดรน/เรียงแถว = ฟันแนวตั้ง · รุมกัน = ฟันแนวนอน · ปกติ = หมัด */
  private bossStart(u: SimUnit, t: SimUnit, br: Brain): void {
    const inLine = this.units.filter((o) => this.inCleave(u, o)).length;
    const inArc = this.units.filter((o) => this.inSweep(u, o)).length;
    let move: BossMove;
    if ((br.cdCleave ?? 0) <= 0 && (t.stats.flying || inLine >= 2)) move = 'cleave';
    else if ((br.cdSweep ?? 0) <= 0 && inArc >= 2) move = 'sweep';
    else if (!t.stats.flying) move = 'punch';
    else return;   // เป้าเป็นโดรนแต่ท่าฟันแนวตั้งยังไม่พร้อม: รอ
    u.sinceAttack = 0;
    u.move = move;
    if (move === 'sweep') br.cdSweep = BOSS_MOVES.sweep.cooldown;
    if (move === 'cleave') br.cdCleave = BOSS_MOVES.cleave.cooldown;
    br.wind = { move, left: BOSS_MOVES[move].windup, target: t };
    this.events.push({ type: 'attack', id: u.id });
  }

  /** ปล่อยท่า: คิดดาเมจตามรูปแบบของท่า */
  private bossStrike(u: SimUnit, move: BossMove, t: SimUnit): void {
    const fx = Math.sin(u.facing), fz = Math.cos(u.facing);
    if (move === 'punch') {
      const M = BOSS_MOVES.punch;
      if (t.alive && !t.stats.flying && Math.hypot(t.x - u.x, t.z - u.z) <= (this.reach(u, t)) * 1.3) {
        this.damage(t, M.damage, u.x, u.z, M.knockback, 'punch', u);
      }
    } else if (move === 'sweep') {
      const M = BOSS_MOVES.sweep;
      for (const o of this.units) if (this.inSweep(u, o)) this.damage(o, M.damage, u.x, u.z, M.knockback, 'smash', u);
    } else {
      const M = BOSS_MOVES.cleave;
      for (const o of this.units) if (this.inCleave(u, o)) this.damage(o, M.damage, u.x, u.z, M.knockback, 'smash', u);
    }
    this.events.push({ type: 'bossHit', id: u.id, move, x: u.x, z: u.z, dirX: fx, dirZ: fz });
  }

  private wander(u: SimUnit, br: Brain, dt: number): void {
    let dx = br.wanderX - u.x, dz = br.wanderZ - u.z;
    let dist = Math.hypot(dx, dz);
    if (dist < 0.5) {
      br.wanderX = (this.rng() * 2 - 1) * (SIM.arenaHalfWidth - 2);
      br.wanderZ = (this.rng() * 2 - 1) * (SIM.arenaHalfLength - 2);
      dx = br.wanderX - u.x; dz = br.wanderZ - u.z; dist = Math.hypot(dx, dz);
    }
    if (dist < 1e-6) return;
    const step = Math.min(u.stats.speed * 0.6 * dt, dist);
    u.x += (dx / dist) * step;
    u.z += (dz / dist) * step;
    u.facing = Math.atan2(dx, dz);
    u.moving = true;
  }

  // ---------------------------------------------------------------- attacks

  private attack(u: SimUnit, t: SimUnit): void {
    switch (u.kind) {
      case 'puncher':
      case 'shield':
        this.damage(t, u.stats.damage, u.x, u.z, u.stats.knockback, 'punch', u);
        break;
      case 'gunner':
        this.fire(u, t);
        break;
      case 'drone': {
        // ทิ้งระเบิดจากระยะไกล: เหวี่ยงโค้งไปตกตรงจุดที่เป้ายืนตอนปล่อย (ตกถึงพื้นพร้อมเวลาเดิม)
        const y0 = u.y - 0.4;
        const fall = y0 / SIM.bombFallSpeed;
        this.shots.push({
          id: this.nextShotId++, kind: 'bomb', team: u.team, x: u.x, y: y0, z: u.z,
          tx: t.x, ty: 0, tz: t.z, owner: u, targetUnit: null, damage: u.stats.damage,
          vx: (t.x - u.x) / fall, vz: (t.z - u.z) / fall,
        });
        break;
      }
      case 'giant': {
        // ทุบตรงหน้า ศูนย์กลางอยู่ระหว่างยักษ์กับเป้า
        const d = Math.hypot(t.x - u.x, t.z - u.z) || 1;
        const reachC = Math.min(d, u.stats.radius + 0.8);
        const cx = u.x + ((t.x - u.x) / d) * reachC;
        const cz = u.z + ((t.z - u.z) / d) * reachC;
        this.events.push({ type: 'smash', x: cx, z: cz, r: u.stats.splash });
        this.splash(u, cx, cz, u.stats.splash, u.stats.damage, u.stats.knockback, 'smash', false);
        break;
      }
    }
  }

  private fire(u: SimUnit, t: SimUnit): void {
    const ty = t.stats.flying ? t.y : 1.0;
    this.shots.push({
      id: this.nextShotId++, kind: 'bullet', team: u.team, x: u.x + Math.sin(u.facing) * 0.5, y: 1.2, z: u.z + Math.cos(u.facing) * 0.5,
      tx: t.x, ty, tz: t.z, owner: u, targetUnit: t, damage: u.stats.damage,
    });
  }

  private updateShots(dt: number): void {
    const keep: Shot[] = [];
    for (const s of this.shots) {
      if (s.kind === 'bomb') {
        s.y -= SIM.bombFallSpeed * dt;
        s.x += (s.vx ?? 0) * dt;
        s.z += (s.vz ?? 0) * dt;
        if (s.y <= 0) {
          this.events.push({ type: 'explode', x: s.x, z: s.z, r: s.owner.stats.splash });
          this.splash(s.owner, s.x, s.z, s.owner.stats.splash, s.damage, s.owner.stats.knockback, 'bomb', true);
          continue;
        }
        keep.push(s);
        continue;
      }
      // กระสุน: ตามเป้าที่ยังมีชีวิต
      const t = s.targetUnit;
      if (t && t.alive) { s.tx = t.x; s.ty = t.stats.flying ? t.y : 1.0; s.tz = t.z; }
      const dx = s.tx - s.x, dy = s.ty - s.y, dz = s.tz - s.z;
      const dist = Math.hypot(dx, dy, dz);
      const move = SIM.bulletSpeed * dt;
      if (dist <= Math.max(move, BULLET_HIT_DIST)) {
        if (t && t.alive) this.damage(t, s.damage, s.owner.x, s.owner.z, s.owner.stats.knockback, 'bullet', s.owner);
        continue;
      }
      s.x += (dx / dist) * move; s.y += (dy / dist) * move; s.z += (dz / dist) * move;
      // โล่ฝั่งตรงข้ามที่อยู่ใกล้ทางกระสุนรับแทน (ไม่กันกระสุนที่ยิงขึ้นฟ้า)
      if (s.y < BULLET_LOW_Y) {
        const blocker = this.shieldNear(s);
        if (blocker) {
          this.damage(blocker, s.damage, s.owner.x, s.owner.z, s.owner.stats.knockback, 'block', s.owner);
          continue;
        }
      }
      keep.push(s);
    }
    this.shots = keep;
  }

  private shieldNear(s: Shot): SimUnit | null {
    for (const u of this.units) {
      if (!u.alive || u.kind !== 'shield' || u.team === s.team) continue;
      if (u === s.targetUnit) continue;   // ถ้าเป้าคือโล่เอง ให้โดนตามปกติ
      if ((u.x - s.x) ** 2 + (u.z - s.z) ** 2 <= SIM.shieldBlockRadius ** 2) return u;
    }
    return null;
  }

  private splash(by: SimUnit, cx: number, cz: number, r: number, dmg: number, knock: number, cause: HitCause, groundOnly: boolean): void {
    for (const u of this.units) {
      if (!u.alive || u.team === by.team) continue;             // ไม่โดนพวกเดียวกัน
      if (groundOnly && u.stats.flying) continue;
      if (!groundOnly && u.stats.flying) continue;            // ยักษ์ทุบโดรนไม่ถึง
      const d = Math.hypot(u.x - cx, u.z - cz);
      if (d > r + u.stats.radius) continue;
      const falloff = 1 - 0.4 * Math.min(1, d / (r + u.stats.radius));
      this.damage(u, dmg * falloff, cx, cz, knock * falloff, cause, by);
    }
  }

  // ---------------------------------------------------------------- damage + physics

  private damage(t: SimUnit, dmg: number, fromX: number, fromZ: number, knock: number, cause: HitCause, by: SimUnit): void {
    if (!t.alive) return;
    t.hp -= dmg;
    t.everHit = true;
    t.sinceHit = 0;
    let dx = t.x - fromX, dz = t.z - fromZ;
    const d = Math.hypot(dx, dz);
    if (d < 1e-6) { const a = this.rng() * Math.PI * 2; dx = Math.sin(a); dz = Math.cos(a); } else { dx /= d; dz /= d; }
    t.hitDirX = dx; t.hitDirZ = dz;
    this.events.push({ type: 'hit', id: t.id, x: t.x, y: t.y + (t.stats.flying ? 0 : 1), z: t.z, cause });

    const k = t.stats.flying ? DRONE_KNOCK : knock * (1 - t.stats.knockResist);
    if (by.kind === 'boss' && t.kind === 'giant') {
      // ยักษ์ต้านแรงได้เกือบหมด แต่บอสยังดันให้ไถลถอยได้นิดหน่อย
      t.vx += dx * knock * SIM.bossGiantKnock;
      t.vz += dz * knock * SIM.bossGiantKnock;
    } else if (k > 0) {
      t.vx += dx * k * 2.2;
      t.vz += dz * k * 2.2;
      if (k > 1.5) {
        t.vy = Math.max(t.vy, k * 1.3);
        t.airborne = true;
        this.brains.get(t)!.stun = SIM.getUpTime;
      }
    }
    if (t.hp <= 0) {
      t.hp = 0;
      t.alive = false;
      t.moving = false;
      this.events.push({ type: 'die', id: t.id, by: by.id });
    }
  }

  private physics(u: SimUnit, dt: number): void {
    if (u.stats.flying) {
      if (!u.alive) return;
      u.y = SIM.droneHeight;
    } else if (u.airborne || u.y > 0) {
      u.vy -= SIM.gravity * dt;
      u.y += u.vy * dt;
      if (u.y <= 0) { u.y = 0; u.vy = 0; u.airborne = false; }
    }
    if (u.vx !== 0 || u.vz !== 0) {
      u.x += u.vx * dt;
      u.z += u.vz * dt;
      const f = u.airborne ? 0.6 : SIM.knockFriction;
      const decay = Math.exp(-f * dt);
      u.vx *= decay; u.vz *= decay;
      if (Math.abs(u.vx) < 0.01) u.vx = 0;
      if (Math.abs(u.vz) < 0.01) u.vz = 0;
    }
    const hw = SIM.arenaHalfWidth - u.stats.radius, hl = SIM.arenaHalfLength - u.stats.radius;
    if (u.x < -hw) { u.x = -hw; u.vx = Math.abs(u.vx) * 0.3; }
    if (u.x > hw) { u.x = hw; u.vx = -Math.abs(u.vx) * 0.3; }
    if (u.z < -hl) { u.z = -hl; u.vz = Math.abs(u.vz) * 0.3; }
    if (u.z > hl) { u.z = hl; u.vz = -Math.abs(u.vz) * 0.3; }
  }

  /** ผลักกันเบาๆ ไม่ให้ซ้อน (พื้นกับพื้น โดรนกับโดรน) */
  private separate(dt: number): void {
    const us = this.units;
    const k = Math.min(1, SIM.pushStrength * dt);
    for (let i = 0; i < us.length; i++) {
      const a = us[i];
      if (!a.alive || a.airborne) continue;
      for (let j = i + 1; j < us.length; j++) {
        const b = us[j];
        if (!b.alive || b.airborne || a.stats.flying !== b.stats.flying) continue;
        const dx = b.x - a.x, dz = b.z - a.z;
        const min = a.stats.radius + b.stats.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min) continue;
        const d = Math.sqrt(d2) || 1e-3;
        const nx = d2 > 1e-8 ? dx / d : 1, nz = d2 > 1e-8 ? dz / d : 0;
        const push = (min - d) * k;
        // ตัวหนักขยับน้อยกว่า
        const wa = b.stats.radius / min, wb = a.stats.radius / min;
        a.x -= nx * push * wa; a.z -= nz * push * wa;
        b.x += nx * push * wb; b.z += nz * push * wb;
      }
    }
  }

  // ---------------------------------------------------------------- end

  private checkEnd(): void {
    const blue = this.aliveCount(0), red = this.aliveCount(1);
    if (blue === 0 && red === 0) { this.outcome = 'draw'; return; }
    if (red === 0) { this.outcome = 'blue'; return; }
    if (blue === 0) { this.outcome = 'red'; return; }
    if (this.time >= SIM.timeLimit) {
      const rb = this.hpRatio(0), rr = this.hpRatio(1);
      this.outcome = Math.abs(rb - rr) < 1e-9 ? 'draw' : rb > rr ? 'blue' : 'red';
    }
  }
}
