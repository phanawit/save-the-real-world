import './hud.css';
import { UNITS, UNIT_KINDS, type UnitKind } from '../config';
import { S, UNIT_TEXT } from '../strings';

export interface HudHandlers {
  onStart(): void;
  onCard(index: number): void;
  onFight(): void;
  onClear(): void;
  onMute(): void;
}

export interface TopInfo {
  level: number; budgetLeft: number; budget: number; blue: number; red: number; time: number | null;
}

export interface BuildInfo {
  selected: UnitKind | null; budgetLeft: number; canFight: boolean; hasPlaced: boolean;
  /** ขั้นสอนเล่นปัจจุบัน 0-2 หรือ null ถ้าไม่แสดง (3 = ทำครบแล้ว) */
  tutorial: number | null;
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
  private topParts: Record<'level' | 'budget' | 'ours' | 'enemy' | 'time', HTMLElement>;
  private help: HTMLElement;
  private tutorial: HTMLElement;
  private soundBtn: HTMLButtonElement;
  private build: HTMLElement;
  private cards: HTMLElement[] = [];
  private fightBtn: HTMLButtonElement;
  private clearBtn: HTMLButtonElement;
  private removeHint: HTMLElement;
  private toastEl: HTMLElement;
  private toastTimer = 0;
  private titleEl: HTMLElement;
  private cutsceneEl: HTMLElement | null = null;
  private cutTimers: number[] = [];
  private resultText: HTMLElement;
  private resultBtn: HTMLButtonElement;
  private resultTimer = 0;
  private endingEl: HTMLElement;
  private endingBtn: HTMLButtonElement;
  private endingTimer = 0;
  private loadingEl: HTMLElement;

  constructor(parent: HTMLElement, h: HudHandlers, thumbs: Record<string, string>) {
    this.root.id = 'hud';
    parent.appendChild(this.root);

    // แถบบน
    this.topbar = el('div', 'topbar hidden', this.root);
    this.topParts = {
      level: el('span', 'level', this.topbar),
      budget: el('span', 'budget', this.topbar),
      ours: el('span', 'ours', this.topbar),
      enemy: el('span', 'enemy', this.topbar),
      time: el('span', 'time', this.topbar),
    };
    this.help = el('div', 'help hidden', this.root, S.cameraHelp);
    this.tutorial = el('div', 'tutorial hidden', this.root);
    this.soundBtn = el('button', 'sound', this.root);
    this.soundBtn.addEventListener('click', () => h.onMute());

    // แถบล่าง
    this.build = el('div', 'build hidden', this.root);
    this.removeHint = el('div', 'removehint hidden', this.build, S.removeHint);
    this.toastEl = el('div', 'toast hidden', this.root);
    const cards = el('div', 'cards', this.build);
    UNIT_KINDS.forEach((k, i) => {
      const c = el('div', 'card', cards);
      const img = el('img', '', c);
      img.src = thumbs[k] ?? '';
      img.alt = '';
      img.draggable = false;
      el('div', 'price', c, String(UNITS[k].cost));
      el('div', 'name', c, UNIT_TEXT[k].name);
      el('div', 'desc', c, UNIT_TEXT[k].desc);
      c.addEventListener('click', () => h.onCard(i));
      this.cards.push(c);
    });
    const side = el('div', 'side', this.build);
    this.fightBtn = el('button', 'fight', side, S.fight);
    this.fightBtn.addEventListener('click', () => h.onFight());
    this.clearBtn = el('button', 'clear', side, S.clearAll);
    this.clearBtn.addEventListener('click', () => h.onClear());

    // หน้าแรก
    this.titleEl = el('div', 'titlescreen hidden', this.root);
    el('h1', '', this.titleEl, S.title);
    el('p', '', this.titleEl, S.tagline);
    const startBtn = el('button', '', this.titleEl, S.start);
    startBtn.addEventListener('click', () => h.onStart());

    // ผล
    this.resultText = el('div', 'resulttext hidden', this.root);
    this.resultBtn = el('button', 'resultbtn hidden', this.root);

    // ฉากจบ
    this.endingEl = el('div', 'ending hidden', this.root);
    el('h2', '', this.endingEl, S.endingTitle);
    el('p', '', this.endingEl, S.endingSub);
    this.endingBtn = el('button', '', this.endingEl, S.playAgain);

    this.loadingEl = el('div', 'loading hidden', this.root, S.loading);
    this.setMuted(false);
  }

