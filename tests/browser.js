import { cropTargets } from '../js/tools/crop.js';
import pdfXlsx from '../js/tools/pdf-to-xlsx.js';
import pdfDocx from '../js/tools/pdf-to-docx.js';
import pdfPptx from '../js/tools/pdf-to-pptx.js';
import pdfHwpx from '../js/tools/pdf-to-hwpx.js';
// 브라우저에서만 동작하는 편집기, ZIP, 도구 간 파일 전달을 한 번에 검사합니다.
import viewer from '../js/tools/viewer.js';
import editor from '../js/tools/editor.js';
import svgEditor from '../js/tools/svg-edit.js';
import pdfText from '../js/tools/pdf-to-text.js';
import pdfImage from '../js/tools/pdf-to-image.js';
import copies from '../js/tools/hwp-copies.js';
import photoAlbum from '../js/tools/image-to-hwpx.js';
import hwpBatch from '../js/tools/hwp-batch.js';
import halve from '../js/tools/halve.js';
import booklet from '../js/tools/booklet.js';
import nup from '../js/tools/nup.js';
import { readInfo } from '../js/tools/metadata.js';
import headerFooter from '../js/tools/header-footer.js';
import pageNumbers from '../js/tools/page-numbers.js';
import merge from '../js/tools/merge.js';
import organize from '../js/tools/organize.js';
import { plan as imagePlan } from '../js/tools/image-resize.js';
import split from '../js/tools/split.js';
import { normOutputs, zipOutputs } from '../js/core/files.js';
import { lib } from '../js/core/libs.js';
import { openDoc, readOutline, renderPage, pageText } from '../js/core/pdf.js';
import { optionsForm, showResult } from '../js/core/ui.js';

const root = document.querySelector('#fixture');
const report = document.querySelector('[role=status]');
const start = document.querySelector('#start');
const downloads = [];
function captureDownload(event) {
  const link = event.target.closest?.('a[download]');
  if (!link) return;
  event.preventDefault();
  downloads.push({ name: link.download, blob: fetch(link.href).then(r => r.blob()) });
}
function check(ok, message) {
  if (!ok) throw new Error(message);
  report.textContent += '✓ ' + message + '\n';
}
function key(target, code, options) {
  const e = new KeyboardEvent('keydown', { key: code, bubbles: true, cancelable: true, ...options });
  target.dispatchEvent(e);
  return e.defaultPrevented;
}
function type(field, value) {
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
}
async function waitFor(fn) {
  const end = Date.now() + 30000;
  while (!fn()) {
    if (Date.now() > end) throw new Error('시간 초과 ' + root.textContent.slice(-120));
    await new Promise(r => setTimeout(r, 50));
  }
}

async function edit(file, cleanups) {
  await editor.mount(root, { id: 'edit', preset: { tool: 'text' }, initialFiles: [file], onCleanup: f => cleanups.push(f) });
  const stage = root.querySelector('.ed-stage');
  check(stage, 'PDF 열기');
  const box = stage.getBoundingClientRect();
  stage.dispatchEvent(new PointerEvent('pointerdown', { clientX: box.left + 50, clientY: box.top + 80 }));
  const input = root.querySelector('.ed-ta');
  type(input, '수학 활동지');
  check(!key(input, 's', { ctrlKey: true, shiftKey: true }), 'Ctrl+Shift+S는 브라우저에서 처리');
  key(input, 'ㄴ', { code: 'KeyS', ctrlKey: true, isComposing: true });
  check(input.isConnected && !root.querySelector('.cover'), '한글 조합 중에는 편집 유지');
  check(key(input, 's', { ctrlKey: true }), '입력 중 Ctrl+S로 편집 내용 확정');
  key(document, 's', { ctrlKey: true });
  check(root.querySelectorAll('.cover').length === 1, '연속 저장 시 한 번만 내보내기');
  await waitFor(() => root.querySelector('.result'));
  root.querySelector('.result-item button').click();
  const exported = await openDoc(await downloads.pop().blob);
  const text = await (await exported.getPage(1)).getTextContent();
  check(exported.numPages === 2 && text.items.map(t => t.str).join('').includes('수학 활동지'), '저장 PDF를 다시 열어 한글과 쪽 수 확인');
  await exported.destroy();
  check(!key(document, 's', { metaKey: true }), '결과 화면에서는 브라우저 단축키 유지');
  root.querySelector('.result-foot button').click();
  const api = root.querySelector('.ed')._editor;
  api.pickTool('select');
  const obj = api.st.pages[0][0];
  const x = obj.x;
  api.select(obj.id);
  key(document, 'ArrowRight');
  key(document, 'ArrowRight');
  check(obj.x === x + 2, '두 번 이동');
  key(document, 'z', { metaKey: true });
  check(api.st.pages[0][0]?.x === x, '이동 직후 한 번에 되돌리기');
  key(document, 'z', { metaKey: true, shiftKey: true });
  check(api.st.pages[0][0]?.x === x + 2, '다시 하기');
  check(key(document, 'ㄴ', { code: 'KeyS', metaKey: true }), '한글 자판에서 계속 편집한 뒤 ⌘S로 저장');
  await waitFor(() => root.querySelector('.result'));
}

async function rename(file) {
  let next;
  showResult(root, {
    outputs: ['과제.pdf', '다른 이름.pdf', '과제 (2).pdf'].map(name => ({ name, blob: file })),
    ctx: { id: 'split', tool: id => id === 'compress' && { title: '용량 줄이기' }, go: (_, files) => { next = files; } },
  });
  const row = root.querySelectorAll('.result-item')[1];
  type(row.querySelector('input'), '사회.pdf');
  check(row.querySelector('.ext').hidden && !row.querySelector('.name-hint').textContent, '겹치지 않는 전체 파일 이름은 그대로 표시');
  type(row.querySelector('input'), '과제.pdf');
  check(row.querySelector('.ext').hidden, '확장자를 붙여 넣었을 때 한 번만 표시');
  const expected = '과제 (3).pdf';
  check(row.querySelector('.name-hint').textContent.includes(expected), '중복 번호 미리 보기');
  row.querySelector('button').click();
  check(downloads.pop().name === expected, '개별 저장 이름');
  root.querySelector('.next button').click();
  check(next[1].name === expected && next.length === 3, '다음 도구에 전달한 이름');
  const pick = root.querySelector('.next select');
  check(pick.options[2].textContent === expected, '이어 하기 선택 목록에도 이름 변경 반영');
  pick.selectedIndex = 2;
  pick.dispatchEvent(new Event('change'));
  root.querySelector('.next button').click();
  check(next.length === 1 && next[0].name === expected, '선택한 결과만 다음 도구에 전달');
  root.querySelector('.result-all button').click();
  await waitFor(() => downloads.length);
  const JSZip = await lib.jszip();
  const archive = await downloads.pop().blob;
  const zip = await JSZip.loadAsync(await archive.arrayBuffer());
  check(Object.keys(zip.files).length === 3 && zip.file(expected), 'ZIP 안의 파일 이름과 개수');
  type(row.querySelector('input'), '사회');
  check(!row.querySelector('.ext').hidden && !row.querySelector('.name-hint').textContent, '다른 이름을 입력하면 중복 안내 해제');
}

