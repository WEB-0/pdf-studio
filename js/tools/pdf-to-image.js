import { uiText } from '../lang.js';
// PDF를 이미지로 — 쪽마다 JPG·PNG·WEBP
import { baseName, padNum, UserError, tick } from '../core/files.js';
import { openDoc, renderPage, renderSize, exportPages } from '../core/pdf.js';
import { encode, newCanvas } from '../core/image.js';

export default {
  action: uiText('이미지로 바꾸기'),
  help: [
    uiText('PDF를 넣습니다.'),
    uiText('형식과 해상도를 고릅니다. 화면용은 150, 인쇄용은 300을 권합니다.'),
    uiText('바꿀 쪽을 비우면 전체를 변환합니다. 3쪽부터 마지막 쪽까지는 3-로 입력하세요.'),
    uiText('여러 쪽이면 ZIP 하나로 모두 받을 수 있습니다.'),
  ],
  options: (ctx) => [
    { id: 'format', type: 'seg', label: uiText('형식'), choices: [['jpg', 'JPG'], ['png', 'PNG'], ['webp', 'WEBP']], default: ctx.preset.format || 'jpg' },
    { id: 'dpi', type: 'select', label: uiText('해상도'), default: 150, choices: [[72, uiText('72 — 화면용, 작게')], [110, uiText('110 — 메신저·누리집용')], [150, uiText('150 — 보통 (권장)')], [200, uiText('200 — 선명하게')], [300, uiText('300 — 인쇄용')]] },
    { id: 'quality', type: 'range', label: uiText('화질'), min: 40, max: 100, step: 5, default: 90, unit: '%', showIf: o => o.format !== 'png' },
    { id: 'pages', type: 'pages', label: uiText('바꿀 쪽') },
    { id: 'join', type: 'check', label: uiText('여러 쪽을 한 이미지로 이어 붙이기'), default: false },
    { id: 'direction', type: 'seg', label: uiText('이어 붙이는 방향'), default: 'vertical',
      choices: [['vertical', uiText('위에서 아래로')], ['horizontal', uiText('왼쪽에서 오른쪽으로')]], showIf: o => o.join },
  ],
  async run({ files, opts, progress }) {
    const file = files[0], base = baseName(file.name);
    const doc = await openDoc(file);
    try {
      const idx = exportPages(opts.pages, doc.numPages);
      const q = opts.quality / 100;
      if (opts.join) {
        // 먼저 각 쪽의 크기만 읽어 큰 문서를 모두 그린 뒤에야 실패하는 일을 막습니다.
        const horizontal = opts.direction === 'horizontal';
        let w = 0, hgt = 0;
        for (let k = 0; k < idx.length; k++) {
          if (k % 50 === 0) { progress(0, uiText('이어 붙일 크기 확인 중')); await tick(); }
          const page = await doc.getPage(idx[k] + 1);
          const size = renderSize(page, { dpi: opts.dpi });
          w = horizontal ? w + size.width : Math.max(w, size.width);
          hgt = horizontal ? Math.max(hgt, size.height) : hgt + size.height;
          if (w > 32000 || hgt > 32000 || w * hgt > 1.6e8) {
            throw new UserError(uiText('이어 붙인 이미지가 너무 큽니다. 해상도를 낮추거나 쪽 수를 줄여 주세요.'));
          }
        }
        const big = newCanvas(w, hgt), ctx = big.getContext('2d');
        try {
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, w, hgt);
          let offset = 0;
          for (let k = 0; k < idx.length; k++) {
            progress(k / idx.length, uiText`${k + 1} / ${idx.length}쪽 그리는 중`);
            const c = await renderPage(doc, idx[k] + 1, { dpi: opts.dpi });
            try {
              const x = horizontal ? offset : Math.floor((w - c.width) / 2);
              const y = horizontal ? Math.floor((hgt - c.height) / 2) : offset;
              ctx.drawImage(c, x, y);
              offset += horizontal ? c.width : c.height;
            } finally { c.width = c.height = 0; }
            await tick();
          }
          progress(1, uiText('저장 중'));
          return { name: uiText`${base}_이어붙임.${opts.format}`, blob: await encode(big, opts.format, q) };
        } finally { big.width = big.height = 0; }
      }
      const out = [];
      for (let k = 0; k < idx.length; k++) {
        progress(k / idx.length, uiText`${k + 1} / ${idx.length}쪽 바꾸는 중`);
        const c = await renderPage(doc, idx[k] + 1, { dpi: opts.dpi });
        out.push({ name: `${base}_${padNum(idx[k] + 1, doc.numPages)}.${opts.format}`, blob: await encode(c, opts.format, q), note: `${c.width}×${c.height}` });
        c.width = c.height = 0;
        await tick();
      }
      return out;
    } finally { doc.destroy(); }
  },
};
