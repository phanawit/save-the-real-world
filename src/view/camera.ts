// STUB: เครื่อง 2 จะแทนที่ไฟล์นี้ (stub: กล้องคงที่ + orbit + focusOn)
import * as THREE from 'three';
import { CAMERA } from './viewConfig';

export class CameraController {
  readonly camera: THREE.PerspectiveCamera;
  orbit = false;
  orbitRadius = 30;
  orbitHeight = 13;
  orbitLook = new THREE.Vector3(0, 0, 0);
  private angle = 0;
  private target: { x: number; z: number } | null = null;

  constructor(_dom: HTMLElement) {
    this.camera = new THREE.PerspectiveCamera(CAMERA.fov, 16 / 9, 0.1, 400);
    this.reset();
  }
  setEnabled(_on: boolean): void { /* stub */ }
  reset(): void {
    this.target = null;
    const p = CAMERA.startPos;
    this.camera.position.set(p.x, p.y, p.z);
    this.camera.rotation.set(CAMERA.startPitch, CAMERA.startYaw, 0, 'YXZ');
  }
  focusOn(x: number, z: number): void { this.target = { x, z }; }
  resize(w: number, h: number): void { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  update(dt: number): void {
    if (this.orbit) {
      this.angle += dt * 0.08;
      this.camera.position.set(
        this.orbitLook.x + Math.sin(this.angle) * this.orbitRadius, this.orbitHeight,
        this.orbitLook.z + Math.cos(this.angle) * this.orbitRadius);
      this.camera.lookAt(this.orbitLook);
    } else if (this.target) {
      const k = Math.min(1, dt * 1.5);
      this.camera.position.x += (this.target.x - this.camera.position.x) * k;
      this.camera.position.y += (11 - this.camera.position.y) * k;
      this.camera.position.z += (this.target.z + 14 - this.camera.position.z) * k;
      this.camera.rotation.set(-0.62, 0, 0, 'YXZ');
    }
  }
}
