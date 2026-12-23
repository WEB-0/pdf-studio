import { uiText } from '../lang.js';
// 이미지 이어 붙이기 — 세로·가로로 잇거나 바둑판으로 한 장에
import { ACCEPT, baseName, tick, UserError } from '../core/files.js';
import { fileToCanvas, encode } from '../core/image.js';
import { MAX_PIXELS, MAX_SIDE, free, blankCanvas, previewFrame, previewScale, smallCanvas } from './_im-util.js';

const isGrid = o => o.dir === 'grid';

/**
 * 원래 크기 목록(dims: [{w,h}])으로 결과 크기와 각 이미지가 놓일 자리를 정합니다.
 * → { W, H, items: [{ x, y, w, h, clip?: {x,y,w,h} }] }   (clip: 칸을 꽉 채울 때 잘라 낼 칸)
 */
function layout(dims, o) {
  const gap = Math.max(0, +o.gap || 0), pad = Math.max(0, +o.pad || 0);
  const items = [];
  let W = 0, H = 0;
  if (isGrid(o)) {
    const cols = Math.min(Math.max(1, Math.round(+o.cols || 2)), dims.length);
    const rows = Math.ceil(dims.length / cols);
    // 칸 크기: 가장 큰 이미지 기준(또는 정한 너비). 높이는 이미지들의 평균 비율을 따릅니다.
    const ratio = dims.reduce((s, d) => s + d.h / d.w, 0) / dims.length;
    const cw = +o.cell > 0 ? +o.cell : Math.max(...dims.map(d => d.w));
    const ch = Math.max(1, Math.round(cw * ratio));
    dims.forEach((d, i) => {
      const cx = pad + (i % cols) * (cw + gap), cy = pad + Math.floor(i / cols) * (ch + gap);
      const s = o.cellFit === 'cover' ? Math.max(cw / d.w, ch / d.h) : Math.min(cw / d.w, ch / d.h);
      const w = d.w * s, h = d.h * s;
      items.push({ x: cx + (cw - w) / 2, y: cy + (ch - h) / 2, w, h, clip: o.cellFit === 'cover' ? { x: cx, y: cy, w: cw, h: ch } : null });
    });
    W = pad * 2 + cols * cw + (cols - 1) * gap;
    H = pad * 2 + rows * ch + (rows - 1) * gap;
  } else {
    const vert = o.dir !== 'h';
    const across = d => (vert ? d.w : d.h), along = d => (vert ? d.h : d.w);
    const target = o.match === 'max' ? Math.max(...dims.map(across)) : o.match === 'min' ? Math.min(...dims.map(across)) : 0;
    const sized = dims.map(d => { const s = target ? target / across(d) : 1; return { a: across(d) * s, l: along(d) * s }; });
    const A = Math.max(...sized.map(s => s.a));
    let pos = pad;
    for (const s of sized) {
      const off = pad + (A - s.a) / 2;                  // 크기가 다르면 가운데 정렬
      items.push(vert ? { x: off, y: pos, w: s.a, h: s.l } : { x: pos, y: off, w: s.l, h: s.a });
      pos += s.l + gap;
    }
    const L = pos - gap + pad;
    [W, H] = vert ? [A + pad * 2, L] : [L, A + pad * 2];
  }
  return { W: Math.round(W), H: Math.round(H), items };
}

/** 계산한 자리에 그립니다. k: 축소 비율(미리 보기용) */
function paint(ctx, canvas, it, k = 1) {
  ctx.save();
  if (it.clip) { ctx.beginPath(); ctx.rect(Math.round(it.clip.x * k), Math.round(it.clip.y * k), Math.round(it.clip.w * k), Math.round(it.clip.h * k)); ctx.clip(); }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, Math.round(it.x * k), Math.round(it.y * k), Math.round(it.w * k), Math.round(it.h * k));
  ctx.restore();
}

const bgOf = o => (o.clear && o.format !== 'jpg' ? null : o.bg);
const dimsOf = c => ({ w: (c._orig || c).width, h: (c._orig || c).height });

