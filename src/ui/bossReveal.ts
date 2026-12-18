// ฉากเปิดตัวบอส: เล่นคลิปเต็มจอพร้อมเพลง (เพลงข้ามช่วงเงียบตอนต้น) · SPACE ข้ามได้
// กันกระตุก: โหลดคลิป/เพลงล่วงหน้าตั้งแต่ด่าน 3 (preload) และบอกเกมเมื่อคลิปโหลดครบ
// เกมจะได้เริ่มโหลดแผนที่บอสหลังจากนั้น ไม่แย่งเน็ตกับคลิป
import { S } from '../strings';

const VIDEO = 'video/boss-reveal.mp4';
const MUSIC = 'sfx/boss-music.mp3';
/** เริ่มเพลงที่วินาทีนี้ (2 วินาทีแรกไม่ค่อยมีอะไร) */
const MUSIC_START = 2;
const MUSIC_VOL = 0.8;
/** รอโหลดไม่เกินนี้ (มิลลิวินาที) แล้วเล่นเลย */
const LOAD_TIMEOUT = 8000;

let preVideo: HTMLVideoElement | null = null;
let preMusic: HTMLAudioElement | null = null;
const bufferedListeners: (() => void)[] = [];
let fullyBuffered = false;

function makeVideo(): HTMLVideoElement {
  const v = document.createElement('video');
  v.src = import.meta.env.BASE_URL + VIDEO;
  v.muted = true;          // คลิปไม่มีเสียงของตัวเอง ใช้เพลงแทน
  v.playsInline = true;
  v.preload = 'auto';
  // โหลดครบทั้งคลิปแล้ว: แจ้งคนที่รอ (เกมจะเริ่มโหลดแผนที่บอส)
  const check = (): void => {
    if (fullyBuffered || !v.duration || !v.buffered.length) return;
    if (v.buffered.end(v.buffered.length - 1) >= v.duration - 0.2) {
      fullyBuffered = true;
      for (const f of bufferedListeners.splice(0)) f();
    }
  };
  v.addEventListener('progress', check);
  v.addEventListener('canplaythrough', check);
  v.addEventListener('error', () => { fullyBuffered = true; for (const f of bufferedListeners.splice(0)) f(); });
  return v;
}

function makeMusic(): HTMLAudioElement {
  const a = new Audio(import.meta.env.BASE_URL + MUSIC);
  a.preload = 'auto';
  return a;
}

export class BossReveal {
  /** เริ่มโหลดคลิปและเพลงล่วงหน้า (เรียกตอนเริ่มด่าน 3) */
  static preload(): void {
    if (!preVideo) { preVideo = makeVideo(); preVideo.load(); }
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
    const skip = document.createElement('div');
    skip.className = 'skip';
    skip.innerHTML = `<span class="keycap">${S.skipKey}</span><span>${S.skip}</span>`;
    this.root.appendChild(skip);
    parent.appendChild(this.root);

    this.music.volume = MUSIC_VOL;
    this.music.muted = muted;
    this.video.currentTime = 0;
    this.video.onended = () => this.finish();
    void this.start();
  }

  /** รอคลิปและเพลงพร้อม แล้วเริ่มพร้อมกัน */
  private async start(): Promise<void> {
    const ready = (el: HTMLMediaElement): Promise<void> => new Promise((res) => {
      if (el.readyState >= 4) return res();
      el.addEventListener('canplaythrough', () => res(), { once: true });
      el.addEventListener('error', () => res(), { once: true });
    });
    await Promise.race([
      Promise.all([ready(this.video), ready(this.music)]),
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
    const a = this.music, step = 50, dec = (a.volume / 1200) * step;
    this.fadeTimer = window.setInterval(() => {
      a.volume = Math.max(0, a.volume - dec);
      if (a.volume <= 0.001) { clearInterval(this.fadeTimer); a.pause(); }
    }, step);
    window.setTimeout(() => {
      this.video.pause();
      this.video.onended = null;
      this.root.remove();
      this.onDone();
    }, 600);
  }
}
