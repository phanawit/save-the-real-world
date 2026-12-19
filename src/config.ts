// ค่าหุ่น ด่าน และสนาม — ตัวเลขทั้งหมดของเกมอยู่ที่นี่ (เริ่มจากสเปก ปรับด้วย npm run balance)
export type UnitKind = 'puncher' | 'shield' | 'gunner' | 'drone' | 'giant' | 'boss';
/** หุ่นที่ผู้เล่นเลือกได้ (บอสเป็นศัตรูอย่างเดียว) */
export const UNIT_KINDS: UnitKind[] = ['puncher', 'shield', 'gunner', 'drone', 'giant'];

export interface UnitStats {
  cost: number; hp: number; damage: number; interval: number; range: number; speed: number;
  radius: number; splash: number; canHitAir: boolean; flying: boolean; knockback: number; knockResist: number;
}

export const UNITS: Record<UnitKind, UnitStats> = {
  puncher: { cost: 1, hp: 100, damage: 5, interval: 0.5, range: 1.2, speed: 3.5, radius: 0.4, splash: 0, canHitAir: false, flying: false, knockback: 1.2, knockResist: 0 },
  shield: { cost: 2, hp: 400, damage: 14, interval: 1.0, range: 1.2, speed: 2.2, radius: 0.6, splash: 0, canHitAir: false, flying: false, knockback: 2.0, knockResist: 0.5 },
  gunner: { cost: 3, hp: 120, damage: 12, interval: 0.5, range: 12, speed: 2.5, radius: 0.4, splash: 0, canHitAir: true, flying: false, knockback: 0.6, knockResist: 0 },
  drone: { cost: 4, hp: 100, damage: 45, interval: 2.0, range: 4, speed: 3.0, radius: 0.5, splash: 2.0, canHitAir: false, flying: true, knockback: 4.0, knockResist: 1 },
  giant: { cost: 6, hp: 900, damage: 80, interval: 2.0, range: 2.4, speed: 1.5, radius: 1.0, splash: 1.8, canHitAir: false, flying: false, knockback: 7.0, knockResist: 0.9 },
  // บอส (ศัตรูอย่างเดียว): 3 ท่าใน BOSS_MOVES · interval = จังหวะออกท่า · damage = หมัด
  boss: { cost: 0, hp: 3200, damage: 70, interval: 1.4, range: 2.6, speed: 1.7, radius: 1.3, splash: 2.2, canHitAir: true, flying: false, knockback: 6.0, knockResist: 1 },
};

/**
 * 3 ท่าของบอส · windup = เวลาง้างก่อนโดน (ตรงกับจังหวะในท่าจากไฟล์) · cooldown = ใช้ซ้ำได้อีกเมื่อไร
 * punch  หมัด: เป้าเดียวบนพื้น กระเด็นไกล (ท่าปกติ)
 * sweep  ฟันแนวนอน: หุ่นบนพื้นทุกตัวในวงโค้งหน้าบอส (ใช้เมื่อมี 2 ตัวขึ้นไปในวง)
 * cleave ฟันแนวตั้ง: คลื่นดาบพุ่งเป็นเส้นตรง โดนทุกตัวในแนว รวมโดรน (ใช้กับโดรน หรือเมื่อเรียงกัน 2 ตัวขึ้นไป)
 */
export type BossMove = 'punch' | 'sweep' | 'cleave';
export const BOSS_MOVES = {
  punch: { windup: 0.35, cooldown: 0, damage: 65, knockback: 9 },
  sweep: { windup: 0.6, cooldown: 4, damage: 50, knockback: 6, radius: 4.2, arc: Math.PI * 2 / 3 },
  cleave: { windup: 0.7, cooldown: 5.5, damage: 100, knockback: 5, length: 7, width: 1.0 },
};

export const SIM = {
  dt: 1 / 60, timeLimit: 45, arenaHalfWidth: 16, arenaHalfLength: 16, droneHeight: 6,
  bulletSpeed: 30, bombFallSpeed: 12, shieldBlockRadius: 1.0, gravity: 22,
  knockFriction: 6, getUpTime: 0.35,
  /** บอสผลักยักษ์ถอยได้นิดหน่อย (ไถลบนพื้น ไม่ลอย): ความเร็ว = แรงท่า × ค่านี้ */
  bossGiantKnock: 0.8, pushStrength: 6, retargetInterval: 0.4,
};

export const PLACE_ZONE = { minX: -15.2, maxX: 15.2, minZ: 2, maxZ: 15.2 };   // เต็มกรอบเส้นประของลาน (±15.5)

/** ตารางวางหุ่น: แบ่งเขตวางเป็นช่อง วางได้ช่องละ 1 ตัว (แถว 0 = ใกล้ศัตรูที่สุด) */
export const PLACE_GRID = { cols: 16, rows: 6 };   // ช่องละประมาณ 1.9 × 2.2 หน่วย
export const CELL_W = (PLACE_ZONE.maxX - PLACE_ZONE.minX) / PLACE_GRID.cols;
export const CELL_D = (PLACE_ZONE.maxZ - PLACE_ZONE.minZ) / PLACE_GRID.rows;

