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

test('한글 초성 두 글자 이상을 도구 이름 및 다른 검색어와 함께 찾는다', () => {
  const merge = searchWords('PDF 합치기').join('');
  const split = searchWords('PDF 나누기').join('');
  for (const query of ['ㅎㅊㄱ', 'ㅎㅊ PDF', 'ＰＤＦ ᄒᄎᄀ']) {
    assert.equal(catalogMatcher(query)(merge), true, query);
    assert.equal(catalogMatcher(query)(split), false, query);
  }
  assert.equal(catalogMatcher('ㄴㄴㄱ')(split), true);
  assert.equal(catalogMatcher('ㅉㄱ')(searchWords('쪽 고르기').join('')), true);
  assert.equal(catalogMatcher('ㄱ')(merge), false);
  assert.equal(catalogMatcher('합치기 PNG')(merge), false);
});