  setThumbs(thumbs: Record<string, string>): void {
    this.cards.forEach((c, i) => { c.querySelector('img')!.src = thumbs[UNIT_KINDS[i]] ?? ''; });
  }

  showLoading(on: boolean): void { this.loadingEl.classList.toggle('hidden', !on); }
  setMuted(m: boolean): void { this.soundBtn.textContent = m ? S.soundOff : S.soundOn; }

  // ---------- หน้าแรก ----------
  showTitle(on: boolean): void { this.titleEl.classList.toggle('hidden', !on); }

  // ---------- ฉากคนสั่ง AI ----------
  /** เล่นฉาก 3 วินาที คลิกข้ามได้ onAlarm เรียกตอนกดปุ่ม onDone เรียกตอนจบ */
  playCutscene(command: string, onAlarm: () => void, onDone: () => void): void {
    this.stopCutscene();
    const root = el('div', 'cutscene', this.root);
    this.cutsceneEl = root;
    const stage = el('div', 'stage', root);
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
    let alarmed = false;
    const alarm = (): void => { if (!alarmed) { alarmed = true; onAlarm(); } };
    const finish = (): void => {
      if (finished) return;
      finished = true;
      alarm();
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
      alarm();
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
    const p = this.topParts;
    p.level.textContent = S.level(info.level);
    p.budget.textContent = S.budget(info.budgetLeft, info.budget);
    p.ours.textContent = S.ours(info.blue);
    p.enemy.textContent = S.enemy(info.red);
    p.time.textContent = info.time === null ? '' : S.time(info.time);
    p.time.classList.toggle('hidden', info.time === null);
  }

  showHelp(on: boolean): void { this.help.classList.toggle('hidden', !on); }

  showBuild(on: boolean): void { this.build.classList.toggle('hidden', !on); }

  updateBuild(b: BuildInfo): void {
    UNIT_KINDS.forEach((k, i) => {
      this.cards[i].classList.toggle('sel', b.selected === k);
      this.cards[i].classList.toggle('poor', UNITS[k].cost > b.budgetLeft);
    });
    this.fightBtn.disabled = !b.canFight;
    this.fightBtn.classList.toggle('ready', b.canFight);
    this.clearBtn.disabled = !b.hasPlaced;
    this.clearBtn.style.opacity = b.hasPlaced ? '1' : '0.5';
    this.removeHint.classList.toggle('hidden', !b.hasPlaced);

    this.tutorial.classList.toggle('hidden', b.tutorial === null);
    if (b.tutorial !== null) {
      this.tutorial.replaceChildren();
      S.tutorial.forEach((t, i) => {
        el('div', i < b.tutorial! ? 'done' : i === b.tutorial ? 'cur' : '', this.tutorial, t);
      });
    }
  }

  hideTutorial(): void { this.tutorial.classList.add('hidden'); }

  toast(msg: string): void {
    this.toastEl.textContent = msg;
    this.toastEl.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.add('hidden'), 1200);
  }

  // ---------- ผล ----------
  showResult(outcome: 'blue' | 'red' | 'draw', btnLabel: string, delayMs: number, onClick: () => void): void {
    this.hideResult();
    this.resultText.textContent = outcome === 'blue' ? S.win : outcome === 'red' ? S.lose : S.draw;
    this.resultText.className = `resulttext ${outcome}`;
    this.resultBtn.textContent = btnLabel;
    this.resultBtn.onclick = () => { this.hideResult(); onClick(); };
    this.resultTimer = window.setTimeout(() => this.resultBtn.classList.remove('hidden'), delayMs);
  }

  hideResult(): void {
    clearTimeout(this.resultTimer);
    this.resultText.classList.add('hidden');
    this.resultBtn.classList.add('hidden');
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