async function editSvg() {
  const cleanup = [];
  root.replaceChildren();
  const click = label => [...root.querySelectorAll('button')].find(b => b.textContent.trim() === label).click();
  const textField = () => root.querySelector('input[aria-label="글자 내용"]');
  const readSvg = async file => new DOMParser().parseFromString(await (await file.blob).text(), 'image/svg+xml');
  try {
    svgEditor.mount(root, { onCleanup: fn => cleanup.push(fn) });
    check(!key(document, 's', { ctrlKey: true }), 'SVG를 열기 전에는 브라우저 단축키 유지');
    click('빈 SVG로 시작');
    click('글자');
    const field = textField();
    field.focus();
    const label = '수학 & 과학 <4>';
    type(field, label);
    field.setSelectionRange(0, 2);
    key(field, 's', { ctrlKey: true, isComposing: true });
    key(field, 's', { metaKey: true, repeat: true });
    check(!downloads.length && field.isConnected, '한글 조합과 키 반복 중에는 SVG 다운로드 보류');
    check(key(field, 'ㄴ', { code: 'KeyS', metaKey: true }) && downloads.length === 1, 'SVG 글자 입력란에서 ⌘S로 한 번 저장');
    const file = downloads.pop();
    const drawing = await readSvg(file);
    check(file.name === '그림_편집.svg' && drawing.querySelector('text')?.textContent === label, '저장한 SVG를 다시 열어 파일명과 특수 문자가 포함된 한글 확인');
    const current = textField();
    check(current === document.activeElement && current.selectionStart === 0 && current.selectionEnd === 2, 'SVG 저장 뒤 입력 위치와 선택 범위 유지');
    type(current, '보충 학습');
    check(key(current, 's', { ctrlKey: true }) && downloads.length === 1, '계속 편집한 SVG를 Ctrl+S로 저장');
    const updated = await readSvg(downloads.pop());
    check(updated.querySelector('text')?.textContent === '보충 학습', '두 번째 SVG에도 최신 글자 반영');
    click('실행 취소');
    check(textField()?.value === label, 'SVG 저장 직전 변경을 한 번에 실행 취소');
    click('다시 실행');
    click('SVG 저장');
    check(downloads.length === 1 && (await readSvg(downloads.pop())).querySelector('text')?.textContent === '보충 학습', '다시 실행 후 SVG 저장 버튼으로 같은 내용 저장');
    const redo = [...root.querySelectorAll('button')].find(b => b.textContent.trim() === '다시 실행');
    const prop = name => root.querySelector(`.svg-fields [name="${name}"]`);
    const oldX = prop('x').value;
    type(textField(), '새 초안');
    type(prop('x'), '123');
    click('실행 취소');
    check(textField()?.value === '보충 학습' && prop('x').value === oldX, '미적용 글자와 좌표만 한 번에 취소하고 마지막 저장 상태 유지');
    click('다시 실행');
    check(textField()?.value === '새 초안' && prop('x').value === '123', '미적용 변경을 다시 실행해 두 속성 복원');
    click('실행 취소');
    type(textField(), '다른 초안');
    check(redo.disabled, '새 초안이 있으면 이전 다시 실행으로 덮어쓰지 않음');
    type(textField(), '보충 학습');
    check(!redo.disabled, '입력을 원래대로 되돌리면 다시 실행 가능');
    type(textField(), '삭제 직전');
    click('선택 요소 삭제');
    click('실행 취소');
    check(textField()?.value === '삭제 직전', '삭제를 취소하면 직전까지 입력한 글자 복원');
    click('실행 취소');
    check(textField()?.value === '보충 학습', '한 번 더 취소하면 저장된 글자로 복원');
  } finally {
    for (const fn of cleanup) fn();
  }
  check(!key(document, 's', { ctrlKey: true }) && !downloads.length, '편집기를 닫으면 단축키 해제');
  root.replaceChildren();

  const imported = new File(['<svg xmlns="http://www.w3.org/2000/svg"><text x="10" y="30">첫 글자</text></svg>'],
    '원본.svg', { type: 'image/svg+xml' });
  const close = [];
  try {
    svgEditor.mount(root, { initialFiles: [imported], onCleanup: fn => close.push(fn) });
    await waitFor(() => textField());
    const undo = [...root.querySelectorAll('button')].find(b => b.textContent.trim() === '실행 취소');
    check(undo.disabled, '원본을 열면 실행 취소 비활성화');
    type(textField(), '첫 수정');
    check(!undo.disabled, '원본의 첫 수정도 적용 전에 취소 가능');
    click('실행 취소');
    check(textField()?.value === '첫 글자' && undo.disabled, '첫 수정 취소 후 원본 및 이력 상태 복원');
    click('다시 실행');
    click('SVG 저장');
    check(downloads.length === 1 && (await readSvg(downloads.pop())).querySelector('text')?.textContent === '첫 수정',
      '다시 실행한 첫 수정이 저장 파일에 반영됨');
  } finally {
    for (const fn of close) fn();
    root.replaceChildren();
  }
}

