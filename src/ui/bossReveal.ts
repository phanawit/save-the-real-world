// ฉากเปิดตัวบอส: เล่นคลิปเต็มจอพร้อมเพลง (เพลงข้ามช่วงเงียบตอนต้น) · SPACE ข้ามได้
// กันกระตุก: โหลดคลิป/เพลงล่วงหน้าตั้งแต่ด่าน 3 (preload) และบอกเกมเมื่อคลิปโหลดครบ
// เกมจะได้เริ่มโหลดแผนที่บอสหลังจากนั้น ไม่แย่งเน็ตกับคลิป
import { S } from '../strings';
import { IS_TOUCH } from '../device';

const VIDEO = 'video/boss-reveal.mp4';
const MUSIC = 'sfx/boss-music.mp3';
/** เริ่มเพลงที่วินาทีนี้ (2 วินาทีแรกไม่ค่อยมีอะไร) */
const MUSIC_START = 2;
const MUSIC_VOL = 0.8;
/** รอคลิปโหลดครบไม่เกินนี้ (มิลลิวินาที) แล้วเล่นเลย (เน็ตช้ามาก) */
const LOAD_TIMEOUT = 30000;

let preVideo: HTMLVideoElement | null = null;
let preMusic: HTMLAudioElement | null = null;
const bufferedListeners: (() => void)[] = [];
let fullyBuffered = false;

function makeVideo(): HTMLVideoElement {
  const v = document.createElement('video');
  v.muted = true;          // คลิปไม่มีเสียงของตัวเอง ใช้เพลงแทน
  v.playsInline = true;
  v.preload = 'auto';
  // โหลดทั้งไฟล์เองแล้วเล่นจากหน่วยความจำ: เบราว์เซอร์มักโหลดวิดีโอแค่บางส่วนแล้วหยุด ทำให้เล่นแล้วสะดุด
  const url = import.meta.env.BASE_URL + VIDEO;
  fetch(url)
    .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
    .then((b) => { v.src = URL.createObjectURL(b); v.load(); })
    .catch(() => { v.src = url; v.load(); });   // โหลดเองไม่ได้: ให้เบราว์เซอร์สตรีมแทน
  // โหลดครบทั้งคลิปแล้ว: แจ้งคนที่รอ (เกมจะเริ่มโหลดแผนที่บอส)
  const check = (): void => {
    if (fullyBuffered || !v.duration || !v.buffered.length) return;
    if (v.buffered.end(v.buffered.length - 1) >= v.duration - 0.2) {
      fullyBuffered = true;
      for (const f of bufferedListeners.splice(0)) f();
    }
  };
  for (const ev of ['progress', 'canplaythrough', 'loadedmetadata', 'suspend', 'loadeddata']) v.addEventListener(ev, check);
  // บางเบราว์เซอร์ไม่ยิง progress อีกหลังโหลดเสร็จ: เช็กซ้ำเป็นระยะจนครบ
  const poll = window.setInterval(() => { check(); if (fullyBuffered) clearInterval(poll); }, 300);
  v.addEventListener('error', () => { fullyBuffered = true; for (const f of bufferedListeners.splice(0)) f(); });
  return v;
}

function makeMusic(): HTMLAudioElement {
  const a = new Audio(import.meta.env.BASE_URL + MUSIC);
  a.preload = 'auto';
  return a;
}

/**
 * iPhone/Android: เสียงที่ไม่ได้เริ่มจากการแตะจอจะถูกบล็อก แต่คลิปบอสเล่นเองหลังชนะด่าน 3
 * แตะจอครั้งแรกเมื่อไร ให้เล่นเพลงบอสแบบเงียบแล้วหยุดทันที เบราว์เซอร์จะยอมให้เล่นทีหลังได้
 */
function primeMusicOnTap(): void {
  const evs = ['pointerup', 'touchend', 'click', 'keydown'];
  const prime = (): void => {
    evs.forEach((n) => window.removeEventListener(n, prime, true));
    if (!preMusic) preMusic = makeMusic();
    const a = preMusic;
    if (!a.paused) return;
    a.muted = true;
    a.play().then(() => { a.pause(); a.currentTime = 0; a.muted = false; }).catch(() => { a.muted = false; });
  };
  evs.forEach((n) => window.addEventListener(n, prime, true));
}
primeMusicOnTap();

