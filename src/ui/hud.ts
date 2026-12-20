import './hud.css';
import { BUFF_MIN, CARD_ORDER, UNITS, UNIT_CLASSES, UNIT_KINDS, UNIT_RATING, classOf, type UnitClass, type UnitKind } from '../config';
import { CLASS_TEXT, S, UNIT_TEXT, buffText } from '../strings';
import { IS_STANDALONE, IS_TOUCH, canFullscreen, isFullscreen, onFullscreenChange, toggleFullscreen } from '../device';

const UI = import.meta.env.BASE_URL + 'ui/units/';
const PORTRAIT: Record<UnitKind, string> = {
  puncher: 'puncher.webp', shield: 'shield.webp', gunner: 'gunner.webp', drone: 'drone.webp', giant: 'giant.webp', boss: 'giant.webp',
};
const CLASS_ICON: Record<UnitClass, string> = { fighter: 'class-fighter.png', tank: 'class-tank.png', range: 'class-range.png' };
const STAT_MAX = 5;

export interface HudHandlers {
  onStart(): void;
  /** เลือกด่านตรงๆ จากหน้าแรก (0 = ด่าน 1) */
  onLevel(index: number): void;
  /** ดูคลิปเปิดตัวบอส */
  onBoss(): void;
  /** กลับหน้าแรก */
  onHome(): void;
  onCard(index: number): void;
  onFight(): void;
  onClear(): void;
  onMute(): void;
  /** ข้ามคัตซีน / คลิปบอส (ปุ่ม Skip บนจอ) */
  onSkip(): void;
  /** กล้องกลับมุมเริ่มต้น (ปุ่มบนจอสัมผัส) */
  onResetCamera(): void;
}

export interface TopInfo {
  level: number; budgetLeft: number; budget: number; blue: number; red: number; time: number | null;
}

export interface BuildInfo {
  selected: UnitKind | null; budgetLeft: number; canFight: boolean; hasPlaced: boolean;
  /** ขั้นสอนเล่นปัจจุบัน 0-2 หรือ null ถ้าไม่แสดง (3 = ทำครบแล้ว) */
  tutorial: number | null;
  /** จำนวนหุ่นที่วางแล้วแต่ละชนิด (ไว้โชว์บัฟ) */
  kindCount: Record<UnitKind, number>;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  parent?.appendChild(e);
  return e;
}

export class Hud {
  readonly root = el('div', '');
  private topbar: HTMLElement;
  private levelEl: HTMLElement;
  private budgetEl: HTMLElement;
  private help: HTMLElement;
  private tutorial: HTMLElement;
  private soundBtn: HTMLButtonElement;
  private build: HTMLElement;
  private cards = new Map<UnitKind, HTMLElement>();
  private tabs = new Map<UnitClass, HTMLElement>();
  private tabCount = new Map<UnitClass, HTMLElement>();
  private cardCount = new Map<UnitKind, HTMLElement>();
  private curClass: UnitClass = 'fighter';
  private lastSelected: UnitKind | null = null;
  private stats: HTMLElement;
  private statName: HTMLElement;
  private statSegs: { hp: HTMLElement[]; atk: HTMLElement[] } = { hp: [], atk: [] };
  private fightBtn: HTMLButtonElement;
  private clearBtn: HTMLButtonElement;
  private titleEl: HTMLElement;
  private cutsceneEl: HTMLElement | null = null;
  private cutTimers: number[] = [];
  private resultText: HTMLElement;
  private resultTimer = 0;
  private endingEl: HTMLElement;
  private endingBtn: HTMLButtonElement;
  private endingTimer = 0;
  private loadingEl: HTMLElement;
  private bossBar!: HTMLElement;
  private bossFill!: HTMLElement;
  private bossName!: HTMLElement;
  private homeBtn: HTMLButtonElement;
  private cine: HTMLElement;
  private cineSkip: HTMLElement;
  private flashEl: HTMLElement;
  private finishEl: HTMLElement;
  private subtitleEl!: HTMLElement;
  private subtitleText = '';
  private toastEl!: HTMLElement;
  private toastTimer = 0;