async function findInViewer(PDFDocument) {
  const doc = await PDFDocument.create();
  doc.addPage([300, 400]).drawText('test test', { x: 20, y: 240 });
  const file = new File([await doc.save()], '찾기.pdf', { type: 'application/pdf' });
  const cleanups = [];
  root.replaceChildren();
  try {
    viewer.mount(root, { initialFiles: [file], onCleanup: fn => cleanups.push(fn) });
    await waitFor(() => root.querySelector('.vw-viewer'));
    check(!key(document, 'f', { ctrlKey: true, shiftKey: true }), 'Ctrl+Shift+F는 브라우저에서 처리');
    check(key(document, 'ㄹ', { code: 'KeyF', ctrlKey: true }), '한글 자판에서 Ctrl+F로 PDF 찾기 열기');
    const input = root.querySelector('.vw-search input');
    await waitFor(() => document.activeElement === input);
    check(!key(input, 'Enter', { isComposing: true }), '한글 입력 확정용 Enter는 검색 결과 이동에 쓰지 않음');
    key(input, 'Escape', { isComposing: true });
    check(!root.querySelector('.vw-side').hidden, '조합 취소용 Esc로 찾기 창이 닫히지 않음');
    type(input, 'test');
    key(input, 'Enter');
    await waitFor(() => root.querySelectorAll('.vw-hit').length === 2);
    key(input, 'Enter');
    await new Promise(resolve => setTimeout(resolve, 400));
    const current = () => [...root.querySelectorAll('.vw-hit')].findIndex(el => el.classList.contains('on'));
    check(current() === 1, '입력 직후 Enter로 다음 결과를 골라도 첫 결과로 되돌아가지 않음');
    key(input, 'Enter', { shiftKey: true });
    check(current() === 0, 'Shift+Enter로 이전 결과 이동');
    key(input, 'Escape');
    check(root.querySelector('.vw-side').hidden, '조합이 끝나면 Esc로 닫기');
  } finally {
    for (const cleanup of cleanups) cleanup();
    root.replaceChildren();
  }
  check(!key(document, 'f', { metaKey: true }), 'PDF 뷰어를 닫으면 찾기 단축키 해제');
}

async function foldedSections(PDFDocument) {
  const src = await PDFDocument.create();
  for (let i=1; i<=10; i++) src.addPage([200,300]).drawText('P'+i,{x:30,y:80});
  const files = [new File([await src.save()], 'chapters.pdf')];
  for (const preview of [true, false]) {
    const opts = { sheets:2, paper:'A4', _preview:preview };
    const out = await booklet.run({files, opts, progress() {}});
    const doc = await openDoc(out.bytes);
    try {
      const text = [];
      for (let i=1; i<=doc.numPages; i++) text.push((await pageText(doc,i)).replace(/\s/g,''));
      const expected = ['P8P1','P2P7','P6P3','P4P5','P9','P10'];
      check(text.join() === expected.slice(0,preview ? 2 : 6).join(), '소책자 묶음별 실제 배치 확인 · '+(preview?'미리 보기':'전체'));
    } finally { doc.destroy(); }
  }
}

async function joinPages(PDFDocument) {
  const { degrees, rgb } = window.PDFLib;
  const src = await PDFDocument.create();
  const red = src.addPage([80, 100]);
  red.drawRectangle({ width: 80, height: 100, color: rgb(1, 0, 0) });
  const blue = src.addPage([60, 120]);
  blue.setRotation(degrees(90));
  blue.drawRectangle({ width: 60, height: 120, color: rgb(0, 0, 1) });
  const files = [new File([await src.save()], '합성.pdf')];
  const opts = { join: true, dpi: 72, format: 'png', pages: '2, 1, 2' };
  for (const [join, pages] of [[false, '1-3'], [true, '3-1'], [false, '-']]) {
    let failure, started = false;
    try {
      await pdfImage.run({ files, opts: { ...opts, join, pages }, progress() { started = true; } });
    } catch (e) { failure = e; }
    check(failure?.name === 'UserError' && !started, `잘못된 이미지 변환 범위 ${pages}는 처리 전에 중단`);
  }
  const all = await pdfImage.run({ files, opts: { ...opts, join: false, pages: '  ' }, progress() {} });
  check(all.length === 2, '이미지 변환에서 빈 범위는 전체 쪽으로 처리');
  const out = await pdfImage.run({ files, opts, progress() {} });
  const image = await createImageBitmap(out.blob);
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0);
  image.close();
  const pixel = (x, y) => ctx.getImageData(x, y, 1, 1).data.slice(0, 3).join();
  check(canvas.width === 120 && canvas.height === 220 && pixel(60, 30) === '0,0,255' &&
    pixel(60, 110) === '255,0,0' && pixel(60, 190) === '0,0,255' && pixel(10, 110) === '255,255,255',
    '세로로 이은 PNG의 회전·순서·반복·가운데 정렬 확인');
  const side = await pdfImage.run({ files, opts: { ...opts, direction: 'horizontal' }, progress() {} });
  const strip = await createImageBitmap(side.blob);
  canvas.width = strip.width;
  canvas.height = strip.height;
  ctx.drawImage(strip, 0, 0);
  strip.close();
  check(canvas.width === 320 && canvas.height === 100 && pixel(60, 50) === '0,0,255' &&
    pixel(160, 50) === '255,0,0' && pixel(260, 50) === '0,0,255' && pixel(60, 10) === '255,255,255',
    '가로로 이은 PNG의 회전·순서·반복·가운데 정렬 확인');
  let error, renders = 0;
  try {
    await pdfImage.run({ files, opts: { ...opts, pages: '1 '.repeat(321) },
      progress(_, label) { if (label.includes('그리는 중')) renders++; } });
  } catch (e) { error = e; }
  check(error?.name === 'UserError' && renders === 0, '32,000px를 넘는 이미지 합성은 첫 쪽을 그리기 전에 중단');
  error = null;
  try {
    await pdfImage.run({ files, opts: { ...opts, direction: 'horizontal', pages: '2 '.repeat(267) },
      progress(_, label) { if (label.includes('그리는 중')) renders++; } });
  } catch (e) { error = e; }
  check(error?.name === 'UserError' && renders === 0, '너비 한도를 넘는 가로 합성도 그리기 전에 중단');
}

