import { uiText } from '../lang.js';
// 이미지 나누기 — 칸으로 나누거나, 긴 캡처를 일정 높이·너비마다 자르기
import { ACCEPT, baseName, padNum, tick, UserError } from '../core/files.js';
import { fileToCanvas, newCanvas, encode } from '../core/image.js';
import { keepFormat, free, previewFrame, previewScale, smallCanvas } from './_im-util.js';

const MAX_PIECES = 400;
const isGrid = o => o.mode === 'grid';

/** 한 방향을 길이 size 조각으로(겹침 포함) 나눈 [시작, 길이] 목록 */
function strips(total, size, overlap) {
  size = Math.round(size);
  if (!(size >= 10)) throw new UserError(uiText('조각 크기를 10px 이상으로 정해 주세요.'));
  overlap = Math.max(0, Math.round(overlap || 0));
  if (overlap >= size) throw new UserError(uiText('겹치는 부분은 조각 크기보다 작아야 합니다.'));
  const step = size - overlap, list = [];
  for (let p = 0; p < total; p += step) {
    list.push([p, Math.min(size, total - p)]);
    if (p + size >= total) break;
  }
  return list;
}

/** 이미지 크기(w, h)와 옵션 → 조각 목록 [{ x, y, w, h, tag }] */
function pieces(w, h, o) {
  let xs = [[0, w]], ys = [[0, h]];
  if (isGrid(o)) {
    const cols = Math.max(1, Math.round(+o.cols || 1)), rows = Math.max(1, Math.round(+o.rows || 1));
    if (cols * rows < 2) throw new UserError(uiText('가로나 세로 칸 수를 2 이상으로 정해 주세요.'));
    if (cols > w || rows > h) throw new UserError(uiText('칸 수가 이미지 크기보다 많습니다.'));
    const cut = (n, total) => Array.from({ length: n }, (_, i) => { const a = Math.round(i * total / n); return [a, Math.round((i + 1) * total / n) - a]; });
    xs = cut(cols, w); ys = cut(rows, h);
  } else if (o.mode === 'width') {
    xs = strips(w, o.pieceW, o.overlap);
  } else {
    ys = strips(h, o.a4 ? w * 297 / 210 : o.pieceH, o.overlap);
  }
  const n = xs.length * ys.length;
  if (n > MAX_PIECES) throw new UserError(uiText`조각이 ${n}개나 됩니다. 조각 크기를 키우거나 칸 수를 줄여 주세요(최대 ${MAX_PIECES}개).`);
  const both = xs.length > 1 && ys.length > 1;
  const list = [];
  ys.forEach(([y, hh], r) => xs.forEach(([x, ww], c) => {
    list.push({ x, y, w: ww, h: hh, tag: both ? `r${r + 1}c${c + 1}` : padNum(list.length + 1, n) });
  }));
  return list;
}

