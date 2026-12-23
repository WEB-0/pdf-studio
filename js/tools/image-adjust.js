import { uiText } from '../lang.js';
// 밝기·색 보정 — 밝기·대비·채도·색온도·선명하게, 흑백·세피아·반전, 자동 보정
import { h, icon, toast, debounce, clamp } from '../core/dom.js';
import { baseName, describeError, tick } from '../core/files.js';
import { fileToCanvas, newCanvas, cloneCanvas, fitCanvas, encode, hasAlpha } from '../core/image.js';
import { optionsForm } from '../core/ui.js';
import { imageShell, loadItem, autoFit, thumbStrip, holdButton, pickFmt, FORMAT_FIELDS, boxBlur, percentileOf } from './_ix-common.js';

export const DEFAULTS = { brightness: 0, contrast: 0, saturation: 0, warmth: 0, sharpen: 0, shadows: 0, gray: false, sepia: false, invert: false, auto: false };
const isNeutral = s => Object.keys(DEFAULTS).every(k => (s[k] ?? DEFAULTS[k]) === DEFAULTS[k]);

/** 화소(RGBA)를 직접 보정합니다. s: DEFAULTS 와 같은 모양(슬라이더 값은 -100~100 / 0~100) */
export function adjustPixels(d, w, h, s0 = {}) {
  const s = { ...DEFAULTS, ...s0 }, n = w * h;
  // 자동 보정: 밝기 분포의 0.5%~99.5% 구간을 0~255로 폅니다.
  let lo = 0, hi = 255;
  if (s.auto) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < n * 4; i += 4) hist[(d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0]++;
    lo = percentileOf(hist, n, 0.005); hi = percentileOf(hist, n, 0.995);
    if (hi - lo < 16) { lo = 0; hi = 255; }
  }
  // 밝기·대비·어두운 부분은 표(LUT) 하나로
  const C = s.contrast * 1.6, cf = (259 * (C + 255)) / (255 * (259 - C));
  const gamma = 1 / (1 + s.shadows / 100 * 1.2), br = s.brightness / 100 * 0.4;
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) {
    let x = clamp((v - lo) / (hi - lo), 0, 1);
    if (gamma !== 1) x = Math.pow(x, gamma);
    x = (x + br - 0.5) * cf + 0.5;
    lut[v] = Math.round(x * 255);
  }
  const sat = s.gray ? 0 : 1 + s.saturation / 100, wm = s.warmth / 100 * 30;
  const color = sat !== 1 || wm !== 0 || s.sepia || s.invert;
  for (let i = 0; i < n * 4; i += 4) {
    let r = lut[d[i]], g = lut[d[i + 1]], b = lut[d[i + 2]];
    if (color) {
      if (sat !== 1) { const L = r * 0.299 + g * 0.587 + b * 0.114; r = L + (r - L) * sat; g = L + (g - L) * sat; b = L + (b - L) * sat; }
      if (wm) { r += wm; g += wm * 0.15; b -= wm; }
      if (s.sepia) {
        const R = r * 0.393 + g * 0.769 + b * 0.189, G = r * 0.349 + g * 0.686 + b * 0.168, B = r * 0.272 + g * 0.534 + b * 0.131;
        r = R; g = G; b = B;
      }
      if (s.invert) { r = 255 - clamp(r, 0, 255); g = 255 - clamp(g, 0, 255); b = 255 - clamp(b, 0, 255); }
    }
    d[i] = r; d[i + 1] = g; d[i + 2] = b;
  }
  // 선명하게: 밝기만 흐린 사본과의 차이를 더합니다(언샤프 마스크). 반지름은 그림 크기에 비례.
  if (s.sharpen > 0) {
    const L = new Float32Array(n);
    for (let p = 0, i = 0; p < n; p++, i += 4) L[p] = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
    const B = boxBlur(L, w, h, Math.max(1, Math.round(Math.max(w, h) / 1000)), 2), amt = s.sharpen / 100 * 1.8;
    for (let p = 0, i = 0; p < n; p++, i += 4) { const k = (L[p] - B[p]) * amt; d[i] += k; d[i + 1] += k; d[i + 2] += k; }
  }
  return d;
}

/** 보정한 새 캔버스 */
export function adjustCanvas(src, s) {
  const out = cloneCanvas(src);
  if (isNeutral({ ...DEFAULTS, ...s })) return out;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, out.width, out.height);
  adjustPixels(img.data, out.width, out.height, s);
  ctx.putImageData(img, 0, 0);
  return out;
}

