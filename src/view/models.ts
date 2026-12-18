// สร้างภาพหุ่น: รูปทรงพื้นฐานของ Three.js หรือไฟล์ .glb (ดู GLB_FILES ด้านล่าง)
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { BOSS_MOVES, type UnitKind } from '../config';
import type { Team } from '../sim/battle';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// ---------- เปลี่ยนเป็นไฟล์ .glb: แก้แค่ตรงนี้ ----------
// วางไฟล์ไว้ใน public/models/ แล้วใส่ชื่อไฟล์ เช่น { puncher: 'puncher.glb' }
// ชนิดที่ไม่ได้ใส่ใช้รูปทรงพื้นฐาน · คงสีเดิมของโมเดล แล้วใส่เส้นขอบเรืองสีทีม (ฟ้า/แดง) รอบตัว
const GLB_FILES: Partial<Record<UnitKind, string>> = {
  puncher: 'puncher.glb', shield: 'shield.glb', gunner: 'gunner.glb', drone: 'drone.glb', giant: 'giant.glb', boss: 'boss.glb',
};

interface UnitAsset { template: THREE.Group; height: number; tint: string | null; triangles: number; clips: THREE.AnimationClip[] }
const glbCache = new Map<UnitKind, UnitAsset>();
/** ความหนาเส้นขอบ (หน่วยหน้าจอ NDC คงที่ไม่ว่าจะซูมแค่ไหน ~2.5px ที่จอกว้าง 1366) */
const OUTLINE_WIDTH = 0.0031;
/** ดันเปลือกไปด้านหลังเล็กน้อย ให้เห็นแค่ขอบนอก ไม่ทะลุเป็นเส้นกลางตัว */
const OUTLINE_DEPTH_BIAS = 0.0002;
const OUTLINE_COLOR: Record<EyeLook, string> = { blue: '#3fc4ff', red: '#ff2b2b' };

/** normal ที่เฉลี่ยตามตำแหน่ง ให้เส้นขอบไม่แตกตรงขอบคม (คำนวณครั้งเดียวต่อ geometry) */
function outlineNormals(g: THREE.BufferGeometry): void {
  if (g.getAttribute('outlineNormal')) return;
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const sum = new Map<string, THREE.Vector3>();
  const key = (i: number): string => `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
  for (let i = 0; i < pos.count; i++) {
    const k = key(i);
    let v = sum.get(k);
    if (!v) { v = new THREE.Vector3(); sum.set(k, v); }
    if (nor) v.x += nor.getX(i), v.y += nor.getY(i), v.z += nor.getZ(i);
  }
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const v = sum.get(key(i))!;
    const l = v.length() || 1;
    out[i * 3] = v.x / l; out[i * 3 + 1] = v.y / l; out[i * 3 + 2] = v.z / l;
  }
  g.setAttribute('outlineNormal', new THREE.BufferAttribute(out, 3));
}

/** เปลือกด้านหลังที่ดันออกตาม normal บนหน้าจอ = เส้นขอบรอบตัว */
function outlineMaterial(look: EyeLook): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(OUTLINE_COLOR[look]) }, uWidth: { value: OUTLINE_WIDTH }, uBias: { value: OUTLINE_DEPTH_BIAS }, uAlpha: { value: 1 } },
    vertexShader: `
      #include <common>
      #include <skinning_pars_vertex>
      attribute vec3 outlineNormal;
      uniform float uWidth;
      uniform float uBias;
      void main() {
        vec3 objectNormal = outlineNormal;
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        vec3 transformed = vec3(position);
        #include <skinning_vertex>
        vec4 clip = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
        vec3 n = normalize(normalMatrix * objectNormal);
        vec2 dir = (projectionMatrix * vec4(n, 0.0)).xy;
        float len = length(dir);
        if (len > 1e-5) clip.xy += dir / len * uWidth * clip.w;
        clip.z += uBias * clip.w;
        gl_Position = clip;
      }`,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uAlpha;
      void main() { gl_FragColor = vec4(uColor, uAlpha); }`,
    side: THREE.BackSide,
    toneMapped: false,
  });
}

function addOutline(inst: THREE.Object3D, mat: THREE.ShaderMaterial): void {
  const meshes: THREE.Mesh[] = [];
  inst.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
  for (const mesh of meshes) {
    outlineNormals(mesh.geometry);
    let shell: THREE.Mesh;
    if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
      const sk = mesh as THREE.SkinnedMesh;
      const skShell = new THREE.SkinnedMesh(sk.geometry, mat);
      skShell.bind(sk.skeleton, sk.bindMatrix);   // ขอบขยับตามกระดูกเดียวกับตัวหุ่น
      skShell.frustumCulled = false;
      shell = skShell;
    } else {
      shell = new THREE.Mesh(mesh.geometry, mat);
    }
    shell.castShadow = false;
    shell.receiveShadow = false;
    shell.raycast = () => {};
    mesh.add(shell);
  }
}

/** โหลดไฟล์ใน GLB_FILES (ไม่มีไฟล์ = ไม่ทำอะไร) ไฟล์ที่โหลดไม่ได้ใช้รูปทรงพื้นฐานแทน */
export async function loadUnitModels(): Promise<void> {
  const loader = new GLTFLoader();
  await Promise.all((Object.entries(GLB_FILES) as [UnitKind, string][]).map(async ([kind, file]) => {
    try {
      const gltf = await loader.loadAsync(import.meta.env.BASE_URL + 'models/' + file);
      glbCache.set(kind, prepareGlb(kind, gltf.scene, gltf.animations));
    } catch (e) {
      console.warn(`${kind}: โหลด ${file} ไม่ได้ ใช้รูปทรงพื้นฐานแทน`, e);
    }
  }));
}
function getUnitAsset(kind: UnitKind, _team: Team): UnitAsset | null { return glbCache.get(kind) ?? null; }

