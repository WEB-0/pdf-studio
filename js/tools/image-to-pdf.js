import { uiText } from '../lang.js';
// 이미지를 PDF로 — 사진 여러 장을 한 PDF로(한 쪽에 여러 장도 가능)
import { ACCEPT, baseName, tick } from '../core/files.js';
import { newPdf, savePdf, embedCanvas, koreanFont, drawTextAt, PAPER, PAPER_CHOICES, mm } from '../core/pdf.js';
import { fileToCanvas, hasAlpha, flatten, newCanvas } from '../core/image.js';

const QUALITY = { high: { max: 4000, q: 0.95 }, mid: { max: 2400, q: 0.85 }, low: { max: 1500, q: 0.7 } };
const paged = o => o.paper !== 'fit';

export default {
  accept: ACCEPT.image,
  multiple: true,
  dropTitle: uiText('PDF로 만들 이미지를 골라 주세요'),
  dropHint: uiText('JPG·PNG·HEIC·WEBP 등. 여러 장을 한꺼번에 넣을 수 있고, Ctrl+V 로 붙여 넣어도 됩니다.'),
  action: uiText('PDF 만들기'),
  help: [
    uiText('이미지를 넣고 순서를 정합니다.'),
    uiText('용지 크기와 한 쪽에 넣을 장수를 고릅니다. 증빙 사진은 4장·6장이 편리합니다.'),
    uiText('‘PDF 만들기’를 누릅니다.'),
  ],
  options: [
    { id: 'paper', type: 'select', label: uiText('용지'), default: 'A4', choices: [...PAPER_CHOICES, ['fit', uiText('이미지 크기 그대로')]] },
    { id: 'orient', type: 'seg', label: uiText('방향'), default: 'auto', choices: [['auto', uiText('자동')], ['p', uiText('세로')], ['l', uiText('가로')]], showIf: paged },
    { id: 'per', type: 'select', label: uiText('한 쪽에 넣을 이미지'), default: 1, choices: [[1, uiText('1장')], [2, uiText('2장')], [4, uiText('4장')], [6, uiText('6장')], [9, uiText('9장')]], showIf: paged },
    { id: 'margin', type: 'select', label: uiText('여백'), default: 10, choices: [[0, uiText('없음')], [5, uiText('좁게 (5mm)')], [10, uiText('보통 (10mm)')], [20, uiText('넓게 (20mm)')]], showIf: paged },
    { id: 'fit', type: 'seg', label: uiText('맞춤'), default: 'contain', choices: [['contain', uiText('전체가 보이게')], ['cover', uiText('칸에 꽉 채우기')]], showIf: paged },
    { id: 'caption', type: 'check', label: uiText('이미지 아래에 파일 이름 적기'), default: false, showIf: paged },
    { id: 'quality', type: 'select', label: uiText('화질'), default: 'mid', choices: [['high', uiText('원본에 가깝게 (용량 큼)')], ['mid', uiText('보통 (권장)')], ['low', uiText('작게 (메일용)')]] },
  ],
  async run({ files, opts, progress }) {
    const doc = await newPdf();
    const Q = QUALITY[opts.quality] || QUALITY.mid;
    const font = opts.caption && paged(opts) ? await koreanFont(doc, files.map(f => f.name).join('') + '…') : null;

    const load = async file => {
      const c = await fileToCanvas(file, { maxSide: Q.max });
      // 투명한 PNG는 그대로(PNG), 나머지는 JPG로 넣어 용량을 줄입니다.
      const png = opts.quality === 'high' && hasAlpha(c);
      return { c, embed: src => embedCanvas(doc, png ? src : flatten(src), png ? { format: 'png' } : { format: 'jpeg', quality: Q.q }) };
    };

    if (!paged(opts)) {
      for (let i = 0; i < files.length; i++) {
        progress(i / files.length, uiText`${i + 1} / ${files.length}장`);
        const { c, embed } = await load(files[i]);
        const w = c.width * 72 / 96, h = c.height * 72 / 96;   // 화면 기준 96dpi 로 환산
        doc.addPage([w, h]).drawImage(await embed(c), { x: 0, y: 0, width: w, height: h });
        await tick();
      }
    } else {
      const per = +opts.per, m = mm(+opts.margin), gap = per > 1 ? Math.max(m * 0.6, mm(4)) : 0, capH = font ? 14 : 0;
      for (let i = 0; i < files.length; i += per) {
        const group = files.slice(i, i + per);
        const first = await load(group[0]);
        let land = opts.orient === 'l';
        if (opts.orient === 'auto') land = per === 1 ? first.c.width > first.c.height : false;
        const [pw, ph] = land ? [PAPER[opts.paper][1], PAPER[opts.paper][0]] : PAPER[opts.paper];
        const grid = { 1: [1, 1], 2: land ? [2, 1] : [1, 2], 4: [2, 2], 6: land ? [3, 2] : [2, 3], 9: [3, 3] }[per];
        const [cols, rows] = grid;
        const cw = (pw - m * 2 - gap * (cols - 1)) / cols, ch = (ph - m * 2 - gap * (rows - 1)) / rows;
        const page = doc.addPage([pw, ph]);
        for (let j = 0; j < group.length; j++) {
          progress((i + j) / files.length, uiText`${i + j + 1} / ${files.length}장`);
          const { c, embed } = j === 0 ? first : await load(group[j]);
          const col = j % cols, row = Math.floor(j / cols);
          const x0 = m + col * (cw + gap), yTop = ph - m - row * (ch + gap);
          const boxH = ch - capH;
          let src = c, w, h;
          if (opts.fit === 'cover') {
            // 칸의 비율에 맞게 가운데를 잘라 냅니다.
            const r = cw / boxH;
            let sw = c.width, sh = c.width / r;
            if (sh > c.height) { sh = c.height; sw = c.height * r; }
            src = newCanvas(sw, sh);
            src.getContext('2d').drawImage(c, (c.width - sw) / 2, (c.height - sh) / 2, sw, sh, 0, 0, src.width, src.height);
            w = cw; h = boxH;
          } else {
            const k = Math.min(cw / c.width, boxH / c.height);
            w = c.width * k; h = c.height * k;
          }
          page.drawImage(await embed(src), { x: x0 + (cw - w) / 2, y: yTop - (boxH + h) / 2, width: w, height: h });
          if (font) {
            let name = baseName(group[j].name);
            while (name.length > 4 && font.widthOfTextAtSize(name, 9) > cw) name = name.slice(0, -2) + '…';
            drawTextAt(page, name, { x: x0 + cw / 2, y: yTop - ch + 2, font, size: 9, anchor: 'cb', hex: '#4f6076' });
          }
          await tick();
        }
      }
    }
    progress(1, uiText('저장 중'));
    return { name: baseName(files[0].name) + (files.length > 1 ? uiText`_외${files.length - 1}장` : '') + '.pdf', bytes: await savePdf(doc) };
  },
};
