import * as THREE from 'three';
import { CAMERA } from './viewConfig';

const MOVE_CODES: Record<string, [number, number]> = {
  // [forward, right]
  KeyW: [1, 0],
  KeyS: [-1, 0],
  KeyA: [0, -1],
  KeyD: [0, 1],
};

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** มุมที่สั้นที่สุดจาก a ไป b */
function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * กล้องที่ผู้เล่นคุม: WASD เลื่อนขนานพื้น, คลิกขวาลากหมุน, ล้อเมาส์ซูม, R รีเซ็ต
 * ใช้ KeyboardEvent.code เพื่อให้ทำงานได้ตอนแป้นพิมพ์เป็นภาษาไทย
 */
export class CameraController {
  readonly camera: THREE.PerspectiveCamera;
  orbit = false;
  /** คัตซีนคุมกล้องเอง: update() ไม่แตะกล้องเลย */
  cinematic = false;
  orbitRadius = 30;
  orbitHeight = 13;
  orbitLook = new THREE.Vector3(0, 0, 0);

  readonly pos = new THREE.Vector3();
  yaw = 0;
  pitch = 0;

  private dom: HTMLElement;
  private enabled = true;
  private keys = new Set<string>();
  private dragging = false;
  private dragPointer = -1;
  private lastX = 0;
  private lastY = 0;
  private orbitAngle = 0;
  private focusing = false;
  private focusPos = new THREE.Vector3();
  private focusYaw = 0;
  private focusPitch = 0;
  private readonly tmp = new THREE.Vector3();