export default {
  accept: ACCEPT.image,
  multiple: true,
  sortable: false,
  dropTitle: uiText('나눌 이미지를 골라 주세요'),
  dropHint: uiText('긴 화면 캡처나 큰 그림을 여러 조각으로 나눕니다.'),
  action: uiText('나누기'),
  help: [
    uiText('이미지를 넣습니다. 여러 장을 넣으면 모두 같은 방법으로 나눕니다.'),
    uiText('칸 수로 나누거나, 긴 캡처는 ‘일정 높이마다’를 골라 A4 비율로 자를 수 있습니다.'),
    uiText('미리 보기의 점선을 확인한 뒤 조각들을 ZIP으로 받습니다.'),
  ],
  options: [
    { id: 'mode', type: 'seg', label: uiText('나누는 방법'), default: 'grid', choices: [['grid', uiText('칸으로')], ['height', uiText('일정 높이마다')], ['width', uiText('일정 너비마다')]] },
    { id: 'cols', type: 'number', label: uiText('가로 칸 수'), default: 2, min: 1, max: 20, showIf: isGrid },
    { id: 'rows', type: 'number', label: uiText('세로 칸 수'), default: 2, min: 1, max: 20, showIf: isGrid },
    { id: 'a4', type: 'check', label: uiText('A4 종이 비율로 자르기'), hint: uiText('조각 높이를 너비의 1.414배로 맞춥니다. 긴 캡처를 인쇄할 때 편합니다.'), default: false, showIf: o => o.mode === 'height' },
    { id: 'pieceH', type: 'number', label: uiText('조각 높이'), default: 1500, min: 10, max: 30000, step: 10, unit: 'px', showIf: o => o.mode === 'height' && !o.a4 },
    { id: 'pieceW', type: 'number', label: uiText('조각 너비'), default: 1000, min: 10, max: 30000, step: 10, unit: 'px', showIf: o => o.mode === 'width' },
    { id: 'overlap', type: 'number', label: uiText('겹치는 부분'), default: 0, min: 0, max: 2000, step: 10, unit: 'px', showIf: o => !isGrid(o), hint: uiText('잘린 자리의 글줄이 끊기지 않게, 앞 조각의 끝을 다음 조각에 조금 되풀이합니다.') },
  ],
  async preview({ files, opts }) {
    let small = await smallCanvas(files[0], 1600, fileToCanvas);
    const { width: w, height: h } = small._orig || small;
    const list = pieces(w, h, opts);
    const { k, cls } = previewScale(w, h, 900);
    if (cls) small = await smallCanvas(files[0], 9000, fileToCanvas);   // 길쭉한 캡처는 글자가 보이게 더 크게 읽음
    const c = newCanvas(w * k, h * k);
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(small, 0, 0, c.width, c.height);
    const u = Math.max(1, Math.round(Math.min(c.width, c.height) / 300));     // 선 굵기
    const line = (x1, y1, x2, y2) => {
      ctx.setLineDash([]); ctx.strokeStyle = '#fff'; ctx.lineWidth = u * 3;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.setLineDash([u * 6, u * 4]); ctx.strokeStyle = '#2268e8'; ctx.lineWidth = u * 1.5;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    };
    const fs = Math.max(11, Math.min(22, Math.round(Math.min(...list.map(p => Math.min(p.w, p.h))) * k / 5)));
    ctx.font = `700 ${fs}px sans-serif`;
    ctx.textBaseline = 'top';
    list.forEach((p, i) => {
      const x = p.x * k, y = p.y * k;
      // 겹치는 띠는 살짝 물들여 보여 줍니다.
      if (!isGrid(opts) && opts.overlap > 0 && i > 0) {
        ctx.fillStyle = '#2268e833';
        if (opts.mode === 'width') ctx.fillRect(x, 0, Math.min(opts.overlap, p.w) * k, c.height);
        else ctx.fillRect(0, y, c.width, Math.min(opts.overlap, p.h) * k);
      }
      if (p.x > 0) line(x, y, x, (p.y + p.h) * k);
      if (p.y > 0) line(x, y, (p.x + p.w) * k, y);
      const label = String(i + 1), tw = ctx.measureText(label).width;
      ctx.setLineDash([]);
      ctx.fillStyle = '#10203acc';
      ctx.fillRect(x + u * 3, y + u * 3, tw + fs * 0.7, fs * 1.5);
      ctx.fillStyle = '#fff';
      ctx.fillText(label, x + u * 3 + fs * 0.35, y + u * 3 + fs * 0.28);
    });
    c.title = uiText`${w}×${h}px → ${list.length}조각`;
    return previewFrame(c, true, cls);
  },
  async run({ files, opts, progress }) {
    const out = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const src = await fileToCanvas(f);
      const fmt = keepFormat(f, src);
      const list = pieces(src.width, src.height, opts);
      for (let j = 0; j < list.length; j++) {
        const p = list[j];
        progress((i + j / list.length) / files.length, files.length > 1 ? uiText`${i + 1} / ${files.length}장 · ${j + 1}번째 조각` : uiText`${j + 1} / ${list.length}조각`);
        const c = newCanvas(p.w, p.h);
        c.getContext('2d').drawImage(src, p.x, p.y, p.w, p.h, 0, 0, p.w, p.h);
        out.push({ name: `${baseName(f.name)}_${p.tag}.${fmt}`, blob: await encode(c, fmt, 0.92), note: `${p.w}×${p.h}` });
        free(c);
        if (j % 4 === 3) await tick();
      }
      free(src);
      await tick();
    }
    return out;
  },
};