/** ท่าเดินจาก Mixamo เดินไปข้างหน้าเอง: ล็อกสะโพกไว้ที่เดิม เหลือแค่เด้งขึ้นลง (ตำแหน่งจริงมาจาก sim) */
function lockRootMotion(clip: THREE.AnimationClip): void {
  for (const t of clip.tracks) {
    if (!/hips\.position$/i.test(t.name)) continue;
    const v = t.values;
    for (let i = 3; i < v.length; i += 3) { v[i] = v[0]; v[i + 2] = v[2]; }
  }
}

/**
 * ท่าโจมตีจากคลิป (เวลาเป็นวินาทีของคลิป วัดจากไฟล์จริง)
 * hits   = จังหวะที่ "โดน" ในคลิป ถ้ามีหลายจังหวะจะวนใช้ทีละจังหวะ (เช่น หมัดซ้าย/ขวา)
 * lead   = เริ่มเล่นก่อนจังหวะโดนกี่วินาที (ท่าง้าง)
 * follow = เล่นต่อหลังจังหวะโดนกี่วินาที แล้วกลับท่าเดิน/ยืน
 * speed  = ความเร็วเล่น (ตีถี่ต้องเร่ง)
 * hold   = ระหว่างนัดค้างท่าไว้ที่ท้ายช่วง (เล็งค้าง) แทนการกลับท่าเดิน · ทุกนัดเล่นช่วงยิงซ้ำ (มือปืน)
 */
interface AttackCfg { hits: number[]; lead: number; follow: number; speed: number; hold?: boolean }
const ATTACK_CFG: Partial<Record<UnitKind, AttackCfg>> = {
  giant: { hits: [1.85], lead: 0.45, follow: 1.1, speed: 2.5 },          // ยกสองมือทุบ
  puncher: { hits: [1.16, 1.52], lead: 0.2, follow: 0.2, speed: 1.4 },   // หมัดซ้าย แล้วหมัดขวา
  gunner: { hits: [0.8], lead: 0.15, follow: 2.0, speed: 5.0, hold: true }, // ชี้ปืนไปข้างหน้า สะบัดตอนยิงทุกนัด แล้วเล็งค้าง
  shield: { hits: [2.2], lead: 0.6, follow: 0.4, speed: 2.0 },          // ง้างโล่แล้วกระแทกไปข้างหน้า
};
/** มือปืนเลิกเล็ง ถ้าไม่ได้ยิงนานเท่านี้ (วินาที) */
const HOLD_RELEASE = 1.2;

export interface UnitAnim {
  /** moving = กำลังเดิน · active = false ตอนตาย/เต้น (ค้างท่าไว้) */
  update(dt: number, moving: boolean, active: boolean): void;
  /** move = ท่าของบอส (หุ่นอื่นไม่ต้องใส่) */
  attack(move?: string): void;
  /** เล่นท่าตายจากไฟล์ (ค้างท่าสุดท้าย) · false = ไฟล์ไม่มีท่าตาย ใช้ท่าล้มแบบเดิม */
  die(): boolean;
  /** เล่นท่าตายย้อนกลับจนยืนขึ้น ใช้เวลา seconds วินาที (หุ่นฝั่งเราลุกขึ้นฉลอง) */
  revive(seconds: number): void;
}

/**
 * บอส: 3 ท่าในไฟล์ (หมัด / ฟันแนวนอน / ฟันแนวตั้ง) · hit = จังหวะกระทบในคลิป (วัดจากความเร็วมือ)
 * windup ต้องตรงกับ BOSS_MOVES ใน config: เริ่มเล่นก่อนจังหวะกระทบ windup วินาที (คิดความเร็วเล่นแล้ว)
 */
const BOSS_CLIPS: Record<string, { re: RegExp; hit: number; speed: number; windup: number }> = {
  punch: { re: /punch/i, hit: 0.5, speed: 1.0, windup: BOSS_MOVES.punch.windup },
  sweep: { re: /horizontal|sweep/i, hit: 1.05, speed: 1.4, windup: BOSS_MOVES.sweep.windup },
  cleave: { re: /thrust|heavy step/i, hit: 1.07, speed: 1.3, windup: BOSS_MOVES.cleave.windup },
};

