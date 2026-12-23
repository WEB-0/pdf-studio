import { uiText } from '../lang.js';
// PDF 겹치기 — 서식·테두리·배경 PDF(또는 이미지)를 쪽 위나 아래에 깔기
import { ACCEPT, baseName, isPdfFile, UserError } from '../core/files.js';
import { loadPdf, savePdf, inView, drawPageIn, embedCanvas } from '../core/pdf.js';
import { fileToCanvas, hasAlpha } from '../core/image.js';
import { previewRun } from '../core/ui.js';
import { selPages, embedAll, num } from './_ly-common.js';

/** 방금 그린 내용을 쪽의 맨 아래(원래 내용 밑)로 보냅니다. 원래 쪽은 건드리지 않습니다. */
function sendToBack(page) {
  const L = window.PDFLib;
  const ref = page.contentStreamRef, arr = page.node.Contents();
  if (!ref || !(arr instanceof L.PDFArray)) return;
  const at = arr.indexOf(ref);
  if (at > 0) { arr.remove(at); arr.insert(0, ref); }
  page.contentStream = undefined; page.contentStreamRef = undefined;
}

const def = {
  action: uiText('겹치기'),
  help: [
    uiText('바탕이 될 PDF를 넣습니다.'),
    uiText('옵션에서 겹칠 PDF(학교 서식·테두리·배경 등)나 이미지를 고르고, 위에 올릴지 아래에 깔지 정합니다.'),
    uiText('미리 보기로 확인한 뒤 ‘겹치기’를 누릅니다.'),
  ],
  options: [
    { id: 'over', type: 'file', label: uiText('겹칠 PDF 또는 이미지'), accept: ACCEPT.pdf + ',' + ACCEPT.image },
    { id: 'place', type: 'seg', label: uiText('놓는 곳'), default: 'over', choices: [['over', uiText('위에')], ['under', uiText('아래에')]], hint: uiText('원본에 흰 바탕이 칠해져 있으면(스캔본 등) 아래에 깐 내용은 가려집니다.') },
    { id: 'use', type: 'select', label: uiText('겹칠 PDF의 쪽'), default: 'first', choices: [['first', uiText('첫 쪽을 모든 쪽에')], ['last', uiText('쪽마다 차례로 (모자라면 마지막 쪽 반복)')], ['loop', uiText('쪽마다 차례로 (모자라면 처음부터 다시)')], ['stop', uiText('쪽마다 차례로 (모자라면 거기까지만)')]] },
    { id: 'fit', type: 'seg', label: uiText('크기 맞춤'), default: 'stretch', choices: [['stretch', uiText('쪽에 맞춰 늘이기')], ['contain', uiText('비율 유지')]] },
    { id: 'opacity', type: 'range', label: uiText('진하기'), default: 100, min: 5, max: 100, step: 5, unit: '%' },
    { id: 'pages', type: 'pages', label: uiText('겹칠 쪽') },
  ],
  preview: previewRun(1, () => def),
  async run({ files, opts, progress }) {
    if (!opts.over) throw new UserError(uiText('옵션에서 겹칠 PDF(또는 이미지)를 골라 주세요.'));
    const doc = await loadPdf(files[0]);
    const pages = doc.getPages();
    const idx = selPages(opts, pages.length, files[0]);
    const opacity = num(opts.opacity, 1, 100, 100) / 100;
    const fit = opts.fit === 'contain' ? 'contain' : 'stretch';
    let layerFor;                                   // k번째 쪽에 그릴 함수(없으면 null)
    if (isPdfFile(opts.over)) {
      const od = await loadPdf(opts.over);
      const n = od.getPageCount();
      if (!n) throw new UserError(uiText('겹칠 PDF에 쪽이 없습니다.'));
      const which = k => opts.use === 'first' ? 0 : opts.use === 'loop' ? k % n : opts.use === 'stop' ? (k < n ? k : null) : Math.min(k, n - 1);
      const need = [...new Set(idx.map((_, k) => which(k)).filter(i => i != null))];
      const embs = await embedAll(doc, od, need);
      const at = new Map(need.map((i, k) => [i, embs[k]]));
      layerFor = k => { const e = at.get(which(k)); return e ? (page, v) => drawPageIn(page, e, { x: 0, y: 0, width: v.W, height: v.H }, { fit, opacity }) : null; };
    } else {
      const c = await fileToCanvas(opts.over, { maxSide: 3000 });
      const img = await embedCanvas(doc, c, hasAlpha(c) ? { format: 'png' } : { format: 'jpeg', quality: 0.92 });
      layerFor = () => (page, v) => {
        let sx = v.W / c.width, sy = v.H / c.height;
        if (fit === 'contain') sx = sy = Math.min(sx, sy);
        const w = c.width * sx, h = c.height * sy;
        page.drawImage(img, { x: (v.W - w) / 2, y: (v.H - h) / 2, width: w, height: h, opacity });
      };
    }
    for (let k = 0; k < idx.length; k++) {
      const draw = layerFor(k);
      if (!draw) continue;
      const page = pages[idx[k]];
      await inView(page, v => draw(page, v));
      if (opts.place === 'under') sendToBack(page);
      if (k % 30 === 0) progress(k / idx.length, uiText`${k + 1} / ${idx.length}쪽`);
    }
    progress(1, uiText('저장 중'));
    return { name: baseName(files[0].name) + uiText('_겹침.pdf'), bytes: await savePdf(doc) };
  },
};
export default def;
