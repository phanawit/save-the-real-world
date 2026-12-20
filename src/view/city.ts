import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { SIM, PLACE_ZONE, PLACE_GRID, CELL_W, CELL_D } from '../config';
import { makeRng } from '../sim/battle';
import { S } from '../strings';
import { IS_TOUCH } from '../device';
import {
  CANVAS_FONT,
  FALLBACK_FAKE_NEWS,
  LAMP_OFF,
  LAMP_ON,
  LOOKS,
  type Atmosphere,
  type Look,
  type ScreenMode,
} from './viewConfig';

export type { Atmosphere } from './viewConfig';

const BUILDING_COLORS = [
  0xd9d4c7, 0xb8c4d0, 0x9fb1c2, 0xe8d6b9, 0xc9b5a5, 0x8e9aab, 0xf0e6d2, 0xa7b8a8, 0xc7cdd6, 0xe2c9b0,
];
const AWNING_COLORS = [0xd94a4a, 0x3d8fd1, 0xf0c43c, 0x46a36b];
const CAR_COLORS = [0xd94a4a, 0x3d6fd1, 0xf2f2f2, 0x2b2b2b, 0xf0c43c, 0x7a8a99, 0x46a36b];

type Face = 'px' | 'nx' | 'pz' | 'nz';

interface Building {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  front: Face;
  side: Face;
  shop: boolean;
  news: boolean;
}

/** จอข่าว */
const SCREEN = { x: 0, y: 14, z: -25.85, w: 12, h: 6 };

// ---------- แผนที่เมืองจากไฟล์ (public/models/city.glb) ----------
const CITY_FILE = 'models/city.glb';
/** แผนที่ด่านบอส (โหลดตอนจะใช้) */
const BOSS_CITY_FILE = 'models/city_boss.glb';
/** ลานกลางในไฟล์กว้าง 30×30 · ขยายให้ยาวเท่าสนาม 32 */
const CITY_SCALE = 16 / 15;
/** ลายไฟในแผนที่เป็นภาพต่อเฟรม 8×8 (64 เฟรม) เล่นวนเป็นไฟลุก */
const FLAME_COLS = 8;
const FLAME_ROWS = 8;
const FLAME_FPS = 24;

/** โหลดแผนที่เมือง ไม่ได้ = null (ใช้เมืองที่สร้างจากโค้ดแทน) */
export async function loadCityModel(): Promise<THREE.Object3D | null> {
  try {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.loadAsync(import.meta.env.BASE_URL + CITY_FILE);
    return gltf.scene;
  } catch (e) {
    console.warn('[city] โหลดแผนที่ไม่ได้ ใช้เมืองแบบเดิม', e);
    return null;
  }
}
const SMOKE_SPOTS: [number, number, number][] = [
  [-38, -62, 4],
  [34, -70, 4],
  [-70, -20, 4],
  [62, -40, 4],
];
/** จุดควันจากแผนที่ (โหนด Fx_Smoke_* ในไฟล์: x, z, ความสูง) ก่อนขยาย CITY_SCALE */
const MAP_SMOKE_SPOTS: [number, number, number][] = [
  [-71.17, -49.4, 21.3],   // Fx_Smoke_01_Dmg_Prop
  [7.79, -77.61, 48.69],   // Fx_Smoke_02_Dmg_Grid_152
  [51.6, 53.8, 3.91],      // Fx_Smoke_11_Ground
  [-80.49, 95.24, 57.6],   // Fx_Smoke_12_Office_066
  [120.32, -33.92, 60.9],  // Fx_Smoke_18_Office_006
  [31.89, 84.97, 42.09],   // Fx_Smoke_30_Tower_05
];
const SMOKE_PER = 12;

const tmpObj = new THREE.Object3D();
const tmpColor = new THREE.Color();

function faceRotY(f: Face): number {
  switch (f) {
    case 'pz':
      return 0;
    case 'nz':
      return Math.PI;
    case 'px':
      return Math.PI / 2;
    case 'nx':
      return -Math.PI / 2;
  }
}

function setInst(
  mesh: THREE.InstancedMesh,
  i: number,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  ry = 0,
  rx = 0,
): void {
  tmpObj.position.set(x, y, z);
  tmpObj.rotation.set(rx, ry, 0, 'YXZ');
  tmpObj.scale.set(sx, sy, sz);
  tmpObj.updateMatrix();
  mesh.setMatrixAt(i, tmpObj.matrix);
}

function flatPlane(w: number, d: number): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-Math.PI / 2);
  return g;
}

/** กล่องหน่วยที่ฐานอยู่ที่ y = 0 */
function unitBox(): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(1, 1, 1);
  g.translate(0, 0.5, 0);
  return g;
}

/**
 * เมือง low-poly รอบลานกลางเมือง + แสง ท้องฟ้า หมอก จอข่าว เขตวางหุ่น
 * ของที่ซ้ำกันเป็น InstancedMesh ทั้งหมด ไม่มี PointLight/SpotLight
 */
export class City {
  readonly root = new THREE.Group();
  private scene: THREE.Scene;
  private renderer: THREE.WebGLRenderer;
  private rng = makeRng(2025);
  private time = 0;
  private mood: Atmosphere = 'title';
  private sky!: THREE.Mesh;
  private mainMap: THREE.Object3D | null = null;
  private bossMap: THREE.Object3D | null = null;
  private bossMapLoading: Promise<void> | null = null;
  private bossBytes: Promise<ArrayBuffer | null> | null = null;

  private hemi: THREE.HemisphereLight;
  private sun: THREE.DirectionalLight;
  private fog: THREE.Fog;
  private bgColor = new THREE.Color();

  private skyCanvas: HTMLCanvasElement;
  private skyTex: THREE.CanvasTexture;