/** ท่าบอส: เดินวนตอนเคลื่อนที่ · ออกท่าตามชื่อท่า แล้วกลับท่าเดิน · ตายใช้ท่าตายแบบหุ่นอื่น (ถ้ามี) */
function makeBossAnim(root: THREE.Object3D, clips: THREE.AnimationClip[]): UnitAnim {
  const mixer = new THREE.AnimationMixer(root);
  const walkClip = clips.find((c) => /walk/i.test(c.name));
  const deathClip = clips.find((c) => /death|die/i.test(c.name));
  const walk = walkClip ? mixer.clipAction(walkClip) : null;
  const death = deathClip ? mixer.clipAction(deathClip) : null;
  const moves = new Map<string, { act: THREE.AnimationAction; cfg: (typeof BOSS_CLIPS)[string] }>();
  for (const [name, cfg] of Object.entries(BOSS_CLIPS)) {
    const c = clips.find((x) => cfg.re.test(x.name));
    if (!c) continue;
    const act = mixer.clipAction(c);
    act.setLoop(THREE.LoopOnce, 1);
    act.clampWhenFinished = true;
    moves.set(name, { act, cfg });
  }
  if (death) { death.setLoop(THREE.LoopOnce, 1); death.clampWhenFinished = true; }
  if (walk) { walk.play(); walk.timeScale = 0; walk.time = 0; }
  mixer.update(0);
  let cur: THREE.AnimationAction | null = null;
  let left = 0;
  let wasMoving = false;
  let dying = false;
  const back = (moving: boolean): void => {
    if (!walk || !cur) return;
    walk.reset(); walk.time = 0; walk.timeScale = moving ? 1 : 0; walk.play();
    walk.crossFadeFrom(cur, 0.25, false);
    cur = null;
  };
  return {
    attack(move) {
      const m = moves.get(move ?? 'punch') ?? moves.values().next().value;
      if (!m) return;
      const start = Math.max(0, m.cfg.hit - m.cfg.windup * m.cfg.speed);
      const prev = cur ?? walk;
      m.act.reset();
      m.act.time = start;
      m.act.timeScale = m.cfg.speed;
      m.act.setEffectiveWeight(1);
      m.act.play();
      if (prev && prev !== m.act) m.act.crossFadeFrom(prev, 0.1, false);
      cur = m.act;
      left = m.cfg.windup + 0.55;   // ท่าจบหลังกระทบอีกนิด แล้วกลับท่าเดิน
    },
    die() {
      if (!death) return false;
      dying = true;
      death.reset(); death.play();
      const prev = cur ?? walk;
      if (prev) death.crossFadeFrom(prev, 0.15, false);
      return true;
    },
    revive() { /* บอสเป็นศัตรู ไม่ลุกขึ้นฉลอง */ },
    update(dt, moving, active) {
      if (dying) { mixer.update(dt); return; }
      if (!active) return;
      if (cur) { left -= dt; if (left <= 0) back(moving); }
      else if (walk) {
        if (moving && !wasMoving) walk.timeScale = 1;
        if (!moving && wasMoving) { walk.timeScale = 0; walk.time = 0; }
      }
      wasMoving = moving;
      mixer.update(dt);
    },
  };
}

function makeAnim(kind: UnitKind, root: THREE.Object3D, clips: THREE.AnimationClip[]): UnitAnim | undefined {
  if (!clips.length) return undefined;
  if (kind === 'boss') return makeBossAnim(root, clips);
  const deathClip = clips.find((c) => /death|die/i.test(c.name));
  const walkClip = clips.find((c) => c !== deathClip && /walk|run/i.test(c.name));
  const atkClip = clips.find((c) => c !== walkClip && c !== deathClip);
  const mixer = new THREE.AnimationMixer(root);
  const walk = walkClip ? mixer.clipAction(walkClip) : null;
  const atk = atkClip ? mixer.clipAction(atkClip) : null;
  const death = deathClip ? mixer.clipAction(deathClip) : null;
  if (death) { death.setLoop(THREE.LoopOnce, 1); death.clampWhenFinished = true; }
  if (atk) { atk.setLoop(THREE.LoopOnce, 1); atk.clampWhenFinished = true; }
  // ไม่มีท่ายืน: ใช้เฟรมแรกของท่าเดินเป็นท่ายืน (กัน T-pose)
  if (walk) { walk.play(); walk.timeScale = 0; walk.time = 0; }
  else if (atk) { atk.play(); atk.paused = true; atk.time = 0; }
  mixer.update(0);

  const cfg: AttackCfg = ATTACK_CFG[kind] ?? { hits: [0], lead: 0, follow: atkClip?.duration ?? 0, speed: 1 };
  let hitIdx = 0;
  let atkLeft = 0;          // เวลาจริงที่ท่าโจมตีเหลือ (โหมดเล่นครั้งเดียว)
  let aiming = false;       // โหมดเล็งค้าง: กำลังยกแขน/เล็งอยู่
  let sinceAttack = 99;
  let wasMoving = false;
  let dying = false;        // เล่นท่าตายอยู่/ค้างท่าตาย
  let reviving = false;     // เล่นท่าตายย้อนกลับ

  const backToWalk = (moving: boolean): void => {
    if (!walk || !atk) return;
    walk.reset(); walk.time = 0; walk.timeScale = moving ? 1 : 0; walk.play();
    walk.crossFadeFrom(atk, 0.25, false);
  };

  return {
    attack() {
      if (!atk) return;
      sinceAttack = 0;
      const hit = cfg.hits[hitIdx % cfg.hits.length];
      hitIdx++;
      const start = Math.max(0, hit - cfg.lead);
      atk.reset();
      atk.paused = false;
      atk.time = start;
      atk.timeScale = cfg.speed;
      atk.setEffectiveWeight(1);
      atk.play();
      if (walk && !aiming) atk.crossFadeFrom(walk, 0.08, false);   // เล็งค้างอยู่แล้วไม่ต้องเกลี่ยจากท่าเดิน
      atkLeft = (hit - start + cfg.follow) / cfg.speed;
      aiming = !!cfg.hold;
    },
    die() {
      if (!death) return false;
      dying = true; reviving = false; aiming = false; atkLeft = 0;
      death.reset();
      death.timeScale = 1;
      death.setEffectiveWeight(1);
      death.play();
      for (const a of [walk, atk]) if (a?.isRunning() || a?.paused) death.crossFadeFrom(a, 0.12, false);
      return true;
    },
    revive(seconds) {
      if (!death || !dying) return;
      reviving = true;
      death.paused = false;
      death.enabled = true;
      death.timeScale = -Math.max(0.05, death.time) / Math.max(0.1, seconds);
      death.play();
    },
    update(dt, moving, active) {
      if (dying) {
        mixer.update(dt);
        if (reviving && death && death.time <= 1e-3) {
          // ยืนขึ้นแล้ว: กลับท่ายืน
          dying = false; reviving = false;
          death.stop();
          if (walk) { walk.reset(); walk.time = 0; walk.timeScale = 0; walk.setEffectiveWeight(1); walk.play(); }
          mixer.update(0);
        }
        return;
      }
      if (!active) return;
      sinceAttack += dt;
      if (aiming) {
        // ถึงจังหวะเล็งแล้วค้างไว้ · เดินหรือไม่ได้ยิงนานแล้ว = ลดแขนกลับท่าเดิน
        if (atkLeft > 0) { atkLeft -= dt; if (atkLeft <= 0 && atk) atk.paused = true; }
        if (moving || sinceAttack > HOLD_RELEASE) { aiming = false; atkLeft = 0; if (atk) atk.paused = false; backToWalk(moving); }
      } else if (atkLeft > 0) {
        atkLeft -= dt;
        if (atkLeft <= 0) backToWalk(moving);
      } else if (walk) {
        if (moving && !wasMoving) walk.timeScale = 1;
        if (!moving && wasMoving) { walk.timeScale = 0; walk.time = 0; }
      }
      wasMoving = moving;
      mixer.update(dt);
    },
  };
}

