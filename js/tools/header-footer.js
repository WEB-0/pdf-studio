import { uiText } from '../lang.js';
// 머리글·바닥글 — 학교명·날짜·문서 이름·쪽 번호를 쪽마다
import { baseName, UserError } from '../core/files.js';
import { loadPdf, newPdf, savePdf, inView, koreanFont, drawTextAt, color, mm } from '../core/pdf.js';
import { mountSimpleTool } from '../core/ui.js';
import { selPages, renderOut, num } from './_ly-common.js';

const SLOTS = [['tl', uiText('왼쪽 위')], ['tc', uiText('가운데 위')], ['tr', uiText('오른쪽 위')], ['bl', uiText('왼쪽 아래')], ['bc', uiText('가운데 아래')], ['br', uiText('오른쪽 아래')]];
const PRESETS = {
  school: { tr: uiText('○○학교'), bc: '- {n} -' },
  file: { tl: '{file}', br: '{n} / {N}' },
  notice: { tl: uiText('○○학교 가정통신문'), tr: '{date}', bc: '- {n} -' },
  date: { tl: '{date}', tr: uiText('○○학교'), bc: '{n}' },
  clear: {},
};
const START = 'school';

const def = {
  action: uiText('머리글·바닥글 넣기'),
  help: [
    uiText('PDF를 넣고 ‘빠른 채우기’에서 비슷한 모양을 고른 뒤, 여섯 칸의 글자를 고칩니다.'),
    uiText('{n} 은 쪽 번호, {N} 은 전체 쪽 수, {date} 는 오늘 날짜, {file} 은 파일 이름으로 바뀝니다.'),
    uiText('미리 보기로 확인한 뒤 ‘머리글·바닥글 넣기’를 누릅니다.'),
  ],
  options: [
    { id: 'preset', type: 'select', label: uiText('빠른 채우기'), default: START, choices: [['school', uiText('학교명 + 쪽 번호')], ['file', uiText('파일 이름 + 쪽 번호/전체')], ['notice', uiText('가정통신문 (제목·날짜·쪽 번호)')], ['date', uiText('날짜 + 학교명 + 쪽 번호')], ['clear', uiText('모두 비우기')]], hint: uiText('고르면 아래 여섯 칸이 채워집니다. 채운 뒤 자유롭게 고치세요.') },
    ...SLOTS.map(([id, label]) => ({ id, type: 'text', label, default: PRESETS[START][id] || '', placeholder: uiText('비워 두면 넣지 않음') })),
    { id: 'size', type: 'number', label: uiText('글자 크기'), default: 10, min: 6, max: 36, unit: 'pt' },
    { id: 'color', type: 'color', label: uiText('색'), default: '#4f6076', swatches: ['#000000', '#4f6076', '#8a94a6', '#2268e8', '#d92d20'] },
    { id: 'margin', type: 'number', label: uiText('가장자리에서 떨어진 거리'), default: 10, min: 3, max: 50, unit: 'mm' },
    { id: 'line', type: 'check', label: uiText('구분선 긋기'), hint: uiText('머리글 아래, 바닥글 위에 가는 선을 긋습니다.'), default: false },
    { id: 'skipFirst', type: 'check', label: uiText('첫 쪽 제외'), hint: uiText('표지에는 넣지 않습니다.'), default: false },
    { id: 'pages', type: 'pages', label: uiText('넣을 쪽') },
  ],
  async preview({ files, opts }) {
    const result = await def.run({ files, opts: { ...opts, _preview: true }, progress() {} });
    return renderOut(new Blob([result.bytes], { type: 'application/pdf' }));
  },
  // ‘빠른 채우기’를 고르면 여섯 칸을 채워 줍니다.
  mount(root, ctx) {
    const m = mountSimpleTool(root, def, ctx);
    let last = m.form.values.preset;
    m.form.el.addEventListener('change', () => {
      const p = m.form.values.preset;
      if (p === last) return;
      last = p;
      if (PRESETS[p]) for (const [id] of SLOTS) m.form.set(id, PRESETS[p][id] || '');
    });
    return m;
  },
  async run({ files, opts, progress }) {
    const slots = SLOTS.map(([id]) => [id, String(opts[id] || '').trim()]).filter(s => s[1]);
    if (!slots.length) throw new UserError(uiText('넣을 글자가 없습니다. 여섯 칸 중 하나 이상을 채워 주세요.'));
    const source = await loadPdf(files[0]);
    const total = source.getPageCount();
    let idx = selPages({ ...opts, _preview: false }, total, files[0]);
    if (opts.skipFirst) idx = idx.filter(i => i !== 0);
    if (!idx.length) throw new UserError(uiText('넣을 쪽이 없습니다.'));
    // 원본에서 표지와 범위를 먼저 적용하고 미리 보기에는 첫 대상만 복사합니다.
    const doc = opts._preview ? await newPdf() : source;
    if (opts._preview) {
      idx = idx.slice(0, 1);
      const [first] = await doc.copyPages(source, idx);
      doc.addPage(first);
    }
    const pages = doc.getPages();
    const d = new Date();
    const date = `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`;
    const file = baseName(files[0].name);
    const fillIn = (t, n) => t.replaceAll('{n}', n).replaceAll('{N}', total).replaceAll('{date}', date).replaceAll('{file}', () => file);
    const all = slots.map(s => fillIn(s[1], 0)).join('');
    const font = /^[\x20-\x7e]*$/.test(all) ? await doc.embedFont(window.PDFLib.StandardFonts.Helvetica) : await koreanFont(doc, all);
    const size = num(opts.size, 4, 72, 10), m = mm(num(opts.margin, 0, 80, 10));
    const hasTop = slots.some(s => s[0][0] === 't'), hasBottom = slots.some(s => s[0][0] === 'b');
    const asc = font.heightAtSize(size, { descender: false });
    for (let k = 0; k < idx.length; k++) {
      const page = pages[opts._preview ? 0 : idx[k]];
      await inView(page, v => {
        for (const [id, t] of slots) {
          const top = id[0] === 't', side = id[1];
          drawTextAt(page, fillIn(t, idx[k] + 1), {
            x: side === 'l' ? m : side === 'r' ? v.W - m : v.W / 2, y: top ? v.H - m : m,
            font, size, hex: opts.color, anchor: side + (top ? 't' : 'b'),
          });
        }
        if (opts.line) {
          const gap = size * 0.45;
          const line = y => page.drawLine({ start: { x: m, y }, end: { x: v.W - m, y }, thickness: 0.5, color: color(opts.color), opacity: 0.6 });
          if (hasTop) line(v.H - m - asc - gap);
          if (hasBottom) line(m + asc + gap);
        }
      });
      if (k % 30 === 0) progress(k / idx.length, uiText`${k + 1} / ${idx.length}쪽`);
    }
    progress(1, uiText('저장 중'));
    return { name: file + uiText('_머리글.pdf'), bytes: await savePdf(doc) };
  },
};
export default def;
