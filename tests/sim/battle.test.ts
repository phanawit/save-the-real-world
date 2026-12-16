// STUB: เครื่อง 1 จะแทนที่ไฟล์นี้
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Battle } from '../../src/sim/battle';

test('stub battle ends', () => {
  const b = new Battle([{ kind: 'puncher', team: 0, x: 0, z: 5 }], 1);
  assert.equal(b.runToEnd(), 'blue');
});
