// สร้างภาพหุ่น: รูปทรงพื้นฐานของ Three.js หรือไฟล์ .glb (ดู GLB_FILES ด้านล่าง)
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import type { UnitKind } from '../config';
import type { Team } from '../sim/battle';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// ---------- เปลี่ยนเป็นไฟล์ .glb: แก้แค่ตรงนี้ ----------
// วางไฟล์ไว้ใน public/models/ แล้วใส่ชื่อไฟล์ เช่น { puncher: 'puncher.glb' }
// ชนิดที่ไม่ได้ใส่ใช้รูปทรงพื้นฐาน · ทั้งตัวถูกย้อมสีทีม (ฟ้า/แดง) ทับลายผิวของโมเดล
const GLB_FILES: Partial<Record<UnitKind, string>> = {
  puncher: 'puncher.glb', shield: 'shield.glb', gunner: 'gunner.glb', drone: 'drone.glb', giant: 'giant.glb',
};

interface UnitAsset { template: THREE.Group; height: number; tint: string | null; triangles: number }
const glbCache = new Map<UnitKind, UnitAsset>();
/** ลายผิวโมเดลเป็นโลหะเทาเข้ม คูณสีทีมเพิ่มให้ไม่มืดเกินไป */
const GLB_TINT_BOOST = 2.4;
const GLB_GLOW = 0.22;

/** โหลดไฟล์ใน GLB_FILES (ไม่มีไฟล์ = ไม่ทำอะไร) ไฟล์ที่โหลดไม่ได้ใช้รูปทรงพื้นฐานแทน */
export async function loadUnitModels(): Promise<void> {
  const loader = new GLTFLoader();
  await Promise.all((Object.entries(GLB_FILES) as [UnitKind, string][]).map(async ([kind, file]) => {
    try {
      const gltf = await loader.loadAsync(import.meta.env.BASE_URL + 'models/' + file);
      glbCache.set(kind, prepareGlb(kind, gltf.scene));
    } catch (e) {
      console.warn(`${kind}: โหลด ${file} ไม่ได้ ใช้รูปทรงพื้นฐานแทน`, e);
    }
  }));
}
function getUnitAsset(kind: UnitKind, _team: Team): UnitAsset | null { return glbCache.get(kind) ?? null; }

