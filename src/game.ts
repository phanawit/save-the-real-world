import * as THREE from 'three';
import { BOSS_MOVES, CELL_D, CELL_W, LEVELS, PLACE_ZONE, BUFF_MIN, buffedStats, kindCounts, SIM, UNITS, UNIT_KINDS, cellAt, cellCenter, type UnitKind } from './config';
import { Battle, type Outcome, type SpawnSpec } from './sim/battle';
import type { CameraController } from './view/camera';
import type { City } from './view/city';
import type { Effects } from './view/effects';
import type { UnitState, UnitViews } from './view/units';
import type { Sfx } from './audio';
import { Hud } from './ui/hud';
import { createUnitModel, type UnitModel } from './view/models';
import { INTRO_SUBTITLES, S, UNIT_TEXT } from './strings';
import { INTRO_SHOTS, ShotPlayer } from './view/cinematic';
import { Finisher } from './view/finisher';
import { BossReveal } from './ui/bossReveal';
import type { SimUnit } from './sim/battle';

/** ตารางสำหรับโชว์ระยะโจมตี: ช่องขนาดเดียวกับช่องวาง ต่อลงไปถึงฝั่งศัตรูจนสุดลาน */
const RANGE_ROWS_AHEAD = Math.floor((PLACE_ZONE.minZ + SIM.arenaHalfLength) / CELL_D);
const RANGE_GRID = {
  cols: Math.round((PLACE_ZONE.maxX - PLACE_ZONE.minX) / CELL_W),
  rows: RANGE_ROWS_AHEAD + Math.round((PLACE_ZONE.maxZ - PLACE_ZONE.minZ) / CELL_D),
  minZ: PLACE_ZONE.minZ - RANGE_ROWS_AHEAD * CELL_D,
};

/** ลำดับด่านบอสใน LEVELS */
const BOSS_LEVEL = LEVELS.findIndex((l) => l.boss);

/** คัตซีนเปิดจบหลังเสียงพากย์จบไปกี่วินาที */
const INTRO_TAIL = 1;

export type Phase = 'title' | 'intro' | 'cutscene' | 'place' | 'battle' | 'finisher' | 'result' | 'boss' | 'ending';

export interface PlacedUnit { id: number; kind: UnitKind; x: number; z: number }

