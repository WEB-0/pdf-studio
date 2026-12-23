import { uiText } from '../lang.js';
// 포스터 나눠 찍기 — 한 쪽을 여러 장의 용지에 크게 나눠 인쇄
import { baseName, UserError, tick } from '../core/files.js';
import { h } from '../core/dom.js';
import { loadPdf, newPdf, savePdf, drawPageIn, openDoc, renderPage, exportPages, PAPER_CHOICES, mm, toMm } from '../core/pdf.js';
import { paperSize, selPages, embedAll, prune, num } from './_ly-common.js';

const custom = o => o.grid === 'custom';

/** 원본 쪽(W×H)을 cols×rows 장에 나눠 담을 때의 치수 */
function layout(src, opts) {
  const [cols, rows] = custom(opts)
    ? [Math.round(num(opts.cols, 1, 6, 2)), Math.round(num(opts.rows, 1, 6, 2))]
    : String(opts.grid || '2x2').split('x').map(Number);
  const o = mm(num(opts.overlap, 0, 40, 10));
  const mg = mm(Math.max(num(opts.margin, 0, 30, 5), opts.marks ? 6 : 0));   // 표시를 넣으려면 여백이 조금 필요
  const calc = land => {
    const [pw, ph] = paperSize(opts.paper, land);
    const aw = pw - 2 * mg, ah = ph - 2 * mg;                  // 한 장에 실제로 찍히는 넓이
    const TW = cols * aw - (cols - 1) * o, TH = rows * ah - (rows - 1) * o;   // 다 붙였을 때의 크기
    const s = Math.min(TW / src.W, TH / src.H);
    const dw = src.W * s, dh = src.H * s;
    return { land, pw, ph, aw, ah, TW, TH, s, dw, dh, ox: (TW - dw) / 2, oy: (TH - dh) / 2, cols, rows, o, mg };
  };
  let g;
  if (opts.orient === 'auto') { const p = calc(false), l = calc(true); g = l.s > p.s + 1e-6 ? l : p; }
  else g = calc(opts.orient === 'l');
  if (g.aw - g.o < 40 || g.ah - g.o < 40) throw new UserError(uiText('여백과 겹치는 부분이 너무 큽니다. 값을 줄여 주세요.'));
  return g;
}

/** (r행, c열) 조각이 포스터 전체에서 차지하는 자리(왼쪽 아래 기준) */
const tileAt = (g, r, c) => ({ x: c * (g.aw - g.o), y: g.TH - r * (g.ah - g.o) - g.ah });

function drawMarks(page, g, r, c, label, font) {
  const L = window.PDFLib;
  const grey = L.rgb(0.4, 0.43, 0.48);
  const x0 = g.mg, x1 = g.mg + g.aw, y0 = g.mg, y1 = g.mg + g.ah;
  const gap = mm(1), len = Math.min(mm(4), g.mg - mm(2));
  const line = (ax, ay, bx, by) => page.drawLine({ start: { x: ax, y: ay }, end: { x: bx, y: by }, thickness: 0.4, color: grey });
  const xs = [x0, x1], ys = [y0, y1];
  if (g.o > 0 && c < g.cols - 1) xs.push(x1 - g.o);      // 오른쪽 장을 겹쳐 붙일 자리
  if (g.o > 0 && r < g.rows - 1) ys.push(y0 + g.o);      // 아래쪽 장을 겹쳐 붙일 자리
  for (const x of xs) { line(x, y1 + gap, x, y1 + gap + len); line(x, y0 - gap, x, y0 - gap - len); }
  for (const y of ys) { line(x0 - gap, y, x0 - gap - len, y); line(x1 + gap, y, x1 + gap + len, y); }
  page.drawText(label, { x: x0 + mm(8), y: y1 + gap + 1, size: Math.min(8, len), font, color: grey });
}

