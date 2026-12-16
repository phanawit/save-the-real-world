// STUB: เครื่อง 3 จะแทนที่ไฟล์นี้ (stub: กล่องสีทีมตามตำแหน่ง)
import * as THREE from 'three';
import { UNITS, type UnitKind } from '../config';
import type { Team } from '../sim/battle';

export interface UnitState {
  id: number; kind: UnitKind; team: Team; x: number; y: number; z: number; facing: number;
  hp: number; maxHp: number; alive: boolean; moving: boolean; airborne: boolean;
  sinceAttack: number; sinceHit: number; hitDirX: number; hitDirZ: number; everHit: boolean;
}

export class UnitViews {
  private meshes = new Map<number, THREE.Mesh>();
  constructor(private scene: THREE.Scene, _fx: { dust(x: number, z: number): void; sparkle(x: number, y: number, z: number): void }) {}

  sync(states: UnitState[]): void {
    const seen = new Set<number>();
    for (const s of states) {
      seen.add(s.id);
      let m = this.meshes.get(s.id);
      if (!m) {
        const r = UNITS[s.kind].radius;
        m = new THREE.Mesh(new THREE.BoxGeometry(r * 2, r * 3, r * 2),
          new THREE.MeshStandardMaterial({ color: s.team === 0 ? 0x3a8cff : 0xe04848 }));
        m.castShadow = true;
        this.scene.add(m);
        this.meshes.set(s.id, m);
      }
      m.visible = s.alive;
      m.position.set(s.x, s.y + UNITS[s.kind].radius * 1.5, s.z);
      m.rotation.y = s.facing;
    }
    for (const [id, m] of this.meshes) {
      if (!seen.has(id)) { this.scene.remove(m); this.meshes.delete(id); }
    }
  }
  clear(): void {
    for (const m of this.meshes.values()) this.scene.remove(m);
    this.meshes.clear();
  }
  onHit(_id: number): void { /* stub */ }
  onDie(_id: number): void { /* stub */ }
  startCelebration(_convertRed: boolean): void { /* stub */ }
  danceAll(): void { /* stub */ }
  update(_dt: number, _camera: THREE.Camera): void { /* stub */ }
}
