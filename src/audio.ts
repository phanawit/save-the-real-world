/** เสียงด้วย Web Audio · ไฟล์ใน public/sfx: เพลงหน้าแรก (title-music.mp3) เสียงพากย์คัตซีนเปิด (intro-voice.mp3) กด START (start.wav) พิมพ์คำสั่ง AI (typing.mp3) ยิง (laser.wav) ยักษ์ทุบ (smash.wav) โดรนบิน (drone.wav) ระเบิดโดรน (bomb.wav) · ที่เหลือสร้างเอง */
/** ความดังเพลงหน้าแรก (0..1) */
const MUSIC_VOL = 0.55;

export class Sfx {
  muted = false;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private last = new Map<string, number>();
  private laser: AudioBuffer | null = null;
  private smashBuf: AudioBuffer | null = null;
  private startBuf: AudioBuffer | null = null;
  private typingBuf: AudioBuffer | null = null;
  private droneBuf: AudioBuffer | null = null;
  private bombBuf: AudioBuffer | null = null;
  private hum: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private typingStop: (() => void) | null = null;
  /** เพลงหน้าแรก (public/sfx/title-music.mp3) */
  private music: HTMLAudioElement | null = null;
  /** เสียงพากย์คัตซีนเปิด (public/sfx/intro-voice.mp3) เล่นครั้งเดียว */
  private voice: HTMLAudioElement | null = null;
  private wantMusic = false;
  private musicFade = 0;

