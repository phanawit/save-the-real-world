// จำลองการสู้ทุกทีมที่เป็นไปได้ของแต่ละด่าน หลาย seed หลายแบบการวาง แล้วเช็กเป้าหมายสมดุลในสเปกข้อ 9
// รัน: npm run balance   (ออกด้วย code 1 ถ้าไม่ผ่านเป้าหมาย)
import { LEVELS, PLACE_GRID, UNITS, UNIT_KINDS, buffedStats, cellCenter, kindCounts, type Cell, type UnitKind } from '../src/config';
import { Battle, makeRng, type SpawnSpec } from '../src/sim/battle';

const SEEDS = [1, 2, 3];
const WIN_GOAL = 0.7;
const quick = process.argv.includes('--quick');

type Team = UnitKind[];
const NAME: Record<UnitKind, string> = { puncher: 'ต่อย', shield: 'โล่', gunner: 'ปืน', drone: 'โดรน', giant: 'ยักษ์', boss: 'บอส' };
const label = (t: Team): string => UNIT_KINDS.map((k) => [k, t.filter((x) => x === k).length] as const)
  .filter(([, n]) => n > 0).map(([k, n]) => `${NAME[k]}×${n}`).join(' ');

/** ทุกทีมที่ใช้งบเกือบเต็ม (เหลือไม่เกิน 1) */
function teams(budget: number): Team[] {
  const out: Team[] = [];
  const rec = (i: number, left: number, cur: Team): void => {
    if (i === UNIT_KINDS.length) { if (left <= 1 && cur.length) out.push([...cur]); return; }
    const k = UNIT_KINDS[i];
    for (let n = 0; n * UNITS[k].cost <= left; n++) {
      for (let j = 0; j < n; j++) cur.push(k);
      rec(i + 1, left - n * UNITS[k].cost, cur);
      for (let j = 0; j < n; j++) cur.pop();
    }
  };
  rec(0, budget, []);
  return out;
}

// วางบนตาราง (ช่องละ 1 ตัว) เหมือนในเกม
const COLS_CENTER_OUT = Array.from({ length: PLACE_GRID.cols }, (_, i) => i)
  .sort((a, b) => Math.abs(a - (PLACE_GRID.cols - 1) / 2) - Math.abs(b - (PLACE_GRID.cols - 1) / 2) || a - b);
const ALL_CELLS: Cell[] = [];
for (let row = 0; row < PLACE_GRID.rows; row++) for (const col of COLS_CENTER_OUT) ALL_CELLS.push({ col, row });
const key = (c: Cell): string => `${c.col},${c.row}`;

/** วางหุ่นตามลำดับช่องที่ให้ ข้ามช่องที่ถูกใช้แล้ว */
function fill(ks: Team, order: Cell[], used: Set<string>): SpawnSpec[] {
  const out: SpawnSpec[] = [];
  let i = 0;
  for (const kind of ks) {
    while (used.has(key(order[i]))) i++;
    const c = order[i++];
    used.add(key(c));
    const p = cellCenter(c.col, c.row);
    out.push({ kind, team: 0, x: p.x, z: p.z });
  }
  return out;
}
const MELEE = (k: UnitKind): boolean => k === 'puncher' || k === 'shield' || k === 'giant';
const BACK_FIRST = [...ALL_CELLS].sort((a, b) => b.row - a.row);
const MID = (PLACE_GRID.cols - 1) / 2;
const BLOB = [...ALL_CELLS].sort((a, b) => Math.hypot(a.col - MID, (a.row - 1) * 1.2) - Math.hypot(b.col - MID, (b.row - 1) * 1.2));

/** แบบการวาง: เรียงแถวหน้า / แบ่งหน้าหลัง / กระจุกกลาง / สุ่มช่อง */
const LAYOUTS: Record<string, (t: Team, seed: number) => SpawnSpec[]> = {
  line: (t) => fill(t, ALL_CELLS, new Set()),
  roles: (t) => {
    const used = new Set<string>();
    return [...fill(t.filter(MELEE), ALL_CELLS, used), ...fill(t.filter((k) => !MELEE(k)), BACK_FIRST, used)];
  },
  cluster: (t) => fill(t, BLOB, new Set()),
  random: (t, seed) => {
    const r = makeRng(seed * 977);
    const order = [...ALL_CELLS];
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    return fill(t, order, new Set());
  },
};

/** บัฟคลาสแบบเดียวกับในเกม (เฉพาะทีมเรา) */
function withBuffs(spawns: SpawnSpec[]): SpawnSpec[] {
  const counts = kindCounts(spawns.map((s) => s.kind));
  return spawns.map((s) => ({ ...s, stats: buffedStats(s.kind, counts) }));
}

