import test from 'node:test';
import assert from 'node:assert/strict';
import { bookletSides } from '../js/tools/booklet.js';

test('묶음마다 쪽을 짝짓고 마지막 묶음에만 빈 쪽을 넣는다', () => {
  const expected = [[7,0],[1,6],[5,2],[3,4],[11,8],[9,10]];
  assert.deepEqual(bookletSides(10, 2), expected);
  assert.deepEqual(bookletSides(10, 2, true), expected.map(([a,b]) => [b,a]));
  assert.deepEqual(bookletSides(10), [[11,0],[1,10],[9,2],[3,8],[7,4],[5,6]]);
  for (let n = 1; n <= 65; n++) {
    for (const sheets of [0, 1, 2, 4, 8]) {
      const all = bookletSides(n, sheets).flat().sort((a,b) => a-b);
      assert.deepEqual(all, Array.from({length: Math.ceil(n/4)*4}, (_,i) => i));
    }
  }
});