const def = {
  action: uiText('포스터 만들기'),
  help: [
    uiText('크게 뽑을 PDF를 넣고 몇 장으로 나눌지 고릅니다. A4 4장(2×2)이면 A2쯤, 9장(3×3)이면 A1쯤 됩니다.'),
    uiText('미리 보기에서 어떻게 나뉘는지 확인하고 ‘포스터 만들기’를 누릅니다.'),
    uiText('‘실제 크기(100%)’로 인쇄한 뒤, 표시선에 맞춰 여백을 잘라 내고 겹쳐 붙입니다.'),
  ],
  options: [
    { id: 'grid', type: 'seg', label: uiText('나눌 장수 (가로×세로)'), default: '2x2', choices: [['2x2', '2×2'], ['3x3', '3×3'], ['4x4', '4×4'], ['custom', uiText('직접')]] },
    { id: 'cols', type: 'number', label: uiText('가로 장수'), default: 2, min: 1, max: 6, showIf: custom },
    { id: 'rows', type: 'number', label: uiText('세로 장수'), default: 3, min: 1, max: 6, showIf: custom },
    { id: 'paper', type: 'select', label: uiText('용지'), default: 'A4', choices: PAPER_CHOICES },
    { id: 'orient', type: 'seg', label: uiText('용지 방향'), default: 'auto', choices: [['auto', uiText('자동')], ['p', uiText('세로')], ['l', uiText('가로')]] },
    { id: 'overlap', type: 'number', label: uiText('겹치는 부분 (풀칠 자리)'), default: 10, min: 0, max: 40, unit: 'mm' },
    { id: 'margin', type: 'number', label: uiText('용지 가장자리 여백'), default: 5, min: 0, max: 30, unit: 'mm', hint: uiText('프린터가 찍지 못하는 가장자리입니다. 보통 5mm면 됩니다.') },
    { id: 'marks', type: 'check', label: uiText('재단선·붙이는 순서 표시'), hint: uiText('여백에 자르는 선과 “행-열” 번호를 넣습니다(여백은 6mm 이상이 됩니다).'), default: true },
    { id: 'pages', type: 'pages', label: uiText('포스터로 만들 쪽'), hint: uiText('비워 두면 모든 쪽을 각각 포스터로 만듭니다.') },
    { type: 'note', label: uiText('인쇄할 때 ‘실제 크기(100%)’를 고르세요. ‘용지에 맞춤’으로 뽑으면 조각이 서로 맞지 않습니다.') },
  ],
  // 포스터 전체를 한눈에: 어디서 나뉘는지 선으로 보여 줍니다.
  async preview({ files, opts }) {
    const doc = await openDoc(files[0]);
    try {
      const idx = exportPages(opts.pages, doc.numPages);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const img = await renderPage(doc, idx[0] + 1, { width: 520 * dpr });
      const g = layout({ W: img._pt.width, H: img._pt.height }, opts);
      const q = Math.min(560 * dpr / g.TW, 700 * dpr / g.TH);
      const c = document.createElement('canvas');
      c.width = Math.round(g.TW * q); c.height = Math.round(g.TH * q);
      const x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
      x.drawImage(img, g.ox * q, (g.TH - g.oy - g.dh) * q, g.dw * q, g.dh * q);
      x.font = `600 ${Math.round(12 * dpr)}px sans-serif`;
      x.textBaseline = 'top';
      for (let r = 0; r < g.rows; r++) for (let col = 0; col < g.cols; col++) {
        const t = tileAt(g, r, col);
        const tx = t.x * q, ty = (g.TH - t.y - g.ah) * q;
        x.fillStyle = 'rgba(34,104,232,.07)';
        if (col > 0) x.fillRect(tx, ty, g.o * q, g.ah * q);
        if (r > 0) x.fillRect(tx, ty, g.aw * q, g.o * q);
        x.strokeStyle = 'rgba(34,104,232,.75)'; x.lineWidth = dpr; x.setLineDash([6 * dpr, 4 * dpr]);
        x.strokeRect(tx + .5, ty + .5, g.aw * q - 1, g.ah * q - 1);
        const lab = `${r + 1}-${col + 1}`;
        x.fillStyle = 'rgba(34,104,232,.9)';
        x.fillRect(tx + 6 * dpr, ty + 6 * dpr, x.measureText(lab).width + 10 * dpr, 20 * dpr);
        x.fillStyle = '#fff'; x.fillText(lab, tx + 11 * dpr, ty + 10 * dpr);
      }
      const cm = v => Math.round(toMm(v) / 10);
      return h('div', { class: 'ly-pv col' }, h('figure', { class: 'ly-pv-item' }, c,
        h('figcaption', null, uiText`${opts.paper} ${g.land ? uiText('가로') : uiText('세로')} ${g.cols * g.rows}장 · 다 붙이면 약 ${cm(g.dw)} × ${cm(g.dh)} cm · ${Math.round(g.s * 100)}% 크기`)));
    } finally { doc.destroy(); }
  },
  async run({ files, opts, progress }) {
    const L = window.PDFLib;
    const src = await loadPdf(files[0]);
    const idx = selPages(opts, src.getPageCount(), files[0]);
    const out = await newPdf();
    const embs = await embedAll(out, src, idx);
    const font = opts.marks ? await out.embedFont(L.StandardFonts.Helvetica) : null;
    let sheets = 0;
    for (let k = 0; k < embs.length; k++) {
      const e = embs[k];
      const g = layout(e, opts);
      for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) {
        const t = tileAt(g, r, c);
        // 그림이 전혀 걸치지 않는 조각은 건너뜁니다(종이 낭비 방지).
        if (t.x + g.aw <= g.ox + 1 || t.x >= g.ox + g.dw - 1 || t.y + g.ah <= g.oy + 1 || t.y >= g.oy + g.dh - 1) continue;
        const page = out.addPage([g.pw, g.ph]);
        page.pushOperators(L.pushGraphicsState(), L.rectangle(g.mg, g.mg, g.aw, g.ah), L.clip(), L.endPath());
        drawPageIn(page, e, { x: g.mg - t.x + g.ox, y: g.mg - t.y + g.oy, width: g.dw, height: g.dh }, { fit: 'stretch' });
        page.pushOperators(L.popGraphicsState());
        if (font) drawMarks(page, g, r, c, `${r + 1}-${c + 1} (${g.rows}x${g.cols})` + (embs.length > 1 ? `  p.${idx[k] + 1}` : ''), font);
        sheets++;
      }
      progress((k + 1) / embs.length, uiText`${k + 1} / ${embs.length}쪽`);
      await tick();
    }
    progress(1, uiText('저장 중'));
    await prune(out);
    return { name: baseName(files[0].name) + uiText('_포스터.pdf'), bytes: await savePdf(out), note: uiText`용지 ${sheets}장` };
  },
};
export default def;