async function extractedTextSummary(PDFDocument) {
  const source = await PDFDocument.create();
  source.addPage().drawText('A B');
  source.addPage();
  source.addPage();
  source.addPage().drawText('C');
  const files = [new File([await source.save()], '활동지.pdf')];
  for (const tool of [pdfText, pdfDocx, pdfXlsx, pdfPptx, pdfHwpx]) {
    if (tool.preview) {
      let invalid;
      try { await tool.preview({ files, opts: { pages: '2-5' } }); }
      catch (e) { invalid = e; }
      check(invalid?.name === 'UserError' && invalid.message.includes('4쪽'),
        tool.action + ' 범위 초과 시 첫 쪽 대신 미리 보기 오류 안내');
    }
    let error, started = false;
    try {
      await tool.run({ files, opts: { pages: '5-2' }, progress() { started = true; } });
    } catch (e) { error = e; }
    check(error?.name === 'UserError' && error.message.includes('4쪽') && !started,
      tool.action + ' 범위 초과 시 변환 전에 실제 쪽 수 안내');
  }
  const extract = (pages, marks) => pdfText.run({ files, opts: { pages, marks }, progress() {} });
  const splitText = await pdfText.run({ files, opts: { pages: '4,2,4', separate: true }, progress() {} });
  check(splitText.length === 3 && splitText[0].text === 'C\n' && splitText[1].text === ''
    && splitText[2].text === 'C\n' && splitText[0].name.endsWith('_1_p4.txt')
    && splitText[2].name.endsWith('_3_p4.txt'), '쪽별 TXT에서 중복 선택과 빈 쪽의 위치 보존');
  const withBreaks = await pdfText.run({ files, opts: { pages: '2,4,3,2,1,4,3', formFeed: true }, progress() {} });
  const [download] = normOutputs(withBreaks);
  check(await download.blob.text() === '\fC\f\f\fA B\fC\f',
    '한 TXT의 페이지 나눔 문자로 처음·중간·끝의 빈 쪽과 중복 선택을 복원');
  const withLabels = await pdfText.run({ files, opts: { pages: '4-1', marks: true, formFeed: true }, progress() {} });
  check(withLabels.text.split('\f').length === 4 && withLabels.text.split('\f')[1] === '── 3쪽 ──',
    '페이지 나눔 문자와 원본 쪽 구분 표시를 함께 사용');
  const perPage = await pdfText.run({ files, opts: { pages: '4,2,4', separate: true, formFeed: true }, progress() {} });
  check(JSON.stringify(perPage) === JSON.stringify(splitText), '쪽마다 TXT를 저장하면 페이지 나눔 설정 무시');
  const plain = await extract('4-1', false);
  const marked = await extract('4-1', true);
  check(plain.text === 'C\n\nA B\n' && marked.text.includes('── 3쪽 ──'), '역순 본문과 빈 쪽의 구분 표시를 TXT에 유지');
  check(plain.note === withLabels.note, '페이지 나눔 문자는 글자 수에서 제외');
  check(plain.note === marked.note && marked.note.startsWith('본문 3자 '), '공백과 쪽 구분 표시를 빼고 본문 글자만 집계');
  check(marked.note.includes('2-3쪽'), '추출한 글자가 없는 원본 쪽 범위 안내');
  const repeated = await extract('4, 2, 2, 4', true);
  check(repeated.note.startsWith('본문 2자 ') && repeated.note.endsWith('2쪽'), '반복한 본문은 매번 세고 글자가 없는 같은 쪽은 한 번만 안내');
  let emptyError;
  try { await extract('2-3', true); } catch (error) { emptyError = error; }
  check(emptyError?.message.includes('OCR'), '구분 표시만 남는 경우에는 TXT 대신 OCR 안내');
  const single = await extract('1', false);
  check(!single.note.includes('없는 쪽') && single.note.includes('2자'), '선택하지 않은 쪽은 결과 요약에서 제외');
}