  constructor(dom: HTMLElement) {
    this.dom = dom;
    const w = dom.clientWidth || window.innerWidth;
    const h = dom.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(CAMERA.fov, w / Math.max(1, h), CAMERA.near, CAMERA.far);
    this.camera.rotation.order = 'YXZ';
    this.reset();

    dom.addEventListener('contextmenu', this.onContextMenu);
    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('pointercancel', this.onPointerUp);
    dom.addEventListener('lostpointercapture', this.onLostCapture);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on) this.clearInput();
  }

  reset(): void {
    this.focusing = false;
    this.pos.set(CAMERA.startPos.x, CAMERA.startPos.y, CAMERA.startPos.z);
    this.yaw = CAMERA.startYaw;
    this.pitch = CAMERA.startPitch;
    this.apply();
  }

  focusOn(x: number, z: number): void {
    this.focusPos.set(x, CAMERA.focus.y, z + CAMERA.focus.dz);
    this.clampPos(this.focusPos);
    this.focusYaw = 0;
    this.focusPitch = CAMERA.focus.pitch;
    this.focusing = true;
  }

  resize(w: number, h: number): void {
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  update(dt: number): void {
    if (this.cinematic) return;
    if (this.orbit) {
      this.focusing = false;
      this.orbitAngle += CAMERA.orbitSpeed * dt;
      const l = this.orbitLook;
      this.pos.set(
        l.x + Math.sin(this.orbitAngle) * this.orbitRadius,
        l.y + this.orbitHeight,
        l.z + Math.cos(this.orbitAngle) * this.orbitRadius,
      );
      // คำนวณ yaw/pitch ให้ตรงกับทิศที่มอง เพื่อให้สลับออกจาก orbit ได้ต่อเนื่อง
      const dx = l.x - this.pos.x;
      const dy = l.y - this.pos.y;
      const dz = l.z - this.pos.z;
      this.yaw = Math.atan2(-dx, -dz);
      this.pitch = Math.atan2(dy, Math.hypot(dx, dz));
      this.camera.position.copy(this.pos);
      this.camera.rotation.set(this.pitch, this.yaw, 0);
      return;
    }

    // WASD
    let f = 0;
    let r = 0;
    if (this.enabled) {
      for (const code of this.keys) {
        const m = MOVE_CODES[code];
        if (m) {
          f += m[0];
          r += m[1];
        }
      }
    }
    if (f !== 0 || r !== 0) {
      this.focusing = false;
      const len = Math.hypot(f, r); // ทแยงไม่เร็วกว่าตรง
      const step = (CAMERA.moveSpeed * dt) / len;
      const sy = Math.sin(this.yaw);
      const cy = Math.cos(this.yaw);
      // หน้า = (-sin yaw, -cos yaw), ขวา = (cos yaw, -sin yaw)
      this.pos.x += (-sy * f + cy * r) * step;
      this.pos.z += (-cy * f - sy * r) * step;
    }

    if (this.focusing) {
      const k = Math.min(1, dt * CAMERA.focus.rate);
      this.pos.lerp(this.focusPos, k);
      this.yaw += angleDelta(this.yaw, this.focusYaw) * k;
      this.pitch += (this.focusPitch - this.pitch) * k;
      if (
        this.pos.distanceToSquared(this.focusPos) < 1e-4 &&
        Math.abs(angleDelta(this.yaw, this.focusYaw)) < 1e-3 &&
        Math.abs(this.focusPitch - this.pitch) < 1e-3
      ) {
        this.focusing = false;
      }
    }

    this.apply();
  }

  /** จบคัตซีน: รับตำแหน่ง/มุมกล้องปัจจุบันมาเป็นของตัวควบคุม จะได้เลื่อนต่อจากตรงนั้นไม่กระตุก */
  syncFromCamera(): void {
    const d = this.camera.getWorldDirection(this.tmp);
    this.pos.copy(this.camera.position);
    this.yaw = Math.atan2(-d.x, -d.z);
    this.pitch = Math.asin(Math.max(-1, Math.min(1, d.y)));
  }

  /** ทิศที่กล้องมอง (เวกเตอร์หน่วย) */
  forward(out = new THREE.Vector3()): THREE.Vector3 {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }

  dispose(): void {
    const dom = this.dom;
    dom.removeEventListener('contextmenu', this.onContextMenu);
    dom.removeEventListener('pointerdown', this.onPointerDown);
    dom.removeEventListener('pointermove', this.onPointerMove);
    dom.removeEventListener('pointerup', this.onPointerUp);
    dom.removeEventListener('pointercancel', this.onPointerUp);
    dom.removeEventListener('lostpointercapture', this.onLostCapture);
    dom.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibility);
  }

  // ---------------------------------------------------------------------------

  private apply(): void {
    this.clampPos(this.pos);
    this.camera.position.copy(this.pos);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  private clampPos(p: THREE.Vector3): void {
    const b = CAMERA.bounds;
    p.x = clamp(p.x, -b.x, b.x);
    p.z = clamp(p.z, b.minZ, b.maxZ);
    const minY = p.z > b.shopsZ ? b.shopsMinY : CAMERA.minY;
    p.y = clamp(p.y, minY, CAMERA.maxY);
  }

  private clearInput(): void {
    this.keys.clear();
    this.endDrag();
  }

  private endDrag(): void {
    if (this.dragging && this.dragPointer >= 0) {
      try {
        if (this.dom.hasPointerCapture(this.dragPointer)) this.dom.releasePointerCapture(this.dragPointer);
      } catch {
        /* pointer อาจหายไปแล้ว */
      }
    }
    this.dragging = false;
    this.dragPointer = -1;
  }

  private onContextMenu = (e: Event): void => {
    e.preventDefault();
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (!this.enabled || e.button !== 2) return;
    e.preventDefault();
    this.dragging = true;
    this.dragPointer = e.pointerId;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    try {
      this.dom.setPointerCapture(e.pointerId);
    } catch {
      /* ไม่เป็นไร */
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.dragging || e.pointerId !== this.dragPointer) return;
    if (!this.enabled || (e.buttons & 2) === 0) {
      this.endDrag();
      return;
    }
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    if (dx === 0 && dy === 0) return;
    this.focusing = false;
    this.yaw -= dx * CAMERA.rotateSpeed;
    this.pitch = clamp(this.pitch - dy * CAMERA.rotateSpeed, CAMERA.minPitch, CAMERA.maxPitch);
    if (!this.orbit) this.apply();
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (e.pointerId === this.dragPointer) this.endDrag();
  };

  private onLostCapture = (e: PointerEvent): void => {
    if (e.pointerId === this.dragPointer) {
      this.dragging = false;
      this.dragPointer = -1;
    }
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    if (!this.enabled || this.orbit || e.deltaY === 0) return;
    this.focusing = false;
    const dir = this.forward(this.tmp);
    let step = e.deltaY < 0 ? CAMERA.zoomStep : -CAMERA.zoomStep;
    const ny = this.pos.y + dir.y * step;
    if (dir.y !== 0) {
      // ตัดระยะให้พอดีขอบ minY / maxY
      if (ny < CAMERA.minY) step = (CAMERA.minY - this.pos.y) / dir.y;
      else if (ny > CAMERA.maxY) step = (CAMERA.maxY - this.pos.y) / dir.y;
    }
    this.pos.addScaledVector(dir, step);
    this.apply();
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.enabled) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code in MOVE_CODES) {
      this.keys.add(e.code);
    } else if (e.code === 'KeyR' && !e.repeat) {
      if (!this.orbit) this.reset();
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onBlur = (): void => {
    this.clearInput();
  };

  private onVisibility = (): void => {
    this.clearInput();
  };
}
