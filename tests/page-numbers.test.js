import test from 'node:test';
import assert from 'node:assert/strict';
import { romanNumber } from '../js/tools/page-numbers.js';

test('로마 숫자는 감산 표기와 허용 범위를 지킨다', () => {
  for (const [n, label] of [[1, 'I'], [4, 'IV'], [9, 'IX'], [49, 'XLIX'],
      [94, 'XCIV'], [444, 'CDXLIV'], [1999, 'MCMXCIX'], [3999, 'MMMCMXCIX']]) {
    assert.equal(romanNumber(n), label);
  }
  for (const n of [-1, 0, 0.5, 4000, Infinity, NaN]) {
    assert.throws(() => romanNumber(n), { name: 'UserError' });
  }
});