  constructor() {
    // โหลดไฟล์เสียงตั้งแต่เปิดหน้า (ถอดรหัสด้วย OfflineAudioContext ไม่ต้องรอผู้เล่นกด) ให้เสียงปุ่ม START พร้อมตั้งแต่คลิกแรก
    const OAC = window.OfflineAudioContext ?? (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
    if (!OAC) return;
    const dec = new OAC(1, 1, 44100);
    void this.loadFile(dec, 'laser.wav').then((b) => { this.laser = b; });
    void this.loadFile(dec, 'smash.wav').then((b) => { this.smashBuf = b; });
    void this.loadFile(dec, 'start.wav').then((b) => { this.startBuf = b; });
    void this.loadFile(dec, 'typing.mp3').then((b) => { this.typingBuf = b; });
    void this.loadFile(dec, 'drone.wav').then((b) => { this.droneBuf = b; });
    void this.loadFile(dec, 'bomb.wav').then((b) => { this.bombBuf = b; });
  }

  unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  /** โหลดไฟล์เสียง โหลดไม่ได้คืน null (ใช้เสียงสังเคราะห์แทน) */
  private async loadFile(c: BaseAudioContext, file: string): Promise<AudioBuffer | null> {
    try {
      const res = await fetch(import.meta.env.BASE_URL + 'sfx/' + file);
      return await c.decodeAudioData(await res.arrayBuffer());
    } catch {
      return null;
    }
  }

  private play(buf: AudioBuffer, vol: number): void {
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = buf;
    const g = c.createGain();
    g.gain.value = vol;
    src.connect(g).connect(this.master!);
    src.start();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.5;
    if (this.music) this.music.muted = m;
    if (this.voice) this.voice.muted = m;
  }

  /**
   * เสียงพากย์คัตซีนเปิด เล่นครั้งเดียว · onReady(วินาที) เมื่อรู้ความยาว (0 = เล่นไม่ได้)
   * onEnd เมื่อพากย์จบ
   */
  playVoice(onReady: (seconds: number) => void, onEnd: () => void): void {
    this.stopVoice();
    const a = new Audio(import.meta.env.BASE_URL + 'sfx/intro-voice.mp3');
    this.voice = a;
    a.muted = this.muted;
    a.volume = 1;
    let told = false;
    const ready = (sec: number): void => { if (!told) { told = true; onReady(sec); } };
    a.addEventListener('loadedmetadata', () => ready(Number.isFinite(a.duration) ? a.duration : 0), { once: true });
    a.addEventListener('error', () => ready(0), { once: true });
    a.addEventListener('ended', () => { if (this.voice === a) onEnd(); }, { once: true });
    window.setTimeout(() => ready(0), 2500);   // โหลดช้าเกิน: เล่นคัตซีนแบบวนเหมือนเดิม
    a.play().catch(() => { if (told) onEnd(); else ready(0); });   // เล่นไม่ได้: ไม่ต้องรอพากย์
  }

  /** เวลาที่เสียงพากย์เล่นไปแล้ว (วินาที) · ไม่ได้เล่น = null */
  voiceTime(): number | null {
    const v = this.voice;
    return v && !v.paused ? v.currentTime : null;
  }

  stopVoice(): void {
    if (!this.voice) return;
    this.voice.pause();
    this.voice = null;
  }

  /**
   * เพลงหน้าแรก เล่นวน · เบราว์เซอร์ไม่ให้เล่นเสียงก่อนผู้เล่นแตะหน้าเว็บ
   * ถ้าเล่นทันทีไม่ได้ จะเริ่มเองตอนคลิก/กดปุ่มครั้งแรก
   */
  playTitleMusic(): void {
    this.wantMusic = true;
    if (!this.music) {
      this.music = new Audio(import.meta.env.BASE_URL + 'sfx/title-music.mp3');
      this.music.loop = true;
      this.music.preload = 'auto';
    }
    const a = this.music;
    clearInterval(this.musicFade);
    a.volume = MUSIC_VOL;
    a.muted = this.muted;
    a.play().catch(() => {
      // มือถือนับว่าผู้เล่นแตะจอตอนยกนิ้ว (pointerup/touchend) ไม่ใช่ตอนกดลง
      const evs = ['pointerdown', 'pointerup', 'touchend', 'keydown'];
      const retry = (): void => {
        if (!this.wantMusic) { evs.forEach((n) => window.removeEventListener(n, retry, true)); return; }
        a.play().then(() => evs.forEach((n) => window.removeEventListener(n, retry, true))).catch(() => {});
      };
      evs.forEach((n) => window.addEventListener(n, retry, true));
    });
  }

  /** ค่อยๆ เบาเพลงหน้าแรกจนเงียบแล้วหยุด */
  stopTitleMusic(ms = 1500): void {
    this.wantMusic = false;
    const a = this.music;
    if (!a || a.paused) return;
    clearInterval(this.musicFade);
    // นับตามเวลา: iPhone ไม่ให้ปรับ volume (ค่าไม่ลด) ถ้ารอให้ volume เป็น 0 เพลงจะไม่หยุดเลย
    const step = 50, v0 = a.volume, t0 = performance.now();
    this.musicFade = window.setInterval(() => {
      const k = (performance.now() - t0) / ms;
      a.volume = Math.max(0, v0 * (1 - k));
      if (k >= 1) { clearInterval(this.musicFade); a.pause(); a.currentTime = 0; }
    }, step);
  }

  /** คืน true ถ้าเล่นได้ (พ้นช่วงห่างขั้นต่ำแล้ว) */
  private gate(name: string, gap: number): boolean {
    if (!this.ctx || !this.master) return false;
    const now = this.ctx.currentTime;
    if (now - (this.last.get(name) ?? -9) < gap) return false;
    this.last.set(name, now);
    return true;
  }

  private tone(type: OscillatorType, f0: number, f1: number, dur: number, vol = 0.4, delay = 0): void {
    const c = this.ctx!, t = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master!);
    o.start(t); o.stop(t + dur + 0.02);
  }

