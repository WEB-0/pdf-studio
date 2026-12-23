import { uiText } from '../lang.js';
// PDF를 PPT로 — 쪽마다 그림 한 장짜리 슬라이드로
import { baseName, UserError, tick, MIME } from '../core/files.js';
import { openDoc, renderPage, pageText, exportPages } from '../core/pdf.js';
import { newCanvas } from '../core/image.js';
import { lib } from '../core/libs.js';

// 슬라이드 크기(inch). 'page' 는 PDF 첫 쪽의 크기를 그대로 씁니다.
const SLIDE = { wide: [13.333, 7.5], std: [10, 7.5] };

async function slideSize(doc, kind, firstPage) {
  if (SLIDE[kind]) return SLIDE[kind];
  const p = await doc.getPage(firstPage);
  const v = p.getViewport({ scale: 1 });
  // 파워포인트가 받는 크기(1~56inch) 안으로 맞춥니다.
  let w = v.width / 72, h = v.height / 72;
  const k = Math.min(1, 56 / Math.max(w, h)) * Math.max(1, 1 / Math.min(w, h));
  return [w * k, h * k];
}

/** 쪽(pw×ph)을 슬라이드(sw×sh) 안에 비율을 지켜 가운데로 놓을 자리 */
function fitBox(pw, ph, sw, sh) {
  const k = Math.min(sw / pw, sh / ph);
  const w = pw * k, h = ph * k;
  return { x: (sw - w) / 2, y: (sh - h) / 2, w, h };
}

export default {
  action: uiText('PPT로 바꾸기'),
  help: [
    uiText('PDF를 넣습니다.'),
    uiText('슬라이드 크기와 선명도를 고릅니다. 수업 화면에 띄울 거라면 16:9 를 권합니다.'),
    uiText('‘PPT로 바꾸기’를 누르면 쪽마다 슬라이드 한 장이 만들어집니다.'),
  ],
  options: [
    { id: 'size', type: 'select', label: uiText('슬라이드 크기'), default: 'page', choices: [['page', uiText('PDF 쪽 비율 그대로')], ['wide', uiText('16:9 (와이드)')], ['std', uiText('4:3 (표준)')]], hint: uiText('쪽과 슬라이드의 비율이 다르면 흰 여백을 두고 가운데에 놓습니다.') },
    { id: 'dpi', type: 'seg', label: uiText('선명도'), default: 150, choices: [[150, uiText('보통')], [220, uiText('선명하게')]], hint: uiText('‘선명하게’는 파일이 두 배쯤 커집니다.') },
    { id: 'pages', type: 'pages', label: uiText('바꿀 쪽') },
    { id: 'notes', type: 'check', label: uiText('글자를 슬라이드 노트에도 넣기'), hint: uiText('쪽의 글자를 발표자 노트에 넣어 두어 검색하거나 복사할 수 있게 합니다.'), default: true },
  ],
  note: uiText('각 쪽이 그림 한 장으로 들어가므로 슬라이드에서 글자를 고칠 수는 없습니다. 그 위에 글상자나 도형을 덧붙이는 것은 됩니다.'),
  // 첫 슬라이드가 어떻게 보일지
  async preview({ files, opts }) {
    const doc = await openDoc(files[0]);
    try {
      const first = exportPages(opts.pages, doc.numPages)[0];
      const [sw, sh] = await slideSize(doc, opts.size, first + 1);
      const W = 1120, H = Math.round(W * sh / sw);
      const page = await renderPage(doc, first + 1, { width: W });
      const c = newCanvas(W, H), g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, W, H);
      const b = fitBox(page.width, page.height, W, H);
      g.drawImage(page, b.x, b.y, b.w, b.h);
      page.width = page.height = 0;
      return c;
    } finally { doc.destroy(); }
  },
  async run({ files, opts, progress }) {
    const file = files[0], base = baseName(file.name);
    const doc = await openDoc(file);
    try {
      const idx = exportPages(opts.pages, doc.numPages);
      if (idx.length > 400) throw new UserError(uiText('한 번에 400쪽까지만 바꿀 수 있습니다. 쪽 범위를 나눠 주세요.'));
      progress(null, uiText('슬라이드 도구를 불러오는 중'));
      const PptxGenJS = await lib.pptx();
      const pptx = new PptxGenJS();
      const [sw, sh] = await slideSize(doc, opts.size, idx[0] + 1);
      pptx.defineLayout({ name: 'PDF', width: sw, height: sh });
      pptx.layout = 'PDF';
      pptx.title = base;
      for (let k = 0; k < idx.length; k++) {
        progress(k / idx.length * 0.9, uiText`${k + 1} / ${idx.length}쪽 슬라이드로 만드는 중`);
        const c = await renderPage(doc, idx[k] + 1, { dpi: opts.dpi });
        const slide = pptx.addSlide();
        slide.background = { color: 'FFFFFF' };
        slide.addImage({ data: c.toDataURL('image/jpeg', 0.9), ...fitBox(c.width, c.height, sw, sh) });
        c.width = c.height = 0;
        if (opts.notes) {
          const t = await pageText(doc, idx[k] + 1);
          if (t) slide.addNotes(t.slice(0, 20000));
        }
        await tick();
      }
      progress(0.95, uiText('PPT 파일로 묶는 중'));
      const blob = await pptx.write({ outputType: 'blob' });
      return { name: base + '.pptx', blob: new Blob([blob], { type: MIME.pptx }), note: uiText`슬라이드 ${idx.length}장` };
    } finally { doc.destroy(); }
  },
};
