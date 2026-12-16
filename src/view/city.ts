// STUB: เครื่อง 2 จะแทนที่ไฟล์นี้
import * as THREE from 'three';
import { PLACE_ZONE } from '../config';

export type Atmosphere = 'day' | 'evening' | 'night' | 'ending';

const SKY: Record<Atmosphere, number> = { day: 0x8fc4ee, evening: 0xd98a5a, night: 0x0b1020, ending: 0xa8dcff };

export class City {
  private zone: THREE.Mesh;
  private amb: THREE.AmbientLight;
  private sun: THREE.DirectionalLight;
  private t = 0;

  constructor(private scene: THREE.Scene, _renderer: THREE.WebGLRenderer) {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: 0x7a7f86 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
    this.amb = new THREE.AmbientLight(0xffffff, 0.8);
    this.sun = new THREE.DirectionalLight(0xffffff, 1.4);
    this.sun.position.set(10, 30, 15);
    this.sun.castShadow = true;
    this.sun.shadow.camera.left = -30; this.sun.shadow.camera.right = 30;
    this.sun.shadow.camera.top = 30; this.sun.shadow.camera.bottom = -30;
    scene.add(this.amb, this.sun);
    const w = PLACE_ZONE.maxX - PLACE_ZONE.minX, d = PLACE_ZONE.maxZ - PLACE_ZONE.minZ;
    this.zone = new THREE.Mesh(new THREE.PlaneGeometry(w, d),
      new THREE.MeshBasicMaterial({ color: 0x3aa8ff, transparent: true, opacity: 0.22, depthWrite: false }));
    this.zone.rotation.x = -Math.PI / 2;
    this.zone.position.set((PLACE_ZONE.minX + PLACE_ZONE.maxX) / 2, 0.025, (PLACE_ZONE.minZ + PLACE_ZONE.maxZ) / 2);
    this.zone.visible = false;
    scene.add(this.zone);
    this.setMood('day');
  }

  setMood(m: Atmosphere): void {
    this.scene.background = new THREE.Color(SKY[m]);
    this.scene.fog = new THREE.Fog(SKY[m], 60, 140);
    this.amb.intensity = m === 'night' ? 0.35 : 0.8;
  }
  showZone(on: boolean): void { this.zone.visible = on; }
  update(dt: number): void {
    this.t += dt;
    (this.zone.material as THREE.MeshBasicMaterial).opacity = 0.22 + Math.sin(this.t * 3) * 0.08;
  }
}