  constructor(parent: HTMLElement, h: HudHandlers) {
    this.root.id = 'hud';
    this.root.classList.toggle('touch', IS_TOUCH);
    parent.appendChild(this.root);

    // แถบบน
    this.topbar = el('div', 'topbar hidden', this.root);
    this.levelEl = el('span', 'level', this.topbar);   // แถบบนบอกแค่ด่าน
    // วิธีควบคุมกล้อง: รูปปุ่ม/เมาส์ + คำสั้นๆ
    this.help = el('div', 'help hidden', this.root);
    this.help.setAttribute('aria-label', S.cameraHelp);
    if (IS_TOUCH) {
      // จอสัมผัส: คำแนะนำท่านิ้ว + ปุ่มรีเซ็ตกล้อง
      el('div', 'tchip', this.help, S.touchMove);
      el('div', 'tchip', this.help, S.touchTurn);
      el('button', 'tchip treset', this.help, S.touchReset).addEventListener('click', () => h.onResetCamera());
    }
    else for (const [file, label] of [['move', S.helpMove], ['rotate', S.helpRotate], ['zoom', S.helpZoom], ['reset', S.helpReset]] as const) {
      const item = el('div', `hitem ${file}`, this.help);
      const img = el('img', '', item);
      img.src = `${import.meta.env.BASE_URL}ui/controls/${file}.png`;
      img.alt = '';
      img.draggable = false;
      el('span', '', item, label);
    }
    this.tutorial = el('div', 'tutorial hidden', this.root);
    this.soundBtn = el('button', 'sound', this.root);
    this.soundBtn.addEventListener('click', () => h.onMute());
    // ปุ่มเต็มจอ (ซ่อนแถบเบราว์เซอร์) · iPhone สั่งเต็มจอไม่ได้: บอกวิธี Add to Home Screen แทน
    if (!IS_STANDALONE) {
      const fs = el('button', 'fsbtn', this.root);
      fs.setAttribute('aria-label', S.fullscreen);
      fs.title = S.fullscreen;
      const sync = (): void => { fs.classList.toggle('on', isFullscreen()); };
      onFullscreenChange(sync);
      fs.addEventListener('click', () => {
        if (canFullscreen()) toggleFullscreen();
        else this.toast(`${S.fsIosHint}\n${S.fsIosHintTh}`);
      });
    }
    this.toastEl = el('div', 'toast', this.root);

    // แถบล่าง
    this.build = el('div', 'build hidden', this.root);
    // แถวปุ่มเหนือการ์ด: ซ้าย = งบ · กลาง = สู้! · ขวา = ล้างทั้งหมด
    const actions = el('div', 'actions', this.build);
    this.budgetEl = el('div', 'budget', actions);
    this.fightBtn = el('button', 'fight', actions, S.fight);
    this.fightBtn.addEventListener('click', () => h.onFight());
    this.clearBtn = el('button', 'clear', actions, S.clearAll);
    this.clearBtn.addEventListener('click', () => h.onClear());
    // แท็บคลาส (แบบหมวดในเกมจัดทัพ) แล้วแถวหุ่นของคลาสที่เปิดอยู่
    const classbar = el('div', 'classbar', this.build);
    for (const cl of UNIT_CLASSES) {
      const t = el('button', `tab ${cl.id}`, classbar);
      const icon = el('img', '', t);
      icon.src = UI + CLASS_ICON[cl.id];
      icon.alt = '';
      icon.draggable = false;
      el('span', '', t, CLASS_TEXT[cl.id]);
      // บัฟ: ตัวนับ (มุมขวาบน) + ป้ายโบนัสเหนือแท็บ เมื่อครบ BUFF_MIN
      this.tabCount.set(cl.id, el('div', 'tcount', t));
      el('div', 'tbuff', t, buffText(cl.id));
      t.title = `${BUFF_MIN}× same robot: ${buffText(cl.id)}`;
      t.addEventListener('click', () => this.setClass(cl.id));
      this.tabs.set(cl.id, t);
    }
    const cards = el('div', 'cards', this.build);
    CARD_ORDER.forEach((k) => {
      const c = el('div', `card ${classOf(k)}`, cards);
      const img = el('img', 'portrait', c);
      img.src = UI + PORTRAIT[k];
      img.alt = '';
      img.draggable = false;
      el('div', 'price', c, S.price(UNITS[k].cost));
      el('div', 'name', c, UNIT_TEXT[k].name);
      this.cardCount.set(k, el('div', 'ccount hidden', c));
      c.addEventListener('click', () => h.onCard(UNIT_KINDS.indexOf(k)));
      // ชี้การ์ด = โชว์ค่าพลังติดปลายเมาส์
      c.addEventListener('pointerenter', (e) => this.showStats(k, e.clientX, e.clientY));
      c.addEventListener('pointermove', (e) => this.moveStats(e.clientX, e.clientY));
      c.addEventListener('pointerleave', () => this.showStats(null));
      this.cards.set(k, c);
    });
    this.setClass('fighter');

    // ค่าพลังตอนชี้การ์ด: 2 แท่งแนวตั้ง แท่งละ 5 ขีด (เลือด / โจมตี)
    this.stats = el('div', 'stats hidden', this.root);
    this.statName = el('div', 'sname', this.stats);
    const cols = el('div', 'scols', this.stats);
    for (const key of ['hp', 'atk'] as const) {
      const col = el('div', `scol ${key}`, cols);
      const bar = el('div', 'sbar', col);
      for (let i = 0; i < STAT_MAX; i++) this.statSegs[key].push(el('div', 'seg', bar));
      el('div', 'slabel', col, key === 'hp' ? S.statHp : S.statAtk);
    }

    // หน้าแรก
    this.titleEl = el('div', 'titlescreen hidden', this.root);
    // ฉากหลังคือเมือง 3D ที่กล้องหมุนรอบ · ชื่อเกมและปุ่ม START เป็นรูปที่ตัดพื้นหลังแล้ว
    const logo = el('img', 'titlelogo', this.titleEl);
    logo.src = `${import.meta.env.BASE_URL}ui/title-text.png`;
    logo.alt = S.title;
    logo.draggable = false;
    const startBtn = el('button', 'startbtn', this.titleEl);
    startBtn.setAttribute('aria-label', S.start);
    const startImg = el('img', '', startBtn);
    startImg.src = `${import.meta.env.BASE_URL}ui/start.png`;
    startImg.alt = '';
    startImg.draggable = false;
    startBtn.addEventListener('click', () => h.onStart());

    // เลือกด่านตรงๆ (ไว้โชว์กรรมการ)
    const levels = el('div', 'levels', this.titleEl);
    el('span', 'lvlabel', levels, S.selectLevel);
    [0, 1, 2].forEach((i) => {
      const b = el('button', 'lvbtn', levels, S.level(i + 1));
      b.addEventListener('click', () => h.onLevel(i));
    });
    const boss = el('button', 'lvbtn boss', levels, S.bossClip);
    boss.addEventListener('click', () => h.onBoss());

    // ปุ่มกลับหน้าแรก (ระหว่างเล่น)
    this.homeBtn = el('button', 'home hidden', this.root, S.home);
    this.homeBtn.addEventListener('click', () => h.onHome());

    // ผล
    this.resultText = el('div', 'resulttext hidden', this.root);

    // ฉากจบ
    this.endingEl = el('div', 'ending hidden', this.root);
    el('h2', '', this.endingEl, S.endingTitle);
    el('p', '', this.endingEl, S.endingSub);
    this.endingBtn = el('button', '', this.endingEl, S.playAgain);

    this.loadingEl = el('div', 'loading hidden', this.root, S.loading);

    // หลอดเลือดบอส (บนกลางจอ ตอนสู้บอส)
    this.bossBar = el('div', 'bossbar hidden', this.root);
    this.bossName = el('div', 'bname', this.bossBar);
    const track = el('div', 'btrack', this.bossBar);
    this.bossFill = el('div', 'bfill', track);

    // คัตซีน: แถบดำบนล่าง ปุ่มข้าม แสงวาบเต็มจอ ตัวหนังสือ FINISH
    this.cine = el('div', 'cine', this.root);
    el('div', 'bar top', this.cine);
    const bottom = el('div', 'bar bottom', this.cine);
    this.cineSkip = el('button', 'skip hidden', bottom);
    if (!IS_TOUCH) el('span', 'keycap', this.cineSkip, S.skipKey);
    el('span', '', this.cineSkip, IS_TOUCH ? `${S.skip} ▶` : S.skip);
    this.cineSkip.addEventListener('click', () => h.onSkip());
    // มือถือแนวตั้ง: บอกให้หมุนเป็นแนวนอน
    const rot = el('div', 'rotate', this.root);
    el('div', 'ricon', rot, '📱');
    el('div', 'rtext', rot, S.rotatePhone);
    el('div', 'rtext th', rot, S.rotatePhoneTh);
    this.flashEl = el('div', 'screenflash', this.root);
    this.finishEl = el('div', 'finish hidden', this.root);
    this.subtitleEl = el('div', 'subtitle', this.root);
    this.setMuted(false);
  }