export interface Cell { col: number; row: number }
/** จุดกลางช่อง */
export function cellCenter(col: number, row: number): { x: number; z: number } {
  return { x: PLACE_ZONE.minX + (col + 0.5) * CELL_W, z: PLACE_ZONE.minZ + (row + 0.5) * CELL_D };
}
/** ช่องที่จุดนี้อยู่ นอกเขต = null */
export function cellAt(x: number, z: number): Cell | null {
  const col = Math.floor((x - PLACE_ZONE.minX) / CELL_W);
  const row = Math.floor((z - PLACE_ZONE.minZ) / CELL_D);
  if (col < 0 || col >= PLACE_GRID.cols || row < 0 || row >= PLACE_GRID.rows) return null;
  return { col, row };
}

export type Mood = 'day' | 'evening' | 'night' | 'boss';
export interface EnemySpawn { kind: UnitKind; x: number; z: number }
export interface LevelDef { budget: number; enemies: EnemySpawn[]; mood: Mood; /** ด่านบอส: แผนที่บอส ไม่มีฉากคนสั่ง AI */ boss?: boolean }

export const LEVELS: LevelDef[] = [
  { budget: 5, mood: 'day', enemies: [-4, -2, 0, 2, 4].map((x) => ({ kind: 'puncher' as UnitKind, x, z: -6 })) },
  { budget: 10, mood: 'evening', enemies: [
    { kind: 'shield', x: 0, z: -5 },
    { kind: 'puncher', x: -2.5, z: -5.5 }, { kind: 'puncher', x: 2.5, z: -5.5 }, { kind: 'puncher', x: -4.5, z: -6 },
    { kind: 'gunner', x: -2.5, z: -11 }, { kind: 'gunner', x: 2.5, z: -11 },
  ] },
  { budget: 16, mood: 'night', enemies: [
    { kind: 'giant', x: 0, z: -6 },
    { kind: 'gunner', x: -4, z: -11 }, { kind: 'gunner', x: 4, z: -11 },
    { kind: 'drone', x: -2, z: -13 }, { kind: 'drone', x: 2, z: -13 },
  ] },
  // ด่านบอส (หลังคลิปเปิดตัวบอส)
  { budget: 20, mood: 'boss', boss: true, enemies: [{ kind: 'boss', x: 0, z: -8 }] },
];

// ---------- คลาสหุ่นและค่าพลังแบบขีด (ใช้ในแถบเลือกหุ่น) ----------
export type UnitClass = 'fighter' | 'tank' | 'range';
/** คลาสและหุ่นในแต่ละคลาส เรียงตามที่แสดงในแถบเลือก */
export const UNIT_CLASSES: { id: UnitClass; units: UnitKind[] }[] = [
  { id: 'fighter', units: ['puncher', 'giant'] },
  { id: 'tank', units: ['shield'] },
  { id: 'range', units: ['gunner', 'drone'] },
];
export const CARD_ORDER: UnitKind[] = UNIT_CLASSES.flatMap((c) => c.units);
export const classOf = (k: UnitKind): UnitClass => UNIT_CLASSES.find((c) => c.units.includes(k))!.id;

/**
 * ค่าพลังแบบ 5 ขีด ให้ผู้เล่นเทียบกันง่ายๆ (ตัดสินจากค่าจริงด้านบน)
 * เลือด: puncher 100 · drone 100 · gunner 120 · shield 400 · giant 900
 * โจมตี (ดาเมจต่อวินาที + ระเบิดเป็นวง): puncher 10 · shield 14 · gunner 24 · drone 22.5 วงกว้าง · giant 40 วงกว้าง
 */
export const UNIT_RATING: Record<UnitKind, { hp: number; atk: number }> = {
  puncher: { hp: 1, atk: 1 },
  shield: { hp: 4, atk: 2 },
  gunner: { hp: 2, atk: 3 },
  drone: { hp: 1, atk: 4 },
  giant: { hp: 5, atk: 5 },
  boss: { hp: 5, atk: 5 },
};

// ---------- บัฟ: วางหุ่นชนิดเดียวกันตั้งแต่ BUFF_MIN ตัว หุ่นชนิดนั้นของเราได้บัฟตามคลาส (ศัตรูไม่ได้) ----------
export const BUFF_MIN = 2;
export interface BuffMul { damage: number; hp: number; interval: number }
export const CLASS_BUFF: Record<UnitClass, BuffMul> = {
  fighter: { damage: 1.15, hp: 1, interval: 1 },     // ต่อยแรงขึ้น 15%
  tank: { damage: 1, hp: 1.15, interval: 1 },        // ถึกขึ้น 15%
  range: { damage: 1.15, hp: 1, interval: 1.15 },    // ยิงแรงขึ้น 15% แต่ช้าลง 15%
};

/** จำนวนหุ่นแต่ละชนิดในทีม */
export function kindCounts(kinds: UnitKind[]): Record<UnitKind, number> {
  const n: Record<UnitKind, number> = { puncher: 0, shield: 0, gunner: 0, drone: 0, giant: 0, boss: 0 };
  for (const k of kinds) n[k]++;
  return n;
}

/** ค่าหุ่นหลังบัฟ ถ้ามีหุ่นชนิดเดียวกันครบ BUFF_MIN ในทีม · ไม่ครบ = ค่าเดิม */
export function buffedStats(kind: UnitKind, counts: Record<UnitKind, number>): UnitStats {
  const base = UNITS[kind];
  if (counts[kind] < BUFF_MIN) return base;
  const b = CLASS_BUFF[classOf(kind)];
  return { ...base, damage: base.damage * b.damage, hp: base.hp * b.hp, interval: base.interval * b.interval };
}