async function selectedPreview(PDFDocument) {
  const box = { basis:'exact', width:100, height:100, fit:'cover' };
  check(imagePlan(200,100,box).dx===-50 && imagePlan(200,100,{...box,anchor:'right'}).dx===-100,
    '가로 사진에서 오른쪽 가장자리를 남기며 자르기');
  check(imagePlan(200,100,{...box,fit:'pad',anchor:'bottom'}).dy===50,'여백 안에서 아래 정렬');
  for (const range of ['2-7', '7-2', '-', ' ', '1, 4-9']) {
    let error;
    try { cropTargets(range, 4); } catch (e) { error = e; }
    check(error?.name === 'UserError', '자르기 범위 오류 거부 ' + range);
  }
  check(cropTargets('4, 2-, 3', 4).join() === '1,2,3', '자르기 열린 범위를 중복 없이 적용');
  const mixed = await PDFDocument.create();
  for (const width of [200, 200, 500, 200]) mixed.addPage([width, 300]);
  mixed.getPage(0).setRotation(window.PDFLib.degrees(180));
  mixed.getPage(3).setRotation(window.PDFLib.degrees(-180));
  const info = await readInfo(await mixed.save());
  check(JSON.stringify(info.rotations) === '[[180,"1, 4"]]', '회전이 설정된 쪽만 각도별로 묶어 표시');
  check(info.sizes[0][2] === '1-2, 4' && info.sizes[1][2] === '3',
    '문서 정보에서 용지 크기별로 연속·비연속 원본 쪽 번호 확인');
  const source = await PDFDocument.create();
  for (let i = 1; i <= 20; i++) {
    const page = source.addPage([240, 320]);
    page.drawText(String(i), { x: 50, y: 160, size: 48 });
  }
  const files = [new File([await source.save()], '미리보기.pdf')];
  async function sameAsSaved(tool, opts, pageNo) {
    const preview = await tool.preview({ files, opts });
    const out = await tool.run({ files, opts, progress() {} });
    const doc = await openDoc(out.bytes);
    try {
      const saved = await renderPage(doc, pageNo, { width: preview.width });
      return saved.toDataURL() === preview.toDataURL();
    } finally { await doc.destroy(); }
  }
  const layout = optionsForm(nup.options, { per: 4, pages: '20-19, 3, 3, 18' }).values;
  check(await sameAsSaved(nup, layout, 1), '모아 찍기에서 16쪽 뒤의 범위와 역순·중복이 저장한 첫 장과 일치');
  const copies = { ...layout, repeat: true, border: true };
  check(await sameAsSaved(nup, copies, 1), '한 쪽 반복 인쇄에서 미리 보기와 저장한 첫 장이 일치');
  const handouts = await openDoc((await nup.run({ files, opts: copies, progress() {} })).bytes);
  try {
    const expected = [20, 19, 3, 3, 18];
    check(handouts.numPages === expected.length, '반복 인쇄는 중복을 포함한 선택 쪽마다 한 장 생성');
    for (const [i, n] of expected.entries()) {
      const labels = (await pageText(handouts, i + 1)).match(/\d+/g);
      check(labels?.length === 4 && labels.every(label => label === String(n)),
        '반복 인쇄 ' + (i + 1) + '장에 원본 ' + n + '쪽을 네 번 배치');
    }
  } finally { await handouts.destroy(); }
  const special = "Budget $$ $& $' 2026";
  const named = new File([files[0]], special + '.pdf');
  const header = await headerFooter.run({
    files: [named], opts: { tl: 'ID {file} / {n}', pages: '2', size: 8, color: '#000000' }, progress() {},
  });
  const labeled = await openDoc(header.bytes);
  try {
    check((await pageText(labeled, 2)).includes('ID ' + special + ' / 2') &&
      (await pageText(labeled, 1)) === '1', '머리글의 파일명에 포함된 달러 기호와 치환 문자열을 그대로 유지');
  } finally { await labeled.destroy(); }
  const marks = { tl: '{n} / {N}', pages: '1,17-20', skipFirst: true, size: 10, color: '#000000' };
  const cap = (await headerFooter.preview({ files, opts: marks })).querySelector('canvas');
  const marked = await headerFooter.run({ files, opts: marks, progress() {} });
  const actual = await openDoc(marked.bytes);
  try {
    const saved = await renderPage(actual, 17, { width: cap.width });
    check(saved.toDataURL() === cap.toDataURL(), '표지 제외 시 17쪽 머리글 미리 보기와 원본 쪽 번호 일치');
  } finally { await actual.destroy(); }
  for (const action of ['preview','run']) {
    const opts = optionsForm(pageNumbers.options, { pages: '18-21' }).values;
    let error;
    try { await pageNumbers[action]({files, opts, progress(){}}); } catch (e) { error=e; }
    check(error?.name==='UserError' && error.message.includes('20쪽'), '쪽 번호 범위 초과 시 처리 중단 '+action);
  }
  const number = optionsForm(pageNumbers.options, { pages: '19, 17-18, 17', format: '{n} / {N}' }).values;
  check(await sameAsSaved(pageNumbers, number, 17), '쪽 번호 미리 보기에 실제 첫 대상 쪽과 중복을 뺀 전체 수 반영');
  const original = { ...number, format: 'custom', custom: '{n}/{N} ({page}/{pages})' };
  check(await sameAsSaved(pageNumbers, original, 17), '원본 쪽 번호를 쓴 미리 보기와 저장 결과가 일치');
  const stamped = await openDoc((await pageNumbers.run({ files, opts: original, progress() {} })).bytes);
  try {
    check((await pageText(stamped, 18)).includes('2/3 (18/20)'), '선택 순번과 원본 쪽 번호를 동시에 표시');
  } finally { await stamped.destroy(); }
  const padded = { ...number, digits: 3, start: 8 };
  const numbered = await pageNumbers.run({ files, opts: padded, progress() {} });
  const numberedDoc = await openDoc(numbered.bytes);
  try {
    check((await pageText(numberedDoc, 17)).includes('008 / 010') &&
      (await pageText(numberedDoc, 19)).includes('010 / 010') &&
      (await pageText(numberedDoc, 16)) === '16', '선택한 쪽에만 시작 번호와 마지막 번호의 빈 자리를 0으로 채움');
  } finally { await numberedDoc.destroy(); }
  check(await sameAsSaved(pageNumbers, padded, 17), '앞자리를 채운 쪽 번호와 미리 보기 일치');
  for (const [numerals, expected] of [['lower', 'iv/v (18/20)'], ['upper', 'IV/V (18/20)']]) {
    const roman = { ...original, numerals, start: 3, digits: 4 };
    const output = await openDoc((await pageNumbers.run({ files, opts: roman, progress() {} })).bytes);
    try {
      check((await pageText(output, 18)).includes(expected), '원본 쪽 수는 유지하고 선택 순번만 로마 숫자로 표시 ' + numerals);
    } finally { await output.destroy(); }
    check(await sameAsSaved(pageNumbers, roman, 17), '로마 숫자 미리 보기와 저장 결과 일치 ' + numerals);
  }
  for (const start of [0, 3998]) {
    for (const action of ['preview', 'run']) {
      let error;
      try { await pageNumbers[action]({ files, opts: { ...number, numerals: 'lower', start }, progress() {} }); }
      catch (e) { error = e; }
      check(error?.name === 'UserError' && error.message.includes('3999'), '로마 숫자 범위 초과 안내 ' + start + ' ' + action);
    }
  }
  number.pages = '2-';
  check(await sameAsSaved(pageNumbers, number, 2), '범위를 바꾸면 표지를 제외한 새 미리 보기 표시');
}

async function unevenSpreads(PDFDocument) {
  const doc = await PDFDocument.create();
  const spread = doc.addPage([680, 460]);
  spread.setCropBox(20, 30, 600, 400);
  const rotated = doc.addPage([400, 600]);
  rotated.setRotation(window.PDFLib.degrees(90));
  const files = [new File([await doc.save()], '펼침면.pdf')];
  const run = async opts => {
    const result = await halve.run({ files, opts, progress() {} });
    return (await PDFDocument.load(result.bytes)).getPages().map(p => p.getCropBox());
  };
  const half = await run({ pages: '1' });
  check(half.length === 3 && half[0].width === 300 && half[1].x === 320, '기존 설정은 펼침면 정중앙에서 자름');
  const lr = await run({ seam: 40, order: 'second', gutter: 12.7 });
  check(lr[0].x === 278 && lr[0].width === 342 && lr[1].x === 20 && lr[1].width === 222,
    '옆으로 치우친 제본선 양쪽 여백 제거 후 오른쪽부터 배치');
  check(lr[2].height === 342 && lr[3].height === 222, '회전한 스캔도 화면 기준으로 제본선 조정');
  const tb = await run({ pages: '1', dir: 'tb', seam: 25 });
  check(tb[0].y === 330 && tb[0].height === 100 && tb[1].y === 30 && tb[1].height === 300,
    '위아래 자르기는 보이는 위쪽부터 측정');
  let err;
  try { await run({ dir: 'tb', gutter: 30, seam: 10 }); } catch (e) { err = e; }
  check(err?.name === 'UserError', '좁은 쪽이 여백으로 사라지면 저장 중단');
}

