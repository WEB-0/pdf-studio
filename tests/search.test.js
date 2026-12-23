import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogMatcher, searchWords } from '../js/search.js';

test('match all terms regardless of order, case or full-width input', () => {
  const index = searchWords('pdf-merge PDF 합치기').join('');
  for (const query of ['merge pdf', 'ＭＥＲＧＥ PDF', '합 치기', '합치기 pdf', 'PDF-merge', ' ']) {
    assert.ok(catalogMatcher(query)(index), query);
  }
  assert.equal(catalogMatcher('pdf split')(index), false);
});
