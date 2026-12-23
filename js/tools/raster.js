import { uiText } from '../lang.js';
// 쪽을 이미지로 바꾸는 도구 셋: 이미지 PDF로(rasterize) · 흑백으로(grayscale) · 색 반전(invert)
import { baseName, tick } from '../core/files.js';
import { openDoc, renderPage, rasterizePdf, exportPages, newPdf, savePdf } from '../core/pdf.js';
import { PIXEL } from '../core/image.js';
import { previewRun, mountSimpleTool } from '../core/ui.js';

const LABEL = {
  color: { action: uiText('이미지 PDF로 바꾸기'), suffix: uiText('_이미지'), drop: uiText('이미지 PDF로 바꿀 파일을 골라 주세요') },
  gray: { action: uiText('흑백으로 바꾸기'), suffix: uiText('_흑백'), drop: uiText('흑백으로 바꿀 PDF를 골라 주세요') },
  invert: { action: uiText('색 반전하기'), suffix: uiText('_반전'), drop: uiText('색을 반전할 PDF를 골라 주세요') },
  bw: { action: uiText('흑백으로 바꾸기'), suffix: uiText('_흑백'), drop: uiText('흑백으로 바꿀 PDF를 골라 주세요') },
};

/** 캔버스 화소를 한꺼번에 바꾸는 함수(rasterizePdf 의 pixels 용) */
const pixelsOf = fn => (ctx, canvas) => {
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  fn(img.data);
  ctx.putImageData(img, 0, 0);
};

/**
 * 흑백 2단계: 쪽을 1비트(검정/흰색) 그림으로 넣습니다. JPG보다 훨씬 작고 글자 테두리가 번지지 않습니다.
 */
async function bilevelPdf(file, { dpi, threshold, pages, progress }) {
  const L = window.PDFLib;
  const doc = await openDoc(file);
  try {
    const out = await newPdf();
    const list = pages || Array.from({ length: doc.numPages }, (_, i) => i);
    for (let k = 0; k < list.length; k++) {
      progress(k / list.length, uiText`${k + 1} / ${list.length}쪽 처리 중`);
      const canvas = await renderPage(doc, list[k] + 1, { dpi });
      const w = canvas.width, h = canvas.height;
      const d = canvas.getContext('2d').getImageData(0, 0, w, h).data;
      const row = (w + 7) >> 3;
      const bits = new Uint8Array(row * h);                     // 1 = 흰색, 0 = 검정
      for (let y = 0, j = 0; y < h; y++) {
        const o = y * row;
        for (let x = 0; x < w; x++, j += 4) {
          if (d[j] * 0.299 + d[j + 1] * 0.587 + d[j + 2] * 0.114 >= threshold) bits[o + (x >> 3)] |= 0x80 >> (x & 7);
        }
      }
      const ref = out.context.register(out.context.flateStream(bits, {
        Type: 'XObject', Subtype: 'Image', Width: w, Height: h, ColorSpace: 'DeviceGray', BitsPerComponent: 1,
      }));
      const { width, height } = canvas._pt;
      const page = out.addPage([width, height]);
      const name = page.node.newXObject('Im', ref);
      page.pushOperators(L.pushGraphicsState(), L.concatTransformationMatrix(width, 0, 0, height, 0, 0), L.drawObject(name), L.popGraphicsState());
      canvas.width = canvas.height = 0;
      await tick();
    }
    progress(1, uiText('저장 중'));
    return await savePdf(out);
  } finally { doc.destroy(); }
}

const def = {
  action: uiText('바꾸기'),
  help: [
    uiText('PDF를 넣습니다.'),
    uiText('색(그대로·흑백·반전)과 해상도를 고릅니다. 오른쪽 미리 보기로 확인할 수 있습니다.'),
    uiText('단추를 누르면 쪽마다 이미지로 바뀐 새 PDF가 만들어집니다.'),
  ],
  options: ctx => [
    { id: 'mode', type: 'select', label: uiText('색'), default: ctx.preset.mode || 'color', choices: [['color', uiText('그대로')], ['gray', uiText('흑백 (회색조)')], ['invert', uiText('색 반전')], ['bw', uiText('흑백 2단계 (글자 또렷하게)')]] },
    { id: 'threshold', type: 'range', label: uiText('검정으로 볼 밝기'), min: 60, max: 230, step: 5, default: 160, showIf: o => o.mode === 'bw', hint: uiText('숫자가 클수록 글자가 굵고 진해집니다. 연필 글씨·흐린 복사본은 크게 잡으세요.') },
    { id: 'dpi', type: 'select', label: uiText('해상도'), default: 150, choices: [[100, uiText('100 — 작게')], [150, uiText('150 — 보통 (권장)')], [200, uiText('200 — 선명하게')], [300, uiText('300 — 인쇄용')]] },
    { id: 'quality', type: 'range', label: uiText('화질'), min: 40, max: 100, step: 5, default: 80, unit: '%', showIf: o => o.mode !== 'bw' },
    { id: 'pages', type: 'pages', label: uiText('바꿀 쪽'), hint: uiText('비워 두면 모든 쪽. 적은 쪽만 새 PDF에 담깁니다.') },
  ],
  note: uiText('쪽이 이미지로 바뀌어 글자 검색·복사가 되지 않습니다. 다시 되게 하려면 ‘글자 인식(OCR)’을 쓰세요.'),
  preview: previewRun(1, () => def),
  async run({ files, opts, progress }) {
    const file = files[0];
    const mode = LABEL[opts.mode] ? opts.mode : 'color';
    let pages = null;
    if (opts._preview) pages = [0];
    else if (String(opts.pages || '').trim()) {
      const d = await openDoc(file);
      try { pages = [...new Set(exportPages(opts.pages, d.numPages))].sort((a, b) => a - b); } finally { d.destroy(); }
    }
    const dpi = +opts.dpi || 150;
    let bytes;
    if (mode === 'bw') bytes = await bilevelPdf(file, { dpi, threshold: opts.threshold ?? 160, pages, progress });
    else {
      const pixels = mode === 'gray' ? pixelsOf(PIXEL.gray) : mode === 'invert' ? pixelsOf(PIXEL.invert) : undefined;
      bytes = await rasterizePdf(file, { dpi, quality: (opts.quality ?? 80) / 100, pixels, pages, progress });
    }
    return { name: baseName(file.name) + LABEL[mode].suffix + '.pdf', bytes };
  },
  // 도구(이미지 PDF·흑백·반전)에 따라 단추 글자만 바꿔서 기본 화면을 씁니다.
  mount(root, ctx) {
    const l = LABEL[ctx.preset.mode] || LABEL.color;
    const { mount, ...rest } = def;
    return mountSimpleTool(root, { ...rest, action: l.action, dropTitle: l.drop }, ctx);
  },
};
export default def;
