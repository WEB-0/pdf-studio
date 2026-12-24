import test from 'node:test';
import assert from 'node:assert/strict';
import { normOutputs, outputNames, toFile } from '../js/core/files.js';

const results = names => names.map((name, i) => ({ name, text: String(i) }));

test('같은 이름을 고쳐도 이미 있던 번호와 확장자를 보존한다', () => {
  const out = normOutputs(results(['원본.pdf', '사본.pdf', '원본 (2).pdf', '원본.png']));
  assert.deepEqual(outputNames(out, ['', '원본']), ['원본.pdf', '원본 (3).pdf', '원본 (2).pdf', '원본.png']);
  assert.deepEqual(outputNames(out, ['', '다른 이름']), ['원본.pdf', '다른 이름.pdf', '원본 (2).pdf', '원본.png']);
  assert.equal(out[1].name, '사본.pdf');
});

test('한글 자모와 대소문자를 구분하지 않는 파일 시스템에서도 이름이 겹치지 않는다', () => {
  const nfd = '학교'.normalize('NFD');
  const out = normOutputs(results(['학교.pdf', nfd + '.PDF', 'A.png', 'a.png', 'a (2).PNG']));
  assert.deepEqual(out.map(o => o.name.normalize('NFC')), ['학교.pdf', '학교 (2).PDF', 'A.png', 'a (3).png', 'a (2).PNG']);
});

test('붙여 넣은 확장자를 반복하지 않고 공백은 원래 이름으로 돌린다', () => {
  const out = normOutputs(results(['문서.pdf', '수학.1.PDF', '그림.png', '명단', '기존.pdf.pdf']));
  assert.deepEqual(outputNames(out, ['  1교시.PDF  ', '  ', '수업.v2', ' 명단:1 ', '기존.pdf']),
    ['1교시.pdf', '수학.1.PDF', '수업.v2.png', '명단_1', '기존.pdf.pdf']);
});

test('사용할 수 없는 글자까지 처리한 뒤 이름을 정하고 파일 내용과 형식을 유지한다', async () => {
  const out = normOutputs(results(['첫.pdf', '둘.pdf', '셋.pdf']));
  const names = outputNames(out, ['A/B', 'A:B', 'A_B (2)']);
  const files = out.map((o, i) => toFile({ ...o, name: names[i] }));
  assert.deepEqual(files.map(f => f.name), ['A_B.pdf', 'A_B (3).pdf', 'A_B (2).pdf']);
  assert.deepEqual(await Promise.all(files.map(f => f.text())), ['0', '1', '2']);
  assert.ok(files.every(f => f.type === 'application/pdf'));
  assert.deepEqual(outputNames(files), names);
});

test('Windows 장치 이름과 이름 끝의 마침표를 정리한 후 ZIP 안의 충돌을 해소한다', () => {
  const names = ['CON.pdf', '_con.PDF', 'aux.scan.pdf', 'Lpt².png', '자료. ', '자료', '...', 'COM10.pdf'];
  const out = normOutputs(results(names));
  const actual = out.map(o => o.name);
  assert.deepEqual(actual.slice(0, 6), ['_CON.pdf', '_con (2).PDF', '_aux.scan.pdf', '_Lpt².png', '자료', '자료 (2)']);
  assert.ok(actual[6] && !actual[6].endsWith('.'));
  assert.equal(actual[7], 'COM10.pdf');
  assert.deepEqual(outputNames(out), actual);
});

test('사용자가 바꾼 장치 이름도 확장자를 유지하며 일반 단어는 건드리지 않는다', () => {
  const out = normOutputs(results(['a.pdf', 'b.pdf', 'c.pdf', 'd.pdf']));
  assert.deepEqual(outputNames(out, ['NuL.PDF', 'COM1', 'console', 'print.2']),
    ['_NuL.pdf', '_COM1.pdf', 'console.pdf', 'print.2.pdf']);
});
