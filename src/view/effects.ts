// STUB: เครื่อง 2 จะแทนที่ไฟล์นี้
import type * as THREE from 'three';
import type { Projectile, HitCause } from '../sim/battle';

export class Effects {
  constructor(_scene: THREE.Scene) { /* stub */ }
  syncProjectiles(_list: Projectile[]): void { /* stub */ }
  hit(_x: number, _y: number, _z: number, _cause: HitCause): void { /* stub */ }
  explosion(_x: number, _z: number, _r: number): void { /* stub */ }
  smash(_x: number, _z: number, _r: number): void { /* stub */ }
  dust(_x: number, _z: number): void { /* stub */ }
  sparkle(_x: number, _y: number, _z: number): void { /* stub */ }
  setConfetti(_on: boolean): void { /* stub */ }
  update(_dt: number): void { /* stub */ }
  clear(): void { /* stub */ }
}