export class BossReveal {
  /** เริ่มโหลดคลิปและเพลงล่วงหน้า (เรียกตอนเริ่มด่าน 3) */
  static preload(): void {
    if (!preVideo) preVideo = makeVideo();
    if (!preMusic) { preMusic = makeMusic(); preMusic.load(); }
  }

  /** เรียก f เมื่อคลิปโหลดครบ (ครบแล้ว = เรียกทันที) */
  static whenBuffered(f: () => void): void {
    if (fullyBuffered) f(); else bufferedListeners.push(f);
  }

  /** คลิปปิดเต็มจออยู่ (เกมหยุดวาดฉาก 3D ช่วงนี้ ให้คลิปลื่น) */
  covering = false;

  private root: HTMLElement;
  private video: HTMLVideoElement;
  private music: HTMLAudioElement;
  private done = false;
  private fadeTimer = 0;

  constructor(parent: HTMLElement, muted: boolean, private onDone: () => void) {
    BossReveal.preload();
    this.video = preVideo!;
    this.music = preMusic!;
    this.root = document.createElement('div');
    this.root.className = 'bossreveal';
    this.root.appendChild(this.video);
    const wait = document.createElement('div');
    wait.className = 'bwait';
    wait.textContent = S.loading;
    this.root.appendChild(wait);
    const skip = document.createElement('button');
    skip.className = 'skip';
    skip.innerHTML = IS_TOUCH ? `<span>${S.skip} ▶</span>` : `<span class="keycap">${S.skipKey}</span><span>${S.skip}</span>`;
    skip.addEventListener('click', () => this.finish());
    this.root.appendChild(skip);
    parent.appendChild(this.root);
    window.setTimeout(() => this.root.classList.add('wait'), 30);   // จอดำ + Loading ระหว่างรอคลิปโหลดครบ

    this.music.volume = MUSIC_VOL;
    this.music.muted = muted;
    this.video.currentTime = 0;
    this.video.onended = () => this.finish();
    void this.start();
  }

  /** รอคลิปโหลดครบทั้งไฟล์ (ไม่งั้นจะสะดุดกลางคลิป) และเพลงพร้อม แล้วเริ่มพร้อมกัน */
  private async start(): Promise<void> {
    const ready = (el: HTMLMediaElement): Promise<void> => new Promise((res) => {
      if (el.readyState >= 4) return res();
      el.addEventListener('canplaythrough', () => res(), { once: true });
      el.addEventListener('error', () => res(), { once: true });
    });
    await Promise.race([
      Promise.all([new Promise<void>((r) => BossReveal.whenBuffered(r)), ready(this.music)]),
      new Promise((r) => setTimeout(r, LOAD_TIMEOUT)),
    ]);
    if (this.done) return;
    this.music.currentTime = MUSIC_START;
    this.root.classList.add('on');
    window.setTimeout(() => { if (!this.done) this.covering = true; }, 600);   // หลังจอดำค่อยๆ ขึ้นเต็ม
    await Promise.all([
      this.video.play().catch(() => this.finish()),   // เล่นคลิปไม่ได้ = ข้ามฉากนี้
      this.music.play().catch(() => {}),
    ]);
  }

  /** ข้าม/จบ: จอดำค่อยๆ ปิด เพลงค่อยๆ เบาลง */
  finish(): void {
    if (this.done) return;
    this.done = true;
    this.covering = false;
    this.root.classList.remove('on');
    // นับตามเวลา (iPhone ปรับ volume ไม่ได้ ค่าไม่ลด)
    const a = this.music, step = 50, v0 = a.volume, t0 = performance.now();
    this.fadeTimer = window.setInterval(() => {
      const k = (performance.now() - t0) / 1200;
      a.volume = Math.max(0, v0 * (1 - k));
      if (k >= 1) { clearInterval(this.fadeTimer); a.pause(); }
    }, step);
    window.setTimeout(() => {
      this.video.pause();
      this.video.onended = null;
      this.root.remove();
      this.onDone();
    }, 600);
  }
}