  private windows!: THREE.InstancedMesh;
  private windowV: number[] = [];
  private windowK: number[] = [];

  private lampMat = new THREE.MeshBasicMaterial({ color: LAMP_OFF });

  private smoke!: THREE.InstancedMesh;
  private smokeSeeds: { gx: number; gz: number; gy: number; ox: number; oz: number; phase: number; wx: number; wz: number; spin: number }[] = [];
  private smokeSpots = SMOKE_SPOTS;
  /** วัสดุเปลวไฟจากแผนที่ (กะพริบใน update) */
  private flames: THREE.MeshBasicMaterial[] = [];
  private stars!: THREE.Points;

  private screenCanvas: HTMLCanvasElement;
  private screenCtx: CanvasRenderingContext2D;
  private screenTex: THREE.CanvasTexture;
  private screenMode: ScreenMode = 'off';
  private screenAccum = 0;
  private newsLines: string[];

  private zone: THREE.Group;
  private zoneMat: THREE.MeshBasicMaterial;
  /** แผนที่จากไฟล์ไม่มีจอข่าวบนตึก */
  private hasScreen = true;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, cityModel: THREE.Object3D | null = null) {
    this.scene = scene;
    this.renderer = renderer;
    scene.add(this.root);

    const fake = (S as unknown as { fakeNews?: string[] }).fakeNews;
    this.newsLines = Array.isArray(fake) && fake.length > 0 ? fake : FALLBACK_FAKE_NEWS;

    // ---- แสง ----
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x8a8070, 1.5);
    this.root.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.6);
    this.sun.castShadow = true;
    const sh = this.sun.shadow;
    sh.mapSize.set(IS_TOUCH ? 1024 : 2048, IS_TOUCH ? 1024 : 2048);   // มือถือ: เงาความละเอียดครึ่งหนึ่ง เบาเครื่องกว่า
    const cam = sh.camera;
    cam.left = -24;
    cam.right = 24;
    cam.top = 24;
    cam.bottom = -24;
    cam.near = 1;
    cam.far = 120;
    cam.updateProjectionMatrix();
    sh.bias = -0.0008;
    sh.normalBias = 0.03;
    this.sun.target.position.set(0, 0, 0);
    this.root.add(this.sun, this.sun.target);

    this.fog = new THREE.Fog(0xc6e0f0, 70, 190);
    scene.fog = this.fog;
    scene.background = this.bgColor;

    // ---- ท้องฟ้า ----
    this.skyCanvas = document.createElement('canvas');
    this.skyCanvas.width = 2;
    this.skyCanvas.height = 256;
    this.skyTex = new THREE.CanvasTexture(this.skyCanvas);
    this.skyTex.colorSpace = THREE.SRGBColorSpace;
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(220, 24, 16),   // ต้องอยู่ในระยะกล้อง (far 230)
      new THREE.MeshBasicMaterial({ map: this.skyTex, side: THREE.BackSide, fog: false, depthWrite: false }),
    );
    sky.renderOrder = -10;
    sky.frustumCulled = false;
    this.root.add(sky);
    this.sky = sky;

    this.buildStars();
    if (cityModel) {
      this.addCityModel(cityModel);
      this.mainMap = cityModel;
      this.smokeSpots = MAP_SMOKE_SPOTS.map(([x, z, y]) => [x * CITY_SCALE, z * CITY_SCALE, y * CITY_SCALE]);
      this.hasScreen = false;
    } else {
      this.buildGround();
      const buildings = this.layoutBuildings();
      this.buildBuildings(buildings);
      this.buildWindows(buildings);
      this.buildTrees();
      this.buildLamps();
      this.buildCars();
      this.buildBenches();
    }
    this.buildSmoke();

    // ---- จอข่าว ----
    this.screenCanvas = document.createElement('canvas');
    this.screenCanvas.width = 512;
    this.screenCanvas.height = 256;
    const ctx = this.screenCanvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas not available');
    this.screenCtx = ctx;
    this.screenTex = new THREE.CanvasTexture(this.screenCanvas);
    this.screenTex.colorSpace = THREE.SRGBColorSpace;
    if (this.hasScreen) this.buildScreen();

    // ---- เขตวางหุ่น ----
    this.zoneMat = new THREE.MeshBasicMaterial({
      color: 0x3aa8ff,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    this.zone = this.buildZone();

    this.setMood('title');

    // วาดจออีกรอบเมื่อฟอนต์โหลดเสร็จ
    if (document.fonts && typeof document.fonts.ready?.then === 'function') {
      void document.fonts.ready.then(() => this.drawScreen());
    }
  }

  setMood(m: Atmosphere): void {
    this.mood = m;
    const L: Look = LOOKS[m];

    this.drawSky(L.skyTop, L.skyHorizon);

    this.fog.color.set(L.fog);
    this.fog.near = L.fogNear;
    this.fog.far = L.fogFar;
    this.bgColor.set(L.fog);
    this.scene.fog = this.fog;
    this.scene.background = this.bgColor;

    this.hemi.color.set(L.hemiSky);
    this.hemi.groundColor.set(L.hemiGround);
    this.hemi.intensity = L.hemiIntensity;

    this.sun.color.set(L.sun);
    this.sun.intensity = L.sunIntensity;
    this.sun.position.set(L.sunPos[0], L.sunPos[1], L.sunPos[2]);

    this.applyWindows(L);
    this.lampMat.color.set(L.lampOn ? LAMP_ON : LAMP_OFF);

    this.stars.visible = L.stars;
    this.smoke.visible = L.smoke;

    this.screenMode = L.screen;
    this.screenAccum = 0;
    this.drawScreen();

    this.renderer.toneMappingExposure = L.exposure;
  }

  /** ดาวน์โหลดไฟล์แผนที่บอสอย่างเดียว (ยังไม่ถอดรหัส จึงไม่ทำให้จอค้าง) */
  prefetchBossMap(): void {
    if (this.bossBytes) return;
    this.bossBytes = fetch(import.meta.env.BASE_URL + BOSS_CITY_FILE)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .catch(() => null);
  }

  /**
   * เตรียมแผนที่บอสให้พร้อมใช้ (ครั้งเดียว): รอไฟล์ แล้วถอดรหัสและส่ง texture ขึ้นการ์ดจอ
   * ขั้นนี้หนัก ให้เรียกตอนมีจอ Loading ไม่ใช่ระหว่างคลิป
   */
  loadBossMap(): Promise<void> {
    if (!this.bossMapLoading) {
      this.bossMapLoading = (async () => {
        try {
          this.prefetchBossMap();
          const buf = await this.bossBytes;
          if (!buf) throw new Error('download failed');
          const loader = new GLTFLoader();
          loader.setMeshoptDecoder(MeshoptDecoder);
          const gltf = await loader.parseAsync(buf, import.meta.env.BASE_URL + 'models/');
          const model = gltf.scene;
          this.addCityModel(model);
          model.visible = false;
          // ส่ง texture ขึ้นการ์ดจอตอนนี้เลย เฟรมแรกของด่านบอสจะได้ไม่กระตุก
          model.traverse((o) => {
            const mesh = o as THREE.Mesh;
            if (!mesh.isMesh) return;
            for (const m of ([] as THREE.Material[]).concat(mesh.material)) {
              for (const v of Object.values(m)) if ((v as THREE.Texture)?.isTexture) this.renderer.initTexture(v as THREE.Texture);
            }
          });
          this.bossMap = model;
        } catch (e) {
          console.warn('[city] โหลดแผนที่บอสไม่ได้ ใช้เมืองเดิม', e);
        }
      })();
    }
    return this.bossMapLoading;
  }

  get bossMapReady(): boolean { return !!this.bossMap; }

  /** สลับแผนที่: true = ด่านบอส (ถ้าโหลดแล้ว) */
  setBossMap(on: boolean): void {
    const boss = on && !!this.bossMap;
    if (this.bossMap) this.bossMap.visible = boss;
    if (this.mainMap) this.mainMap.visible = !boss;
    this.sky.visible = !boss;   // แผนที่บอสมีฟ้าของตัวเอง (Sky_Dome)
  }

  get currentMood(): Atmosphere {
    return this.mood;
  }

  showZone(on: boolean): void {
    this.zone.visible = on;
  }

  update(dt: number): void {
    this.time += dt;
    const t = this.time;

    if (this.zone.visible) this.zoneMat.opacity = 0.22 + Math.sin(t * 3) * 0.08;

    if (this.smoke.visible) this.updateSmoke();

    // ไฟในแผนที่กะพริบ
    if (this.flames.length) {
      const k = 0.85 + Math.sin(t * 11.3) * 0.07 + Math.sin(t * 7.1 + 1.3) * 0.06 + Math.sin(t * 17.9) * 0.04;
      const step = Math.floor(t * FLAME_FPS);
      for (const f of this.flames) {
        f.color.copy(f.userData.base as THREE.Color).multiplyScalar(k);
        const frame = (step + (f.userData.frame0 as number)) % (FLAME_COLS * FLAME_ROWS);
        // texture จาก glTF ไม่กลับหัว (flipY = false): แถวบนสุดของภาพคือ v = 0
        f.map!.offset.set((frame % FLAME_COLS) / FLAME_COLS, Math.floor(frame / FLAME_COLS) / FLAME_ROWS);
      }
    }

    if (this.screenMode === 'news') {
      this.screenAccum += dt;
      if (this.screenAccum >= 0.05) {
        this.screenAccum %= 0.05;
        this.drawScreen();
      }
    }
  }

  // ===========================================================================
  // พื้น ลาน ถนน

  private buildGround(): void {
    const hw = SIM.arenaHalfWidth;
    const hl = SIM.arenaHalfLength;

    const ground = new THREE.Mesh(flatPlane(400, 400), new THREE.MeshLambertMaterial({ color: 0x4a4e56 }));
    ground.position.y = -0.04;
    ground.receiveShadow = true;
    this.root.add(ground);

    const walk = new THREE.Mesh(flatPlane(hw * 2 + 5, hl * 2 + 5), new THREE.MeshLambertMaterial({ color: 0xb9b5ad }));
    walk.position.y = -0.02;
    walk.receiveShadow = true;
    this.root.add(walk);

    // ลาน: กระเบื้องจาก canvas
    const cv = document.createElement('canvas');
    cv.width = 384;
    cv.height = 512;
    const c = cv.getContext('2d');
    if (c) {
      for (let y = 0; y < 512; y += 16) {
        for (let x = 0; x < 384; x += 16) {
          const l = 80 + this.rng() * 9;
          c.fillStyle = `hsl(40, 32%, ${l.toFixed(1)}%)`;
          c.fillRect(x, y, 16, 16);
        }
      }
      c.strokeStyle = 'rgba(120, 104, 80, 0.25)';
      c.lineWidth = 1;
      c.beginPath();
      for (let x = 0; x <= 384; x += 16) {
        c.moveTo(x + 0.5, 0);
        c.lineTo(x + 0.5, 512);
      }
      for (let y = 0; y <= 512; y += 16) {
        c.moveTo(0, y + 0.5);
        c.lineTo(384, y + 0.5);
      }
      c.stroke();
      // เส้นประกลาง (z = 0) และวงกลมกลาง
      c.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      c.lineWidth = 4;
      c.setLineDash([18, 12]);
      c.beginPath();
      c.moveTo(0, 256);
      c.lineTo(384, 256);
      c.stroke();
      c.setLineDash([]);
      c.beginPath();
      c.arc(192, 256, 60, 0, Math.PI * 2);
      c.stroke();
      // ขอบในลาน
      c.lineWidth = 3;
      c.strokeRect(6, 6, 372, 500);
    }
    const courtTex = new THREE.CanvasTexture(cv);
    courtTex.colorSpace = THREE.SRGBColorSpace;
    courtTex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const court = new THREE.Mesh(flatPlane(hw * 2, hl * 2), new THREE.MeshLambertMaterial({ map: courtTex }));
    court.receiveShadow = true;
    this.root.add(court);

    // ขอบลาน
    const rimMat = new THREE.MeshLambertMaterial({ color: 0x8d8a84 });
    const rim = new THREE.InstancedMesh(unitBox(), rimMat, 4);
    const t = 0.3;
    setInst(rim, 0, -hw - t / 2, -0.04, 0, t, 0.22, hl * 2 + t * 2);
    setInst(rim, 1, hw + t / 2, -0.04, 0, t, 0.22, hl * 2 + t * 2);
    setInst(rim, 2, 0, -0.04, -hl - t / 2, hw * 2, 0.22, t);
    setInst(rim, 3, 0, -0.04, hl + t / 2, hw * 2, 0.22, t);
    rim.receiveShadow = true;
    this.root.add(rim);

    // ทางเท้าบล็อกตึก (สูง 0.12)
    const blockMat = new THREE.MeshLambertMaterial({ color: 0xa9a59d });
    const blocks = new THREE.InstancedMesh(unitBox(), blockMat, 4);
    setInst(blocks, 0, -60, -0.04, 0, 78, 0.12, 200);
    setInst(blocks, 1, 60, -0.04, 0, 78, 0.12, 200);
    setInst(blocks, 2, 0, -0.04, -62, 42, 0.12, 76);
    setInst(blocks, 3, 0, -0.04, 62, 42, 0.12, 76);
    blocks.receiveShadow = true;
    this.root.add(blocks);

    // เส้นประถนนและทางม้าลาย
    const marks: [number, number, number, number][] = []; // x, z, sx, sz
    const roadX = 17.5;
    const roadZ = 21.5;
    for (const sx of [-1, 1]) {
      for (let z = -18; z <= 18; z += 4) {
        if (Math.abs(z) < 2.5) continue; // ทางม้าลาย
        marks.push([sx * roadX, z, 0.16, 2]);
      }
    }
    for (const sz of [-1, 1]) {
      for (let x = -14; x <= 14; x += 4) {
        if (Math.abs(x) < 2.5) continue;
        marks.push([x, sz * roadZ, 2, 0.16]);
      }
    }
    // ทางม้าลาย 7 แถบ
    for (const sz of [-1, 1]) {
      for (let i = 0; i < 7; i++) marks.push([0, sz * (18.8 + 0.35 + i * 0.75), 3, 0.42]);
    }
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 7; i++) marks.push([sx * (15.2 + 0.3 + i * 0.85), 0, 0.48, 3]);
    }
    const markMesh = new THREE.InstancedMesh(
      flatPlane(1, 1),
      new THREE.MeshLambertMaterial({ color: 0xf2f0e8 }),
      marks.length,
    );
    marks.forEach((m, i) => setInst(markMesh, i, m[0], -0.032, m[1], m[2], 1, m[3]));
    markMesh.receiveShadow = true;
    this.root.add(markMesh);
  }

  // ===========================================================================
  // ตึก

  private layoutBuildings(): Building[] {
    const r = this.rng;
    const rand = (a: number, b: number): number => a + r() * (b - a);
    const list: Building[] = [];

    // ตะวันตก/ตะวันออก
    for (const sx of [-1, 1]) {
      for (let col = 0; col < 4; col++) {
        for (let z = -50; z <= 50.001; z += 8.5) {
          const w = rand(5, 7);
          const d = rand(5.5, 7.5);
          const h = col === 0 ? rand(7, 19) : rand(10, 36);
          list.push({
            x: sx * (25 + col * 8.5) + rand(-0.4, 0.4),
            z: z + rand(-0.5, 0.5),
            w,
            d,
            h,
            front: sx < 0 ? 'px' : 'nx',
            side: 'pz',
            shop: false,
            news: false,
          });
        }
      }
    }

    // เหนือ (ฉากหลัง)
    const rows = [-30, -39, -48];
    rows.forEach((rz, row) => {
      if (row === 0) {
        // ตึกจอข่าวตรงกลาง แล้วขยับเพื่อนบ้านออกไม่ให้ซ้อน
        list.push({ x: 0, z: rz, w: 13, d: 8, h: 24, front: 'pz', side: 'px', shop: false, news: true });
        for (const sx of [-1, 1]) {
          const w1 = rand(5, 6);
          list.push({
            x: sx * (6.5 + 0.5 + w1 / 2),
            z: rz + rand(-0.3, 0.3),
            w: w1,
            d: rand(5.5, 7.5),
            h: rand(12, 42),
            front: 'pz',
            side: sx < 0 ? 'px' : 'nx',
            shop: false,
            news: false,
          });
          const w2 = rand(5, 6);
          list.push({
            x: sx * 17.5,
            z: rz + rand(-0.3, 0.3),
            w: w2,
            d: rand(5.5, 7.5),
            h: rand(12, 42),
            front: 'pz',
            side: sx < 0 ? 'px' : 'nx',
            shop: false,
            news: false,
          });
        }
        return;
      }
      for (let x = -16; x <= 16; x += 8) {
        list.push({
          x: x + rand(-0.4, 0.4),
          z: rz + rand(-0.4, 0.4),
          w: rand(5, 7),
          d: rand(5.5, 7.5),
          h: rand(12, 42) + row * 6,
          front: 'pz',
          side: x <= 0 ? 'px' : 'nx',
          shop: false,
          news: false,
        });
      }
    });

    // ใต้ (หลังกล้อง): ร้านเตี้ย
    [30, 39, 48].forEach((rz, row) => {
      for (let x = -16; x <= 16; x += 8) {
        list.push({
          x,
          z: rz,
          w: 6.5,
          d: 6,
          h: rand(3, 5.5) + row * 3,
          front: 'nz',
          side: x <= 0 ? 'px' : 'nx',
          shop: true,
          news: false,
        });
      }
    });
    return list;
  }

  private buildBuildings(list: Building[]): void {
    const r = this.rng;
    const mesh = new THREE.InstancedMesh(unitBox(), new THREE.MeshLambertMaterial({ color: 0xffffff }), list.length);
    const roofs = new THREE.InstancedMesh(
      unitBox(),
      new THREE.MeshLambertMaterial({ color: 0x6d7380 }),
      list.length,
    );
    let roofCount = 0;
    const shops = list.filter((b) => b.shop);
    const awnings = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 0.08, 1),
      new THREE.MeshLambertMaterial({ color: 0xffffff }),
      Math.max(1, shops.length),
    );
    awnings.count = 0;

    list.forEach((b, i) => {
      setInst(mesh, i, b.x, -0.04, b.z, b.w, b.h + 0.04, b.d);
      const col = b.news ? 0x3b3f48 : BUILDING_COLORS[Math.floor(r() * BUILDING_COLORS.length)] ?? 0xd9d4c7;
      mesh.setColorAt(i, tmpColor.set(col));
      if (!b.shop || r() < 0.6) {
        const rh = 0.8 + r() * 1.0;
        const ox = (r() - 0.5) * b.w * 0.3;
        const oz = (r() - 0.5) * b.d * 0.3;
        setInst(roofs, roofCount++, b.x + ox, b.h, b.z + oz, b.w * 0.35, rh, b.d * 0.35);
      }
    });
    roofs.count = roofCount;

    shops.forEach((b, i) => {
      const depth = 1.5;
      const tilt = 0.25;
      setInst(
        awnings,
        i,
        b.x,
        2.4 - Math.sin(tilt) * depth * 0.5,
        b.z - b.d / 2 - Math.cos(tilt) * depth * 0.5,
        b.w * 0.9,
        1,
        depth,
        0,
        -tilt, // ขอบนอกต่ำลง
      );
      awnings.setColorAt(i, tmpColor.set(AWNING_COLORS[i % AWNING_COLORS.length] ?? 0xd94a4a));
    });
    awnings.count = shops.length;

    mesh.castShadow = false;
    roofs.castShadow = false;
    this.root.add(mesh, roofs);
    if (shops.length) this.root.add(awnings);
  }

  private buildWindows(list: Building[]): void {
    const ww = 0.8;
    const wh = 1.1;
    const placements: [number, number, number, number][] = []; // x, y, z, rotY

    const addFace = (b: Building, face: Face): void => {
      const along = face === 'pz' || face === 'nz' ? b.w : b.d;
      const cols = Math.floor((along - 1.0) / 1.4) + 1;
      if (cols <= 0) return;
      const y0 = b.shop ? 3.4 : 2;
      const ry = faceRotY(face);
      const nx = face === 'px' ? 1 : face === 'nx' ? -1 : 0;
      const nz = face === 'pz' ? 1 : face === 'nz' ? -1 : 0;
      const cx = b.x + nx * (b.w / 2 + 0.02);
      const cz = b.z + nz * (b.d / 2 + 0.02);
      // tangent ตามแนวผนัง
      const tx = nz !== 0 ? 1 : 0;
      const tz = nx !== 0 ? 1 : 0;
      for (let y = y0; y + wh / 2 <= b.h - 0.6; y += 2) {
        for (let c = 0; c < cols; c++) {
          const o = (c - (cols - 1) / 2) * 1.4;
          const x = cx + tx * o;
          const z = cz + tz * o;
          if (b.news && face === 'pz' && Math.abs(x - SCREEN.x) < 6.8 && Math.abs(y - SCREEN.y) < 3.9) continue;
          placements.push([x, y, z, ry]);
        }
      }
    };

    for (const b of list) {
      addFace(b, b.front);
      addFace(b, b.side);
    }

    const mesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(ww, wh),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      placements.length,
    );
    placements.forEach((p, i) => {
      setInst(mesh, i, p[0], p[1], p[2], 1, 1, 1, p[3]);
      this.windowV.push(this.rng());
      this.windowK.push(0.85 + this.rng() * 0.2);
      mesh.setColorAt(i, tmpColor.set(0x8fb0c8));
    });
    this.windows = mesh;
    this.root.add(mesh);
  }

  private applyWindows(L: Look): void {
    if (!this.windows) return;   // แผนที่จากไฟล์ไม่มีหน้าต่างแยก
    const lit = new THREE.Color(L.litColor);
    const glass = new THREE.Color(L.glass);
    const m = this.windows;
    for (let i = 0; i < m.count; i++) {
      if ((this.windowV[i] ?? 1) < L.litWindows) tmpColor.copy(lit);
      else tmpColor.copy(glass).multiplyScalar(this.windowK[i] ?? 1);
      m.setColorAt(i, tmpColor);
    }
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }

  // ===========================================================================
  // ของประกอบ

  private buildTrees(): void {
    const r = this.rng;
    const spots: [number, number][] = [];
    for (const sx of [-1, 1]) {
      for (let z = -16; z <= 12.001; z += 5.6) spots.push([sx * 13.6, z]);
    }
    for (let x = -10; x <= 10; x += 5) spots.push([x, -17.8]);
    for (const sx of [-1, 1]) {
      for (let z = -48; z <= 48; z += 8) {
        if (Math.abs(Math.abs(z) - 21.5) < 3.5) continue; // เว้นสี่แยก
        spots.push([sx * 21.3, z + (r() - 0.5)]);
      }
    }

    const trunk = new THREE.CylinderGeometry(0.11, 0.16, 1.4, 6);
    trunk.translate(0, 0.7, 0);
    const trunks = new THREE.InstancedMesh(trunk, new THREE.MeshLambertMaterial({ color: 0x7a5a3a }), spots.length);
    const crowns = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }),
      spots.length,
    );
    spots.forEach(([x, z], i) => {
      const s = 0.95 + r() * 0.35;
      setInst(trunks, i, x, -0.02, z, s, s, s);
      setInst(crowns, i, x, 1.4 * s + 0.85 * s, z, 1.05 * s, 1.15 * s, 1.05 * s, r() * Math.PI);
      crowns.setColorAt(i, tmpColor.setHSL(0.27 + r() * 0.06, 0.45 + r() * 0.15, 0.33 + r() * 0.08));
    });
    trunks.castShadow = true;
    crowns.castShadow = true;
    this.root.add(trunks, crowns);
  }

  private buildLamps(): void {
    const spots: [number, number, number][] = []; // x, z, rotY (หัวโคมชี้เข้าลาน)
    for (const sx of [-1, 1]) {
      for (let z = -14; z <= 14; z += 7) spots.push([sx * 14.2, z, sx < 0 ? Math.PI / 2 : -Math.PI / 2]);
    }
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) spots.push([sx * 8, sz * 18.2, sz < 0 ? 0 : Math.PI]);
    }
    const pole = new THREE.CylinderGeometry(0.06, 0.09, 4, 6);
    pole.translate(0, 2, 0);
    const poles = new THREE.InstancedMesh(pole, new THREE.MeshLambertMaterial({ color: 0x3c4048 }), spots.length);
    const heads = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.18, 0.3), this.lampMat, spots.length);
    spots.forEach(([x, z, ry], i) => {
      setInst(poles, i, x, -0.02, z, 1, 1, 1);
      const ox = Math.sin(ry) * 0.18;
      const oz = Math.cos(ry) * 0.18;
      setInst(heads, i, x + ox, 4.02, z + oz, 1, 1, 1, ry + Math.PI / 2);
    });
    this.root.add(poles, heads);
  }

  private buildCars(): void {
    const r = this.rng;
    const cars: [number, number, number][] = []; // x, z, rotY
    for (const sx of [-1, 1]) {
      for (let z = -15; z <= 15; z += 5) {
        if (Math.abs(z) < 3 || r() < 0.3) continue;
        cars.push([sx * 20, z + (r() - 0.5) * 0.8, r() < 0.5 ? 0 : Math.PI]);
      }
    }
    for (const z of [-19.2, 23.8]) {
      for (let x = -12; x <= 12; x += 5) {
        if (Math.abs(x) < 3 || r() < 0.3) continue;
        cars.push([x + (r() - 0.5) * 0.8, z, r() < 0.5 ? Math.PI / 2 : -Math.PI / 2]);
      }
    }

    const n = cars.length;
    const bodies = new THREE.InstancedMesh(unitBox(), new THREE.MeshLambertMaterial({ color: 0xffffff }), n);
    const tops = new THREE.InstancedMesh(unitBox(), new THREE.MeshLambertMaterial({ color: 0xffffff }), n);
    const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.24, 10);
    wheelGeo.rotateZ(Math.PI / 2);
    const wheels = new THREE.InstancedMesh(wheelGeo, new THREE.MeshLambertMaterial({ color: 0x222326 }), n * 4);
    const glass = new THREE.Color(0x2b3644);

    const m = new THREE.Matrix4();
    const local = new THREE.Object3D();
    cars.forEach(([x, z, ry], i) => {
      setInst(bodies, i, x, 0.25, z, 1.7, 0.6, 3.6, ry);
      setInst(tops, i, x - Math.sin(ry) * 0.2, 0.85, z - Math.cos(ry) * 0.2, 1.45, 0.48, 1.8, ry);
      const col = new THREE.Color(CAR_COLORS[Math.floor(r() * CAR_COLORS.length)] ?? 0x7a8a99);
      bodies.setColorAt(i, col);
      tops.setColorAt(i, col.clone().lerp(glass, 0.35));
      let w = 0;
      for (const wx of [-0.8, 0.8]) {
        for (const wz of [-1.15, 1.15]) {
          local.position.set(wx, 0.32, wz);
          local.rotation.set(0, 0, 0);
          local.scale.set(1, 1, 1);
          local.updateMatrix();
          tmpObj.position.set(x, 0, z);
          tmpObj.rotation.set(0, ry, 0);
          tmpObj.scale.set(1, 1, 1);
          tmpObj.updateMatrix();
          m.multiplyMatrices(tmpObj.matrix, local.matrix);
          wheels.setMatrixAt(i * 4 + w++, m);
        }
      }
    });
    bodies.castShadow = true;
    tops.castShadow = true;
    this.root.add(bodies, tops, wheels);
  }

  private buildBenches(): void {
    const spots: [number, number, number][] = [
      [-13.9, -2.2, Math.PI / 2],
      [-13.9, 9.4, Math.PI / 2],
      [13.9, -2.2, -Math.PI / 2],
      [13.9, 9.4, -Math.PI / 2],
    ];
    const wood = new THREE.InstancedMesh(unitBox(), new THREE.MeshLambertMaterial({ color: 0xa8743f }), 8);
    const legs = new THREE.InstancedMesh(unitBox(), new THREE.MeshLambertMaterial({ color: 0x3c4048 }), 8);
    const local = new THREE.Object3D();
    const base = new THREE.Object3D();
    const m = new THREE.Matrix4();
    const put = (mesh: THREE.InstancedMesh, i: number, lx: number, ly: number, lz: number, sx: number, sy: number, sz: number): void => {
      local.position.set(lx, ly, lz);
      local.scale.set(sx, sy, sz);
      local.updateMatrix();
      m.multiplyMatrices(base.matrix, local.matrix);
      mesh.setMatrixAt(i, m);
    };
    // ท้องถิ่น: หน้าม้านั่งหัน +z, ยาวตามแกน x
    spots.forEach(([x, z, ry], i) => {
      base.position.set(x, -0.02, z);
      base.rotation.set(0, ry, 0);
      base.updateMatrix();
      put(wood, i * 2, 0, 0.42, 0, 1.6, 0.08, 0.5);
      put(wood, i * 2 + 1, 0, 0.55, -0.24, 1.6, 0.4, 0.07);
      put(legs, i * 2, -0.65, 0, 0, 0.08, 0.42, 0.45);
      put(legs, i * 2 + 1, 0.65, 0, 0, 0.08, 0.42, 0.45);
    });
    wood.castShadow = true;
    this.root.add(wood, legs);
  }

  // ===========================================================================
  // ควันไกลๆ และดาว

  private buildSmoke(): void {
    const r = this.rng;
    const n = SMOKE_SPOTS.length * SMOKE_PER;
    this.smoke = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshLambertMaterial({
        color: 0x555a62,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        flatShading: true,
      }),
      n,
    );
    this.smoke.frustumCulled = false;
    this.smokeSpots.forEach(([gx, gz, gy]) => {
      const wa = r() * Math.PI * 2;
      for (let i = 0; i < SMOKE_PER; i++) {
        this.smokeSeeds.push({
          gx,
          gz,
          gy,
          ox: (r() - 0.5) * 3,
          oz: (r() - 0.5) * 3,
          phase: i / SMOKE_PER + r() * 0.04,
          wx: Math.cos(wa),
          wz: Math.sin(wa),
          spin: r() * Math.PI * 2,
        });
      }
    });
    this.smoke.visible = false;
    this.updateSmoke();
    this.root.add(this.smoke);
  }

  private updateSmoke(): void {
    const t = this.time;
    const m = this.smoke;
    this.smokeSeeds.forEach((s, i) => {
      const p = (s.phase + t * 0.06) % 1;
      const y = s.gy + p * 40;
      const size = 2 + p * 7;
      const drift = p * p * 16;
      setInst(
        m,
        i,
        s.gx + s.ox + s.wx * drift + Math.sin(t * 0.7 + s.spin) * 0.6,
        y,
        s.gz + s.oz + s.wz * drift,
        size,
        size * 0.85,
        size,
        s.spin + p * 2,
      );
    });
    m.instanceMatrix.needsUpdate = true;
  }

  private buildStars(): void {
    const n = 500;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = this.rng();
      const v = this.rng();
      const theta = u * Math.PI * 2;
      const y = 0.06 + v * 0.94; // ครึ่งบน
      const rr = Math.sqrt(1 - y * y);
      pos[i * 3] = Math.cos(theta) * rr * 210;   // ในระยะกล้อง (far 230) และในโดมฟ้า
      pos[i * 3 + 1] = y * 210;
      pos[i * 3 + 2] = Math.sin(theta) * rr * 210;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.stars = new THREE.Points(
      g,
      new THREE.PointsMaterial({ color: 0xffffff, size: 1.4, sizeAttenuation: false, fog: false, depthWrite: false }),
    );
    this.stars.renderOrder = -9;
    this.stars.frustumCulled = false;
    this.stars.visible = false;
    this.root.add(this.stars);
  }

  private drawSky(top: number, horizon: number): void {
    const c = this.skyCanvas.getContext('2d');
    if (!c) return;
    const g = c.createLinearGradient(0, 0, 0, 256);
    const a = '#' + top.toString(16).padStart(6, '0');
    const b = '#' + horizon.toString(16).padStart(6, '0');
    g.addColorStop(0, a);
    g.addColorStop(0.48, b);
    g.addColorStop(1, b);
    c.fillStyle = g;
    c.fillRect(0, 0, 2, 256);
    this.skyTex.needsUpdate = true;
  }

  // ===========================================================================
  // จอข่าว

  /** วางแผนที่: ขยาย รับเงา แปลงวัสดุเป็น Lambert (แสงแบบเดียวกับหุ่น) */
  private addCityModel(model: THREE.Object3D): void {
    model.scale.setScalar(CITY_SCALE);
    model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (/^Sky_Dome/.test(mesh.name)) {
        // ฟ้าในไฟล์: ไม่รับแสง ไม่โดนหมอก อยู่หลังสุด
        const src = mesh.material as THREE.MeshStandardMaterial;
        mesh.material = new THREE.MeshBasicMaterial({
          map: src.emissiveMap ?? src.map ?? null, color: src.emissiveMap || src.map ? 0xffffff : src.emissive ?? 0xffffff,
          side: THREE.BackSide, fog: false, depthWrite: false,
        });
        mesh.renderOrder = -10;
        mesh.frustumCulled = false;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        src.dispose();
        return;
      }
      // เมืองรวมเป็นชิ้นใหญ่ไม่กี่ชิ้น: ถ้าทอดเงาจะต้องวาดทั้งเมืองซ้ำในรอบเงา (ช้าเกือบเท่าตัว)
      // ให้รับเงาอย่างเดียว เงาของหุ่นยังตกบนลานเหมือนเดิม
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      const conv = (m: THREE.Material): THREE.Material => {
        const src = m as THREE.MeshStandardMaterial;
        if (src.emissiveMap && src.color && src.color.getHex() === 0) {
          // เปลวไฟ: การ์ดพื้นดำ + ลายไฟเรืองแสง → วาดแบบบวกแสง พื้นดำหายไป เหลือแต่ไฟ
          // แต่ละกองไฟใช้ texture ของตัวเอง (รูปเดียวกัน) จะได้เล่นเฟรมไม่พร้อมกัน
          const map = src.emissiveMap.clone();
          map.repeat.set(1 / FLAME_COLS, 1 / FLAME_ROWS);
          map.needsUpdate = true;
          const f = new THREE.MeshBasicMaterial({
            map,
            color: new THREE.Color(1, 1, 1).multiplyScalar(Math.min(src.emissiveIntensity, 2)),
            blending: THREE.AdditiveBlending,
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            fog: false,
          });
          f.name = m.name;
          f.userData.base = f.color.clone();
          f.userData.frame0 = Math.floor(Math.random() * FLAME_COLS * FLAME_ROWS);
          this.flames.push(f);
          mesh.castShadow = false;
          mesh.receiveShadow = false;
          mesh.renderOrder = 5;
          m.dispose();
          return f;
        }
        const l = new THREE.MeshLambertMaterial({
          color: src.color ?? 0xffffff,
          map: src.map ?? null,
          normalMap: src.normalMap ?? null,
          vertexColors: src.vertexColors,
          transparent: src.transparent,
          alphaTest: src.alphaTest,
          side: src.side,
        });
        l.name = m.name;
        m.dispose();
        return l;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(conv) : conv(mesh.material);
    });
    this.root.add(model);
  }

  private buildScreen(): void {
    const frame = new THREE.Mesh(
      new THREE.PlaneGeometry(SCREEN.w + 0.6, SCREEN.h + 0.6),
      new THREE.MeshLambertMaterial({ color: 0x15171c }),
    );
    frame.position.set(SCREEN.x, SCREEN.y, SCREEN.z - 0.05);
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(SCREEN.w, SCREEN.h),
      new THREE.MeshBasicMaterial({ map: this.screenTex, toneMapped: false }),
    );
    screen.position.set(SCREEN.x, SCREEN.y, SCREEN.z);
    this.root.add(frame, screen);
  }

  private drawScreen(): void {
    const c = this.screenCtx;
    const W = 512;
    const H = 256;
    const t = this.time;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    if (this.screenMode === 'off') {
      c.fillStyle = '#0d1016';
      c.fillRect(0, 0, W, H);
    } else {
      // news
      c.fillStyle = Math.floor(t * 6) % 2 === 0 ? '#c8102e' : '#8f0b20';
      c.fillRect(0, 0, W, H);

      // แท็ก LIVE
      c.fillStyle = '#ffffff';
      c.fillRect(16, 14, 86, 34);
      c.fillStyle = '#c8102e';
      c.font = `800 24px ${CANVAS_FONT}`;
      c.fillText('LIVE', 59, 32);

      const lines = this.newsLines;
      const line = lines[Math.floor(t / 1.6) % lines.length] ?? '';
      let size = 76;
      c.font = `800 ${size}px ${CANVAS_FONT}`;
      const w = c.measureText(line).width;
      if (w > W - 40) {
        size = Math.floor((size * (W - 40)) / w);
        c.font = `800 ${size}px ${CANVAS_FONT}`;
      }
      c.fillStyle = 'rgba(0,0,0,0.35)';
      c.fillText(line, W / 2 + 3, 112 + 3);
      c.fillStyle = '#ffffff';
      c.fillText(line, W / 2, 112);

      // แถบเหลืองข้อความวิ่ง
      const barY = 196;
      c.fillStyle = '#ffd21f';
      c.fillRect(0, barY, W, H - barY);
      c.fillStyle = '#1a1a1a';
      c.font = `700 32px ${CANVAS_FONT}`;
      c.textAlign = 'left';
      const ticker = lines.join('   •   ') + '   •   ';
      const tw = Math.max(1, c.measureText(ticker).width);
      let x = W - ((t * 120) % (tw + W));
      c.fillText(ticker, x, barY + (H - barY) / 2 + 2);
      x += tw;
      if (x < W) c.fillText(ticker, x, barY + (H - barY) / 2 + 2);
      c.textAlign = 'center';
    }
    this.screenTex.needsUpdate = true;
  }

  // ===========================================================================
  // เขตวางหุ่น

  private buildZone(): THREE.Group {
    const z = PLACE_ZONE;
    const w = z.maxX - z.minX;
    const d = z.maxZ - z.minZ;
    const cx = (z.minX + z.maxX) / 2;
    const cz = (z.minZ + z.maxZ) / 2;
    const g = new THREE.Group();
    const plane = new THREE.Mesh(flatPlane(w, d), this.zoneMat);
    plane.position.set(cx, 0.025, cz);
    plane.renderOrder = 1;
    const pts = [
      new THREE.Vector3(z.minX, 0.03, z.minZ),
      new THREE.Vector3(z.maxX, 0.03, z.minZ),
      new THREE.Vector3(z.maxX, 0.03, z.maxZ),
      new THREE.Vector3(z.minX, 0.03, z.maxZ),
    ];
    const edge = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: 0x9fdcff }),
    );
    // เส้นแบ่งช่องในตาราง
    const grid: THREE.Vector3[] = [];
    for (let c = 1; c < PLACE_GRID.cols; c++) {
      const x = z.minX + c * CELL_W;
      grid.push(new THREE.Vector3(x, 0.03, z.minZ), new THREE.Vector3(x, 0.03, z.maxZ));
    }
    for (let r = 1; r < PLACE_GRID.rows; r++) {
      const zz = z.minZ + r * CELL_D;
      grid.push(new THREE.Vector3(z.minX, 0.03, zz), new THREE.Vector3(z.maxX, 0.03, zz));
    }
    const lines = new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints(grid),
      new THREE.LineBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: 0.55 }),
    );
    g.add(plane, lines, edge);
    g.visible = false;
    this.root.add(g);
    return g;
  }
}
