// เครื่อง 3: npm run assets:check — ตรวจโมเดลหุ่นใน public/models/ ตาม manifest.json (รันใน Node ไม่ต้องเปิดเบราว์เซอร์)
// ✘ error = exit code 1 ห้าม commit · ⚠ warn = ควรแก้ · ℹ info = แจ้งให้รู้
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO, getBounds, type Document, type Node as GNode } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

type Kind = 'puncher' | 'shield' | 'gunner' | 'drone' | 'giant';
const KINDS: Kind[] = ['puncher', 'shield', 'gunner', 'drone', 'giant'];

// ต้องตรงกับ src/view/assets.ts (UNIT_TRI_BUDGET) และกติกาใน docs/ASSETS.md
const TRI_BUDGET: Record<Kind, number> = { puncher: 15000, shield: 15000, gunner: 15000, drone: 15000, giant: 25000 };
const TEX_MAX: Record<Kind, number> = { puncher: 1024, shield: 1024, gunner: 1024, drone: 1024, giant: 2048 };
// สัดส่วน max(กว้าง, ลึก) / สูง ของหุ่นรูปทรงพื้นฐานขั้น A
const PRIMITIVE_RATIO: Record<Kind, number> = { puncher: 0.99, shield: 0.87, gunner: 0.49, drone: 2.02, giant: 1.03 };
const MAX_FILE_MB = 3;
const MAX_TOTAL_MB = 20;
const MB = 1024 * 1024;