interface TeamResult { team: Team; win: number; durations: number[] }

function runLevel(li: number): TeamResult[] {
  const lv = LEVELS[li];
  const enemy: SpawnSpec[] = lv.enemies.map((e) => ({ kind: e.kind, team: 1, x: e.x, z: e.z }));
  const all = teams(lv.budget);
  const list = quick ? all.filter((_, i) => i % 4 === 0) : all;
  return list.map((team) => {
    let wins = 0, n = 0;
    const durations: number[] = [];
    for (const [name, layout] of Object.entries(LAYOUTS)) {
      for (const seed of SEEDS) {
        const b = new Battle([...withBuffs(layout(team, seed)), ...enemy], seed * 7919 + name.length);
        const out = b.runToEnd();
        n++;
        if (out === 'blue') wins++;
        durations.push(b.time);
      }
    }
    return { team, win: wins / n, durations };
  });
}

const pct = (x: number): string => `${Math.round(x * 100)}%`;
const goals: [string, boolean][] = [];
const winningTeams: Team[] = [];
const allDurations: number[] = [];

for (let li = 0; li < LEVELS.length; li++) {
  const res = runLevel(li).sort((a, b) => b.win - a.win);
  const winners = res.filter((r) => r.win > WIN_GOAL);
  winningTeams.push(...winners.map((r) => r.team));
  for (const r of res) allDurations.push(...r.durations);
  const avg = res.reduce((s, r) => s + r.win, 0) / res.length;

  console.log(`\n=== ด่าน ${li + 1} (งบ ${LEVELS[li].budget}) — ${res.length} ทีม, ชนะเกิน ${pct(WIN_GOAL)}: ${winners.length} ทีม, อัตราชนะเฉลี่ย ${pct(avg)}`);
  // --verbose: แสดงทุกทีมที่ชนะเกินเป้า (ไม่ใช่แค่ 8 อันดับแรก)
  const shown = process.argv.includes('--all') ? res : process.argv.includes('--verbose') ? res.filter((r) => r.win > WIN_GOAL) : res.slice(0, 8);
  for (const r of shown) console.log(`  ${pct(r.win).padStart(4)}  ${label(r.team)}`);
  if (res.length > 8) console.log(`  ... แย่สุด: ${pct(res[res.length - 1].win)} ${label(res[res.length - 1].team)}`);

  goals.push([`ด่าน ${li + 1}: มีอย่างน้อย 3 ทีมที่ชนะเกิน 70% (ได้ ${winners.length})`, winners.length >= 3]);
  if (li === 0) goals.push([`ด่าน 1 ง่าย: อัตราชนะเฉลี่ยทุกทีม ≥ 50% (ได้ ${pct(avg)})`, avg >= 0.5]);
  if (LEVELS[li].boss) goals.push([`ด่านบอส ยาก: อัตราชนะเฉลี่ยทุกทีม ≤ 35% (ได้ ${pct(avg)})`, avg <= 0.35]);
  if (li >= 2) {
    for (const k of UNIT_KINDS) {
      const mono = res.find((r) => r.team.every((x) => x === k));
      if (mono) goals.push([`ด่าน ${li + 1}: ${NAME[k]}ล้วน ชนะไม่เกิน 50% (ได้ ${pct(mono.win)})`, mono.win <= 0.5]);
    }
  }
}

for (const k of UNIT_KINDS) {
  const inAll = winningTeams.length > 0 && winningTeams.every((t) => t.includes(k));
  goals.push([`${NAME[k]} ไม่ได้อยู่ในทุกทีมที่ชนะ`, !inAll]);
}
const mid = allDurations.filter((t) => t >= 10 && t <= 35).length / allDurations.length;
const sorted = [...allDurations].sort((a, b) => a - b);
console.log(`\nเวลาสู้: กลาง ${sorted[Math.floor(sorted.length / 2)].toFixed(1)} วินาที, อยู่ในช่วง 10–35 วินาที ${pct(mid)}`);
goals.push([`การสู้ส่วนใหญ่จบใน 10–35 วินาที (${pct(mid)})`, mid > 0.5]);

console.log('\n=== เป้าหมาย');
for (const [g, ok] of goals) console.log(`  ${ok ? '✔' : '✘'} ${g}`);
const pass = goals.every(([, ok]) => ok);
console.log(pass ? '\nผ่านทุกเป้าหมาย' : '\nยังไม่ผ่าน — ปรับตัวเลขใน src/config.ts');
if (!pass) process.exit(1);