  /** เปิดแท็บคลาส: โชว์เฉพาะหุ่นในคลาสนั้น */
  setClass(cl: UnitClass): void {
    this.curClass = cl;
    for (const [id, t] of this.tabs) t.classList.toggle('on', id === cl);
    for (const [k, c] of this.cards) c.classList.toggle('hidden', classOf(k) !== this.curClass);
  }

  /** โชว์ค่าพลังของหุ่นที่ปลายเมาส์ · kind = null ซ่อน */
  private showStats(kind: UnitKind | null, mx = 0, my = 0): void {
    this.stats.classList.toggle('hidden', !kind);
    if (!kind) return;
    this.statName.textContent = UNIT_TEXT[kind].name;
    const r = UNIT_RATING[kind];
    this.statSegs.hp.forEach((s, i) => s.classList.toggle('on', i < r.hp));
    this.statSegs.atk.forEach((s, i) => s.classList.toggle('on', i < r.atk));
    this.moveStats(mx, my);
  }

  /** วางกล่องค่าพลังเหนือขวาของปลายเมาส์ (ไม่ล้นขอบจอ) */
  private moveStats(mx: number, my: number): void {
    const w = this.stats.offsetWidth, h = this.stats.offsetHeight;
    const x = Math.min(window.innerWidth - w - 4, mx + 14);
    const y = Math.max(4, my - h - 10);
    this.stats.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  /** แถบดำแบบหนัง (และป้ายกด SPACE ข้าม) */
  showCinematic(on: boolean, skipHint = false): void {
    this.cine.classList.toggle('on', on);
    this.cineSkip.classList.toggle('hidden', !(on && skipHint));
  }

  /** ซับไตเติลล่างจอ · null = ซ่อน */
  setSubtitle(text: string | null): void {
    const t = text ?? '';
    if (t === this.subtitleText) return;
    this.subtitleText = t;
    this.subtitleEl.classList.toggle('on', !!t);
    if (t) {
      this.subtitleEl.textContent = t;
      // เล่นอนิเมชันลอยขึ้นทุกครั้งที่เปลี่ยนบรรทัด
      this.subtitleEl.classList.remove('pop');
      void this.subtitleEl.offsetWidth;
      this.subtitleEl.classList.add('pop');
    }
  }

  /** จอวาบ (สี, มิลลิวินาที) */
  flashScreen(color = '#ffffff', ms = 220, strength = 0.9): void {
    const f = this.flashEl;
    f.style.transition = 'none';
    f.style.background = color;
    f.style.opacity = String(strength);
    void f.offsetWidth;
    f.style.transition = `opacity ${ms}ms ease-out`;
    f.style.opacity = '0';
  }

  /** ตัวหนังสือกระแทกกลางจอ */
  showFinish(text: string | null): void {
    this.finishEl.classList.toggle('hidden', !text);
    if (!text) return;
    this.finishEl.textContent = text;
    this.finishEl.classList.remove('slam');
    void this.finishEl.offsetWidth;
    this.finishEl.classList.add('slam');
  }

  /** หลอดเลือดบอส · name = null ซ่อน */
  setBossBar(name: string | null, ratio = 1): void {
    this.bossBar.classList.toggle('hidden', !name);
    if (!name) return;
    if (this.bossName.textContent !== name) this.bossName.textContent = name;
    this.bossFill.style.width = `${Math.max(0, Math.min(1, ratio)) * 100}%`;
  }

  /** ข้อความสั้นกลางจอ หายเองใน 5 วินาที (แตะเพื่อปิด) */
  toast(text: string): void {
    const t = this.toastEl;
    t.textContent = text;
    t.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => t.classList.remove('on'), 5000);
    t.onclick = () => t.classList.remove('on');
  }

