// ชนิดข้อมูลของ deathVfx.js (VFX ท่าตายของหุ่น 5 ตัว ไฟล์ JavaScript ที่ได้รับมา)
import type * as THREE from 'three';

export class DeathVfx {
  /** 0..1 ใช้เขย่ากล้อง */
  shake: number;
  enabled: boolean;
  constructor(three: typeof THREE, scene: THREE.Scene);
  /** เริ่มตอนหุ่นเริ่มตาย (พร้อมคลิป death) */
  start(id: number, kind: string, root: THREE.Object3D, height: number, mats?: THREE.MeshLambertMaterial[]): void;
  /** หยุดและคืนสีหุ่น (ตอนลุกขึ้น / ถูกลบ) */
  stop(id: number): void;
  clear(): void;
  dispose(): void;
  update(dt: number): void;
}
