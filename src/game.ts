import * as THREE from 'three';
import { LEVELS, PLACE_ZONE, SIM, UNITS, UNIT_KINDS, type UnitKind } from './config';
import { Battle, type Outcome, type SpawnSpec } from './sim/battle';
import type { CameraController } from './view/camera';
import type { City } from './view/city';
import type { Effects } from './view/effects';
import type { UnitState, UnitViews } from './view/units';
import type { Sfx } from './audio';
import { Hud } from './ui/hud';
import { S } from './strings';

export type Phase = 'title' | 'cutscene' | 'place' | 'battle' | 'result' | 'ending';

export interface PlacedUnit { id: number; kind: UnitKind; x: number; z: number }

export interface GameDeps {
  scene: THREE.Scene;
  dom: HTMLElement;
  cam: CameraController;
  city: City;
  fx: Effects;
  units: UnitViews;
  sfx: Sfx;
  thumbs: Record<string, string>;
}

const DIGIT_CODES = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'];

function toState(id: number, kind: UnitKind, team: 0 | 1, x: number, y: number, z: number, facing: number): UnitState {
  const hp = UNITS[kind].hp;
  return {
    id, kind, team, x, y, z, facing, hp, maxHp: hp, alive: true, moving: false, airborne: false,
    sinceAttack: 99, sinceHit: 99, hitDirX: 0, hitDirZ: 0, everHit: false,
  };
}

export class Game {
  phase: Phase = 'title';
  levelIdx = 0;
  placed: PlacedUnit[] = [];
  selected: UnitKind | null = null;
  battle: Battle | null = null;
  readonly hud: Hud;

  private nextId = 1;
  private acc = 0;
  private ndc = new THREE.Vector2(2, 2);
  private mouseInside = false;
  private raycaster = new THREE.Raycaster();
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private ring: THREE.Mesh;
  private ringMat: THREE.MeshBasicMaterial;

  private scene: THREE.Scene;
  private dom: HTMLElement;
  private cam: CameraController;
  private city: City;
  private fx: Effects;
  private units: UnitViews;
  private sfx: Sfx;

  constructor(d: GameDeps) {
    this.scene = d.scene; this.dom = d.dom; this.cam = d.cam; this.city = d.city;
    this.fx = d.fx; this.units = d.units; this.sfx = d.sfx;

    this.hud = new Hud(document.body, {
      onStart: () => this.startGame(),
      onCard: (i) => this.pickCard(i),
      onFight: () => { if (this.phase === 'place' && this.placed.length > 0) { this.sfx.click(); this.startBattle(); } },
      onClear: () => { if (this.phase === 'place' && this.placed.length > 0) { this.placed = []; this.sfx.remove(); this.refreshPlace(); } },
      onMute: () => { this.sfx.setMuted(!this.sfx.muted); this.hud.setMuted(this.sfx.muted); },
    }, d.thumbs);

    this.ringMat = new THREE.MeshBasicMaterial({ color: 0x40ff80, transparent: true, opacity: 0.9, depthTest: false });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 48), this.ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.06;
    this.ring.renderOrder = 10;
    this.ring.visible = false;
    this.scene.add(this.ring);

    this.dom.addEventListener('pointermove', (e) => this.onPointerMove(e));
    this.dom.addEventListener('pointerleave', () => { this.mouseInside = false; });
    this.dom.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    window.addEventListener('keydown', (e) => this.onKey(e));

