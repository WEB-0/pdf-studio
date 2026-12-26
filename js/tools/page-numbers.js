import { uiText } from '../lang.js';
// 쪽 번호 넣기
import { baseName, UserError } from '../core/files.js';
import { loadPdf, savePdf, exportPages, inView, koreanFont, drawTextAt, mm } from '../core/pdf.js';
import { previewRun } from '../core/ui.js';

const romanDigits = [
  [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
  [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
];

export function romanNumber(n) {
  if (!Number.isInteger(n) || n < 1 || n > 3999) {
    throw new UserError(uiText('로마 숫자는 시작 번호와 마지막 번호가 모두 1~3999 사이의 정수여야 합니다.'));
  }
  let text = '';
  for (const [value, symbol] of romanDigits) {
    while (n >= value) {
      text += symbol;
      n -= value;
    }
  }
  return text;
}

const def = {
  action: uiText('쪽 번호 넣기'),
  help: [
    uiText('PDF를 넣고 번호가 들어갈 위치를 고릅니다.'),
    uiText('표지처럼 번호를 빼고 싶은 쪽이 있으면 ‘번호를 넣을 쪽’에 “2-” 처럼 적습니다.'),
    uiText('미리 보기로 확인한 뒤 ‘쪽 번호 넣기’를 누릅니다.'),
  ],
  options: [
    { id: 'pos', type: 'pos', label: uiText('위치'), default: 'bc', only: ['tl', 'tc', 'tr', 'bl', 'bc', 'br'] },
    { id: 'format', type: 'select', label: uiText('형식'), default: '{n}', choices: [['{n}', '1'], ['- {n} -', '- 1 -'], ['{n} / {N}', '1 / 10'], [uiText('{n}쪽'), uiText('1쪽')], [uiText('{N}쪽 중 {n}쪽'), uiText('10쪽 중 1쪽')], ['custom', uiText('직접 입력')]] },
    { id: 'custom', type: 'text', label: uiText('직접 입력'), default: '{n} / {N}', showIf: o => o.format === 'custom', hint: uiText('{n}은 새 번호, {N}은 마지막 번호입니다. 원본 쪽 번호는 {page}, 원본 전체 쪽 수는 {pages}를 쓰세요.') },
    { id: 'start', type: 'number', label: uiText('시작 번호'), default: 1, min: 0, max: 9999 },
    { id: 'numerals', type: 'select', label: uiText('번호 표기'), default: 'decimal',
      choices: [['decimal', '1, 2, 3, 4'], ['lower', 'i, ii, iii, iv'], ['upper', 'I, II, III, IV']],
      hint: uiText('로마 숫자는 1~3999까지 쓸 수 있습니다. 원본 쪽 번호는 숫자 1, 2, 3으로 표시합니다.') },
    { id: 'digits', type: 'select', showIf: o => !o.numerals || o.numerals === 'decimal', label: uiText('최소 자릿수'), default: 1, choices: [[1, uiText('기본 (1)')], [2, uiText('두 자리 (01)')], [3, uiText('세 자리 (001)')], [4, uiText('네 자리 (0001)')]] },
    { id: 'pages', type: 'pages', label: uiText('번호를 넣을 쪽'), hint: uiText('비워 두면 모든 쪽. 표지를 빼려면 “2-” 처럼 적으세요.') },
    { id: 'size', type: 'number', label: uiText('글자 크기'), default: 11, min: 6, max: 48, unit: 'pt' },
    { id: 'margin', type: 'number', label: uiText('가장자리에서 떨어진 거리'), default: 10, min: 3, max: 50, unit: 'mm' },
    { id: 'color', type: 'color', label: uiText('색'), default: '#000000', swatches: ['#000000', '#4f6076', '#8a94a6', '#2268e8', '#d92d20'] },
    { id: 'mirror', type: 'check', label: uiText('양면 인쇄용 (바깥쪽 정렬)'), hint: uiText('홀수 번호는 오른쪽, 짝수 번호는 왼쪽에 넣습니다.'), default: false, showIf: o => o.pos[1] !== 'c' },
  ],
  preview: previewRun(1, () => def),
  async run({ files, opts, progress }) {
    const doc = await loadPdf(files[0]);
    const pages = doc.getPages();
    const idx = opts._preview ? [0] : [...new Set(exportPages(opts.pages, pages.length))].sort((a, b) => a - b);
    const count = opts._preview ? (files[0]._totalPages || pages.length) : idx.length;
    const tpl = opts.format === 'custom' ? (opts.custom || '{n}') : opts.format;
    const last = opts.start + count - 1;
    const roman = opts.numerals === 'upper' || opts.numerals === 'lower';
    const padded = n => String(n).padStart(roman ? 1 : (opts.digits ?? 1), '0');
    const formatNumber = n => {
      if (!roman) return padded(n);
      const text = romanNumber(n);
      return opts.numerals === 'lower' ? text.toLowerCase() : text;
    };
    const lastLabel = formatNumber(last);
    const sourceCount = opts._preview ? (files[0]._sourcePages ?? pages.length) : pages.length;
    const label = (n, index = 0) => {
      const source = opts._preview ? (files[0]._sourceFirst ?? 1) : index + 1;
      return tpl.replaceAll('{n}', formatNumber(n)).replaceAll('{N}', lastLabel)
        .replaceAll('{page}', padded(source)).replaceAll('{pages}', padded(sourceCount));
    };
    // 숫자·영문만 쓰면 PDF 기본 글꼴로 충분합니다(글꼴을 내려받지 않아도 됨).
    const font = /^[\x20-\x7e]*$/.test(label(opts.start))
      ? await doc.embedFont(window.PDFLib.StandardFonts.Helvetica)
      : await koreanFont(doc, tpl);
    const m = mm(opts.margin);
    for (let k = 0; k < idx.length; k++) {
      if (k % 30 === 0) progress(k / idx.length, uiText`${k + 1} / ${idx.length}쪽`);
      const n = opts.start + k;
      let side = opts.pos[1];
      if (opts.mirror && side !== 'c') side = n % 2 === 1 ? 'r' : 'l';
      const top = opts.pos[0] === 't';
      await inView(pages[idx[k]], v => drawTextAt(pages[idx[k]], label(n, idx[k]), {
        x: side === 'l' ? m : side === 'r' ? v.W - m : v.W / 2,
        y: top ? v.H - m : m,
        font, size: opts.size, hex: opts.color, anchor: side + (top ? 't' : 'b'),
      }));
    }
    progress(1, uiText('저장 중'));
    return { name: baseName(files[0].name) + uiText('_쪽번호.pdf'), bytes: await savePdf(doc) };
  },
};
export default def;