  private noise(cutoff: number, dur: number, vol = 0.5): void {
    const c = this.ctx!, t = c.currentTime;
    const buf = c.createBuffer(1, Math.max(1, Math.floor(c.sampleRate * dur)), c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource(); src.buffer = buf;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(this.master!);
    src.start(t);
  }

  place(): void { if (this.gate('place', 0.03)) this.tone('triangle', 520, 880, 0.08); }
  /** ลมพัดผ่าน (พุ่ง/บินผ่านกล้อง) */
  whoosh(): void { if (this.gate('whoosh', 0.15)) { this.noise(900, 0.45, 0.35); this.tone('sine', 240, 90, 0.4, 0.12); } }
  /** ตูมหนักๆ ตอนท่าปิดฉากกระแทก (เบสต่ำ + เสียงแตก) */
  impact(): void {
    if (!this.gate('impact', 0.12)) return;
    this.tone('sine', 120, 32, 0.9, 0.8);
    this.noise(2400, 0.25, 0.6);
    this.noise(500, 0.9, 0.5);
  }
  hit(): void { if (this.gate('hit', 0.06)) { this.noise(1500, 0.08, 0.4); this.tone('square', 180, 90, 0.08, 0.25); } }
  shoot(): void {
    if (!this.gate('shoot', 0.08)) return;
    if (this.laser) this.play(this.laser, 0.55);
    else this.tone('square', 1300, 400, 0.09, 0.12);
  }
  /** หุ่นนักต่อยและหุ่นโล่โจมตี (ใช้ไฟล์เดียวกับระเบิดโดรน เบากว่า) */
  melee(): void {
    if (!this.gate('melee', 0.08)) return;
    if (this.bombBuf) this.play(this.bombBuf, 0.45);
    else this.tone('square', 180, 90, 0.08, 0.25);
  }

  /** ระเบิดของโดรนตกถึงพื้น */
  explode(): void {
    if (!this.gate('explode', 0.08)) return;
    if (this.bombBuf) this.play(this.bombBuf, 0.75);
    else { this.noise(700, 0.6, 0.7); this.tone('sine', 90, 40, 0.6, 0.6); }
  }

  /** เสียงใบพัดโดรน วนตลอดที่มีโดรนบินอยู่ (count = จำนวนโดรนที่ยังบิน, 0 = ค่อยๆ เงียบ) */
  setDroneHum(count: number): void {
    if (!this.ctx || !this.master || !this.droneBuf) return;
    const c = this.ctx, t = c.currentTime;
    if (count > 0 && !this.hum) {
      const src = c.createBufferSource();
      src.buffer = this.droneBuf;
      src.loop = true;
      const gain = c.createGain();
      gain.gain.setValueAtTime(0, t);
      src.connect(gain).connect(this.master);
      src.start();
      this.hum = { src, gain };
    }
    if (!this.hum) return;
    const target = count > 0 ? Math.min(0.2 + 0.08 * count, 0.45) : 0;   // โดรนเยอะดังขึ้นนิดหน่อย
    this.hum.gain.gain.setTargetAtTime(target, t, 0.15);
    if (count === 0) {
      const h = this.hum;
      this.hum = null;
      h.src.stop(t + 0.8);
    }
  }
/** เสียงพิมพ์คีย์บอร์ดตลอดฉากคนสั่ง AI (วนถ้ายาวไม่พอ) หยุดด้วย stopTyping() */
  startTyping(): void {
    this.stopTyping();
    if (!this.ctx || !this.master || !this.typingBuf) return;
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.typingBuf;
    src.loop = true;
    const g = c.createGain();
    g.gain.value = 0.7;
    src.connect(g).connect(this.master);
    src.start();
    this.typingStop = () => {
      const t = c.currentTime;
      g.gain.setValueAtTime(g.gain.value, t);
      g.gain.linearRampToValueAtTime(0, t + 0.12);   // ค่อยๆ เบาลง ไม่ให้ตัดดังแป๊ะ
      src.stop(t + 0.15);
    };
  }

  stopTyping(): void {
    this.typingStop?.();
    this.typingStop = null;
  }

  /** กดปุ่ม START หน้าแรก */
  start(): void {
    if (!this.gate('start', 0.1)) return;
    if (this.startBuf) this.play(this.startBuf, 0.8);
    else this.tone('square', 660, 660, 0.06, 0.25);
  }

  /** ยักษ์ทุบพื้น */
  smash(): void {
    if (!this.gate('smash', 0.15)) return;
    if (this.smashBuf) this.play(this.smashBuf, 0.7);
    else { this.noise(400, 0.35, 0.7); this.tone('sine', 70, 35, 0.35, 0.6); }
  }
  win(): void {
    if (!this.gate('win', 0.5)) return;
    [523, 659, 784, 1047].forEach((f, i) => this.tone('triangle', f, f, 0.14, 0.4, i * 0.12));
    this.tone('triangle', 1047, 1047, 0.6, 0.4, 0.48);
  }
  lose(): void {
    if (!this.gate('lose', 0.5)) return;
    [392, 330, 262].forEach((f, i) => this.tone('triangle', f, f, 0.24, 0.4, i * 0.22));
  }
}
