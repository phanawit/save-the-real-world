// คัตซีนกล้อง: เล่นช็อตต่อกันทีละช็อต (กล้องเลื่อนจากจุด from ไป to พร้อมเปลี่ยนจุดมอง)
import * as THREE from 'three';

type V3 = [number, number, number];
export interface Shot {
  /** วินาที */
  dur: number;
  pos: [V3, V3];
  look: [V3, V3];
  /** มุมกล้อง (องศา) ตอนเริ่ม/จบช็อต */
  fov?: [number, number];
}

/** เคลื่อนนุ่มๆ ต้นช็อตและปลายช็อต แต่กลางช็อตยังขยับอยู่ (ไม่ค้าง) */
const glide = (t: number): number => t * t * (3 - 2 * t) * 0.6 + t * 0.4;

const _p = new THREE.Vector3();
const _l = new THREE.Vector3();

export class ShotPlayer {
  private i = 0;
  private t = 0;

  constructor(private shots: Shot[], private loop: boolean, private onCut?: (index: number) => void) {}

  get index(): number { return this.i; }

  /** ตั้งเวลารวมตั้งแต่ต้น (ใช้ตามเวลาเสียงพากย์ ให้ภาพไม่ช้ากว่าเสียงบนเครื่องช้า) */
  setTime(total: number): void {
    let t = Math.max(0, total);
    let i = 0;
    while (i < this.shots.length - 1 && t >= this.shots[i].dur) { t -= this.shots[i].dur; i++; }
    if (i !== this.i) this.onCut?.(i);
    this.i = i;
    this.t = Math.min(t, this.shots[i].dur);
  }

  /** กระโดดไปช็อต i ที่สัดส่วนเวลา f (ใช้ตรวจภาพ) */
  seek(i: number, f: number): void {
    this.i = Math.max(0, Math.min(this.shots.length - 1, i));
    this.t = this.shots[this.i].dur * f;
  }

  /** คืน true เมื่อเล่นจบ (ไม่วน) */
  update(dt: number, cam: THREE.PerspectiveCamera): boolean {
    this.t += dt;
    let s = this.shots[this.i];
    if (this.t >= s.dur) {
      this.t -= s.dur;
      this.i++;
      if (this.i >= this.shots.length) {
        if (!this.loop) { this.i = this.shots.length - 1; this.t = s.dur; this.apply(s, 1, cam); return true; }
        this.i = 0;
      }
      s = this.shots[this.i];
      this.onCut?.(this.i);
    }
    this.apply(s, Math.min(1, this.t / s.dur), cam);
    return false;
  }

  private apply(s: Shot, f: number, cam: THREE.PerspectiveCamera): void {
    const k = glide(f);
    _p.fromArray(s.pos[0]).lerp(_l.fromArray(s.pos[1]), k);
    cam.position.copy(_p);
    _l.fromArray(s.look[0]).lerp(_p.fromArray(s.look[1]), k);
    cam.lookAt(_l);
    if (s.fov) {
      const fov = s.fov[0] + (s.fov[1] - s.fov[0]) * k;
      if (Math.abs(cam.fov - fov) > 1e-3) { cam.fov = fov; cam.updateProjectionMatrix(); }
    }
  }
}

/**
 * คัตซีนเปิดเกม: กล้องสำรวจเมืองที่ถูกทำลาย วนไปเรื่อยๆ จนกด SPACE
 * พิกัดอ้างอิงจากแผนที่ city.glb (ลานกลางอยู่ที่ 0,0 กว้าง ±16)
 */
export const INTRO_SHOTS: Shot[] = [
  // 1) เงยมองตึกสูงที่ไฟลุกท่วม ทิศตะวันออกเฉียงเหนือของลาน
  { dur: 6.5, pos: [[16, 2.5, -9], [12, 3.5, -15]], look: [[30, 20, -40], [30, 32, -42]], fov: [56, 50] },
  // 2) ตึกเอียงใกล้ถล่ม ควันพวยพุ่ง ทิศตะวันตกเฉียงเหนือ (เลื่อนข้างช้าๆ)
  { dur: 6.5, pos: [[-4, 4, -8], [-13, 5.5, -6]], look: [[-24, 9, -28], [-28, 11, -26]], fov: [48, 48] },
  // 3) ตึกไฟไหม้ระยะใกล้ เปลวไฟเต็มจอ ทิศใต้
  { dur: 6, pos: [[-12, 3.5, 22], [-9, 5, 27]], look: [[-23, 3, 63], [-24, 9, 63]], fov: [50, 46] },
  // 4) ธรรมชาติถูกทำลาย: ถนนร้าง ต้นไม้ตายยืนต้น รถถูกทิ้ง
  { dur: 6.5, pos: [[4, 2.2, 56], [-4, 2.8, 57]], look: [[-40, 3, 64], [-40, 4, 62]], fov: [52, 50] },
  // 5) มุมสูงเหนือเมือง เห็นไฟทั้งเมืองรอบลานกลาง
  { dur: 7.5, pos: [[40, 70, 80], [58, 80, 48]], look: [[0, 0, 0], [0, 0, -6]], fov: [50, 50] },
  // 6) กลับลงมาที่ลานกลาง สนามรบ ดันกล้องเข้า
  { dur: 6, pos: [[0, 1.6, 30], [0, 3.2, 15]], look: [[0, 2, -12], [0, 3, -16]], fov: [55, 50] },
];