/** ย่อให้สูงเท่ารูปทรงพื้นฐาน วางฐานกลางที่ (0,0,0) แปลงวัสดุเป็น Lambert */
function prepareGlb(kind: UnitKind, scene: THREE.Object3D, clips: THREE.AnimationClip[] = []): UnitAsset {
  for (const c of clips) lockRootMotion(c);
  const height = PRIMITIVE_HEIGHT[kind];
  const box = new THREE.Box3().setFromObject(scene, true);
  const s = height / Math.max(1e-6, box.max.y - box.min.y);
  const fit = new THREE.Group();
  fit.scale.setScalar(s);
  fit.position.set(-((box.min.x + box.max.x) / 2) * s, -box.min.y * s, -((box.min.z + box.max.z) / 2) * s);
  fit.add(scene);
  const template = new THREE.Group();
  template.add(fit);
  let triangles = 0;
  template.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) mesh.frustumCulled = false;   // กล่องขอบตอน T-pose ไม่ตรงท่าจริง
    const g = mesh.geometry;
    triangles += (g.index ? g.index.count : g.attributes.position.count) / 3;
    const conv = (m: THREE.Material): THREE.MeshLambertMaterial => {
      const src = m as THREE.MeshStandardMaterial;
      const l = new THREE.MeshLambertMaterial({ color: src.color ?? 0xffffff, map: src.map ?? null });
      l.name = m.name;
      return l;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(conv) : conv(mesh.material);
  });
  template.updateMatrixWorld(true);
  return { template, height, tint: null, triangles: Math.round(triangles), clips };
}

/** ขยายภาพหุ่นให้อ่านง่าย ไม่มีผลกับ sim */
export const VISUAL_SCALE = 1.3;

export type EyeLook = 'blue' | 'red';

export interface UnitModel {
  root: THREE.Group;          // วางที่ตำแหน่งหุ่น หมุนหันหน้า/ล้ม scale = VISUAL_SCALE
  body: THREE.Group;          // ส่วนที่เด้ง เอียง พุ่ง (ลูกของ root)
  height: number;             // ความสูงรวม (คูณ scale แล้ว) ใช้วางหลอดเลือด
  eyeMat: THREE.MeshLambertMaterial;
  paintMats: THREE.MeshLambertMaterial[];
  symbolCircle: THREE.Object3D;
  symbolTriangle: THREE.Object3D;
  rotors: THREE.Object3D[];
  arms: THREE.Object3D[];
  setEyes(look: EyeLook, intensity?: number): void;
  setSymbol(look: EyeLook): void;
  /** ท่าจากคลิปในไฟล์ .glb (มีเฉพาะโมเดลที่ใส่โครงกระดูกแล้ว) */
  anim?: UnitAnim;
  // ---- ส่วนเพิ่ม (ไม่อยู่ในสัญญาเดิม) ----
  kind: UnitKind;
  source: 'gltf' | 'primitive';
  triangles: number;
  /** คืนวัสดุของตัวนี้ (geometry ใช้ร่วมกัน ไม่ dispose) */
  dispose(): void;
}

// ---------- สี ----------
export const TEAM_BODY = ['#4f9cf0', '#e2564f'] as const;
export const EYE_COLOR: Record<EyeLook, string> = { blue: '#6fe3ff', red: '#ff3b30' };
export const EYE_INTENSITY = 1.6;
const DARK = '#3b4150';
const LIGHT = '#e9edf2';
const EYE_BASE = '#1b1f27';

export const teamLook = (team: Team): EyeLook => (team === 0 ? 'blue' : 'red');

// ---------- ตารางรูปร่าง (หน่วยก่อนคูณ scale) ----------
export const PRIMITIVE_HEIGHT: Record<UnitKind, number> = {
  puncher: 1.25, shield: 1.35, gunner: 1.85, drone: 0.6, giant: 2.7, boss: 3.6,
};
const SYMBOL_SPOT: Record<UnitKind, { x: number; y: number; z: number; s: number }> = {
  puncher: { x: 0, y: 0.6, z: 0.235, s: 1 },
  shield: { x: 0, y: 0.62, z: 0.53, s: 1.5 },
  gunner: { x: 0, y: 0.82, z: 0.185, s: 1 },
  drone: { x: 0, y: 0.245, z: 0, s: 1.3 },
  giant: { x: 0, y: 1.45, z: 0.53, s: 2.2 },
  boss: { x: 0, y: 1.9, z: 0.6, s: 2.6 },
};