async function interleaveScans(PDFDocument) {
  async function scan(name, numbers) {
    const doc = await PDFDocument.create();
    for (const n of numbers) doc.addPage([300 + n, 400]);
    return new File([await doc.save()], name, { type: 'application/pdf' });
  }
  const front = await scan('앞.pdf', [1, 3, 5]);
  const back = await scan('뒤.pdf', [2, 4, 6]);
  const reversed = await scan('뒤부터.pdf', [4, 2]);
  const form = optionsForm(merge.options, { duplex: true, outline: true });
  const select = form.el.querySelector('select');
  select.value = 'interleave';
  select.dispatchEvent(new Event('change'));
  async function order(second, reverseBack) {
    const opts = { ...form.values, reverseBack };
    const result = await merge.run({ files: [front, second], opts, progress() {} });
    const pdf = await PDFDocument.load(result.bytes);
    return pdf.getPages().map(page => page.getWidth() - 300).join();
  }
  check(await order(back, false) === '1,2,3,4,5,6', '스캔한 두 묶음을 한 쪽씩 번갈아 합치고 일반 합치기 설정은 무시');
  check(await order(reversed, true) === '1,2,3,4,5', '뒷면을 역순으로 읽고 마지막 단면 유지');
  const turned = await merge.run({ files: [front, reversed], opts: { ...form.values, reverseBack: true, rotateBack: true }, progress() {} });
  const turns = (await PDFDocument.load(turned.bytes)).getPages().map(p => p.getRotation().angle);
  check(turns.join() === '0,180,0,180,0', '역순 스캔의 뒷면만 회전하고 마지막 단면 보존');
  const short = await scan('누락.pdf', [2]);
  for (const files of [[front, short], [short, front], [front, back, short], [front, new File([], '잘못.png')]]) {
    let error;
    try { await merge.run({ files, opts: form.values, progress() {} }); }
    catch (e) { error = e; }
    check(error?.name === 'UserError', '교차 합치기 입력 확인 · ' + files.map(f => f.name).join(' / '));
  }
}

async function hangulSample() {
  const { HwpDocument } = await lib.rhwp();
  const doc = HwpDocument.createEmpty();
  try {
    doc.createBlankDocument();
    doc.insertText(0, 0, 0, '학습지 One');
    const first = new File([doc.exportHwp()], '학습지.HWP');
    doc.insertPageBreak(0, 0, 7);
    doc.insertText(0, 1, 0, '두 번째 Two');
    return [first, new File([doc.exportHwpx()], '정답.hwpx')];
  } finally { doc.free(); }
}

async function classCopies() {
  const { HwpDocument } = await lib.rhwp();
  const d = HwpDocument.createEmpty();
  const inputs = [];
  try {
    d.createBlankDocument();
    d.insertText(0, 0, 0, '{{학급}} 알림장 · {{학급}}');
    inputs.push(new File([d.exportHwp()], '안내문.hwp'), new File([d.exportHwpx()], '안내문.hwpx'));
  } finally { d.free(); }
  for (const original of inputs) {
    const request = { files: [original], opts: { marker: '{{학급}}', values: '1반\r\n\n2반' }, progress() {} };
    const view = await copies.preview(request);
    check(view.textContent.includes('바뀔 곳 2개 · 사본 2개'), '중복 문구와 빈 줄을 반영한 사본 미리 보기');
    const results = await copies.run(request);
    check(results.length === 2, '양식 하나에서 사본 두 개 생성');
    for (const [i, item] of results.entries()) {
      const saved = new HwpDocument(item.bytes);
      try {
        const text = JSON.parse(saved.getPageText(0)).trim();
        check(text === (i + 1) + '반 알림장 · ' + (i + 1) + '반' && item.name === '안내문_0' + (i + 1) + '.hwpx',
          '각 사본에 해당 반만 넣고 파일명에는 순번만 사용');
      } finally { saved.free(); }
    }
    for (const opts of [{ marker: '없는글', values: '1반' }, { marker: ' ', values: '반' },
      { marker: '{{학급}}', values: '\n' }, { marker: '{{학급}}', values: '{{학급}} 새 문구' }]) {
      let error;
      try { await copies.run({ ...request, opts }); } catch (e) { error = e; }
      check(error?.name === 'UserError', '잘못된 양식 입력으로 사본을 만들지 않음');
    }
  }
}

async function photoReport() {
  const { HwpDocument } = await lib.rhwp();
  const files = [];
  for (const [name, color, w, h] of [['첫 장', 'red', 180, 90], ['둘째', 'lime', 120, 260], ['마지막', 'blue', 80, 80]]) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = color;
    g.fillRect(0, 0, w, h);
    if (name === '마지막') g.clearRect(0, 0, 5, 5);
    files.push(new File([await new Promise(resolve => c.toBlob(resolve))], name + '.png', { type: 'image/png' }));
  }
  for (const caption of ['name', 'none', 'number']) {
    const out = await photoAlbum.run({ files, opts: { caption, width: 140 }, progress() {} });
    const doc = new HwpDocument(out.bytes);
    try {
      check(doc.pageCount() === 3 && out.name === '첫 장.hwpx', '사진 한 장당 한 쪽 유지 ' + caption);
      for (const [i, file] of files.entries()) {
        const heading = caption === 'name' ? file.name.slice(0, -4) : caption === 'number' ? '사진 ' + (i + 1) : '';
        check(JSON.parse(doc.getPageText(i)).trim() === heading, '사진 위 제목을 문서 글자로 유지 ' + i);
        const svg = new DOMParser().parseFromString(doc.renderPageSvg(i), 'image/svg+xml');
        const images = svg.querySelectorAll('image');
        const href = images[0]?.getAttribute('href') || images[0]?.getAttribute('xlink:href');
        check(images.length === 1 && href?.startsWith('data:image/'), '사진이 한 쪽에 하나씩 포함됨 ' + i);
        const image = new Image();
        image.src = href;
        await image.decode();
        const g = document.createElement('canvas').getContext('2d');
        g.drawImage(image, 0, 0, 10, 10);
        const rgb = g.getImageData(5, 5, 1, 1).data;
        check(rgb[i] > 220 && rgb[(i + 1) % 3] < 30, '저장한 사진의 순서 유지 ' + i);
      }
    } finally { doc.free(); }
  }
}

