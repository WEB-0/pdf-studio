import { uiText } from '../lang.js';
// 소책자 만들기 — 양면으로 뽑아 반으로 접으면 책이 되도록 쪽을 배치
import { baseName, UserError, normOutputs, tick } from '../core/files.js';
import { loadPdf, newPdf, savePdf, drawPageIn, mm } from '../core/pdf.js';
import { paperSize, selPages, embedAll, prune, renderOut, num } from './_ly-common.js';

const HOW = uiText('인쇄할 때 ‘양면 인쇄’와 ‘짧은 쪽으로 넘기기(짧은 가장자리 묶음)’를 고르세요. 나온 종이를 묶음별로 겹쳐 반으로 접으세요.');

// 미리 보기에서 같은 파일을 매번 다시 읽지 않도록 잠깐 기억해 둡니다.
const loaded = new WeakMap();
const cachedLoad = file => { if (!loaded.has(file)) loaded.set(file, loadPdf(file)); return loaded.get(file); };

// 먼저 접을 종이끼리 묶고 각 묶음 안에서만 바깥 쪽과 안쪽 쪽을 짝짓습니다.
export function bookletSides(count, sheets, right = false) {
  const total = Math.ceil(count / 4) * 4;
  const step = Number.isInteger(sheets) && sheets > 0 ? 4 * sheets : total;
  const sides = [];
  for (let start = 0; start < total; start += step) {
    const end = Math.min(start + step, total);
    for (let i = start, j = end - 1; i < j; i += 2, j -= 2) {
      sides.push([j, i], [i + 1, j - 1]);
    }
  }
  return right ? sides.map(([l, r]) => [r, l]) : sides;
}

const def = {
  action: uiText('소책자 만들기'),
  help: [
    uiText('PDF를 넣고 인쇄할 용지를 고릅니다. A4에 뽑으면 A5 크기의 책이 됩니다.'),
    uiText('쪽 수가 4의 배수가 아니면 뒤쪽에 빈 쪽이 자동으로 들어갑니다.'),
    uiText('결과를 ‘양면 인쇄 · 짧은 쪽으로 넘기기’로 뽑아 반으로 접습니다.'),
  ],
  options: [
    { id: 'paper', type: 'select', label: uiText('인쇄할 용지'), default: 'A4', choices: [['A4', uiText('A4 (접으면 A5 책)')], ['B4', uiText('B4 (접으면 B5 책)')], ['A3', uiText('A3 (접으면 A4 책)')], ['B5', uiText('B5 (접으면 B6 책)')], ['Letter', 'Letter']] },
    { id: 'sheets', type: 'select', label: uiText('한 번에 접을 종이 수'), default: 0,
      choices: [[0, uiText('전부 한 묶음')], [1, uiText('1장 (4쪽)')], [2, uiText('2장 (8쪽)')], [4, uiText('4장 (16쪽)')], [8, uiText('8장 (32쪽)')]],
      hint: uiText('인쇄한 순서대로 지정한 장수씩 따로 접고 묶음 순서대로 포개세요. 마지막 묶음만 짧아질 수 있습니다.') },
    { id: 'bind', type: 'seg', label: uiText('묶는 쪽'), default: 'left', choices: [['left', uiText('왼쪽 (가로쓰기)')], ['right', uiText('오른쪽 (세로쓰기)')]] },
    { id: 'inner', type: 'number', label: uiText('가운데 여백 (접는 쪽)'), default: 0, min: 0, max: 30, unit: 'mm', hint: uiText('두꺼운 책은 3~5mm쯤 주면 접힌 쪽 글자가 잘 보입니다.') },
    { id: 'outer', type: 'number', label: uiText('바깥 여백'), default: 0, min: 0, max: 30, unit: 'mm' },
    { id: 'fold', type: 'check', label: uiText('접는 선 표시'), default: false },
    { id: 'pages', type: 'pages', label: uiText('책으로 만들 쪽') },
    { type: 'note', label: HOW },
  ],
  resultNote: HOW,
  async preview({ files, opts, ctx }) {
    const out = normOutputs(await def.run({ files, opts: { ...opts, _preview: true }, progress() {}, ctx }));
    return renderOut(out[0].blob, { pick: () => [1, 2], cls: 'col', caption: k => (k ? uiText('첫 장 뒷면') : uiText('첫 장 앞면') + (out[0].note ? uiText` · 전체 ${out[0].note}` : '')) });
  },
  async run({ files, opts, progress }) {
    const L = window.PDFLib;
    const preview = !!opts._preview;
    const src = preview ? await cachedLoad(files[0]) : await loadPdf(files[0]);
    // 미리 보기도 실제 문서 전체를 기준으로 첫 장을 보여 줍니다.
    const idx = selPages({ ...opts, _preview: false }, src.getPageCount(), files[0], { keepOrder: true });
    const allSides = bookletSides(idx.length, opts.sheets, opts.bind === 'right');
    const N = allSides.length * 2;
    const [W, H] = paperSize(opts.paper, true);
    const inner = mm(num(opts.inner, 0, 40, 0)), outer = mm(num(opts.outer, 0, 40, 0));
    const hw = W / 2 - inner - outer, hh = H - 2 * outer;
    if (hw < 30 || hh < 30) throw new UserError(uiText('여백이 너무 커서 쪽을 넣을 자리가 없습니다. 값을 줄여 주세요.'));

    const sides = preview ? allSides.slice(0, 2) : allSides;
    const groups = opts.sheets ? Math.ceil(N / 4 / opts.sheets) : 1;

    const out = await newPdf();
    const need = [...new Set(sides.flat().filter(i => i < idx.length))];
    const embs = await embedAll(out, src, need.map(i => idx[i]));
    const at = new Map(need.map((i, k) => [i, embs[k]]));
    const grey = L.rgb(0.6, 0.63, 0.68);
    for (let s = 0; s < sides.length; s++) {
      if (s % 8 === 0) { progress(s / sides.length, uiText`${Math.floor(s / 2) + 1} / ${sides.length / 2}장`); await tick(); }
      const page = out.addPage([W, H]);
      sides[s].forEach((i, k) => {
        const e = at.get(i);
        if (!e) return;                                // 채워 넣은 빈 쪽
        drawPageIn(page, e, { x: k ? W / 2 + inner : outer, y: outer, width: hw, height: hh });
      });
      if (opts.fold) page.drawLine({ start: { x: W / 2, y: 0 }, end: { x: W / 2, y: H }, thickness: 0.4, color: grey, dashArray: [3, 3] });
    }
    progress(1, uiText('저장 중'));
    await prune(out);
    const blank = N - idx.length;
    return {
      name: baseName(files[0].name) + uiText('_소책자.pdf'), bytes: await savePdf(out),
      note: uiText`종이 ${N / 4}장(양면)` + (groups > 1 ? uiText` · ${groups}묶음` : '') + (blank ? uiText` · 빈 쪽 ${blank}쪽 추가` : ''),
    };
  },
};
export default def;