export interface GameDeps {
  scene: THREE.Scene;
  dom: HTMLElement;
  cam: CameraController;
  city: City;
  fx: Effects;
  units: UnitViews;
  sfx: Sfx;
}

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
  /** ช่องในระยะโจมตี (ตารางเดียวกับช่องวาง ต่อเต็มลาน) */
  private rangeCells: THREE.InstancedMesh;
  private rangeKey = '';
  /** ตัวอย่างหุ่นแบบจางๆ ใต้เมาส์ก่อนวางจริง (สร้างครั้งเดียวต่อชนิด) */
  private ghosts = new Map<UnitKind, UnitModel>();
  /** คัตซีนเปิดเมือง (หลังกด START) */
  intro: ShotPlayer | null = null;
  /** คัตซีนเปิดเดินตามเวลาเสียงพากย์ */
  private introTimed = false;
  /** ฉากเปิดตัวบอส (หลังชนะด่านสุดท้าย) */
  private bossReveal: BossReveal | null = null;

  /** คลิปปิดเต็มจอ: ไม่ต้องวาดฉาก 3D (ให้คลิปลื่น) */
  get renderPaused(): boolean { return this.phase === 'boss' && !!this.bossReveal?.covering; }
  /** ฉากปิดท้ายที่กำลังเล่น / ที่รอเล่นเมื่อการต่อสู้จบ */
  finisher: Finisher | null = null;
  private pendingFinish: { killer: SimUnit; victim: SimUnit } | null = null;
  private baseFov = 0;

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
      onStart: () => this.startIntro(),
      onLevel: (i) => this.jumpToLevel(i),
      onBoss: () => { this.sfx.unlock(); this.sfx.stopTitleMusic(); this.hud.showTitle(false); this.playBossReveal(); },
      onHome: () => this.goTitle(),
      onCard: (i) => this.pickCard(i),
      onFight: () => { if (this.phase === 'place' && this.placed.length > 0) this.startBattle(); },
      onClear: () => { if (this.phase === 'place' && this.placed.length > 0) { this.placed = []; this.refreshPlace(); } },
      onMute: () => { this.sfx.setMuted(!this.sfx.muted); this.hud.setMuted(this.sfx.muted); },
    });

    // ช่องที่เมาส์ชี้: สี่เหลี่ยมเต็มช่อง (เขียว = วางได้, แดง = วางไม่ได้)
    this.ringMat = new THREE.MeshBasicMaterial({ color: 0x40ff80, transparent: true, opacity: 0.45, depthTest: false });
    this.ring = new THREE.Mesh(new THREE.PlaneGeometry(CELL_W - 0.2, CELL_D - 0.2), this.ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.06;
    this.ring.renderOrder = 10;
    this.ring.visible = false;
    this.scene.add(this.ring);

    // ช่องในระยะโจมตี: สี่เหลี่ยมเหลืองจางๆ ทีละช่อง (แบบเกมหมากรุกออโต้)
    this.rangeCells = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(CELL_W - 0.14, CELL_D - 0.14).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.32, depthTest: false, depthWrite: false }),
      RANGE_GRID.cols * RANGE_GRID.rows,
    );
    this.rangeCells.renderOrder = 9;
    this.rangeCells.frustumCulled = false;
    this.rangeCells.count = 0;
    this.scene.add(this.rangeCells);

    this.dom.addEventListener('pointermove', (e) => this.onPointerMove(e));
    this.dom.addEventListener('pointerleave', () => { this.mouseInside = false; });
    this.dom.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    window.addEventListener('keydown', (e) => this.onKey(e));

    this.goTitle();
  }

  // ======================= เปลี่ยนหน้า =======================

  private resetScene(): void {
    if (this.finisher) { this.finisher = null; this.endCinematicCamera(); this.hud.showCinematic(false); this.hud.showFinish(null); }
    this.pendingFinish = null;
    this.sfx.setDroneHum(0);
    this.fx.clear();
    this.units.clear();
    this.battle = null;
    this.ring.visible = false;
    this.hud.hideResult();
    this.hud.showEnding(false);
    this.hud.setBossBar(null);
  }

  goTitle(): void {
    this.sfx.playTitleMusic();
    window.setTimeout(() => BossReveal.preload(), 4000);   // โหลดคลิปบอสไว้ล่วงหน้า (ปุ่ม Boss / ด่าน 3)
    this.phase = 'title';
    this.levelIdx = 0;
    this.placed = [];
    this.selected = null;
    this.resetScene();
    this.city.setBossMap(false);
    this.city.setMood('title');
    this.city.showZone(false);
    this.cam.setEnabled(false);
    // หมุนรอบลานกลาง ห่าง 26 สูง 21: อยู่ในวงตึกรอบลาน เห็นเมืองพังเป็นฉากหลัง ไม่ชนตึก
    this.cam.orbit = true; this.cam.orbitRadius = 26; this.cam.orbitHeight = 11;
    this.cam.orbitLook.set(0, 10, 0);   // มองค่อนข้างตรง เห็นตึกพังรอบลานมากกว่าพื้น
    const states: UnitState[] = [];
    [0, 1].forEach((team) => UNIT_KINDS.forEach((k, i) => {
      states.push(toState(8000 + team * 10 + i, k, team as 0 | 1, (i - 2) * 3, UNITS[k].flying ? SIM.droneHeight : 0,
        team === 0 ? 4 : -4, team === 0 ? Math.PI : 0));
    }));
    this.units.sync(states);
    this.hud.setTop(null); this.hud.showHelp(false); this.hud.showBuild(false); this.hud.hideTutorial();
    this.hud.showTitle(true);
  }

  /** กด START: คัตซีนสำรวจเมืองที่ถูกทำลาย วนจนกว่าจะกด SPACE */
  private startIntro(): void {
    this.sfx.unlock();
    this.sfx.start();
    this.sfx.stopTitleMusic();
    this.phase = 'intro';
    this.resetScene();
    this.units.sync([]);
    this.city.setBossMap(false);
    this.city.setMood('title');
    this.city.showZone(false);
    this.hud.showTitle(false); this.hud.setTop(null); this.hud.showHelp(false); this.hud.showBuild(false); this.hud.hideTutorial();
    this.cam.orbit = false;
    this.cam.setEnabled(false);
    this.cam.cinematic = true;
    this.baseFov = this.cam.camera.fov;
    this.hud.showCinematic(true, true);
    this.hud.flashScreen('#000000', 700, 1);
    const cut = (): void => this.hud.flashScreen('#000000', 600, 1);
    this.intro = new ShotPlayer(INTRO_SHOTS, true, cut);
    this.introTimed = false;
    // เสียงพากย์เล่นครั้งเดียว: ย่นเวลาช็อตให้พอดีกับพากย์ พากย์จบแล้วเข้าเกมเลย
    this.sfx.playVoice(
      (sec) => {
        if (this.phase !== 'intro' || sec <= 0) return;   // ไม่มีพากย์: วนคัตซีนจนกด SPACE เหมือนเดิม
        const total = INTRO_SHOTS.reduce((s, x) => s + x.dur, 0);
        const k = (sec + INTRO_TAIL) / total;
        this.intro = new ShotPlayer(INTRO_SHOTS.map((s) => ({ ...s, dur: s.dur * k })), false, cut);
        this.introTimed = true;
      },
      () => window.setTimeout(() => this.skipIntro(), INTRO_TAIL * 1000),
    );
  }

  /** จบคัตซีนเปิด (SPACE) แล้วเข้าด่านแรก */
  private skipIntro(): void {
    if (this.phase !== 'intro') return;
    this.sfx.stopVoice();
    this.intro = null;
    this.endCinematicCamera();
    this.hud.showCinematic(false);
    this.startGame();
  }

  /** คืนกล้องให้ผู้เล่น: มุมกล้องเดิม และตัวควบคุมรับตำแหน่งปัจจุบันต่อ */
  private endCinematicCamera(): void {
    const c = this.cam.camera;
    if (this.baseFov && c.fov !== this.baseFov) { c.fov = this.baseFov; c.updateProjectionMatrix(); }
    this.cam.cinematic = false;
    this.cam.syncFromCamera();
  }

  /** เลือกด่านจากหน้าแรก: ข้ามคัตซีนเปิดเมือง เข้าด่านนั้นเลย */
  private jumpToLevel(i: number): void {
    this.sfx.unlock();
    this.sfx.start();
    this.sfx.stopTitleMusic();
    this.levelIdx = i;
    this.startLevel();
  }

  private startGame(): void {
    this.levelIdx = 0;
    this.startLevel();
  }

  /** ฉากคนสั่ง AI แล้วไปหน้าวาง (ทีมว่าง) */
  startLevel(): void {
    if (LEVELS[this.levelIdx].boss) { void this.enterBossLevel(); return; }
    // ด่านก่อนบอส: โหลดคลิปเปิดตัวบอสไว้ก่อน พอคลิปโหลดครบค่อยดาวน์โหลดแผนที่บอส (ไม่แย่งเน็ตกัน)
    if (LEVELS[this.levelIdx + 1]?.boss) {
      BossReveal.preload();
      BossReveal.whenBuffered(() => this.city.prefetchBossMap());
    }
    this.city.setBossMap(false);
    this.phase = 'cutscene';
    this.placed = [];
    this.selected = null;
    this.resetScene();
    this.cam.orbit = false;
    this.cam.setEnabled(false);
    this.hud.showTitle(false); this.hud.setTop(null); this.hud.showHelp(false); this.hud.showBuild(false); this.hud.hideTutorial();
    this.sfx.startTyping();
    this.hud.playCutscene(S.commands[this.levelIdx], () => { this.sfx.stopTyping(); this.goPlace(false); });
  }

  /** keepTeam=true: เก็บทีมเดิมและไม่รีเซ็ตกล้อง */
  goPlace(keepTeam: boolean): void {
    this.phase = 'place';
    this.resetScene();
    this.hud.showTitle(false);
    if (!keepTeam) { this.placed = []; this.cam.reset(); }
    this.selected = null;
    const lv = LEVELS[this.levelIdx];
    this.city.setBossMap(!!lv.boss);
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
    // ป้ายบัฟเหนือหัว: หุ่นชนิดที่วางครบ 2 ตัว
    const counts = kindCounts(this.placed.map((p) => p.kind));
    this.units.setBuffed(this.placed.filter((p) => counts[p.kind] >= BUFF_MIN).map((p) => p.id));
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
      kindCount: kindCounts(this.placed.map((p) => p.kind)),
      tutorial: this.levelIdx === 0 ? (this.placed.length > 0 ? 2 : this.selected ? 1 : 0) : null,
    });
  }

  startBattle(): void {
    const spawns: SpawnSpec[] = [];
    // บัฟ: หุ่นชนิดเดียวกันครบ 2 ตัวขึ้นไป ได้บัฟตามคลาสของมัน
    const counts = kindCounts(this.placed.map((p) => p.kind));
    for (const p of this.placed) spawns.push({ kind: p.kind, team: 0, x: p.x, z: p.z, stats: buffedStats(p.kind, counts) });
    for (const e of LEVELS[this.levelIdx].enemies) spawns.push({ kind: e.kind, team: 1, x: e.x, z: e.z });
    this.resetScene();
    this.battle = new Battle(spawns, Math.floor(Math.random() * 0x7fffffff));
    this.units.sync(this.battle.units);
    this.units.setBuffed([]);   // ป้ายบัฟโชว์เฉพาะตอนจัดทีม
    this.acc = 0;
    this.phase = 'battle';
    this.city.showZone(false);
    this.hud.showBuild(false);
    this.hud.hideTutorial();
    this.hud.fadeHelp();
    this.cam.orbit = false;
    this.cam.setEnabled(true);
  }

  private finishBattle(outcome: Outcome): void {
    this.sfx.setDroneHum(0);
    this.phase = 'result';
    if (outcome === 'blue' && this.pendingFinish) {
      this.playFinisher(this.pendingFinish.killer, this.pendingFinish.victim);
      this.pendingFinish = null;
      return;
    }
    if (outcome === 'blue') {
      this.celebrateWin();
    } else if (outcome === 'red') {
      this.sfx.lose();
      this.hud.showResult('red', 2000, () => this.goPlace(true));
    } else {
      this.hud.showResult('draw', 2000, () => this.startBattle());
    }
  }

  /** ฉากปิดท้าย แล้วค่อยฉลองชนะ */
  private playFinisher(killer: SimUnit, victim: SimUnit): void {
    this.phase = 'finisher';
    if (this.battle) this.battle.projectiles = [];   // กระสุนที่ค้างกลางอากาศไม่ต้องโชว์
    this.cam.setEnabled(false);
    this.cam.cinematic = true;
    this.baseFov = this.cam.camera.fov;
    this.finisher = new Finisher(
      { scene: this.scene, camera: this.cam.camera, units: this.units, fx: this.fx, hud: this.hud, sfx: this.sfx },
      killer, victim,
      () => {
        this.finisher = null;
        this.endCinematicCamera();
        this.cam.setEnabled(true);
        this.phase = 'result';
        this.celebrateWin();
      },
    );
  }

  private celebrateWin(): void {
    const b = this.battle!;
    this.sfx.win();
    this.units.startCelebration(true);
    let cx = 0, cz = 0;
    for (const u of b.units) { cx += u.x; cz += u.z; }
    const n = Math.max(1, b.units.length);
    this.cam.focusOn(cx / n, cz / n);
    const next = LEVELS[this.levelIdx + 1];
    this.hud.showResult('blue', 4500, () => {
      if (!next) this.goEnding();                 // ชนะบอส = จบเกม
      else if (next.boss) this.playBossReveal();  // ด่าน 3 → คลิปเปิดตัวบอส → ด่านบอส
      else { this.levelIdx++; this.startLevel(); }
    });
  }

  /** ด่านบอส: ไม่มีฉากคนสั่ง AI (คลิปเปิดตัวบอสแทน) รอแผนที่บอสโหลดเสร็จแล้วเข้าหน้าวางหุ่น */
  private async enterBossLevel(): Promise<void> {
    this.phase = 'cutscene';
    this.placed = [];
    this.selected = null;
    this.resetScene();
    this.hud.showTitle(false); this.hud.setTop(null); this.hud.showHelp(false); this.hud.showBuild(false); this.hud.hideTutorial();
    if (!this.city.bossMapReady) {
      this.hud.showLoading(true);
      await this.city.loadBossMap();
      this.hud.showLoading(false);
    }
    if (this.phase === 'cutscene') this.goPlace(false);
  }

  /** ชนะด่าน 3: คลิปเปิดตัวบอสพร้อมเพลง แล้วเข้าด่านบอส (กด SPACE ข้ามคลิปได้) */
  playBossReveal(): void {
    this.phase = 'boss';
    this.hud.setTop(null); this.hud.showHelp(false);
    this.sfx.setDroneHum(0);
    BossReveal.whenBuffered(() => this.city.prefetchBossMap());   // ดาวน์โหลดแผนที่หลังคลิปโหลดครบ (ถอดรหัสตอนจบคลิป)
    this.bossReveal = new BossReveal(document.body, this.sfx.muted, () => {
      this.bossReveal = null;
      this.levelIdx = BOSS_LEVEL;
      this.startLevel();
    });
  }

  goEnding(): void {
    this.phase = 'ending';
    this.placed = [];
    this.selected = null;
    this.resetScene();
    this.city.setBossMap(false);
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
    ring(0, 8.5, 7100);   // ฉลองเฉพาะฝั่งเรา (ศัตรูไม่ลุกขึ้นมาร่วม)
    states.push(toState(7200, 'giant', 0, 0, 0, 0, 0));
    this.units.sync(states);
    this.units.danceAll();
    this.sfx.win();
    this.hud.setTop(null); this.hud.showHelp(false); this.hud.showBuild(false); this.hud.hideTutorial();
    this.hud.showEnding(true, () => this.goTitle());
  }

  // ======================= อินพุต =======================

  private pickCard(i: number): void {
    if (this.phase !== 'place') return;
    const kind = UNIT_KINDS[i];
    if (!kind) return;
    if (UNITS[kind].cost > this.budgetLeft()) return;   // การ์ดสีเทา เลือกไม่ได้
    this.selected = kind;
    this.updateHudPlace();
  }

  /** SPACE ข้ามคัตซีนเปิด (เลือกหุ่นด้วยการคลิกการ์ดเท่านั้น ไม่มีปุ่มลัดตัวเลข) */
  private onKey(e: KeyboardEvent): void {
    if (e.code === 'Space' && this.phase === 'intro') { e.preventDefault(); this.skipIntro(); }
    else if (e.code === 'Space' && this.phase === 'boss') { e.preventDefault(); this.bossReveal?.finish(); }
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

  /** หุ่นที่วางอยู่ในช่องเดียวกับจุดนี้ */
  private placedInCell(x: number, z: number): PlacedUnit | null {
    const c = cellAt(x, z);
    if (!c) return null;
    return this.placed.find((p) => { const pc = cellAt(p.x, p.z); return !!pc && pc.col === c.col && pc.row === c.row; }) ?? null;
  }

  /** วางได้ไหม: ต้องอยู่ในตาราง ช่องว่าง และงบพอ (วางจริงที่กลางช่องเสมอ) */
  canPlace(kind: UnitKind, x: number, z: number): boolean {
    if (!cellAt(x, z)) return false;
    if (UNITS[kind].cost > this.budgetLeft()) return false;
    return !this.placedInCell(x, z);
  }

  private onPointerDown(e: PointerEvent): void {
    if (e.button !== 0 || this.phase !== 'place') return;
    this.onPointerMove(e);
    const g = this.groundPoint();
    if (!g) return;
    const hit = this.hitPlaced() ?? this.placedInCell(g.x, g.z);   // คลิกที่ตัวหุ่นหรือช่องของมัน = เอาออก
    if (hit) {
      this.placed = this.placed.filter((p) => p !== hit);
      this.refreshPlace();
      return;
    }
    if (!this.selected) return;
    const kind = this.selected;
    if (!this.canPlace(kind, g.x, g.z)) return;   // นอกตาราง งบไม่พอ หรือช่องมีหุ่นแล้ว
    const cell = cellAt(g.x, g.z)!;
    const at = cellCenter(cell.col, cell.row);
    this.placed.push({ id: this.nextId++, kind, x: at.x, z: at.z });
    this.sfx.place();
    if (UNITS[kind].cost > this.budgetLeft()) this.selected = null;
    this.refreshPlace();
  }

  // ======================= อัปเดตทุกเฟรม =======================

  update(dt: number): void {
    this.hud.showHome(this.phase === 'place' || this.phase === 'battle' || this.phase === 'result');
    if (this.phase === 'intro' && this.intro) {
      // มีเสียงพากย์: ภาพเดินตามเวลาเสียง (ซิงก์กันเสมอ)
      const vt = this.introTimed ? this.sfx.voiceTime() : null;
      if (vt !== null) { this.intro.setTime(vt); this.intro.update(0, this.cam.camera); }
      else this.intro.update(dt, this.cam.camera);
      // ซับไตเติลตามเวลาเสียงพากย์
      const vtime = this.sfx.voiceTime();
      const line = vtime === null ? null : INTRO_SUBTITLES.find(([a, b]) => vtime >= a && vtime < b);
      this.hud.setSubtitle(line ? line[2] : null);
    } else {
      this.hud.setSubtitle(null);
    }
    if (this.phase === 'battle' && this.battle) this.stepBattle(dt);
    if (this.battle) this.fx.syncProjectiles(this.battle.projectiles);

    // ฉากปิดท้าย: สคริปต์ขยับหุ่น/กล้องก่อน แล้วโลกเดินตามความเร็วสโลว์โมชัน
    let worldDt = dt;
    if (this.phase === 'finisher' && this.finisher) {
      this.finisher.update(dt);
      worldDt = dt * (this.finisher?.timeScale ?? 1);
    }

    // ทางแสงของกระสุน / ควันหางระเบิด
    if (this.phase === 'battle' && this.battle) {
      for (const p of this.battle.projectiles) {
        if (p.kind === 'bullet') this.fx.trail(p.x, p.y, p.z, p.team === 0 ? 0x8ff0ff : 0xffa04d, 0.09, 0.16);
        else if (Math.random() < 0.5) this.fx.trail(p.x, p.y + 0.3, p.z, 0x8a8a8a, 0.14, 0.4, false);
      }
    }

    this.updateRing();
    this.cam.update(dt);
    // เขย่ากล้อง (ตอนสู้ + VFX ท่าตาย) ไม่ใช้ตอนคัตซีน
    const sh = Math.max(this.shake, this.units.shake * 0.6);
    if (sh > 0.01 && !this.cam.cinematic) {
      const c = this.cam.camera.position, a = sh * 0.22;
      c.x += (Math.random() * 2 - 1) * a; c.y += (Math.random() * 2 - 1) * a; c.z += (Math.random() * 2 - 1) * a;
    }
    this.shake = Math.max(0, this.shake - dt * 2.5);
    this.city.update(dt);
    this.fx.update(worldDt);
    this.units.update(worldDt, this.cam.camera);
  }

  /** เขย่ากล้องช่วงสู้ (สะสมไว้ ค่อยๆ ลดลง) */
  private shake = 0;
  private addShake(a: number): void { this.shake = Math.min(1, Math.max(this.shake, a)); }

  /** เอฟเฟกต์ตอนออกท่าโจมตี (ฝั่งผู้โจมตี) */
  private attackFx(u: SimUnit): void {
    const fx = Math.sin(u.facing), fz = Math.cos(u.facing);
    switch (u.kind) {
      case 'puncher': {
        const x = u.x + fx * 0.9, z = u.z + fz * 0.9;
        this.fx.flash(x, 1.1, z, 0xffc04a, 0.5, 0.12);
        this.fx.shockwave(x, 1.1, z, 0.8, 0xffffff, 0.22, fx, fz);
        break;
      }
      case 'shield': {
        const x = u.x + fx * 1.1, z = u.z + fz * 1.1;
        this.fx.shockwave(x, 1.0, z, 1.6, 0x9fe4ff, 0.3, fx, fz);
        this.fx.shockwave(x, 1.0, z, 1.0, 0xffffff, 0.22, fx, fz);
        this.fx.sparks(x, 1.0, z, 6, 4, 0x8fd8ff);
        break;
      }
      case 'gunner': {
        const x = u.x + fx * 1.2, z = u.z + fz * 1.2;
        this.fx.flash(x, 1.6, z, 0xffb347, 0.45, 0.1);
        this.fx.shockwave(x, 1.6, z, 0.7, 0xffe2a8, 0.18, fx, fz);
        this.fx.sparks(x, 1.6, z, 5, 4);
        break;
      }
      case 'drone':
        this.fx.flash(u.x, u.y - 0.4, u.z, 0xff6b4a, 0.4, 0.12);
        break;
      case 'giant':
        this.fx.dust(u.x, u.z);
        break;
      case 'boss':
        // เริ่มง้าง: ไฟแดงเรืองที่ตัวบอส (เตือนก่อนโดน)
        this.fx.flash(u.x, 3.2, u.z, 0xff1a0a, 0.9, 0.3, false);
        this.fx.sparks(u.x + fx, 3, u.z + fz, 8, 3, 0xff3a2a);
        break;
    }
  }

  /** เอฟเฟกต์ตอนโดน (ฝั่งผู้ถูกตี) */
  private hitFx(x: number, y: number, z: number, cause: string): void {
    if (cause === 'punch') {
      this.fx.flash(x, y, z, 0xfff0a0, 0.9, 0.12);
      this.fx.sparks(x, y, z, 10, 6);
      this.addShake(0.06);
    } else if (cause === 'bullet') {
      this.fx.flash(x, y, z, 0xffd36b, 0.6, 0.1);
      this.fx.sparks(x, y, z, 9, 6);
    } else if (cause === 'block') {
      this.fx.flash(x, y, z, 0x9fe4ff, 0.8, 0.12);
      this.fx.sparks(x, y, z, 14, 7, 0x8fd8ff);
      this.fx.shockwave(x, y, z, 1.1, 0x9fe4ff, 0.25);
    }
  }

  private stepBattle(dt: number): void {
    const b = this.battle!;
    this.acc = Math.min(this.acc + dt, 0.25);
    while (this.acc >= SIM.dt && !b.outcome) {
      this.acc -= SIM.dt;
      b.step();
      const events = b.takeEvents();
      // ศัตรูตัวสุดท้ายตายด้วยมือหุ่นเรา = ฉากปิดท้ายของหุ่นตัวนั้น (ยังไม่ให้ล้ม รอฉาก)
      if (b.outcome === 'blue' && !this.pendingFinish) {
        for (let i = events.length - 1; i >= 0; i--) {
          const ev = events[i];
          if (ev.type !== 'die') continue;
          const victim = b.getUnit(ev.id), killer = b.getUnit(ev.by);
          if (!victim || victim.team !== 1) continue;
          if (killer && killer.team === 0 && killer.alive) {
            this.pendingFinish = { killer, victim };
            this.units.holdDeath(victim.id, true);
          }
          break;
        }
      }
      for (const ev of events) {
        switch (ev.type) {
          case 'attack':
            {
              const u = b.getUnit(ev.id);
              if (u?.kind === 'gunner') this.sfx.shoot();
              else if (u?.kind === 'puncher' || u?.kind === 'shield') this.sfx.melee();
              if (u) this.attackFx(u);
            }
            break;
          case 'hit': this.fx.hit(ev.x, ev.y, ev.z, ev.cause); this.hitFx(ev.x, ev.y, ev.z, ev.cause); this.units.onHit(ev.id); this.sfx.hit(); break;
          case 'die': if (this.pendingFinish?.victim.id !== ev.id) this.units.onDie(ev.id); break;
          case 'explode':
            // ระเบิดโดรน: ลูกไฟ คลื่นกระแทก ประกาย เศษ รอยไหม้
            this.fx.explosion(ev.x, ev.z, ev.r);
            this.fx.fireball(ev.x, 0.7, ev.z, ev.r * 0.8);
            this.fx.flash(ev.x, 0.9, ev.z, 0xffe7a0, ev.r * 1.3, 0.18);
            this.fx.shockwave(ev.x, 0.08, ev.z, ev.r * 2.2, 0xffd9a0, 0.45);
            this.fx.sparks(ev.x, 0.6, ev.z, 22, 9);
            this.fx.debris(ev.x, 0.3, ev.z, 8, 4, 0x5a5048);
            this.fx.crack(ev.x, ev.z, ev.r * 0.8);
            this.addShake(0.3);
            this.sfx.explode();
            break;
          case 'bossHit': {
            // บอสฟัน/ต่อยกระทบ: VFX แดงแบบเว่อ + จอแดงวาบ + สั่น
            const M = BOSS_MOVES;
            if (ev.move === 'sweep') {
              this.fx.bossSweep(ev.x, 1.7, ev.z, ev.dirX, ev.dirZ, M.sweep.radius);
              this.hud.flashScreen('#ff1a1a', 260, 0.22); this.addShake(0.45); this.sfx.whoosh(); this.sfx.impact();
            } else if (ev.move === 'cleave') {
              this.fx.bossCleave(ev.x, ev.z, ev.dirX, ev.dirZ, M.cleave.length);
              this.hud.flashScreen('#ff1a1a', 320, 0.3); this.addShake(0.6); this.sfx.impact(); this.sfx.smash();
            } else {
              this.fx.bossPunch(ev.x + ev.dirX * 2.4, 1.8, ev.z + ev.dirZ * 2.4, ev.dirX, ev.dirZ);
              this.hud.flashScreen('#ff3a1a', 180, 0.14); this.addShake(0.3); this.sfx.impact();
            }
            break;
          }
          case 'smash':
            // ยักษ์ทุบ: คลื่นพื้นสองชั้น หินกระเด็น พื้นร้าว
            this.fx.smash(ev.x, ev.z, ev.r);
            this.fx.flash(ev.x, 0.5, ev.z, 0xfff0d0, ev.r * 1.1, 0.15);
            this.fx.shockwave(ev.x, 0.08, ev.z, ev.r + 2.2, 0xffffff, 0.4);
            this.fx.shockwave(ev.x, 0.1, ev.z, ev.r + 1, 0xd9c7a7, 0.6);
            this.fx.debris(ev.x, 0.3, ev.z, 14, 5, 0x9a8a70);
            this.fx.sparks(ev.x, 0.4, ev.z, 12, 6);
            this.fx.crack(ev.x, ev.z, ev.r);
            this.addShake(0.35);
            this.sfx.smash();
            break;
        }
      }
    }
    this.units.sync(b.units);
    if (!b.outcome) this.sfx.setDroneHum(b.units.filter((u) => u.alive && u.kind === 'drone').length);
    this.hud.setTop({
      level: this.levelIdx + 1, budgetLeft: this.budgetLeft(), budget: LEVELS[this.levelIdx].budget,
      blue: b.aliveCount(0), red: b.aliveCount(1), time: Math.max(0, Math.ceil(SIM.timeLimit - b.time)),
    });
    const boss = b.units.find((u) => u.kind === 'boss');
    this.hud.setBossBar(boss ? UNIT_TEXT.boss.name : null, boss ? boss.hp / boss.maxHp : 0);
    if (b.outcome) this.finishBattle(b.outcome);
  }

  private updateRing(): void {
    let show = false;
    let ghostAt: THREE.Vector3 | null = null;
    let rangeOn = false;
    if (this.phase === 'place' && this.selected && this.mouseInside) {
      const g = this.groundPoint();
      const cell = g ? cellAt(g.x, g.z) : null;
      if (g && cell && !this.hitPlaced()) {
        show = true;
        const at = cellCenter(cell.col, cell.row);
        this.ring.position.x = at.x; this.ring.position.z = at.z;
        const ok = this.canPlace(this.selected, g.x, g.z);
        this.ringMat.color.setHex(ok ? 0x40ff80 : 0xff4040);
        if (ok) ghostAt = new THREE.Vector3(at.x, 0, at.z);   // วางได้ช่องนี้: โชว์หุ่นจางๆ กลางช่อง
        this.showRange(this.selected, at.x, at.z);
        rangeOn = true;
      }
    }
    this.ring.visible = show;
    if (!rangeOn && this.rangeKey) { this.rangeCells.count = 0; this.rangeKey = ''; }
    for (const [kind, m] of this.ghosts) m.root.visible = !!ghostAt && kind === this.selected;
    if (ghostAt && this.selected) {
      const m = this.ghost(this.selected);
      m.root.position.set(ghostAt.x, UNITS[this.selected].flying ? SIM.droneHeight : 0, ghostAt.z);
      m.root.visible = true;
    }
  }

  /**
   * ระยะโจมตีเป็นช่อง: ช่องไหนมีส่วนใดอยู่ในระยะ ก็ไฮไลต์ช่องนั้น (ทั้งฝั่งเราและฝั่งศัตรู)
   * โดรน = ระยะทิ้งระเบิด + วงระเบิด · ไม่นับช่องที่หุ่นยืนเอง
   */
  private showRange(kind: UnitKind, ux: number, uz: number): void {
    const key = `${kind}|${ux.toFixed(2)}|${uz.toFixed(2)}`;
    if (key === this.rangeKey) return;
    this.rangeKey = key;
    const st = UNITS[kind];
    const reach = kind === 'drone' ? st.range + st.splash : st.range;   // โดรน: ระยะทิ้งระเบิด + รัศมีระเบิด
    const m = new THREE.Matrix4();
    let n = 0;
    for (let r = 0; r < RANGE_GRID.rows; r++) {
      const cz = RANGE_GRID.minZ + (r + 0.5) * CELL_D;
      for (let c = 0; c < RANGE_GRID.cols; c++) {
        const cx = PLACE_ZONE.minX + (c + 0.5) * CELL_W;
        if (Math.abs(cx - ux) < 0.01 && Math.abs(cz - uz) < 0.01) continue;
        const dx = Math.max(0, Math.abs(cx - ux) - CELL_W / 2);
        const dz = Math.max(0, Math.abs(cz - uz) - CELL_D / 2);
        if (Math.hypot(dx, dz) > reach) continue;
        m.makeTranslation(cx, 0.065, cz);
        this.rangeCells.setMatrixAt(n++, m);
      }
    }
    this.rangeCells.count = n;
    this.rangeCells.instanceMatrix.needsUpdate = true;
  }

  private ghost(kind: UnitKind): UnitModel {
    let m = this.ghosts.get(kind);
    if (m) return m;
    m = createUnitModel(kind, 0);
    m.root.rotation.y = Math.PI;   // หันไปทางศัตรูเหมือนตอนวางจริง
    m.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = false;
      mesh.raycast = () => {};
      for (const mat of ([] as THREE.Material[]).concat(mesh.material)) {
        mat.transparent = true;
        mat.opacity = 0.45;
        const u = (mat as THREE.ShaderMaterial).uniforms;
        if (u?.uAlpha) u.uAlpha.value = 0.6;   // เส้นขอบก็จางด้วย
        mat.depthWrite = false;
      }
    });
    m.root.visible = false;
    this.scene.add(m.root);
    this.ghosts.set(kind, m);
    return m;
  }
}