// ---------- cache geometry และวัสดุที่ใช้ร่วม ----------
const geoCache = new Map<string, THREE.BufferGeometry>();
function cachedGeo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geoCache.get(key);
  if (!g) { g = make(); geoCache.set(key, g); }
  return g;
}
const r3 = (n: number) => n.toFixed(3);
function rbox(w: number, h: number, d: number): THREE.BufferGeometry {
  return cachedGeo(`box:${r3(w)}:${r3(h)}:${r3(d)}`,
    () => new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.2));
}
function cyl(rt: number, rb: number, h: number, seg = 20): THREE.BufferGeometry {
  return cachedGeo(`cyl:${r3(rt)}:${r3(rb)}:${r3(h)}:${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg));
}
function sphere(r: number, bottomHalf = false): THREE.BufferGeometry {
  return cachedGeo(`sph:${r3(r)}:${bottomHalf}`, () => bottomHalf
    ? new THREE.SphereGeometry(r, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2)
    : new THREE.SphereGeometry(r, 14, 10));
}
const ringGeo = () => cachedGeo('sym:ring', () => new THREE.TorusGeometry(0.1, 0.032, 8, 24));
const triGeo = () => cachedGeo('sym:tri', () => new THREE.CircleGeometry(0.14, 3));

let symbolMat: THREE.MeshLambertMaterial | null = null;
function getSymbolMat(): THREE.MeshLambertMaterial {
  symbolMat ??= new THREE.MeshLambertMaterial({ color: '#f4f6fa', emissive: '#666666', side: THREE.DoubleSide });
  return symbolMat;
}

function lambert(color: string, emissive?: string, intensity = 1): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ color });
  if (emissive) { m.emissive.set(emissive); m.emissiveIntensity = intensity; }
  return m;
}
function rememberEmissive(m: THREE.MeshLambertMaterial): void {
  m.userData.baseEmissive = m.emissive.clone();
  m.userData.baseEmissiveIntensity = m.emissiveIntensity;
}

// ---------- ชิ้นส่วนร่วม ----------
interface Parts {
  body: THREE.Group;
  eyeMat: THREE.MeshLambertMaterial;
  paintMats: THREE.MeshLambertMaterial[];
  circle: THREE.Object3D;
  triangle: THREE.Object3D;
  rotors: THREE.Object3D[];
  arms: THREE.Object3D[];
  outline?: THREE.ShaderMaterial;
}

function addSymbol(parent: THREE.Object3D, x: number, y: number, z: number, s: number, flat: boolean):
  { circle: THREE.Object3D; triangle: THREE.Object3D } {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.scale.setScalar(s);
  if (flat) g.rotation.x = -Math.PI / 2;
  const circle = new THREE.Mesh(ringGeo(), getSymbolMat());
  circle.position.z = 0.02; // ไม่ให้วงแหวนจมครึ่งวง
  const triangle = new THREE.Mesh(triGeo(), getSymbolMat());
  triangle.rotation.z = Math.PI / 2; // ปลายชี้ขึ้น
  triangle.position.z = 0.006;
  g.add(circle, triangle);
  parent.add(g);
  return { circle, triangle };
}

function finishModel(kind: UnitKind, team: Team, root: THREE.Group, p: Parts, heightUnscaled: number,
  source: 'gltf' | 'primitive', triangles: number): UnitModel {
  root.scale.setScalar(VISUAL_SCALE);
  for (const m of p.paintMats) rememberEmissive(m);
  const model: UnitModel = {
    root, body: p.body, height: heightUnscaled * VISUAL_SCALE,
    eyeMat: p.eyeMat, paintMats: p.paintMats,
    symbolCircle: p.circle, symbolTriangle: p.triangle,
    rotors: p.rotors, arms: p.arms,
    kind, source, triangles,
    setEyes(look, intensity = EYE_INTENSITY) {
      p.eyeMat.emissive.set(EYE_COLOR[look]);
      p.eyeMat.emissiveIntensity = intensity;
      p.outline?.uniforms.uColor.value.set(OUTLINE_COLOR[look]);   // ตอนเปลี่ยนฝั่ง ขอบเปลี่ยนสีตามตา
    },
    setSymbol(look) {
      p.circle.visible = look === 'blue';
      p.triangle.visible = look === 'red';
    },
    dispose() {
      p.eyeMat.dispose();
      p.outline?.dispose();
      for (const m of p.paintMats) m.dispose();
      root.traverse((o) => { if (o.userData.ownGeometry) (o as THREE.Mesh).geometry.dispose(); });
    },
  };
  model.setEyes(teamLook(team));
  model.setSymbol(teamLook(team));
  return model;
}

// ---------- ขั้น A: หุ่นจากรูปทรงพื้นฐาน ----------
class Kit {
  readonly paint: THREE.MeshLambertMaterial;
  readonly accent = lambert(DARK);
  readonly light = lambert(LIGHT);
  readonly eye = lambert(EYE_BASE, EYE_COLOR.blue, EYE_INTENSITY);
  readonly body = new THREE.Group();
  tris = 0;
  constructor(team: Team) { this.paint = lambert(TEAM_BODY[team]); }

  mesh(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    this.tris += geo.index ? geo.index.count / 3 : geo.attributes.position.count / 3;
    return m;
  }
  box(parent: THREE.Object3D, w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
    return this.mesh(parent, rbox(w, h, d), mat, x, y, z);
  }
  pivot(parent: THREE.Object3D, x: number, y: number, z: number): THREE.Group {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  }
}

type Build = (k: Kit) => { arms: THREE.Object3D[]; rotors: THREE.Object3D[]; symbolParent?: THREE.Object3D; symbolLocal?: THREE.Vector3 };

const BUILDERS: Record<UnitKind, Build> = {
  // นักต่อย: ป้อม ขาสั้น กำปั้นใหญ่สองข้าง
  puncher(k) {
    const b = k.body;
    for (const s of [1, -1]) k.box(b, 0.2, 0.32, 0.24, k.accent, s * 0.16, 0.16, 0);
    k.box(b, 0.62, 0.55, 0.46, k.paint, 0, 0.55, 0);
    k.box(b, 0.64, 0.08, 0.48, k.accent, 0, 0.32, 0);
    k.box(b, 0.44, 0.34, 0.4, k.paint, 0, 1.0, 0);
    k.box(b, 0.36, 0.085, 0.05, k.eye, 0, 1.02, 0.2);
    k.box(b, 0.1, 0.1, 0.1, k.accent, 0, 1.2, -0.04);
    const arms: THREE.Object3D[] = [];
    for (const s of [1, -1]) { // +x = ซ้ายของหุ่น (หันหน้า +z)
      const arm = k.pivot(b, s * 0.42, 0.72, 0);
      k.box(arm, 0.14, 0.22, 0.16, k.accent, 0, -0.04, 0);
      k.box(arm, 0.3, 0.3, 0.3, k.light, s * 0.05, -0.1, 0.16);
      arms.push(arm);
    }
    return { arms, rotors: [] };
  },
  // โล่: ตัวเตี้ยกว้าง แผ่นโล่ใหญ่สีเข้มคาดแถบสีทีม
  shield(k) {
    const b = k.body;
    for (const s of [1, -1]) k.box(b, 0.24, 0.3, 0.28, k.accent, s * 0.27, 0.15, 0);
    k.box(b, 0.95, 0.7, 0.62, k.paint, 0, 0.62, 0);
    k.box(b, 0.42, 0.28, 0.36, k.paint, 0, 1.17, -0.02);
    k.box(b, 0.34, 0.08, 0.05, k.eye, 0, 1.19, 0.16);
    k.box(b, 0.08, 0.1, 0.08, k.accent, 0, 1.3, -0.06);
    for (const s of [1, -1]) k.box(b, 0.16, 0.16, 0.36, k.accent, s * 0.42, 0.66, 0.3);
    const sh = k.pivot(b, 0, 0.62, 0.45);
    k.box(sh, 1.15, 1.05, 0.12, k.accent, 0, 0, 0);
    for (const y of [0.32, -0.32]) k.box(sh, 1.17, 0.09, 0.05, k.paint, 0, y, 0.05);
    return { arms: [sh], rotors: [], symbolParent: sh, symbolLocal: new THREE.Vector3(0, 0, 0.08) };
  },
  // มือปืน: ผอมสูง ขายาว เสาอากาศมีไฟ ลำกล้องยาวที่แขนขวา
  gunner(k) {
    const b = k.body;
    for (const s of [1, -1]) k.box(b, 0.15, 0.62, 0.17, k.accent, s * 0.12, 0.31, 0);
    k.box(b, 0.44, 0.7, 0.36, k.paint, 0, 0.94, 0);
    k.box(b, 0.12, 0.08, 0.12, k.accent, 0, 1.32, 0);
    k.box(b, 0.34, 0.28, 0.32, k.paint, 0, 1.47, 0);
    k.box(b, 0.3, 0.07, 0.05, k.eye, 0, 1.49, 0.16);
    k.box(b, 0.035, 0.22, 0.035, k.accent, 0.1, 1.7, -0.05);
    k.box(b, 0.075, 0.075, 0.075, k.eye, 0.1, 1.81, -0.05);
    const gun = k.pivot(b, -0.3, 1.2, 0); // ขวาของหุ่น = -x
    k.box(gun, 0.12, 0.3, 0.13, k.accent, 0, -0.1, 0);
    k.box(gun, 0.15, 0.15, 0.28, k.light, 0, -0.24, 0.1);
    k.box(gun, 0.075, 0.075, 0.6, k.accent, 0, -0.22, 0.42);
    const left = k.pivot(b, 0.3, 1.2, 0);
    k.box(left, 0.11, 0.44, 0.12, k.accent, 0, -0.2, 0);
    k.box(left, 0.13, 0.13, 0.13, k.light, 0, -0.44, 0);
    return { arms: [gun, left], rotors: [] };
  },
  // โดรน: จานแบน โดมเข้มใต้ท้อง แขนเฉียงสี่ข้างมีใบพัด ระเบิดห้อย
  drone(k) {
    const b = k.body;
    k.mesh(b, cyl(0.42, 0.48, 0.2), k.paint, 0, 0.14, 0);
    k.mesh(b, sphere(0.27, true), k.accent, 0, 0.04, 0);
    k.mesh(b, cyl(0.03, 0.03, 0.12, 8), k.accent, 0, -0.17, 0);
    k.mesh(b, sphere(0.12), k.accent, 0, -0.32 + 0.12, 0);
    k.mesh(b, cyl(0.125, 0.125, 0.035, 14), k.light, 0, -0.2, 0);
    k.box(b, 0.32, 0.065, 0.06, k.eye, 0, 0.14, 0.455);
    const rotors: THREE.Object3D[] = [];
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + i * Math.PI / 2;
      const dx = Math.sin(a), dz = Math.cos(a);
      const arm = k.box(b, 0.07, 0.05, 0.5, k.accent, dx * 0.36, 0.2, dz * 0.36);
      arm.rotation.y = a;
      k.mesh(b, cyl(0.055, 0.055, 0.09, 10), k.accent, dx * 0.62, 0.23, dz * 0.62);
      const rotor = k.pivot(b, dx * 0.62, 0.29, dz * 0.62);
      k.box(rotor, 0.4, 0.018, 0.065, k.light, 0, 0, 0);
      k.box(rotor, 0.065, 0.018, 0.4, k.light, 0, 0, 0);
      rotors.push(rotor);
    }
    return { arms: [], rotors };
  },
  // ยักษ์: ตัวใหญ่ ไหล่กว้าง หัวเล็กจมไหล่ แขนยาวปลายกำปั้นค้อน
  giant(k) {
    const b = k.body;
    for (const s of [1, -1]) k.box(b, 0.5, 0.7, 0.55, k.accent, s * 0.38, 0.35, 0);
    k.box(b, 1.5, 1.3, 1.05, k.paint, 0, 1.35, 0);
    k.box(b, 1.52, 0.14, 1.07, k.accent, 0, 0.8, 0);
    k.box(b, 1.75, 0.42, 0.95, k.accent, 0, 2.05, -0.02);
    k.box(b, 0.56, 0.46, 0.5, k.paint, 0, 2.32, 0.04);
    k.box(b, 0.44, 0.09, 0.05, k.eye, 0, 2.35, 0.29);
    k.box(b, 0.14, 0.16, 0.36, k.accent, 0, 2.6, 0);
    const arms: THREE.Object3D[] = [];
    for (const s of [1, -1]) {
      const arm = k.pivot(b, s * 1.05, 1.95, 0);
      k.box(arm, 0.38, 1.05, 0.42, k.accent, 0, -0.45, 0);
      k.box(arm, 0.65, 0.65, 0.65, k.light, 0, -1.1, 0.05);
      arms.push(arm);
    }
    return { arms, rotors: [] };
  },
  // บอส: ใช้รูปทรงยักษ์ไปก่อน (ปกติใช้โมเดล boss.glb)
  boss(k) { return BUILDERS.giant(k); },
};

function buildPrimitive(kind: UnitKind, team: Team): UnitModel {
  const k = new Kit(team);
  const root = new THREE.Group();
  root.add(k.body);
  const res = BUILDERS[kind](k);
  const spot = SYMBOL_SPOT[kind];
  const sym = res.symbolParent && res.symbolLocal
    ? addSymbol(res.symbolParent, res.symbolLocal.x, res.symbolLocal.y, res.symbolLocal.z, spot.s, false)
    : addSymbol(k.body, spot.x, spot.y, spot.z, spot.s, kind === 'drone');
  return finishModel(kind, team, root, {
    body: k.body, eyeMat: k.eye, paintMats: [k.paint, k.accent, k.light],
    circle: sym.circle, triangle: sym.triangle, rotors: res.rotors, arms: res.arms,
  }, PRIMITIVE_HEIGHT[kind], 'primitive', Math.round(k.tris));
}

// ---------- ขั้น B: โมเดลจริงจาก glTF ----------

const warnedTint = new Set<string>();

function isUnder(o: THREE.Object3D, ancestors: THREE.Object3D[]): boolean {
  for (let p = o.parent; p; p = p.parent) if (ancestors.includes(p)) return true;
  return false;
}
/** โหนดที่ชื่อขึ้นต้นด้วย prefix (ไม่สนตัวพิมพ์) เอาเฉพาะตัวบนสุด ไม่เอาลูกของตัวที่เจอแล้ว */
function findNodes(root: THREE.Object3D, prefix: string): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (o !== root && o.name.toLowerCase().startsWith(prefix) && !isUnder(o, out)) out.push(o);
  });
  return out;
}

function buildFromAsset(kind: UnitKind, team: Team, asset: UnitAsset): UnitModel {
  const inst = skeletonClone(asset.template);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // clone วัสดุทุกชิ้น (แต่ละตัวต้องกะพริบแยกกัน) วัสดุที่ใช้ร่วมในโมเดลเดียวกันยังใช้ร่วมกัน
  const clones = new Map<THREE.Material, THREE.MeshLambertMaterial>();
  const cl = (m: THREE.Material): THREE.MeshLambertMaterial => {
    let c = clones.get(m);
    if (!c) { c = (m as THREE.MeshLambertMaterial).clone(); clones.set(m, c); }
    return c;
  };
  inst.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(cl) : cl(mesh.material);
  });

  // Body: ใช้เป็นส่วนเด้ง ถ้าไม่มี ห่อทั้งโมเดล
  const bodyNode = findNodes(inst, 'body')[0];
  if (bodyNode) {
    root.add(inst);
    root.updateMatrixWorld(true);
    body.attach(bodyNode);
  } else {
    body.add(inst);
  }
  root.updateMatrixWorld(true);

  // แขน: ปืน/โล่ก่อน แล้ว L, R · ใบพัด
  const arms = [...findNodes(root, 'shield'), ...findNodes(root, 'gun'), ...findNodes(root, 'arm_l'), ...findNodes(root, 'arm_r')];
  for (const a of arms) if (!isUnder(a, [body])) body.attach(a);
  const rotors = findNodes(root, 'rotor');
  for (const r of rotors) if (!isUnder(r, [body])) body.attach(r);

  // ตา: โหนด Eye* หรือวัสดุ Eye*
  const eyeSet = new Set<THREE.MeshLambertMaterial>();
  for (const n of findNodes(root, 'eye')) {
    n.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) for (const m of ([] as THREE.Material[]).concat(mesh.material)) eyeSet.add(m as THREE.MeshLambertMaterial);
    });
  }
  for (const m of clones.values()) if (m.name.toLowerCase().startsWith('eye')) eyeSet.add(m);

  let eyeMat: THREE.MeshLambertMaterial;
  if (eyeSet.size > 0) {
    eyeMat = [...eyeSet][0];
    // ให้ทุกชิ้นที่เป็นตาใช้วัสดุเดียวกัน จะได้เปลี่ยนสีพร้อมกัน
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (Array.isArray(mesh.material)) mesh.material = mesh.material.map((m) => (eyeSet.has(m as THREE.MeshLambertMaterial) ? eyeMat : m));
      else if (eyeSet.has(mesh.material as THREE.MeshLambertMaterial)) mesh.material = eyeMat;
    });
  } else {
    // ไม่มีตาในโมเดล: ใช้ตาเดิมของโมเดล ไม่เพิ่มแถบ (สีทีมดูจากเส้นขอบแทน)
    eyeMat = lambert(EYE_BASE, EYE_COLOR.blue, EYE_INTENSITY);
  }

  // ย้อมสีทีม
  const paintMats: THREE.MeshLambertMaterial[] = [];
  let tinted = 0;
  const tint = asset.tint?.toLowerCase();
  for (const m of new Set(clones.values())) {
    if (eyeSet.has(m)) continue;
    if (tint && m.name.toLowerCase() === tint) { m.color.set(TEAM_BODY[team]); tinted++; }
    paintMats.push(m);
  }
  if (tint && tinted === 0 && !warnedTint.has(kind)) {
    warnedTint.add(kind);
    console.warn(`[assets] ${kind}: ไม่พบวัสดุชื่อ "${asset.tint}" สีทีมจะไม่ขึ้น`);
  }

  // ไม่ใส่สัญลักษณ์วงกลม/สามเหลี่ยมบนโมเดล .glb (สีทีมดูจากเส้นขอบ)
  const sym = { circle: new THREE.Object3D(), triangle: new THREE.Object3D() };

  const outline = outlineMaterial(teamLook(team));
  addOutline(inst, outline);

  const model = finishModel(kind, team, root, {
    body, eyeMat, paintMats, circle: sym.circle, triangle: sym.triangle, rotors, arms, outline,
  }, asset.height, 'gltf', asset.triangles);
  model.anim = makeAnim(kind, inst, asset.clips);
  return model;
}

/** สร้างภาพหุ่น 1 ตัว: ใช้โมเดลจริงถ้ามีใน cache ไม่งั้นใช้รูปทรงพื้นฐาน */
export function createUnitModel(kind: UnitKind, team: Team): UnitModel {
  const asset = getUnitAsset(kind, team);
  if (asset) {
    try {
      return buildFromAsset(kind, team, asset);
    } catch (e) {
      console.warn(`[assets] ${kind}: แปลงโมเดลไม่สำเร็จ ใช้รูปทรงพื้นฐานแทน`, e);
    }
  }
  return buildPrimitive(kind, team);
}

/**
 * รูปการ์ด 160×160 พื้นโปร่ง คืน data URL ต่อชนิด
 * วาดด้วย renderer หลักลง render target (ไม่สร้าง WebGL context ที่สอง —
 * การสร้าง/ทำลาย context เพิ่มทำให้การ์ดจอบางเครื่องเสีย texture ของฉากหลัก)
 */
export function renderThumbnails(kinds: UnitKind[], renderer: THREE.WebGLRenderer): Record<string, string> {
  const out: Record<string, string> = {};
  const S = 160;
  const rt = new THREE.WebGLRenderTarget(S, S, { samples: 4 });
  rt.texture.colorSpace = THREE.SRGBColorSpace;
  const pixels = new Uint8Array(S * S * 4);
  const canvas = document.createElement('canvas');
  canvas.width = S; canvas.height = S;
  const ctx2d = canvas.getContext('2d');

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#ffffff', '#8a93a6', 2.2));
  const sun = new THREE.DirectionalLight('#ffffff', 2.2);
  sun.position.set(3, 5, 4);
  scene.add(sun);
  const fov = 30;
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.01, 100);
  const dir = new THREE.Vector3(0.35, 0.35, 1).normalize();

  const prevTarget = renderer.getRenderTarget();
  const prevClear = renderer.getClearColor(new THREE.Color());
  const prevAlpha = renderer.getClearAlpha();
  renderer.setClearColor(0x000000, 0);
  try {
    for (const kind of kinds) {
      const m = createUnitModel(kind, 0);
      m.root.rotation.y = 0.55;
      scene.add(m.root);
      m.root.updateMatrixWorld(true);
      const sphere = new THREE.Box3().setFromObject(m.root).getBoundingSphere(new THREE.Sphere());
      const dist = (sphere.radius / Math.sin(THREE.MathUtils.degToRad(fov / 2))) * 0.92;
      camera.position.copy(sphere.center).addScaledVector(dir, dist);
      camera.near = dist / 100;
      camera.far = dist * 10;
      camera.updateProjectionMatrix();
      camera.lookAt(sphere.center);
      renderer.setRenderTarget(rt);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.readRenderTargetPixels(rt, 0, 0, S, S, pixels);
      if (ctx2d) {
        const img = ctx2d.createImageData(S, S);
        for (let y = 0; y < S; y++) {              // render target กลับหัว: พลิกแนวตั้ง
          img.data.set(pixels.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), y * S * 4);
        }
        ctx2d.putImageData(img, 0, 0);
        out[kind] = canvas.toDataURL('image/png');
      } else {
        out[kind] = '';
      }
      scene.remove(m.root);
      m.dispose();
    }
  } catch (e) {
    console.warn('[thumbnails] วาดรูปการ์ดไม่สำเร็จ', e);
    for (const k of kinds) out[k] ??= '';
  } finally {
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevClear, prevAlpha);
    rt.dispose();
  }
  return out;
}
