import { uiText } from '../lang.js';
// 워터마크 — 글자나 이미지를 쪽마다 깔기
import { ACCEPT, baseName, UserError } from '../core/files.js';
import { loadPdf, savePdf, exportPages, inView, koreanFont, drawTextAt, embedCanvas } from '../core/pdf.js';
import { fileToCanvas } from '../core/image.js';
import { previewRun } from '../core/ui.js';

const isText = o => o.kind === 'text';

const def = {
  action: uiText('워터마크 넣기'),
  help: [
    uiText('PDF를 넣습니다.'),
    uiText('글자(예: 대외비, 사본, 학교 이름) 또는 로고 이미지를 고릅니다.'),
    uiText('오른쪽 미리 보기를 보면서 크기·기울기·진하기를 맞춥니다.'),
  ],
  options: [
    { id: 'kind', type: 'seg', label: uiText('종류'), choices: [['text', uiText('글자')], ['image', uiText('이미지')]], default: 'text' },
    { id: 'text', type: 'textarea', rows: 2, label: uiText('글자'), default: uiText('대외비'), showIf: isText, hint: uiText('줄을 바꾸면 여러 줄로 들어갑니다.') },
    { id: 'image', type: 'file', label: uiText('이미지 (로고·도장)'), accept: ACCEPT.image, showIf: o => !isText(o), hint: uiText('배경이 투명한 PNG가 가장 깔끔합니다.') },
    { id: 'layout', type: 'seg', label: uiText('배치'), choices: [['center', uiText('가운데')], ['tile', uiText('반복')], ['pos', uiText('위치 지정')]], default: 'center' },
    { id: 'pos', type: 'pos', label: uiText('위치'), default: 'br', showIf: o => o.layout === 'pos' },
    { id: 'size', type: 'range', label: uiText('크기 (쪽 너비 대비)'), min: 5, max: 100, step: 1, default: 45, unit: '%' },
    { id: 'angle', type: 'range', label: uiText('기울기'), min: -90, max: 90, step: 5, default: 30, unit: '°' },
    { id: 'opacity', type: 'range', label: uiText('진하기'), min: 5, max: 100, step: 5, default: 20, unit: '%' },
    { id: 'color', type: 'color', label: uiText('색'), default: '#d92d20', showIf: isText },
    { id: 'bold', type: 'check', label: uiText('굵은 글씨'), default: true, showIf: isText },
    { id: 'pages', type: 'pages', label: uiText('넣을 쪽') },
  ],
  preview: previewRun(1, () => def),
  async run({ files, opts, progress }) {
    const doc = await loadPdf(files[0]);
    const pages = doc.getPages();
    const idx = opts._preview ? [0] : [...new Set(exportPages(opts.pages, pages.length))];
    const L = window.PDFLib;
    const opacity = opts.opacity / 100;
    let font, img, ratio;                         // ratio = 높이 ÷ 너비
    const text = String(opts.text || '').trim();
    if (isText(opts)) {
      if (!text) throw new UserError(uiText('워터마크로 넣을 글자를 적어 주세요.'));
      font = await koreanFont(doc, text, opts.bold ? 'bold' : 'regular');
    } else {
      if (!opts.image) throw new UserError(uiText('워터마크로 쓸 이미지를 골라 주세요.'));
      const c = await fileToCanvas(opts.image, { maxSide: 2000 });
      img = await embedCanvas(doc, c, { format: 'png' });
      ratio = c.height / c.width;
    }
    const lines = text.split('\n');
    const rad = opts.angle * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);

    for (let k = 0; k < idx.length; k++) {
      if (k % 20 === 0) progress(k / idx.length, uiText`${k + 1} / ${idx.length}쪽`);
      const page = pages[idx[k]];
      await inView(page, v => {
        const w = v.W * opts.size / 100;
        let h, size;
        if (font) {
          const w1 = Math.max(...lines.map(t => font.widthOfTextAtSize(t, 100))) / 100 || 1;
          size = w / w1;
          h = font.heightAtSize(size, { descender: false }) + size * 1.35 * (lines.length - 1);
        } else h = w * ratio;
        // 기울인 뒤 차지하는 가로·세로
        const bw = Math.abs(w * cos) + Math.abs(h * sin), bh = Math.abs(w * sin) + Math.abs(h * cos);
        const put = (cx, cy) => {
          if (font) drawTextAt(page, text, { x: cx, y: cy, font, size, anchor: 'cm', angle: opts.angle, hex: opts.color, opacity });
          else page.drawImage(img, {
            x: cx - (w / 2 * cos - h / 2 * sin), y: cy - (w / 2 * sin + h / 2 * cos),
            width: w, height: h, rotate: L.degrees(opts.angle), opacity,
          });
        };
        if (opts.layout === 'tile') {
          const sx = bw + Math.max(30, bw * 0.35), sy = bh + Math.max(30, bh * 0.6);
          let row = 0;
          for (let y = sy / 2; y < v.H + sy / 2; y += sy, row++) {
            for (let x = (row % 2 ? 0 : sx / 2); x < v.W + sx / 2; x += sx) put(x, y);
          }
        } else if (opts.layout === 'pos') {
          const m = 24, p = opts.pos || 'br';
          const cx = p[1] === 'l' ? m + bw / 2 : p[1] === 'r' ? v.W - m - bw / 2 : v.W / 2;
          const cy = p[0] === 't' ? v.H - m - bh / 2 : p[0] === 'b' ? m + bh / 2 : v.H / 2;
          put(cx, cy);
        } else put(v.W / 2, v.H / 2);
      });
    }
    progress(1, uiText('저장 중'));
    return { name: baseName(files[0].name) + uiText('_워터마크.pdf'), bytes: await savePdf(doc) };
  },
};
export default def;
