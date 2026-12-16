// เครื่อง 3: โหลด manifest + โมเดล glTF ของหุ่นเก็บใน cache
// กติกา: ห้าม throw ห้ามค้างเกิน 15 วินาที ไฟล์ไหนเสียให้ข้าม (ใช้รูปทรงพื้นฐานแทน)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { UnitKind } from '../config';
import type { Team } from '../sim/battle';

export interface UnitManifestEntry {
  file?: string | null;
  fileBlue?: string | null;
  fileRed?: string | null;
  height?: number;
  rotateY?: number;
  yOffset?: number;
  tint?: string | null;
}
export interface ModelManifest {
  units?: Partial<Record<UnitKind, UnitManifestEntry>>;
  city?: unknown;
}

/** โมเดลที่เตรียมแล้ว: ฐานอยู่ที่ (0,0,0) หันหน้า +z สูงเท่า height (ก่อนคูณ VISUAL_SCALE) */
export interface UnitAsset {
  template: THREE.Group;
  height: number;
  tint: string | null;     // null = ไฟล์แยกสีทีมแล้ว ไม่ต้องย้อม
  triangles: number;
  file: string;
}

/** งบสามเหลี่ยมต่อตัว (เหมือนกับ scripts/check-assets.ts) */
export const UNIT_TRI_BUDGET: Record<UnitKind, number> = {
  puncher: 15000, shield: 15000, gunner: 15000, drone: 15000, giant: 25000,
};
const DEFAULT_HEIGHT: Record<UnitKind, number> = {
  puncher: 1.25, shield: 1.35, gunner: 1.85, drone: 0.6, giant: 2.7,
};
const LOAD_TIMEOUT_MS = 15000;

const cache = new Map<UnitKind, [UnitAsset, UnitAsset]>(); // [ฟ้า, แดง] (ไฟล์เดียวก็ชี้ตัวเดียวกัน)
const failed = new Map<UnitKind, string>();
let useAssets = true;
let preloadPromise: Promise<void> | null = null;

/** โมเดลจริงของชนิดนี้ (หรือ null = ใช้รูปทรงพื้นฐาน) */
export function getUnitAsset(kind: UnitKind, team: Team): UnitAsset | null {
  if (!useAssets) return null;
  const pair = cache.get(kind);
  return pair ? pair[team] : null;
}
/** สลับใช้/ไม่ใช้โมเดลจริง (ไว้เทียบใน sandbox) มีผลกับหุ่นที่สร้างใหม่ */
export function setUseUnitAssets(on: boolean): void { useAssets = on; }
export function isUsingUnitAssets(): boolean { return useAssets; }
export function unitAssetStatus(kind: UnitKind): { state: 'gltf' | 'primitive' | 'failed'; detail: string } {
  const pair = cache.get(kind);
  if (pair) return { state: 'gltf', detail: `${pair[0].file} · ${pair[0].triangles.toLocaleString()} tris` };
  const err = failed.get(kind);
  if (err) return { state: 'failed', detail: err };
  return { state: 'primitive', detail: 'ไม่มีไฟล์ใน manifest' };
}

/** โหลด manifest และโมเดลทั้งหมดขนานกัน ไม่ throw และจบภายใน 15 วินาทีเสมอ เรียกซ้ำได้ */
export function preloadUnitAssets(): Promise<void> {
  preloadPromise ??= (async () => {
    let timedOut = false;
    const work = loadAll(() => timedOut).catch((e) => console.warn('[assets] โหลดล้มเหลว ใช้รูปทรงพื้นฐานทั้งหมด', e));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        timedOut = true;
        console.warn(`[assets] โหลดเกิน ${LOAD_TIMEOUT_MS / 1000} วินาที ข้ามโมเดลที่ยังโหลดไม่เสร็จ`);
        resolve();
      }, LOAD_TIMEOUT_MS);
    });
    await Promise.race([work, timeout]);
    clearTimeout(timer);
  })();
  return preloadPromise;
}

