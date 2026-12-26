import { uiText } from '../lang.js';
// 모아 찍기 — 한 장에 여러 쪽을 줄여서 담기
import { baseName, UserError, tick } from '../core/files.js';
import { loadPdf, newPdf, savePdf, drawPageIn, viewInfo, PAPER_CHOICES, mm } from '../core/pdf.js';
import { previewRun } from '../core/ui.js';
import { paperSize, selPages, embedAll, prune, num } from './_ly-common.js';

// [짧은 변 쪽 칸 수, 긴 변 쪽 칸 수]
const GRID = { 2: [1, 2], 4: [2, 2], 6: [2, 3], 8: [2, 4], 9: [3, 3], 16: [4, 4] };

const def = {
  action: uiText('모아 찍기'),
  help: [
    uiText('PDF를 넣고 한 장에 몇 쪽씩 담을지 고릅니다. 학습지는 2쪽·4쪽이 읽기 좋습니다.'),
    uiText('용지 방향은 ‘자동’으로 두면 쪽이 가장 크게 들어가는 방향을 고릅니다.'),
    uiText('미리 보기로 확인한 뒤 ‘모아 찍기’를 누릅니다.'),
  ],
  options: [
    { id: 'per', type: 'select', label: uiText('한 장에 담을 쪽 수'), default: 2, choices: [[2, uiText('2쪽')], [4, uiText('4쪽')], [6, uiText('6쪽')], [8, uiText('8쪽')], [9, uiText('9쪽')], [16, uiText('16쪽')]] },
    { id: 'paper', type: 'select', label: uiText('용지'), default: 'A4', choices: [...PAPER_CHOICES, ['same', uiText('원본과 같게')]] },
    { id: 'orient', type: 'seg', label: uiText('용지 방향'), default: 'auto', choices: [['auto', uiText('자동')], ['p', uiText('세로')], ['l', uiText('가로')]] },
    { id: 'repeat', type: 'check', label: uiText('같은 쪽으로 한 장 채우기'), default: false,
      hint: uiText('선택한 쪽마다 한 장씩 만듭니다. 낱말 카드나 배부용 쪽지를 여러 장씩 인쇄할 때 쓰세요.') },
    { id: 'order', type: 'seg', showIf: o => !o.repeat, label: uiText('놓는 순서'), default: 'z', choices: [['z', uiText('가로로 먼저 →')], ['n', uiText('세로로 먼저 ↓')]] },
    { id: 'margin', type: 'number', label: uiText('바깥 여백'), default: 8, min: 0, max: 40, unit: 'mm' },
    { id: 'gap', type: 'number', label: uiText('쪽 사이 간격'), default: 4, min: 0, max: 30, unit: 'mm' },
    { id: 'border', type: 'check', label: uiText('쪽마다 테두리 선 긋기'), default: false },
    { id: 'pages', type: 'pages', label: uiText('담을 쪽'), hint: uiText('비워 두면 모든 쪽. “1-8” 처럼 적으면 그 쪽만 담습니다.') },
  ],
  preview: previewRun(16, () => def, { keepOrder: true }),
  async run({ files, opts, progress }) {
    const L = window.PDFLib;
    const src = await loadPdf(files[0]);
    const idx = selPages(opts, src.getPageCount(), files[0], { keepOrder: true });
    const per = GRID[opts.per] ? +opts.per : 2;
    const [a, b] = GRID[per];
    const m = mm(num(opts.margin, 0, 60, 8)), g = mm(num(opts.gap, 0, 40, 4));

    // 첫 쪽의 모양을 기준으로 용지 방향을 정합니다.
    const first = viewInfo(src.getPages()[idx[0]]);
    const [pw, ph] = opts.paper === 'same' ? [Math.min(first.W, first.H), Math.max(first.W, first.H)] : paperSize(opts.paper);
    const layout = land => {
      const W = land ? ph : pw, H = land ? pw : ph;
      const cols = land ? b : a, rows = land ? a : b;
      const cw = (W - 2 * m - g * (cols - 1)) / cols, ch = (H - 2 * m - g * (rows - 1)) / rows;
      return { W, H, cols, rows, cw, ch, scale: Math.min(cw / first.W, ch / first.H) };
    };
    let lay;
    if (opts.orient === 'auto') {
      const p = layout(false), l = layout(true);
      lay = l.scale > p.scale + 1e-6 ? l : p;         // 쪽이 더 크게 들어가는 쪽
    } else lay = layout(opts.orient === 'l');
    if (lay.cw < 20 || lay.ch < 20) throw new UserError(uiText('여백과 간격이 너무 커서 쪽을 넣을 자리가 없습니다. 값을 줄여 주세요.'));

    const out = await newPdf();
    const embs = await embedAll(out, src, idx);
    const grey = L.rgb(0.6, 0.63, 0.68);
    // 같은 그림을 다시 그리므로 반복 횟수만큼 원본 PDF를 복제할 필요가 없습니다.
    const slots = opts.repeat ? embs.length * per : embs.length;
    const sheets = Math.ceil(slots / per);
    let page;
    for (let k = 0; k < slots; k++) {
      const j = k % per;
      if (j === 0) {
        page = out.addPage([lay.W, lay.H]);
        progress(k / slots, uiText`${Math.floor(k / per) + 1} / ${sheets}장`);
        await tick();
      }
      const col = opts.order === 'n' ? Math.floor(j / lay.rows) : j % lay.cols;
      const row = opts.order === 'n' ? j % lay.rows : Math.floor(j / lay.cols);
      const box = { x: m + col * (lay.cw + g), y: lay.H - m - (row + 1) * lay.ch - row * g, width: lay.cw, height: lay.ch };
      const r = drawPageIn(page, embs[opts.repeat ? Math.floor(k / per) : k], box);
      if (opts.border) page.drawRectangle({ x: r.x, y: r.y, width: r.width, height: r.height, borderColor: grey, borderWidth: 0.5 });
    }
    progress(1, uiText('저장 중'));
    await prune(out);
    return { name: baseName(files[0].name) + uiText('_모아찍기.pdf'), bytes: await savePdf(out) };
  },
};
export default def;
