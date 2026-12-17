// จำลองการสู้ทุกทีมที่เป็นไปได้ของแต่ละด่าน หลาย seed หลายแบบการวาง แล้วเช็กเป้าหมายสมดุลในสเปกข้อ 9
// รัน: npm run balance   (ออกด้วย code 1 ถ้าไม่ผ่านเป้าหมาย)
import { LEVELS, PLACE_ZONE, UNITS, UNIT_KINDS, type UnitKind } from '../src/config';
import { Battle, makeRng, type SpawnSpec } from '../src/sim/battle';

const SEEDS = [1, 2, 3];
const WIN_GOAL = 0.7;
const quick = process.argv.includes('--quick');

type Team = UnitKind[];
const NAME: Record<UnitKind, string> = { puncher: 'ต่อย', shield: 'โล่', gunner: 'ปืน', drone: 'โดรน', giant: 'ยักษ์' };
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

const Z = PLACE_ZONE;
const clampX = (x: number): number => Math.max(Z.minX + 0.5, Math.min(Z.maxX - 0.5, x));
function row(ks: Team, z: number, gap: number): SpawnSpec[] {
  return ks.map((kind, i) => ({ kind, team: 0, x: clampX((i - (ks.length - 1) / 2) * gap), z }));
}
const MELEE = (k: UnitKind): boolean => k === 'puncher' || k === 'shield' || k === 'giant';

/** แบบการวาง: เรียงแถว / แบ่งหน้าหลัง / กระจุก / สุ่ม */
const LAYOUTS: Record<string, (t: Team, seed: number) => SpawnSpec[]> = {
  line: (t) => row(t, 4, 1.8),
  roles: (t) => [...row(t.filter(MELEE), 3.5, 1.8), ...row(t.filter((k) => !MELEE(k)), 9, 1.8)],
  cluster: (t) => t.map((kind, i) => ({ kind, team: 0, x: ((i % 4) - 1.5) * 1.3, z: 5 + Math.floor(i / 4) * 1.3 })),
  random: (t, seed) => {
    const r = makeRng(seed * 977);
    return t.map((kind) => ({ kind, team: 0, x: Z.minX + 0.5 + r() * (Z.maxX - Z.minX - 1), z: Z.minZ + 0.5 + r() * (Z.maxZ - Z.minZ - 1) }));
  },
};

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
        const b = new Battle([...layout(team, seed), ...enemy], seed * 7919 + name.length);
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
  for (const r of res.slice(0, 8)) console.log(`  ${pct(r.win).padStart(4)}  ${label(r.team)}`);
  if (res.length > 8) console.log(`  ... แย่สุด: ${pct(res[res.length - 1].win)} ${label(res[res.length - 1].team)}`);

  goals.push([`ด่าน ${li + 1}: มีอย่างน้อย 3 ทีมที่ชนะเกิน 70% (ได้ ${winners.length})`, winners.length >= 3]);
  if (li === 0) goals.push([`ด่าน 1 ง่าย: อัตราชนะเฉลี่ยทุกทีม ≥ 50% (ได้ ${pct(avg)})`, avg >= 0.5]);
  if (li === LEVELS.length - 1) {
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