export default {
  accept: ACCEPT.image,
  multiple: true,
  sortable: true,
  min: 2,
  dropTitle: uiText('이어 붙일 이미지를 골라 주세요'),
  dropHint: uiText('넣은 순서대로 붙습니다. 끌어서 순서를 바꿀 수 있어요.'),
  action: uiText('이어 붙이기'),
  help: [
    uiText('이미지를 두 장 이상 넣고, 끌어서 순서를 맞춥니다.'),
    uiText('세로·가로·바둑판 가운데 방향을 고르고 간격과 배경색을 정합니다.'),
    uiText('미리 보기로 확인한 뒤 한 장으로 받습니다.'),
  ],
  options: [
    { id: 'dir', type: 'seg', label: uiText('방향'), default: 'v', choices: [['v', uiText('세로로')], ['h', uiText('가로로')], ['grid', uiText('바둑판')]] },
    { id: 'match', type: 'select', label: uiText('크기 맞추기'), default: 'max', choices: [['max', uiText('가장 큰 것에 맞춤')], ['min', uiText('가장 작은 것에 맞춤')], ['none', uiText('맞추지 않음 (가운데 정렬)')]], showIf: o => !isGrid(o), hint: uiText('세로로 붙일 때는 너비를, 가로로 붙일 때는 높이를 맞춥니다.') },
    { id: 'cols', type: 'number', label: uiText('한 줄에 몇 장'), default: 2, min: 2, max: 6, showIf: isGrid },
    { id: 'cellFit', type: 'seg', label: uiText('칸 채우기'), default: 'contain', choices: [['contain', uiText('전체가 보이게')], ['cover', uiText('칸을 꽉 채우게')]], showIf: isGrid, hint: uiText('꽉 채우면 칸에서 넘치는 가장자리가 잘립니다.') },
    { id: 'cell', type: 'select', label: uiText('칸 너비'), default: 0, choices: [[0, uiText('가장 큰 이미지에 맞춤')], [1600, '1600px'], [1200, '1200px'], [800, '800px'], [500, '500px']], showIf: isGrid },
    { id: 'gap', type: 'number', label: uiText('이미지 사이 간격'), default: 0, min: 0, max: 500, unit: 'px' },
    { id: 'pad', type: 'number', label: uiText('바깥 여백'), default: 0, min: 0, max: 500, unit: 'px' },
    { id: 'bg', type: 'color', label: uiText('배경색'), default: '#ffffff', swatches: ['#ffffff', '#000000', '#f3f6fa', '#202a3b'] },
    { id: 'format', type: 'seg', label: uiText('저장 형식'), default: 'jpg', choices: [['jpg', 'JPG'], ['png', 'PNG'], ['webp', 'WEBP']] },
    { id: 'clear', type: 'check', label: uiText('배경을 투명하게'), hint: uiText('간격·여백·빈칸이 투명해집니다.'), default: false, showIf: o => o.format !== 'jpg' },
    { id: 'quality', type: 'range', label: uiText('화질'), min: 10, max: 100, step: 5, default: 90, unit: '%', showIf: o => o.format !== 'png' },
  ],
  async preview({ files, opts }) {
    const smalls = [];
    for (const f of files) smalls.push(await smallCanvas(f, 800, fileToCanvas));
    const L = layout(smalls.map(dimsOf), opts);
    const { k, cls } = previewScale(L.W, L.H);
    const c = blankCanvas(L.W * k, L.H * k, bgOf(opts));
    const ctx = c.getContext('2d');
    L.items.forEach((it, i) => paint(ctx, smalls[i], it, k));
    c.title = `${L.W}×${L.H}px`;
    return previewFrame(c, true, cls);
  },
  async run({ files, opts, progress }) {
    if (files.length < 2) throw new UserError(uiText('이미지를 두 장 이상 넣어 주세요.'));
    // 1) 크기만 먼저 알아냅니다(큰 사진을 한꺼번에 펼쳐 두지 않도록).
    const dims = [];
    for (let i = 0; i < files.length; i++) {
      progress(i / files.length * 0.2, uiText('이미지 크기 확인 중'));
      dims.push(dimsOf(await smallCanvas(files[i], 800, fileToCanvas)));
    }
    const L = layout(dims, opts);
    if (L.W * L.H > MAX_PIXELS || L.W > MAX_SIDE || L.H > MAX_SIDE) {
      throw new UserError(uiText`이어 붙인 결과가 너무 큽니다(${L.W.toLocaleString()}×${L.H.toLocaleString()}px). `
        + (isGrid(opts) ? uiText('‘칸 너비’를 줄여 주세요.') : uiText('‘가장 작은 것에 맞춤’을 고르거나, 먼저 ‘이미지 크기 바꾸기’로 줄여 주세요.')));
    }
    // 2) 한 장씩 원래 화질로 읽어 붙입니다.
    const canvas = blankCanvas(L.W, L.H, bgOf(opts));
    const ctx = canvas.getContext('2d');
    for (let i = 0; i < files.length; i++) {
      progress(0.2 + i / files.length * 0.7, uiText`${i + 1} / ${files.length}장 붙이는 중`);
      const c = await fileToCanvas(files[i]);
      paint(ctx, c, L.items[i]);
      free(c);
      await tick();
    }
    progress(0.95, uiText('저장 중'));
    const blob = await encode(canvas, opts.format, opts.quality / 100, opts.bg);
    free(canvas);
    return { name: uiText`${baseName(files[0].name)}_이어붙임.${opts.format}`, blob, note: uiText`${files.length}장 → ${L.W}×${L.H}px` };
  },
};