async function loadAll(isTimedOut: () => boolean): Promise<void> {
  const base = import.meta.env.BASE_URL;
  const manifest = await fetchManifest(base + 'models/manifest.json');
  if (!manifest?.units) return;

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);

  const jobs = (Object.entries(manifest.units) as [UnitKind, UnitManifestEntry][]).map(async ([kind, entry]) => {
    if (!(kind in DEFAULT_HEIGHT) || !entry) return;
    const split = !!(entry.fileBlue && entry.fileRed);
    const files = split ? [entry.fileBlue!, entry.fileRed!] : entry.file ? [entry.file] : [];
    if (files.length === 0) return; // file: null = ใช้รูปทรงพื้นฐาน
    try {
      const assets = await Promise.all(files.map(async (f) => {
        const gltf = await loader.loadAsync(base + 'models/' + f);
        return prepare(kind, entry, gltf.scene, f, split);
      }));
      if (isTimedOut()) return;
      cache.set(kind, [assets[0], assets[assets.length - 1]]);
      const budget = UNIT_TRI_BUDGET[kind];
      for (const a of assets) {
        if (a.triangles > budget * 2) {
          console.warn(`[assets] ${kind}: ${a.file} มี ${a.triangles.toLocaleString()} สามเหลี่ยม เกินงบ ×2 (${budget.toLocaleString()}) อาจทำให้เกมช้า`);
        }
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      failed.set(kind, msg);
      console.warn(`[assets] ${kind}: โหลด ${files.join(', ')} ไม่ได้ ใช้รูปทรงพื้นฐานแทน (${msg})`);
    }
  });
  await Promise.all(jobs);
}

async function fetchManifest(url: string): Promise<ModelManifest | null> {
  try {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) return null;
    const json: unknown = await res.json(); // dev server อาจคืน index.html แทน → parse ไม่ผ่าน → null
    return json && typeof json === 'object' ? (json as ModelManifest) : null;
  } catch {
    return null;
  }
}

/** เตรียมโมเดลครั้งเดียว: หมุน ย่อให้สูง height วางฐานกลางที่ (0,0,0) แปลงวัสดุเป็น Lambert เปิดเงา */
function prepare(kind: UnitKind, entry: UnitManifestEntry, scene: THREE.Object3D, file: string, split: boolean): UnitAsset {
  const height = entry.height && entry.height > 0 ? entry.height : DEFAULT_HEIGHT[kind];

  const rot = new THREE.Group();
  rot.rotation.y = entry.rotateY ?? 0;
  rot.add(scene);
  rot.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(rot, true);
  if (box.isEmpty()) throw new Error('ไม่มี mesh ในไฟล์');
  const h = box.max.y - box.min.y;
  const s = h > 1e-6 ? height / h : 1;

  const fit = new THREE.Group();
  fit.scale.setScalar(s);
  fit.position.set(-((box.min.x + box.max.x) / 2) * s, -box.min.y * s + (entry.yOffset ?? 0), -((box.min.z + box.max.z) / 2) * s);
  fit.add(rot);
  const template = new THREE.Group();
  template.name = `unit:${kind}`;
  template.add(fit);

  let triangles = 0;
  const converted = new Map<THREE.Material, THREE.MeshLambertMaterial>();
  template.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    const g = mesh.geometry;
    triangles += (g.index ? g.index.count : g.attributes.position.count) / 3;
    const conv = (m: THREE.Material) => {
      let c = converted.get(m);
      if (!c) { c = toLambert(m); converted.set(m, c); }
      return c;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(conv) : conv(mesh.material);
  });
  for (const old of converted.keys()) old.dispose();
  template.updateMatrixWorld(true);

  return { template, height, tint: split ? null : (entry.tint ?? 'Paint'), triangles: Math.round(triangles), file };
}

function toLambert(src: THREE.Material): THREE.MeshLambertMaterial {
  if (src instanceof THREE.MeshLambertMaterial) return src.clone();
  const s = src as THREE.Material & Partial<Pick<THREE.MeshStandardMaterial,
    'color' | 'map' | 'emissive' | 'emissiveMap' | 'emissiveIntensity' | 'vertexColors' | 'alphaMap'>>;
  const m = new THREE.MeshLambertMaterial();
  m.name = src.name;
  if (s.color) m.color.copy(s.color);
  if (s.map) m.map = s.map;
  if (s.emissive) m.emissive.copy(s.emissive);
  if (s.emissiveMap) m.emissiveMap = s.emissiveMap;
  if (s.emissiveIntensity !== undefined) m.emissiveIntensity = s.emissiveIntensity;
  if (s.alphaMap) m.alphaMap = s.alphaMap;
  m.vertexColors = !!s.vertexColors;
  m.transparent = src.transparent;
  m.opacity = src.opacity;
  m.alphaTest = src.alphaTest;
  m.side = src.side;
  return m;
}
