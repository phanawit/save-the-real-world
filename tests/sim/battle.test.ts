import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Battle, type SpawnSpec } from '../../src/sim/battle';
import { SIM } from '../../src/config';

const sp = (kind: SpawnSpec['kind'], team: 0 | 1, x: number, z: number): SpawnSpec => ({ kind, team, x, z });

test('battle actually fights: units take damage and someone dies', () => {
  const b = new Battle([sp('puncher', 0, 0, 5), sp('puncher', 1, 0, -5)], 1);
  const out = b.runToEnd();
  assert.ok(out === 'blue' || out === 'red' || out === 'draw');
  assert.ok(b.time > 1, `ended too fast: ${b.time}`);
  assert.ok(b.units.some((u) => !u.alive || u.hp < u.maxHp));
});

test('same seed gives the same result', () => {
  const spawns = [sp('gunner', 0, -2, 6), sp('shield', 0, 2, 4), sp('puncher', 1, 0, -5), sp('giant', 1, 3, -6)];
  const a = new Battle(spawns, 42); a.runToEnd();
  const b = new Battle(spawns, 42); b.runToEnd();
  assert.equal(a.outcome, b.outcome);
  assert.equal(a.time, b.time);
  assert.deepEqual(a.units.map((u) => u.hp), b.units.map((u) => u.hp));
});

test('only drones on both sides: wander until time runs out, then draw', () => {
  const b = new Battle([sp('drone', 0, 0, 6), sp('drone', 1, 0, -6)], 3);
  assert.equal(b.runToEnd(), 'draw');
  assert.ok(b.time >= SIM.timeLimit);
  assert.ok(b.units.every((u) => u.alive && u.hp === u.maxHp));
});

test('timeout: side with higher remaining hp ratio wins', () => {
  // โดรนเราทิ้งระเบิดใส่โล่แดง แดงตีโดรนไม่ได้ → หมดเวลาแล้วฟ้าชนะด้วยสัดส่วนเลือด
  const b = new Battle([sp('drone', 0, 0, 6), sp('drone', 1, 5, -6), sp('shield', 1, -10, -14)], 5);
  b.units.find((u) => u.kind === 'shield')!.hp = 5000;
  b.units.find((u) => u.kind === 'shield')!.maxHp = 5000;
  assert.equal(b.runToEnd(), 'blue');
  assert.ok(b.time >= SIM.timeLimit);
  assert.ok(b.hpRatio(0) > b.hpRatio(1));
});

test('only gunners can hit drones', () => {
  const b = new Battle([sp('puncher', 0, 0, 0), sp('giant', 0, 1, 0), sp('drone', 1, 0, -2)], 9);
  for (let i = 0; i < 60 * 20; i++) b.step();
  const drone = b.units.find((u) => u.kind === 'drone')!;
  assert.equal(drone.hp, drone.maxHp);
});

test('splash damage never hurts own team', () => {
  const b = new Battle([sp('giant', 0, 0, 2), sp('puncher', 0, 0.8, 1), sp('puncher', 0, -0.8, 1), sp('puncher', 1, 0, -0.5)], 4);
  b.runToEnd();
  for (const u of b.units.filter((x) => x.team === 0 && x.kind === 'puncher')) {
    // นักต่อยแดงตัวเดียวอาจต่อยได้บ้าง แต่ไม่ควรตายจากทุบของยักษ์ตัวเอง
    assert.ok(u.alive, 'own puncher died');
  }
});

test('a shield in the bullet path takes the hit instead', () => {
  // มือปืนเล็งนักต่อย (ใกล้กว่า) โล่ยืนข้างๆ ทางกระสุน
  const b = new Battle([sp('gunner', 0, 0, 10), sp('puncher', 1, 0, 0), sp('shield', 1, 0.6, -0.2)], 2);
  for (const u of b.units) if (u.team === 1) { u.stats = { ...u.stats, speed: 0, radius: 0.1 }; u.hp = u.maxHp = 5000; }
  let blocked = 0;
  for (let i = 0; i < 60 * 3; i++) {
    b.step();
    for (const e of b.takeEvents()) if (e.type === 'hit' && e.cause === 'block') blocked++;
  }
  assert.ok(blocked > 0, 'shield never blocked a bullet');
});

test('full 25-unit battle ends within the time limit without errors', () => {
  const spawns: SpawnSpec[] = [];
  const kinds = ['puncher', 'shield', 'gunner', 'drone', 'giant'] as const;
  for (let i = 0; i < 13; i++) spawns.push(sp(kinds[i % 5], 0, -10 + i * 1.6, 4 + (i % 3)));
  for (let i = 0; i < 12; i++) spawns.push(sp(kinds[(i + 2) % 5], 1, -10 + i * 1.7, -5 - (i % 3)));
  const b = new Battle(spawns, 11);
  b.runToEnd();
  assert.ok(b.time <= SIM.timeLimit + SIM.dt);
});