  showHome(on: boolean): void { this.homeBtn.classList.toggle('hidden', !on); }

  showLoading(on: boolean): void { this.loadingEl.classList.toggle('hidden', !on); }
  setMuted(m: boolean): void {
    this.soundBtn.textContent = m ? S.soundOff : S.soundOn;
    this.soundBtn.classList.toggle('muted', m);
  }

  // ---------- หน้าแรก ----------
  showTitle(on: boolean): void {
    this.titleEl.classList.toggle('hidden', !on);
    this.root.classList.toggle('titlemode', on);   // หน้าแรก: ปุ่มเสียงเป็นไอคอนแบบในภาพ
  }

  // ---------- ฉากคนสั่ง AI ----------
  /** เล่นฉาก 3 วินาที คลิกข้ามได้ onDone เรียกตอนจบ */
  playCutscene(command: string, onDone: () => void): void {
    this.stopCutscene();
    const root = el('div', 'cutscene', this.root);
    this.cutsceneEl = root;
    const stage = el('div', 'stage', root);
    // ฉากออกแบบไว้ 900×560: จอเล็ก (มือถือ) ย่อทั้งฉากให้พอดีจอ
    const fit = Math.min(1, window.innerWidth / 900, window.innerHeight / 560);
    if (fit < 1) stage.style.transform = `scale(${fit})`;
    el('h2', '', stage, S.cutsceneHeading);
    const mon = el('div', 'monitor', stage);
    el('div', '', mon, S.cutscenePrompt);
    const line = el('div', '', mon);
    const typed = el('span', '', line);
    el('span', 'cursor', line, '█');
    const person = el('div', 'person', stage);
    person.innerHTML = `<svg width="260" height="260" viewBox="0 0 260 260"><ellipse cx="130" cy="62" rx="40" ry="48" fill="#020203"/>` +
      `<path d="M10 260 Q10 130 130 118 Q250 130 250 260 Z" fill="#020203"/></svg>`;
    const arm = el('div', 'arm', stage);
    const btn = el('div', 'bigbtn', stage);
    const flash = el('div', 'flash', root);

    let finished = false;
    const finish = (): void => {
      if (finished) return;
      finished = true;
      this.stopCutscene();
      onDone();
    };
    const at = (ms: number, fn: () => void): void => { this.cutTimers.push(window.setTimeout(fn, ms)); };

    // พิมพ์ทีละตัว 200–1500 ms
    const chars = Array.from(command);
    const step = 1300 / chars.length;
    chars.forEach((_, i) => at(200 + i * step, () => { typed.textContent = chars.slice(0, i + 1).join(''); }));
    at(1700, () => arm.classList.add('reach'));
    at(2050, () => {
      btn.classList.add('press');
      flash.classList.add('on');
    });
    at(3000, finish);
    root.addEventListener('click', finish);
  }

