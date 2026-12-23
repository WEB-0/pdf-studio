import { uiText } from '../lang.js';
// 이미지 형식 바꾸기 — HEIC·WEBP·PNG·JPG·GIF·BMP·SVG·AVIF → JPG / PNG / WEBP
import { ACCEPT, baseName, extOf, fmtBytes, tick } from '../core/files.js';
import { fileToCanvas, fitCanvas, encode } from '../core/image.js';
import { free } from './_im-util.js';

export default {
  accept: ACCEPT.image,
  multiple: true,
  sortable: false,
  dropTitle: uiText('형식을 바꿀 이미지를 골라 주세요'),
  dropHint: uiText('아이폰 사진(HEIC), WEBP, PNG, JPG, GIF, BMP, SVG 를 넣을 수 있어요.'),
  action: uiText('형식 바꾸기'),
  help: [
    uiText('이미지를 넣습니다(여러 장 가능). 아이폰 사진(HEIC)도 그대로 넣으면 됩니다.'),
    uiText('바꿀 형식을 고릅니다. 사진은 JPG, 투명한 배경을 살리려면 PNG가 알맞습니다.'),
    uiText('결과를 하나씩 또는 ZIP으로 받습니다.'),
  ],
  options: [
    { id: 'format', type: 'seg', label: uiText('바꿀 형식'), default: 'jpg', choices: [['jpg', 'JPG'], ['png', 'PNG'], ['webp', 'WEBP']] },
    { id: 'quality', type: 'range', label: uiText('화질'), min: 10, max: 100, step: 5, default: 90, unit: '%', showIf: o => o.format !== 'png' },
    { id: 'bg', type: 'color', label: uiText('투명한 부분을 채울 색'), default: '#ffffff', swatches: ['#ffffff', '#000000', '#f3f6fa', '#fff7e6'], showIf: o => o.format === 'jpg', hint: uiText('JPG는 투명한 배경을 담지 못해서 이 색으로 채웁니다.') },
    { id: 'svgScale', type: 'seg', label: uiText('SVG 크기 배율'), default: 2, choices: [[1, '1×'], [2, '2×'], [4, '4×']], hint: uiText('SVG(벡터 그림)를 넣었을 때만 쓰입니다. 숫자가 클수록 크고 선명하게 바뀝니다.') },
    { id: 'max', type: 'select', label: uiText('긴 변 줄이기'), default: 0, choices: [[0, uiText('원래 크기 그대로')], [3000, uiText('3000px 이하로')], [2000, uiText('2000px 이하로')], [1280, uiText('1280px 이하로')]] },
  ],
  async run({ files, opts, progress }) {
    const fmt = opts.format;
    const out = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      progress(i / files.length, uiText`${i + 1} / ${files.length}장 바꾸는 중`);
      const src = await fileToCanvas(f, { svgScale: +opts.svgScale || 2 });
      const canvas = fitCanvas(src, +opts.max);
      const blob = await encode(canvas, fmt, opts.quality / 100, opts.bg);
      const from = (extOf(f.name) || uiText('이미지')).toUpperCase();
      const same = extOf(f.name).replace('jpeg', 'jpg') === fmt;
      out.push({
        name: baseName(f.name) + (same ? uiText('_변환') : '') + '.' + fmt,
        blob,
        note: `${from} → ${fmt.toUpperCase()} · ${canvas.width}×${canvas.height} · ${fmtBytes(f.size)} → ${fmtBytes(blob.size)}`,
      });
      free(src, canvas);
      await tick();
    }
    return out;
  },
};