interface Entry {
  file?: string | null; fileBlue?: string | null; fileRed?: string | null;
  height?: number; rotateY?: number; yOffset?: number; tint?: string | null;
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MODELS = join(ROOT, 'public', 'models');
const UNITS_DIR = join(MODELS, 'units');

let errors = 0;
let warns = 0;
const lines: string[] = [];
const err = (m: string) => { errors++; lines.push(`  ✘ ${m}`); };
const warn = (m: string) => { warns++; lines.push(`  ⚠ ${m}`); };
const info = (m: string) => lines.push(`  ℹ ${m}`);

const posix = (p: string) => p.split(sep).join('/');
function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** ไฟล์ทั้งหมดที่โมเดลนี้ใช้ (glb = ตัวเอง, gltf = ตัวเอง + bin + รูป) */
function resourcesOf(path: string): { files: string[]; missing: string[]; extensionsUsed: string[] } {
  if (path.toLowerCase().endsWith('.glb')) {
    // อ่านส่วน JSON ของ glb เพื่อดู extensionsUsed
    const buf = readFileSync(path);
    let ext: string[] = [];
    try {
      const len = buf.readUInt32LE(12);
      ext = JSON.parse(buf.subarray(20, 20 + len).toString('utf8')).extensionsUsed ?? [];
    } catch { /* ให้ io.read แจ้ง error เอง */ }
    return { files: [path], missing: [], extensionsUsed: ext };
  }
  const json = JSON.parse(readFileSync(path, 'utf8')) as { buffers?: { uri?: string }[]; images?: { uri?: string }[]; extensionsUsed?: string[] };
  const files = [path];
  const missing: string[] = [];
  for (const r of [...(json.buffers ?? []), ...(json.images ?? [])]) {
    if (!r.uri || r.uri.startsWith('data:')) continue;
    const p = join(dirname(path), decodeURIComponent(r.uri));
    if (existsSync(p)) files.push(p); else missing.push(r.uri);
  }
  return { files, missing, extensionsUsed: json.extensionsUsed ?? [] };
}

function countTriangles(doc: Document): number {
  let tris = 0;
  const visit = (n: GNode) => {
    const mesh = n.getMesh();
    if (mesh) {
      for (const p of mesh.listPrimitives()) {
        const count = p.getIndices()?.getCount() ?? p.getAttribute('POSITION')?.getCount() ?? 0;
        const mode = p.getMode();
        if (mode === 4) tris += count / 3;                 // TRIANGLES
        else if (mode === 5 || mode === 6) tris += Math.max(0, count - 2); // STRIP / FAN
      }
    }
    n.listChildren().forEach(visit);
  };
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  scene?.listChildren().forEach(visit);
  return Math.round(tris);
}

interface Row { kind: string; file: string; tris: string; mb: string; tex: string; ratio: string; status: string }

async function checkFile(io: NodeIO, kind: Kind, entry: Entry, rel: string, useTint: boolean, used: Set<string>): Promise<{ row: Row; bytes: number }> {
  const row: Row = { kind, file: rel, tris: '-', mb: '-', tex: '-', ratio: '-', status: '✔' };
  const before = errors;
  const beforeW = warns;
  const path = join(MODELS, rel);
  if (!/\.(glb|gltf)$/i.test(rel)) err(`${kind}: ${rel} ต้องเป็น .glb หรือ .gltf`);
  if (!existsSync(path)) {
    err(`${kind}: ไม่พบไฟล์ public/models/${rel}`);
    row.status = '✘';
    return { row, bytes: 0 };
  }

  const res = resourcesOf(path);
  res.files.forEach((f) => used.add(resolve(f)));
  for (const m of res.missing) err(`${kind}: ${rel} อ้างถึงไฟล์ "${m}" ที่ไม่มี`);
  const bytes = res.files.reduce((s, f) => s + statSync(f).size, 0);
  row.mb = (bytes / MB).toFixed(2);
  if (bytes > MAX_FILE_MB * MB) err(`${kind}: ขนาด ${row.mb} MB เกิน ${MAX_FILE_MB} MB (ลด texture เป็น 1024² หรือลดสามเหลี่ยม)`);

  if (res.extensionsUsed.includes('KHR_draco_mesh_compression')) {
    err(`${kind}: ไฟล์ถูกบีบอัดแบบ Draco ซึ่งเกมไม่รองรับ ให้ส่งออกใหม่โดยปิด Draco (ใช้ Meshopt หรือไม่บีบอัด)`);
  }
  if (res.extensionsUsed.includes('KHR_texture_basisu')) {
    err(`${kind}: ใช้ texture KTX2/Basis ซึ่งเกมไม่รองรับ ให้ใช้ PNG หรือ JPG`);
  }
  if (res.missing.length || errors > before) {
    row.status = '✘';
    return { row, bytes };
  }

  let doc: Document;
  try {
    doc = await io.read(path);
  } catch (e) {
    err(`${kind}: อ่าน ${rel} ไม่ได้ (${e instanceof Error ? e.message : e})`);
    row.status = '✘';
    return { row, bytes };
  }
  const root = doc.getRoot();

  // สามเหลี่ยม
  const tris = countTriangles(doc);
  row.tris = tris.toLocaleString('en-US');
  if (tris === 0) err(`${kind}: ไม่มี mesh ในไฟล์`);
  if (tris > TRI_BUDGET[kind]) err(`${kind}: ${row.tris} สามเหลี่ยม เกินงบ ${TRI_BUDGET[kind].toLocaleString('en-US')} (ตั้ง face limit ใน Tripo หรือ Decimate ใน Blender)`);

  // texture
  let maxTex = 0;
  for (const t of root.listTextures()) {
    const size = t.getSize();
    if (!size) continue;
    maxTex = Math.max(maxTex, size[0], size[1]);
    if (size[0] > TEX_MAX[kind] || size[1] > TEX_MAX[kind]) {
      warn(`${kind}: texture "${t.getName() || t.getURI() || '?'}" ${size[0]}×${size[1]} ใหญ่กว่า ${TEX_MAX[kind]}²`);
    }
  }
  const texCount = root.listTextures().length;
  row.tex = texCount ? `${texCount}× ≤${maxTex}` : 'ไม่มี';

  // สัดส่วนกล่องครอบ (หลังหมุน rotateY ไม่มีผลกับ max(กว้าง,ลึก))
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  if (scene) {
    const b = getBounds(scene);
    const sx = b.max[0] - b.min[0], sy = b.max[1] - b.min[1], sz = b.max[2] - b.min[2];
    if (sy > 0) {
      const ratio = Math.max(sx, sz) / sy;
      row.ratio = ratio.toFixed(2);
      const ref = PRIMITIVE_RATIO[kind];
      if (ratio > ref * 2 || ratio < ref / 2) {
        warn(`${kind}: สัดส่วน กว้าง/สูง = ${row.ratio} ต่างจากหุ่นขั้น A (${ref}) เกิน 2 เท่า อาจหันผิดแกน (โมเดลต้อง Y ขึ้น) ดูใน ?sandbox=units`);
      }
    }
  }

  // วัสดุและโหนด
  const matNames = root.listMaterials().map((m) => m.getName());
  const nodeNames = root.listNodes().map((n) => n.getName());
  const lower = (s: string) => s.toLowerCase();
  if (useTint) {
    const tint = entry.tint ?? 'Paint';
    if (!matNames.some((n) => lower(n) === lower(tint))) {
      warn(`${kind}: ไม่มีวัสดุชื่อ "${tint}" สีทีมจะไม่ขึ้น (วัสดุที่มี: ${matNames.map((n) => `"${n}"`).join(', ') || 'ไม่มีชื่อ'}) แก้ชื่อวัสดุ หรือแก้ "tint" ใน manifest หรือใช้ fileBlue/fileRed`);
    }
  }
  const hasEye = matNames.some((n) => lower(n).startsWith('eye')) || nodeNames.some((n) => lower(n).startsWith('eye'));
  if (!hasEye) info(`${kind}: ไม่มีโหนด/วัสดุ "Eye" เกมจะสร้างแถบตาให้เอง`);
  const parts = ['body', 'arm_l', 'arm_r', 'shield', 'gun', 'rotor'].filter((p) => nodeNames.some((n) => lower(n).startsWith(p)));
  if (parts.length === 0) info(`${kind}: ไม่มีชิ้นแยก (Body/Arm_L/Arm_R/...) ท่าทางจะขยับทั้งตัว ไม่แกว่งแขน`);
  else info(`${kind}: ชิ้นที่ขยับได้: ${parts.join(', ')}`);
  if (root.listAnimations().length) info(`${kind}: มี animation ในไฟล์ (เกมไม่ใช้ จะถูกข้าม)`);
  if (root.listSkins().length) info(`${kind}: มี skin/กระดูก (รองรับ แต่ไม่จำเป็น)`);

  row.status = errors > before ? '✘' : warns > beforeW ? '⚠' : '✔';
  return { row, bytes };
}

async function main(): Promise<void> {
  console.log('ตรวจโมเดลหุ่น (public/models/manifest.json)\n');
  const manifestPath = join(MODELS, 'manifest.json');
  if (!existsSync(manifestPath)) {
    console.log('ℹ ไม่มี public/models/manifest.json — เกมใช้หุ่นรูปทรงพื้นฐานทั้งหมด');
    return;
  }
  let manifest: { units?: Record<string, Entry> };
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch (e) {
    console.log(`✘ manifest.json อ่านไม่ได้: ${e instanceof Error ? e.message : e}`);
    process.exitCode = 1;
    return;
  }

  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  try {
    // ไฟล์ที่บีบอัด meshopt ต้องใช้ตัวถอดรหัส (ถ้าติดตั้งไว้)
    const modName = 'meshoptimizer'; // ไม่บังคับติดตั้ง จึง import ด้วยชื่อในตัวแปร
    const { MeshoptDecoder } = (await import(modName)) as { MeshoptDecoder: { ready: Promise<void> } };
    await MeshoptDecoder.ready;
    io.registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  } catch { /* ไม่มี meshoptimizer: ไฟล์ meshopt จะอ่านไม่ได้และขึ้น ✘ */ }

  const units = manifest.units ?? {};
  for (const k of Object.keys(units)) {
    if (!KINDS.includes(k as Kind)) warn(`manifest มีชนิด "${k}" ที่ไม่รู้จัก (ชนิดที่ใช้ได้: ${KINDS.join(', ')})`);
  }

  const rows: Row[] = [];
  const used = new Set<string>();
  let unitBytes = 0;
  for (const kind of KINDS) {
    const e = units[kind];
    const split = !!(e?.fileBlue || e?.fileRed);
    if (!e || (!e.file && !split)) {
      rows.push({ kind, file: '(ไม่มี)', tris: '-', mb: '-', tex: '-', ratio: '-', status: 'primitive' });
      continue;
    }
    if (e.height !== undefined && !(e.height > 0)) err(`${kind}: "height" ต้องมากกว่า 0`);
    if (split && !(e.fileBlue && e.fileRed)) {
      err(`${kind}: ต้องมีทั้ง "fileBlue" และ "fileRed"`);
      rows.push({ kind, file: e.fileBlue ?? e.fileRed ?? '?', tris: '-', mb: '-', tex: '-', ratio: '-', status: '✘' });
      continue;
    }
    const files = split ? [e.fileBlue!, e.fileRed!] : [e.file!];
    for (const f of files) {
      const r = await checkFile(io, kind, e, f, !split, used);
      if (split) r.row.kind = `${kind} (${f === e.fileBlue ? 'ฟ้า' : 'แดง'})`;
      rows.push(r.row);
      unitBytes += r.bytes;
    }
  }

  // ไฟล์ที่ไม่มีใครใช้ใน units/
  for (const f of walk(UNITS_DIR)) {
    if (!used.has(resolve(f)) && !/(^|[\\/])\.gitkeep$/.test(f)) {
      warn(`public/models/${posix(relative(MODELS, f))} ไม่อยู่ใน manifest (ลบออก หรือเพิ่มใน manifest)`);
    }
  }

  // ขนาดรวมทุกโมเดล (หุ่น + เมือง)
  const allBytes = walk(MODELS).reduce((s, f) => s + statSync(f).size, 0);
  if (allBytes > MAX_TOTAL_MB * MB) err(`ขนาดรวม public/models ${(allBytes / MB).toFixed(2)} MB เกิน ${MAX_TOTAL_MB} MB`);

  // ---- ตารางสรุป ----
  const head: Row = { kind: 'ชนิด', file: 'ไฟล์', tris: 'สามเหลี่ยม', mb: 'MB', tex: 'texture', ratio: 'กว้าง/สูง', status: 'ผล' };
  const cols = Object.keys(head) as (keyof Row)[];
  const width = (s: string) => [...s].filter((c) => !/[ัิ-ฺ็-๎]/.test(c)).length; // สระบน/ล่างไม่กินที่
  const w = cols.map((c) => Math.max(...[head, ...rows].map((r) => width(r[c]))));
  const fmt = (r: Row) => cols.map((c, i) => r[c] + ' '.repeat(w[i] - width(r[c]))).join('  ');
  console.log(fmt(head));
  console.log(w.map((n) => '─'.repeat(n)).join('  '));
  for (const r of rows) console.log(fmt(r));
  console.log(`\nหุ่นรวม ${(unitBytes / MB).toFixed(2)} MB · ทุกโมเดล ${(allBytes / MB).toFixed(2)}/${MAX_TOTAL_MB} MB`);
  if (lines.length) console.log('\n' + lines.join('\n'));

  const missing = rows.filter((r) => r.status === 'primitive').map((r) => r.kind);
  if (missing.length) console.log(`\nℹ ยังไม่มีโมเดล: ${missing.join(', ')} (ใช้หุ่นรูปทรงพื้นฐาน)`);
  console.log(errors ? `\n✘ ไม่ผ่าน: ${errors} error, ${warns} warn — ห้าม commit` : `\n✔ ผ่าน (${warns} warn)`);
  if (errors) process.exitCode = 1;
}

main().catch((e) => {
  console.error('✘ assets:check พัง:', e);
  process.exitCode = 1;
});