/** ย่อให้สูงเท่ารูปทรงพื้นฐาน วางฐานกลางที่ (0,0,0) แปลงวัสดุเป็น Lambert */
function prepareGlb(kind: UnitKind, scene: THREE.Object3D): UnitAsset {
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
  return { template, height, tint: '*', triangles: Math.round(triangles) };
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
  puncher: 1.25, shield: 1.35, gunner: 1.85, drone: 0.6, giant: 2.7,
};
const SYMBOL_SPOT: Record<UnitKind, { x: number; y: number; z: number; s: number }> = {
  puncher: { x: 0, y: 0.6, z: 0.235, s: 1 },
  shield: { x: 0, y: 0.62, z: 0.53, s: 1.5 },
  gunner: { x: 0, y: 0.82, z: 0.185, s: 1 },
  drone: { x: 0, y: 0.245, z: 0, s: 1.3 },
  giant: { x: 0, y: 1.45, z: 0.53, s: 2.2 },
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
    },
    setSymbol(look) {
      p.circle.visible = look === 'blue';
      p.triangle.visible = look === 'red';
    },
    dispose() {
      p.eyeMat.dispose();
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
interface Anchors { eyeY: number; eyeZ: number; eyeW: number; eyeH: number; sym: THREE.Vector3; symFlat: boolean }

const raycaster = new THREE.Raycaster();
function castZ(obj: THREE.Object3D, x: number, y: number, fromZ: number): number | null {
  raycaster.set(new THREE.Vector3(x, y, fromZ), new THREE.Vector3(0, 0, -1));
  const hit = raycaster.intersectObject(obj, true)[0];
  return hit ? hit.point.z : null;
}

/** หาจุดวางแถบตาและสัญลักษณ์บนผิวโมเดล (ทำครั้งเดียวต่อ template) */
function anchorsFor(kind: UnitKind, asset: UnitAsset): Anchors {
  const cached = asset.template.userData.anchors as Anchors | undefined;
  if (cached) return cached;
  const t = asset.template;
  t.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(t);
  const size = box.getSize(new THREE.Vector3());
  const h = asset.height;
  const eyeY = h * (kind === 'drone' ? 0.45 : 0.82);
  const front = box.max.z + 1;
  const eyeZ = (castZ(t, 0, eyeY, front) ?? box.max.z) + 0.02;
  const eyeW = THREE.MathUtils.clamp(size.x * 0.32, 0.18, 0.6);
  const eyeH = THREE.MathUtils.clamp(h * 0.065, 0.05, 0.14);
  const spot = SYMBOL_SPOT[kind];
  let sym: THREE.Vector3;
  const symFlat = kind === 'drone';
  if (symFlat) {
    raycaster.set(new THREE.Vector3(0, box.max.y + 1, 0), new THREE.Vector3(0, -1, 0));
    const hit = raycaster.intersectObject(t, true)[0];
    sym = new THREE.Vector3(0, (hit ? hit.point.y : box.max.y) + 0.01, 0);
  } else {
    const y = spot.y * (h / PRIMITIVE_HEIGHT[kind]);
    sym = new THREE.Vector3(0, y, (castZ(t, 0, y, front) ?? box.max.z) + 0.005);
  }
  const a: Anchors = { eyeY, eyeZ, eyeW, eyeH, sym, symFlat };
  t.userData.anchors = a;
  return a;
}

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
  const anchors = anchorsFor(kind, asset);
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
    // ไม่มีตาในโมเดล: สร้างแถบ visor ให้ (ฉากเปลี่ยนตาต้องเห็นเสมอ)
    eyeMat = lambert(EYE_BASE, EYE_COLOR.blue, EYE_INTENSITY);
    const visor = new THREE.Mesh(rbox(anchors.eyeW, anchors.eyeH, 0.05), eyeMat);
    visor.position.set(0, anchors.eyeY, anchors.eyeZ);
    body.add(visor);
  }

  // ย้อมสีทีม
  const paintMats: THREE.MeshLambertMaterial[] = [];
  let tinted = 0;
  const tint = asset.tint?.toLowerCase();
  for (const m of new Set(clones.values())) {
    if (eyeSet.has(m)) continue;
    if (tint && (tint === '*' || m.name.toLowerCase() === tint)) {
      m.color.set(TEAM_BODY[team]).multiplyScalar(GLB_TINT_BOOST);
      m.emissive.set(TEAM_BODY[team]).multiplyScalar(GLB_GLOW);   // ให้เห็นสีทีมในด่านมืด
      tinted++;
    }
    paintMats.push(m);
  }
  if (tint && tinted === 0 && !warnedTint.has(kind)) {
    warnedTint.add(kind);
    console.warn(`[assets] ${kind}: ไม่พบวัสดุชื่อ "${asset.tint}" สีทีมจะไม่ขึ้น`);
  }

  // สัญลักษณ์ทีม
  const symNode = findNodes(root, 'symbol')[0];
  const spot = SYMBOL_SPOT[kind];
  const symScale = spot.s * Math.max(0.6, asset.height / PRIMITIVE_HEIGHT[kind]);
  let sym;
  if (symNode) {
    const p = symNode.getWorldPosition(new THREE.Vector3());
    sym = addSymbol(body, p.x, p.y, p.z, symScale, anchors.symFlat);
  } else {
    sym = addSymbol(body, anchors.sym.x, anchors.sym.y, anchors.sym.z, symScale, anchors.symFlat);
  }

  return finishModel(kind, team, root, {
    body, eyeMat, paintMats, circle: sym.circle, triangle: sym.triangle, rotors, arms,
  }, asset.height, 'gltf', asset.triangles);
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

/** รูปการ์ด 160×160 พื้นโปร่ง (เรียกหลัง preloadUnitAssets) คืน data URL ต่อชนิด */
export function renderThumbnails(kinds: UnitKind[]): Record<string, string> {
  const out: Record<string, string> = {};
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  } catch (e) {
    console.warn('[thumbnails] สร้าง renderer ไม่ได้', e);
    for (const k of kinds) out[k] = '';
    return out;
  }
  renderer.setPixelRatio(1);
  renderer.setSize(160, 160, false);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#ffffff', '#8a93a6', 2.2));
  const sun = new THREE.DirectionalLight('#ffffff', 2.2);
  sun.position.set(3, 5, 4);
  scene.add(sun);
  const fov = 30;
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.01, 100);
  const dir = new THREE.Vector3(0.35, 0.35, 1).normalize();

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
    renderer.render(scene, camera);
    out[kind] = renderer.domElement.toDataURL('image/png');
    scene.remove(m.root);
    m.dispose();
  }
  renderer.dispose();
  renderer.forceContextLoss();
  return out;
}