async function batchHangul(PDFDocument) {
  const [one, two] = await hangulSample();
  const run = (files, opts) => hwpBatch.run({ files, opts, progress() {} });
  const texts = await run([one, two], { output: 'txt', marks: true });
  check(texts[0].text === '── 1쪽 ──\n학습지 One\n' && texts[1].text.endsWith('── 2쪽 ──\n두 번째 Two\n'),
    'HWP와 HWPX 본문 추출과 원본 번호, 줄바꿈 보존');
  const single = await run([two], { output: 'txt', pages: '2' });
  check(single[0].text === '두 번째 Two\n', '한글 문서의 선택한 쪽만 텍스트로 저장');
  const pdfs = await run([one, new File([two], '학습지.hwpx')], { output: 'pdf', pages: '1', dpi: 150 });
  const outputs = normOutputs(pdfs);
  check(outputs[0].name === '학습지.pdf' && outputs[1].name === '학습지 (2).pdf' &&
    (await PDFDocument.load(pdfs[1].bytes)).getPageCount() === 1, '문서마다 한 쪽씩 PDF로 저장하고 동명 파일 구분');
  const png = await run([two], { output: 'png', pages: '2', dpi: 150 });
  check(png.length === 1 && png[0].blob.type === 'image/png', '한글 문서에서 선택한 쪽을 PNG로 저장');
  let error;
  try { await run([two, one], { output: 'txt', pages: '2' }); } catch (e) { error = e; }
  check(error?.name === 'UserError' && error.message.includes(one.name), '범위가 맞지 않는 원본의 이름 안내');
}

async function mixedPacket(PDFDocument) {
  const [hwp, hwpx] = await hangulSample();
  const pdf = await PDFDocument.create();
  pdf.addPage([300, 400]).drawText('EXTRA', { x: 40, y: 80 });
  const insert = new File([await pdf.save()], '자료.pdf');
  const canvas = document.createElement('canvas');
  canvas.getContext('2d').fillRect(0, 0, 100, 50);
  const image = new File([await new Promise(resolve => canvas.toBlob(resolve))], '사진.png');
  const result = await merge.run({ files: [hwp, insert, hwpx, image], opts: { duplex: true, outline: true }, progress() {} });
  const doc = await openDoc(result.bytes);
  try {
    check(doc.numPages === 7, '한글·PDF·HWPX·사진 혼합 출력과 양면 인쇄 빈 쪽');
    const marks = await readOutline(doc);
    check(marks.map(m => m.title).join() === '학습지,자료,정답,사진' &&
      marks.map(m => m.page).join() === '0,2,4,6', '한글 문서의 실제 쪽 수를 반영한 책갈피');
    check((await pageText(doc, 3)).includes('EXTRA'), '혼합 자료에서 원본 PDF 글자 유지');
    for (const n of [1, 5, 6]) {
      const c = await renderPage(doc, n, { width: 640 });
      check(c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some(v => v < 190),
        '한글 문서가 빈 쪽으로 출력되지 않음 ' + n);
    }
  } finally { await doc.destroy(); }
}

async function duplexMerge(PDFDocument) {
  const front = await PDFDocument.create();
  const page = front.addPage([400, 600]);
  page.setCropBox(20, 30, 360, 540);
  page.setRotation(window.PDFLib.degrees(90));
  page.drawText('A', { x: 50, y: 60 });
  const next = await PDFDocument.create();
  next.addPage([300, 400]);
  const files = [new File([await front.save()], '회전.pdf'), new File([await next.save()], '다음.pdf')];
  const merged = await merge.run({ files, opts: { duplex: true, outline: true }, progress() {} });
  const doc = await openDoc(merged.bytes);
  try {
    const back = await doc.getPage(2);
    const view = back.getViewport({ scale: 1 });
    check(doc.numPages === 3 && view.width === 540 && view.height === 360,
      '양면 합치기에서 빈 뒷면도 앞면의 잘린 크기와 회전 방향 유지');
    check(!(await back.getTextContent()).items.length, '빈 뒷면에 앞면 내용이 복제되지 않음');
    const marks = await readOutline(doc);
    check(marks[1]?.title === '다음' && marks[1].page === 2, '다음 문서 책갈피가 빈 쪽을 건너뜀');
  } finally { await doc.destroy(); }
  const plain = await merge.run({ files, opts: { duplex: false }, progress() {} });
  check((await PDFDocument.load(plain.bytes)).getPageCount() === 2, '일반 합치기는 빈 쪽을 추가하지 않음');
}