  private stopCutscene(): void {
    this.cutTimers.forEach((t) => clearTimeout(t));
    this.cutTimers = [];
    this.cutsceneEl?.remove();
    this.cutsceneEl = null;
  }

  // ---------- วางหุ่น / สู้ ----------
  setTop(info: TopInfo | null): void {
    this.topbar.classList.toggle('hidden', !info);
    if (!info) return;
    this.levelEl.textContent = S.level(info.level);
    this.budgetEl.textContent = S.budget(info.budgetLeft, info.budget);
  }

  showHelp(on: boolean): void {
    this.help.classList.toggle('hidden', !on);
    this.help.classList.remove('fade');
  }

  /** ค่อยๆ จางหายไป (ตอนเริ่มสู้) */
  fadeHelp(): void { this.help.classList.add('fade'); }

  showBuild(on: boolean): void {
    this.build.classList.toggle('hidden', !on);
    if (!on) this.showStats(null);
  }

  updateBuild(b: BuildInfo): void {
    // บัฟนับเฉพาะหุ่นชนิดเดียวกัน: การ์ดโชว์จำนวนของตัวเอง แท็บโชว์ตัวที่ใกล้ครบที่สุดในคลาส
    for (const [k, cnt] of this.cardCount) {
      const n = b.kindCount[k];
      cnt.textContent = `${Math.min(n, BUFF_MIN)}/${BUFF_MIN}`;
      cnt.classList.toggle('hidden', n === 0);
      this.cards.get(k)!.classList.toggle('buffed', n >= BUFF_MIN);
    }
    for (const [cl, t] of this.tabs) {
      const n = Math.max(...UNIT_CLASSES.find((c) => c.id === cl)!.units.map((k) => b.kindCount[k]));
      t.classList.toggle('buffed', n >= BUFF_MIN);
      const cnt = this.tabCount.get(cl)!;
      cnt.textContent = `${Math.min(n, BUFF_MIN)}/${BUFF_MIN}`;
      cnt.classList.toggle('hidden', n === 0);
    }
    for (const [k, c] of this.cards) {
      c.classList.toggle('sel', b.selected === k);
      c.classList.toggle('poor', UNITS[k].cost > b.budgetLeft);
    }
    // เลือกหุ่นใหม่ (คลิกหรือกดปุ่มลัด) = เปิดแท็บคลาสของมันให้เห็น
    if (b.selected && b.selected !== this.lastSelected) this.setClass(classOf(b.selected));
    this.lastSelected = b.selected;
    this.fightBtn.disabled = !b.canFight;
    this.fightBtn.classList.toggle('ready', b.canFight);
    this.clearBtn.disabled = !b.hasPlaced;
    this.clearBtn.style.opacity = b.hasPlaced ? '1' : '0.5';

    this.tutorial.classList.toggle('hidden', b.tutorial === null);
    if (b.tutorial !== null) {
      this.tutorial.replaceChildren();
      S.tutorial.forEach((t, i) => {
        el('div', i < b.tutorial! ? 'done' : i === b.tutorial ? 'cur' : '', this.tutorial, t);
      });
    }
  }

  hideTutorial(): void { this.tutorial.classList.add('hidden'); }

  // ---------- ผล ----------
  /** แสดงแค่ ชนะ / แพ้ / เสมอ แล้วไปต่อเองหลัง delayMs */
  showResult(outcome: 'blue' | 'red' | 'draw', delayMs: number, onDone: () => void): void {
    this.hideResult();
    this.resultText.textContent = outcome === 'blue' ? S.win : outcome === 'red' ? S.lose : S.draw;
    this.resultText.className = `resulttext ${outcome}`;
    this.resultTimer = window.setTimeout(() => { this.hideResult(); onDone(); }, delayMs);
  }

  hideResult(): void {
    clearTimeout(this.resultTimer);
    this.resultText.classList.add('hidden');
  }

  // ---------- ฉากจบ ----------
  showEnding(on: boolean, onAgain?: () => void): void {
    clearTimeout(this.endingTimer);
    this.endingEl.classList.toggle('hidden', !on);
    this.endingBtn.classList.remove('show');
    if (on) {
      this.endingBtn.onclick = () => onAgain?.();
      this.endingTimer = window.setTimeout(() => this.endingBtn.classList.add('show'), 2500);
    }
  }
}
