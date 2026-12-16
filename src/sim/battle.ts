// STUB: เครื่อง 1 จะแทนที่ไฟล์นี้ (ห้าม import three)
import { SIM, UNITS, type UnitKind, type UnitStats } from '../config';

export type Team = 0 | 1;
export type Outcome = 'blue' | 'red' | 'draw';
export interface SpawnSpec { kind: UnitKind; team: Team; x: number; z: number }
export interface SimUnit {
  id: number; kind: UnitKind; team: Team; stats: UnitStats;
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  hp: number; maxHp: number; alive: boolean; facing: number; moving: boolean; airborne: boolean;
  sinceAttack: number; sinceHit: number; hitDirX: number; hitDirZ: number; everHit: boolean;
}
export interface Projectile { id: number; kind: 'bullet' | 'bomb'; team: Team; x: number; y: number; z: number; tx: number; ty: number; tz: number }
export type HitCause = 'punch' | 'bullet' | 'smash' | 'bomb' | 'block';
export type SimEvent =
  | { type: 'attack'; id: number }
  | { type: 'hit'; id: number; x: number; y: number; z: number; cause: HitCause }
  | { type: 'explode'; x: number; z: number; r: number }
  | { type: 'smash'; x: number; z: number; r: number }
  | { type: 'die'; id: number };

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

export class Battle {
  units: SimUnit[] = [];
  projectiles: Projectile[] = [];
  time = 0;
  outcome: Outcome | null = null;
  private events: SimEvent[] = [];

  constructor(spawns: SpawnSpec[], _seed: number) {
    let id = 1;
    for (const s of spawns) {
      const stats = UNITS[s.kind];
      this.units.push({
        id: id++, kind: s.kind, team: s.team, stats,
        x: s.x, y: stats.flying ? SIM.droneHeight : 0, z: s.z, vx: 0, vy: 0, vz: 0,
        hp: stats.hp, maxHp: stats.hp, alive: true, facing: s.team === 0 ? Math.PI : 0, moving: false, airborne: false,
        sinceAttack: 99, sinceHit: 99, hitDirX: 0, hitDirZ: 0, everHit: false,
      });
    }
  }

  step(): void {
    if (this.outcome) return;
    this.time += SIM.dt;
    if (this.time >= 3) this.outcome = 'blue';
  }
  takeEvents(): SimEvent[] { const e = this.events; this.events = []; return e; }
  getUnit(id: number): SimUnit | undefined { return this.units.find((u) => u.id === id); }
  aliveCount(team: Team): number { return this.units.filter((u) => u.team === team && u.alive).length; }
  hpRatio(team: Team): number {
    const us = this.units.filter((u) => u.team === team);
    const max = us.reduce((s, u) => s + u.maxHp, 0);
    return max ? us.reduce((s, u) => s + u.hp, 0) / max : 0;
  }
  runToEnd(): Outcome {
    while (!this.outcome) this.step();
    return this.outcome;
  }
}