async function splitPdf(PDFDocument) {
  // 쪽마다 너비를 다르게 두면 결과 파일을 다시 열어 원래 쪽 번호를 알아낼 수 있습니다.
  const doc = await PDFDocument.create();
  for (let page = 1; page <= 8; page++) doc.addPage([300 + page, 400]);
  const file = new File([await doc.save()], '수업.pdf', { type: 'application/pdf' });
  const form = optionsForm(split.options, { mode: 'ranges' });
  root.replaceChildren(form.el);
  type(form.el.querySelector('textarea'), '1-2, 9-');
  for (const action of ['preview', 'run']) {
    let error;
    try {
      await split[action]({ files: [file], opts: form.values, progress() {} });
    } catch (e) { error = e; }
    check(error?.name === 'UserError' && error.message.includes('2번째 파일') && error.message.includes('8쪽'),
      '잘못된 범위가 있는 파일과 문서 쪽 수 안내 · ' + action);
  }
  const ranges = '１\n３\n６ ～ ４ ８，２－３';
  type(form.el.querySelector('textarea'), ranges);
  check(form.values.ranges === ranges, '범위 입력란에 붙여 넣은 줄바꿈 보존');
  const input = { files: [file], opts: form.values };
  const preview = await split.preview(input);
  const names = [...preview.querySelectorAll('.og-plan-name')].map(el => el.textContent);
  const outputs = await split.run({ ...input, progress() {} });
  check(outputs.length === 4 && names.length === 4 && outputs.every((o, i) => o.name === names[i]),
    '줄바꿈과 전각 쉼표로 나눈 파일 4개의 이름이 미리 보기와 일치');
  const chapters = { files: [file], opts: { mode: 'starts', starts: '4, 7' } };
  const chapterNames = [...(await split.preview(chapters)).querySelectorAll('.og-plan-name')].map(n => n.textContent);
  const sections = await split.run({ ...chapters, progress() {} });
  check(JSON.stringify(await readGroups(sections)) === '[[1,2,3],[4,5,6],[7,8]]'
    && sections.every((out, i) => out.name === chapterNames[i]), '장 시작 쪽으로 나눈 모든 쪽과 파일명 확인');
  const parts = await split.run({ files:[file], opts:{mode:'parts',parts:3}, progress(){} });
  check(JSON.stringify(await readGroups(parts)) === '[[1,2,3],[4,5,6],[7,8]]', '8쪽을 3파일로 균등 분배');
  async function readGroups(results) {
    const groups = [];
    for (const out of results) {
      const pdf = await PDFDocument.load(out.bytes);
      groups.push(pdf.getPages().map(p => p.getWidth() - 300));
    }
    return groups;
  }
  const groups = await readGroups(outputs);
  check(JSON.stringify(groups) === '[[1],[3],[6,5,4,8],[2,3]]', '나눈 PDF를 다시 열어 파일별 쪽 순서와 역순 범위 확인');
  type(form.el.querySelector('textarea'), '짝수 １，홀수 ８\n７－end、３　３　１');
  const mixed = await readGroups(await split.run({ ...input, progress() {} }));
  check(JSON.stringify(mixed.slice(0, 2)) === '[[2,4,6,8,1],[1,3,5,7,8]]', '홀짝 선택 뒤에 덧붙인 쪽을 맨 뒤에 보존');
  check(JSON.stringify(mixed.slice(2)) === '[[7,8],[3,3,1]]', '문서 끝까지 나누고 같은 쪽의 반복도 그대로 저장');
  type(form.el.querySelector('textarea'), '1-2, 1 2, 1-2, 8');
  const repeated = await split.preview(input);
  const shown = [...repeated.querySelectorAll('.og-plan-name')].map(el => el.textContent);
  const results = normOutputs(await split.run({ ...input, progress() {} }));
  const JSZip = await lib.jszip();
  const zip = await JSZip.loadAsync(await (await zipOutputs(results)).arrayBuffer());
  check(shown.join() === '수업_1-2.pdf,수업_1-2 (2).pdf,수업_1-2 (3).pdf,수업_8.pdf' &&
    results.every((o, i) => o.name === shown[i] && zip.file(shown[i])) && Object.keys(zip.files).length === 4,
    '같은 쪽 묶음이 반복돼도 미리 보기·저장·ZIP 이름이 모두 일치');
  root.replaceChildren();
}

async function selectPageRange(PDFDocument) {
  const doc = await PDFDocument.create();
  for (const w of [101, 102, 103, 104, 105]) doc.addPage([w, 200]);
  const file = new File([await doc.save()], '연습지.pdf', { type: 'application/pdf' });
  const cleanup = [];
  root.replaceChildren();
  try {
    await organize.mount(root, { id: 'organize', initialFiles: [file], onCleanup: f => cleanup.push(f) });
    const button = text => [...root.querySelectorAll('button')].find(el => el.textContent === text);
    const selected = () => [...root.querySelectorAll('.og-cell')].flatMap((el, i) =>
      el.getAttribute('aria-selected') === 'true' ? [i + 1] : []).join(',');
    button('순서 뒤집기').click();
    button('짝수').click();
    check(selected() === '2,4' && button('범위 선택'), '쪽 정리에서 범위 선택 열기');
    button('범위 선택').click();
    const field = () => document.querySelector('.modal-box textarea');
    const apply = () => document.querySelector('.modal-box .btn-primary');
    type(field(), '1,'.repeat(256) + '7');
    check(apply().disabled && field().value.endsWith('7'), '긴 범위의 끝 번호를 자르지 않고 적용 차단');
    type(field(), '3-7');
    check(apply().disabled && selected() === '2,4', '잘못된 범위를 고치는 동안 선택 유지');
    key(field(), 'Escape');
    await waitFor(() => button('범위 선택') === document.activeElement);
    check(!field() && selected() === '2,4', '범위 선택 취소 시 기존 선택 유지');
    button('범위 선택').click();
    type(field(), '５，３～２\n２');
    key(field(), 'Enter', { isComposing: true });
    check(field() && !apply().disabled, '한글 조합 중에는 범위 적용 보류');
    key(field(), 'Enter');
    await waitFor(() => !field() && selected() === '2,3,5');
    check(button('범위 선택') === document.activeElement, '범위 선택 후 단추로 초점 복귀');
    button('선택한 쪽만 저장').click();
    await waitFor(() => root.querySelector('.result'));
    root.querySelector('.result-item button').click();
    const blob = await downloads.pop().blob;
    const pdf = await PDFDocument.load(await blob.arrayBuffer());
    check(pdf.getPages().map(p => p.getWidth()).join(',') === '104,103,101',
      '뒤집은 목록 기준으로 중복 없이 선택하고 화면 순서대로 PDF 저장');
  } finally {
    for (const fn of cleanup) fn();
    root.replaceChildren();
  }
}

start.onclick = async () => {
  start.disabled = true;
  report.textContent = '검사 중…\n';
  downloads.length = 0;
  root.replaceChildren();
  const cleanups = [];
  document.addEventListener('click', captureDownload, true);
  try {
    const { PDFDocument } = await lib.pdflib();
    const doc = await PDFDocument.create();
    doc.addPage(); doc.addPage();
    const file = new File([await doc.save()], '시험.pdf', { type: 'application/pdf' });
    await edit(file, cleanups);
    for (const cleanup of cleanups.splice(0)) cleanup();
    await rename(file);
    await editSvg();
    await splitPdf(PDFDocument);
    await classCopies();
    await photoReport();
    await batchHangul(PDFDocument);
    await mixedPacket(PDFDocument);
    await duplexMerge(PDFDocument);
    await unevenSpreads(PDFDocument);
    await interleaveScans(PDFDocument);
    await extractedTextSummary(PDFDocument);
    await selectedPreview(PDFDocument);
    await foldedSections(PDFDocument);
    await joinPages(PDFDocument);
    await selectPageRange(PDFDocument);
    await findInViewer(PDFDocument);
    report.textContent += '모든 검사 통과';
  } catch (e) {
    report.textContent += '실패 · ' + e.message;
    console.error(e);
  } finally {
    document.removeEventListener('click', captureDownload, true);
    for (const cleanup of cleanups) cleanup();
    start.disabled = false;
  }
};
