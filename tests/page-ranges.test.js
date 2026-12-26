import test from 'node:test';
import assert from 'node:assert/strict';
import { UserError } from '../js/core/files.js';
import { parsePages, exportPages } from '../js/core/pdf.js';
import { splitRanges, splitAtStarts } from '../js/tools/split.js';

test('전각 숫자와 쉼표, 문서에서 복사한 여러 범위 기호를 읽는다', () => {
  assert.deepEqual(parsePages('１ ～ ３，５、７', 8), [0, 1, 2, 4, 6]);
  for (const dash of ['-', '~', '–', '—', '−', '‑', '－', '〜', '～']) {
    assert.deepEqual(parsePages('４ ' + dash + ' ２', 5), [3, 2, 1]);
  }
});

test('기존의 열린 범위, 홀짝, 중복 및 입력 순서를 유지한다', () => {
  assert.deepEqual(parsePages('１，２－끝', 4), [0, 1, 2, 3]);
  assert.deepEqual(parsePages('-2, 4-', 5), [0, 1, 3, 4]);
  assert.deepEqual(parsePages('짝수；홀수, 2 2', 5), [1, 3, 0, 2, 4, 1, 1]);
  assert.deepEqual(parsePages('', 3), [0, 1, 2]);
});

test('0쪽, 범위를 벗어난 쪽, 다른 기호를 쓴 입력은 거부한다', () => {
  for (const input of ['０–３', '６—９', '１/２', '1--3', '1.5', '①', '１＋２']) {
    assert.throws(() => parsePages(input, 5), UserError);
  }
});

// expected에는 화면에 보이는 쪽 번호를 파일별로 적습니다.
const examples = [
  { total: 7, input: '３ ～ １ ５， ２\r\n\r\n６－\n４、３', expected: [[3, 2, 1, 5], [2], [6, 7], [4], [3]] },
  { total: 13, input: '1\n3', expected: [[1], [3]] },
  { total: 5, input: '4-\n-2', expected: [[4, 5], [1, 2]] },
  { total: 8, input: '짝수 １，홀수 ８', expected: [[2, 4, 6, 8, 1], [1, 3, 5, 7, 8]] },
  { total: 9, input: '７－end、３　３　１', expected: [[7, 8, 9], [3, 3, 1]] },
  { total: 11, input: '１１ — ９\r\n２ ８～끝', expected: [[11, 10, 9], [2, 8, 9, 10, 11]] },
];
for (const { total, input, expected } of examples) {
  test('PDF 나누기에서 파일별 쪽 순서 유지 ' + JSON.stringify(input), () => {
    const result = splitRanges(input, total).map(g => g.pages.map(i => i + 1));
    assert.deepEqual(result, expected);
  });
}

test('범위로 만드는 파일 이름에는 읽기 쉬운 숫자를 쓴다', () => {
  const groups = splitRanges('３ ～ １ ５， ２\r\n\r\n６－\n４、３', 7);
  assert.deepEqual(groups.map(g => g.label), ['3~1+5', '2', '6-7', '4', '3']);
});

test('빈 줄은 건너뛰고 잘못된 범위가 하나라도 있으면 파일 생성을 중단한다', () => {
  assert.throws(() => splitRanges(' ，、\r\n', 10), UserError);
  assert.throws(() => splitRanges('1-3，０，５', 10), UserError);
});

test('목록 범위 선택에서 잘못된 끝 번호를 마지막 쪽으로 바꾸지 않는다', () => {
  const strict = { strict: true };
  for (const input of ['', ' ', '-', '1, -', '3-9', '9-3', '1, 7-']) {
    assert.throws(() => parsePages(input, 5, strict), UserError);
  }
  assert.deepEqual(parsePages('2-7', 5), [1, 2, 3, 4]);
  assert.deepEqual(parsePages('1, ４～끝', 5, strict), [0, 3, 4]);
});

test('PDF 나누기에서 없는 쪽이나 단독 기호를 다른 범위로 바꾸지 않는다', () => {
  for (const invalid of ['9-', '3-9', '９～３', '-9', '-', '～', '1 9-']) {
    assert.throws(() => splitRanges('1-2,\n\n' + invalid + ', 5', 8),
      error => error instanceof UserError && error.message.includes('2번째 파일'));
  }
  assert.deepEqual(splitRanges('8-, -2, 전체', 8).map(g => g.pages),
    [[7], [0, 1], [0, 1, 2, 3, 4, 5, 6, 7]]);
});

test('문서 변환은 빈칸과 열린 범위를 허용하고 일부만 유효한 범위는 거부한다', () => {
  for (const value of [undefined, '', '  ', '전체']) {
    assert.deepEqual(exportPages(value, 3), [0, 1, 2]);
  }
  assert.deepEqual(exportPages('3-1, 2-', 3), [2, 1, 0, 1, 2]);
  for (const value of ['1-4', '4-1', '1,4', '4-', '-']) {
    assert.throws(() => exportPages(value, 3), UserError);
  }
});

test('새 파일의 시작 쪽만 입력해도 표지부터 마지막 쪽까지 한 번씩 포함한다', () => {
  assert.deepEqual(splitAtStarts('２，５\n８', 8), [
    { label: '1', pages: [0] }, { label: '2-4', pages: [1, 2, 3] },
    { label: '5-7', pages: [4, 5, 6] }, { label: '8', pages: [7] },
  ]);
  for (const bad of ['', '1', '3,3', '4 2', '9', '2-4', '2.5', '0x3']) {
    assert.throws(() => splitAtStarts(bad, 8), UserError);
  }
});