    this.goTitle();
  }

  // ======================= เปลี่ยนหน้า =======================

  private resetScene(): void {
    this.fx.clear();
    this.fx.setConfetti(false);
    this.units.clear();
    this.battle = null;
    this.ring.visible = false;
    this.hud.hideResult();
    this.hud.showEnding(false);
  }

  goTitle(): void {
    this.phase = 'title';
    this.levelIdx = 0;
    this.placed = [];
    this.selected = null;
    this.resetScene();
    this.city.setMood('day');
    this.city.showZone(false);
    this.cam.setEnabled(false);
    this.cam.orbit = true; this.cam.orbitRadius = 30; this.cam.orbitHeight = 13;
    this.cam.orbitLook.set(0, 0, 0);
    const states: UnitState[] = [];
    [0, 1].forEach((team) => UNIT_KINDS.forEach((k, i) => {
      states.push(toState(8000 + team * 10 + i, k, team as 0 | 1, (i - 2) * 3, UNITS[k].flying ? SIM.droneHeight : 0,
        team === 0 ? 4 : -4, team === 0 ? Math.PI : 0));
    }));
    this.units.sync(states);
    this.hud.setTop(null); this.hud.showHelp(false); this.hud.showBuild(false); this.hud.hideTutorial();
    this.hud.showTitle(true);
  }

  private startGame(): void {
    this.sfx.unlock();
    this.sfx.click();
    this.levelIdx = 0;
    this.startLevel();
  }

  /** ฉากคนสั่ง AI แล้วไปหน้าวาง (ทีมว่าง) */
  startLevel(): void {
    this.phase = 'cutscene';
    this.placed = [];
    this.selected = null;
    this.resetScene();
    this.cam.orbit = false;
    this.cam.setEnabled(false);
    this.hud.showTitle(false); this.hud.setTop(null); this.hud.showHelp(false); this.hud.showBuild(false); this.hud.hideTutorial();
    this.hud.playCutscene(S.commands[this.levelIdx], () => this.sfx.alarm(), () => this.goPlace(false));
  }

  /** keepTeam=true: เก็บทีมเดิมและไม่รีเซ็ตกล้อง */
  goPlace(keepTeam: boolean): void {
    this.phase = 'place';
    this.resetScene();
    this.hud.showTitle(false);
    if (!keepTeam) { this.placed = []; this.cam.reset(); }
    this.selected = null;
    const lv = LEVELS[this.levelIdx];
    this.city.setMood(lv.mood);
    this.city.showZone(true);
    this.cam.orbit = false;
    this.cam.setEnabled(true);
    this.hud.showHelp(true); this.hud.showBuild(true);
    this.refreshPlace();
  }

  private refreshPlace(): void {
    const lv = LEVELS[this.levelIdx];
    const states: UnitState[] = [];
    for (const p of this.placed) {
      states.push(toState(p.id, p.kind, 0, p.x, UNITS[p.kind].flying ? SIM.droneHeight : 0, p.z, Math.PI));
    }
    lv.enemies.forEach((e, i) => {
      states.push(toState(5000 + i, e.kind, 1, e.x, UNITS[e.kind].flying ? SIM.droneHeight : 0, e.z, 0));
    });
    this.units.sync(states);
    this.updateHudPlace();
  }

  private budgetLeft(): number {
    return LEVELS[this.levelIdx].budget - this.placed.reduce((s, p) => s + UNITS[p.kind].cost, 0);
  }

  private updateHudPlace(): void {
    const lv = LEVELS[this.levelIdx];
    const left = this.budgetLeft();
    this.hud.setTop({ level: this.levelIdx + 1, budgetLeft: left, budget: lv.budget, blue: this.placed.length, red: lv.enemies.length, time: null });
    this.hud.updateBuild({
      selected: this.selected, budgetLeft: left, canFight: this.placed.length > 0, hasPlaced: this.placed.length > 0,
      tutorial: this.levelIdx === 0 ? (this.placed.length > 0 ? 2 : this.selected ? 1 : 0) : null,
    });
  }

  startBattle(): void {
    const spawns: SpawnSpec[] = [];
    for (const p of this.placed) spawns.push({ kind: p.kind, team: 0, x: p.x, z: p.z });
    for (const e of LEVELS[this.levelIdx].enemies) spawns.push({ kind: e.kind, team: 1, x: e.x, z: e.z });
    this.resetScene();
    this.battle = new Battle(spawns, Math.floor(Math.random() * 0x7fffffff));
    this.units.sync(this.battle.units);
    this.acc = 0;
    this.phase = 'battle';
    this.city.showZone(false);
    this.hud.showBuild(false);
    this.hud.hideTutorial();
    this.hud.showHelp(true);
    this.cam.orbit = false;
    this.cam.setEnabled(true);
  }

  private finishBattle(outcome: Outcome): void {
    const b = this.battle!;
    this.phase = 'result';
    if (outcome === 'blue') {
      this.sfx.win();
      this.units.startCelebration(true);
      this.fx.setConfetti(true);
      let cx = 0, cz = 0;
      for (const u of b.units) { cx += u.x; cz += u.z; }
      const n = Math.max(1, b.units.length);
      this.cam.focusOn(cx / n, cz / n);
      const last = this.levelIdx >= LEVELS.length - 1;
      this.hud.showResult('blue', last ? S.toEnding : S.nextLevel, 3200, () => {
        if (last) this.goEnding();
        else { this.levelIdx++; this.startLevel(); }
      });
    } else if (outcome === 'red') {
      this.sfx.lose();
      this.hud.showResult('red', S.retry, 1200, () => this.goPlace(true));
    } else {
      this.hud.showResult('draw', S.rematch, 1200, () => this.startBattle());
    }
  }

  goEnding(): void {
    this.phase = 'ending';
    this.placed = [];
    this.selected = null;
    this.resetScene();
    this.city.setMood('ending');
    this.city.showZone(false);
    this.cam.setEnabled(false);
    this.cam.orbit = true; this.cam.orbitRadius = 20; this.cam.orbitHeight = 8;
    this.cam.orbitLook.set(0, 1, 0);
    const states: UnitState[] = [];
    const ring = (team: 0 | 1, radius: number, base: number): void => {
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        const kind = UNIT_KINDS[i % UNIT_KINDS.length];
        const x = Math.sin(a) * radius, z = Math.cos(a) * radius;
        states.push(toState(base + i, kind, team, x, UNITS[kind].flying ? 3 : 0, z, Math.atan2(-x, -z)));
      }
    };
    ring(0, 5, 7000);
    ring(1, 8.5, 7100);
    states.push(toState(7200, 'giant', 0, 0, 0, 0, 0));
    this.units.sync(states);
    this.units.danceAll();
    this.fx.setConfetti(true);
    this.sfx.win();
    this.hud.setTop(null); this.hud.showHelp(false); this.hud.showBuild(false); this.hud.hideTutorial();
    this.hud.showEnding(true, () => { this.sfx.click(); this.goTitle(); });
  }

  // ======================= อินพุต =======================

  private pickCard(i: number): void {
    if (this.phase !== 'place') return;
    const kind = UNIT_KINDS[i];
    if (!kind) return;
    if (this.selected === kind) { this.selected = null; this.sfx.click(); }
    else if (UNITS[kind].cost > this.budgetLeft()) { this.hud.toast(S.noBudget); }
    else { this.selected = kind; this.sfx.click(); }
    this.updateHudPlace();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.repeat) return;
    const i = DIGIT_CODES.indexOf(e.code);
    if (i >= 0) this.pickCard(i);
  }

  private onPointerMove(e: PointerEvent): void {
    const r = this.dom.getBoundingClientRect();
    this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.mouseInside = true;
  }

  private groundPoint(): THREE.Vector3 | null {
    this.raycaster.setFromCamera(this.ndc, this.cam.camera);
    const p = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.plane, p);
  }

  /** หาหุ่นที่เมาส์ชี้ — เช็กตามความสูงของตัวหุ่น ไม่ใช่แค่จุดบนพื้น (กล้องมองเฉียง คลิกที่ตัวจะตกพื้นด้านหลัง) */
  private hitPlaced(): PlacedUnit | null {
    const ray = this.raycaster.ray;
    let best: PlacedUnit | null = null, bestD = Infinity;
    const p3 = new THREE.Vector3();
    for (const p of this.placed) {
      const st = UNITS[p.kind];
      const base = st.flying ? SIM.droneHeight - 0.5 : 0;
      const height = st.flying ? 1 : 1.2 + st.radius;
      for (let i = 0; i <= 4; i++) {
        const y = base + (height * i) / 4;
        if (!ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), p3)) continue;
        const d = Math.hypot(p.x - p3.x, p.z - p3.z);
        if (d < st.radius + 0.35 && d < bestD) { best = p; bestD = d; }
      }
    }
    return best;
  }

  canPlace(kind: UnitKind, x: number, z: number): boolean {
    const st = UNITS[kind];
    const r = st.radius;
    if (x - r < PLACE_ZONE.minX || x + r > PLACE_ZONE.maxX || z - r < PLACE_ZONE.minZ || z + r > PLACE_ZONE.maxZ) return false;
    if (st.cost > this.budgetLeft()) return false;
    for (const p of this.placed) {
      const o = UNITS[p.kind];
      if (o.flying !== st.flying) continue;
      if (Math.hypot(p.x - x, p.z - z) < r + o.radius) return false;
    }
    return true;
  }

  private onPointerDown(e: PointerEvent): void {
    if (e.button !== 0 || this.phase !== 'place') return;
    this.onPointerMove(e);
    const g = this.groundPoint();
    if (!g) return;
    const hit = this.hitPlaced();
    if (hit) {
      this.placed = this.placed.filter((p) => p !== hit);
      this.sfx.remove();
      this.refreshPlace();
      return;
    }
    if (!this.selected) { this.hud.toast(S.tutorial[0]); return; }
    const kind = this.selected;
    if (UNITS[kind].cost > this.budgetLeft()) { this.hud.toast(S.noBudget); return; }
    if (!this.canPlace(kind, g.x, g.z)) { this.hud.toast(S.tutorial[1]); return; }
    this.placed.push({ id: this.nextId++, kind, x: g.x, z: g.z });
    this.sfx.place();
    if (UNITS[kind].cost > this.budgetLeft()) this.selected = null;
    this.refreshPlace();
  }

  // ======================= อัปเดตทุกเฟรม =======================

  update(dt: number): void {
    if (this.phase === 'battle' && this.battle) this.stepBattle(dt);
    if (this.battle) this.fx.syncProjectiles(this.battle.projectiles);

    this.updateRing();
    this.cam.update(dt);
    this.city.update(dt);
    this.fx.update(dt);
    this.units.update(dt, this.cam.camera);
  }

  private stepBattle(dt: number): void {
    const b = this.battle!;
    this.acc = Math.min(this.acc + dt, 0.25);
    while (this.acc >= SIM.dt && !b.outcome) {
      this.acc -= SIM.dt;
      b.step();
      for (const ev of b.takeEvents()) {
        switch (ev.type) {
          case 'attack':
            if (b.getUnit(ev.id)?.kind === 'gunner') this.sfx.shoot();
            break;
          case 'hit': this.fx.hit(ev.x, ev.y, ev.z, ev.cause); this.units.onHit(ev.id); this.sfx.hit(); break;
          case 'die': this.units.onDie(ev.id); this.sfx.boing(); break;
          case 'explode': this.fx.explosion(ev.x, ev.z, ev.r); this.sfx.explode(); break;
          case 'smash': this.fx.smash(ev.x, ev.z, ev.r); this.sfx.smash(); break;
        }
      }
    }
    this.units.sync(b.units);
    this.hud.setTop({
      level: this.levelIdx + 1, budgetLeft: this.budgetLeft(), budget: LEVELS[this.levelIdx].budget,
      blue: b.aliveCount(0), red: b.aliveCount(1), time: Math.max(0, Math.ceil(SIM.timeLimit - b.time)),
    });
    if (b.outcome) this.finishBattle(b.outcome);
  }

  private updateRing(): void {
    let show = false;
    if (this.phase === 'place' && this.selected && this.mouseInside) {
      const g = this.groundPoint();
      if (g && !this.hitPlaced()) {
        show = true;
        const s = UNITS[this.selected].radius + 0.15;
        this.ring.scale.set(s, s, 1);
        this.ring.position.x = g.x; this.ring.position.z = g.z;
        this.ringMat.color.setHex(this.canPlace(this.selected, g.x, g.z) ? 0x40ff80 : 0xff4040);
      }
    }
    this.ring.visible = show;
  }
}