async function open(files, api) {
  const items = [];
  const load = async f => { const it = await loadItem(f); it.small = fitCanvas(it.prev, 1000); return it; };
  for (const f of files) items.push(await load(f));
  let cur = 0, holding = false;

  const view = newCanvas(1, 1);
  const wrap = h('div', { class: 'ix-wrap checker' }, view);
  const fit = autoFit(wrap, view);

  const pm = v => (v > 0 ? '+' : '') + v;
  const rng = (id, label, min = -100) => ({ id, type: 'range', label, min, max: 100, step: 1, default: 0, fmt: pm });
  const form = optionsForm([
    rng('brightness', uiText('밝기')), rng('contrast', uiText('대비')), rng('saturation', uiText('채도')), rng('warmth', uiText('따뜻함 (색온도)')),
    rng('sharpen', uiText('선명하게'), 0), rng('shadows', uiText('어두운 부분 살리기'), 0),
    { id: 'gray', type: 'check', label: uiText('흑백'), default: false },
    { id: 'sepia', type: 'check', label: uiText('세피아 (옛 사진 느낌)'), default: false },
    { id: 'invert', type: 'check', label: uiText('색 반전'), default: false },
    { type: 'heading', label: uiText('저장') },
    ...FORMAT_FIELDS,
  ], {}, (v, id) => { if (id !== 'format' && id !== 'quality') render(); });

  let auto = false;
  const settings = () => ({ ...form.values, auto });
  const draw = () => {
    const it = items[cur], c = holding ? it.small : adjustCanvas(it.small, settings());
    view.width = c.width; view.height = c.height;
    view.getContext('2d').drawImage(c, 0, 0);
    fit();
  };
  const render = debounce(draw, 60);

  const autoBtn = h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { auto = !auto; autoBtn.classList.toggle('on', auto); draw(); } }, icon('spark'), uiText('자동 보정'));
  const resetBtn = h('button', {
    type: 'button', class: 'btn btn-sm',
    onclick: () => { auto = false; autoBtn.classList.remove('on'); for (const k of Object.keys(DEFAULTS)) if (k !== 'auto') form.set(k, DEFAULTS[k]); draw(); },
  }, icon('undo'), uiText('처음으로'));
  const hold = holdButton(uiText('원본과 비교'), () => { holding = true; draw(); }, () => { holding = false; draw(); });

  const strip = thumbStrip({
    items, current: () => cur,
    onPick: i => { cur = i; show(); },
    onRemove: i => { items.splice(i, 1); cur = Math.min(cur, items.length - 1); show(); },
    onAdd: add,
  });
  function show() {
    draw(); strip.render();
    multiNote.hidden = items.length < 2;
    runBtn.lastChild.textContent = items.length > 1 ? uiText`모두 저장 (${items.length}장)` : uiText('저장');
  }
  async function add(fs) {
    try { for (const f of fs) items.push(await load(f)); }
    catch (e) { toast(describeError(e), 'error', 6000); }
    show();
  }

  async function run() {
    const s = settings();
    try {
      const outputs = await api.busy(async progress => {
        const outs = [];
        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          progress(i / items.length, items.length > 1 ? uiText`${i + 1} / ${items.length}장 보정하는 중` : uiText('보정하는 중'));
          await tick();
          const full = await fileToCanvas(it.file);
          const out = adjustCanvas(full, s);
          const fmt = pickFmt(s.format, it.file, s.format === 'orig' && hasAlpha(out));
          outs.push({ name: uiText`${baseName(it.file.name)}_보정.${fmt}`, blob: await encode(out, fmt, s.quality / 100), note: `${out.width}×${out.height}px` });
          full.width = full.height = out.width = out.height = 0;
        }
        return outs;
      }, uiText('보정하고 있어요…'));
      api.result(outputs, { inputs: items.map(i => i.file) });
    } catch (e) { console.error(e); toast(describeError(e), 'error', 6000); }
  }

  const multiNote = h('p', { class: 'note' }, uiText('같은 보정을 모든 사진에 적용합니다. ‘자동 보정’은 사진마다 따로 계산합니다.'));
  const runBtn = h('button', { class: 'btn btn-primary btn-lg btn-block', onclick: run }, icon('download'), uiText('저장'));
  const main = h('div', { class: 'work-main' },
    h('div', { class: 'panel ix-pane' }, h('div', { class: 'ix-bar' }, autoBtn, resetBtn, h('span', { class: 'spacer' }), hold), wrap, strip.el));
  const side = h('aside', { class: 'work-side ix-side' },
    h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, uiText('보정')), form.el, multiNote, runBtn,
      h('button', { class: 'btn btn-block ix-again', onclick: api.reset }, uiText('다른 이미지'))));
  const el = h('div', { class: 'work' }, main, side);
  show();
  return { el, add, shown: fit, destroy: () => fit.stop() };
}

export default {
  help: [
    uiText('사진을 넣습니다(여러 장이면 같은 보정을 모두에 적용).'),
    uiText('‘자동 보정’을 눌러 보거나, 오른쪽 막대를 움직여 밝기·대비·색을 맞춥니다.'),
    uiText('‘원본과 비교’를 누르고 있으면 보정 전 모습이 보입니다. 마음에 들면 ‘저장’을 누릅니다.'),
  ],
  mount(root, ctx) {
    imageShell(root, ctx, { multiple: true, open, title: uiText('보정할 사진을 골라 주세요'), hint: uiText('어둡게 찍힌 활동사진, 흐릿한 스캔본을 손볼 수 있어요. 여러 장도 됩니다.') });
  },
};
