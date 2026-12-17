// ฉากเปิดตัวบอส: เล่นคลิปเต็มจอพร้อมเพลง (เพลงข้ามช่วงเงียบตอนต้น) · SPACE ข้ามได้
import { S } from '../strings';

const VIDEO = 'video/boss-reveal.mp4';
const MUSIC = 'sfx/boss-music.mp3';
/** เริ่มเพลงที่วินาทีนี้ (2 วินาทีแรกไม่ค่อยมีอะไร) */
const MUSIC_START = 2;
const MUSIC_VOL = 0.8;
/** รอโหลดไม่เกินนี้ (มิลลิวินาที) แล้วเล่นเลย */
const LOAD_TIMEOUT = 6000;

export class BossReveal {
  private root: HTMLElement;
  private video: HTMLVideoElement;
  private music: HTMLAudioElement;
  private done = false;
  private fadeTimer = 0;

  constructor(parent: HTMLElement, muted: boolean, private onDone: () => void) {
    const base = import.meta.env.BASE_URL;
    this.root = document.createElement('div');
    this.root.className = 'bossreveal';
    this.video = document.createElement('video');
    this.video.src = base + VIDEO;
    this.video.muted = true;          // คลิปไม่มีเสียงของตัวเอง ใช้เพลงแทน
    this.video.playsInline = true;
    this.video.preload = 'auto';
    this.root.appendChild(this.video);
    const skip = document.createElement('div');
    skip.className = 'skip';
    skip.innerHTML = `<span class="keycap">${S.skipKey}</span><span>${S.skip}</span>`;
    this.root.appendChild(skip);
    parent.appendChild(this.root);

    this.music = new Audio(base + MUSIC);
    this.music.preload = 'auto';
    this.music.volume = MUSIC_VOL;
    this.music.muted = muted;

    this.video.addEventListener('ended', () => this.finish());
    void this.start();
  }

  /** รอคลิปและเพลงพร้อม แล้วเริ่มพร้อมกัน */
  private async start(): Promise<void> {
    const ready = (el: HTMLMediaElement): Promise<void> => new Promise((res) => {
      if (el.readyState >= 3) return res();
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
    await Promise.all([
      this.video.play().catch(() => this.finish()),   // เล่นคลิปไม่ได้ = ข้ามฉากนี้
      this.music.play().catch(() => {}),
    ]);
  }

  /** ข้าม/จบ: จอดำค่อยๆ ปิด เพลงค่อยๆ เบาลง */
  finish(): void {
    if (this.done) return;
    this.done = true;
    this.root.classList.remove('on');
    const a = this.music, step = 50, dec = (a.volume / 1200) * step;
    this.fadeTimer = window.setInterval(() => {
      a.volume = Math.max(0, a.volume - dec);
      if (a.volume <= 0.001) { clearInterval(this.fadeTimer); a.pause(); }
    }, step);
    window.setTimeout(() => {
      this.video.pause();
      this.root.remove();
      this.onDone();
    }, 600);
  }
}
