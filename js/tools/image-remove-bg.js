import { uiText } from '../lang.js';
// 배경 투명하게 — 도장·서명 스캔의 종이 배경을 지워 투명 PNG로
import { h, icon, toast, debounce, clamp } from '../core/dom.js';
import { baseName, describeError, tick, UserError } from '../core/files.js';
import { fileToCanvas, newCanvas, cloneCanvas, encode } from '../core/image.js';
import { optionsForm } from '../core/ui.js';
import { imageShell, loadItem, autoFit, holdButton, lumaOf, percentileOf, paperGrid, gridRows } from './_ix-common.js';

const INK_RED = [200, 16, 46];           // 인주색 #c8102e
const INKS = { black: [17, 17, 17], blue: [20, 60, 170] };
const hex = c => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');

/** 가장자리에서 가장 흔한 색(배경색 추정) → [r,g,b] */
export function detectBg(d, w, h) {
  const cnt = new Uint32Array(4096), samples = [];
  const t = Math.max(1, Math.round(Math.min(w, h) * 0.01));
  const step = Math.max(1, Math.floor((w + h) * 2 * t / 20000));
  const add = (x, y) => {
    const i = (y * w + x) * 4;
    if (d[i + 3] < 128) return;
    cnt[(d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | d[i + 2] >> 4]++;
    samples.push(d[i], d[i + 1], d[i + 2]);
  };
  for (let k = 0; k < t; k++) {
    for (let x = 0; x < w; x += step) { add(x, k); add(x, h - 1 - k); }
    for (let y = 0; y < h; y += step) { add(k, y); add(w - 1 - k, y); }
  }
  if (!samples.length) return [255, 255, 255];
  let best = 0;
  for (let k = 1; k < 4096; k++) if (cnt[k] > cnt[best]) best = k;
  const c0 = [(best >> 8) * 16 + 8, (best >> 4 & 15) * 16 + 8, (best & 15) * 16 + 8];
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < samples.length; i += 3) {
    const dr = samples[i] - c0[0], dg = samples[i + 1] - c0[1], db = samples[i + 2] - c0[2];
    if (dr * dr + dg * dg + db * db < 900) { r += samples[i]; g += samples[i + 1]; b += samples[i + 2]; n++; }
  }
  return n ? [r / n, g / n, b / n] : c0;
}

// 알파(0~1)와 종이색으로 원래 잉크색을 되찾아 씁니다(가장자리의 흰 테두리 방지).
function put(d, i, a, pr, pg, pb, fixed) {
  const oa = d[i + 3];
  if (a <= 0.004) { d[i + 3] = 0; return; }
  if (fixed) { d[i] = fixed[0]; d[i + 1] = fixed[1]; d[i + 2] = fixed[2]; }
  else if (a < 0.996) {
    const k = 1 / Math.max(a, 0.12);
    d[i] = clamp((d[i] - (1 - a) * pr) * k, 0, 255);
    d[i + 1] = clamp((d[i + 1] - (1 - a) * pg) * k, 0, 255);
    d[i + 2] = clamp((d[i + 2] - (1 - a) * pb) * k, 0, 255);
  }
  d[i + 3] = Math.round(a * oa);
}

// 1) 배경색 지우기
function keyColor(d, w, h, { bg, tol = 18, feather = 12, connected = true }) {
  const [br, bg2, bb] = bg || detectBg(d, w, h);
  const T = tol * 2, F = Math.max(0.5, feather * 2), n = w * h;
  const alpha = new Uint8Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const dr = d[i] - br, dg = d[i + 1] - bg2, db = d[i + 2] - bb;
    const dist = Math.sqrt(dr * dr + dg * dg + db * db);
    alpha[p] = dist <= T ? 0 : dist >= T + F ? 255 : Math.round((dist - T) / F * 255);
  }
  if (connected) {
    // 가장자리에서 시작해 배경 화소로만 번집니다. 반쯤 배경인 경계 화소는 닿기만 하고 더 번지지 않습니다.
    const seen = new Uint8Array(n), stack = new Int32Array(n);
    let sp = 0;
    const push = p => { if (!seen[p] && alpha[p] < 255) { seen[p] = 1; if (alpha[p] < 128) stack[sp++] = p; } };
    for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
    while (sp) {
      const p = stack[--sp], x = p % w;
      if (x > 0) push(p - 1);
      if (x < w - 1) push(p + 1);
      if (p >= w) push(p - w);
      if (p < n - w) push(p + w);
    }
    for (let p = 0; p < n; p++) if (!seen[p]) alpha[p] = 255;
  }
  for (let p = 0, i = 0; p < n; p++, i += 4) put(d, i, alpha[p] / 255, br, bg2, bb);
}

// 2) 도장: 붉은색만 남기기
function keepRed(d, w, h, { redTol = 50, redGain = 50, uniform = false, bg }) {
  const [pr, pg, pb] = bg || detectBg(d, w, h);
  const n = w * h, lo = 70 - redTol * 0.6;
  const hist = new Uint32Array(256);
  let cnt = 0;
  for (let i = 0; i < n * 4; i += 4) {
    const red = d[i] - Math.max(d[i + 1], d[i + 2]);
    if (red > lo) { hist[red]++; cnt++; }
  }
  const ink = Math.max(lo + 30, cnt ? percentileOf(hist, cnt, 0.9) : lo + 60);
  const hi = lo + (ink - lo) * (1.15 - redGain / 100 * 0.9);
  for (let i = 0; i < n * 4; i += 4) {
    const red = d[i] - Math.max(d[i + 1], d[i + 2]);
    put(d, i, clamp((red - lo) / (hi - lo), 0, 1), pr, pg, pb, uniform ? INK_RED : null);
  }
}

// 3) 서명: 어두운 선만 남기기(종이의 그림자·얼룩은 주변 밝기와 견주어 걸러냅니다)
function keepDark(d, w, h, { dark = 50, ink = 'orig', bg }) {
  const n = w * h, L = lumaOf(d, n);
  const hist = new Uint32Array(256);
  for (let p = 0; p < n; p++) hist[L[p] | 0]++;
  const G = Math.max(40, percentileOf(hist, n, 0.9));
  const row = gridRows(paperGrid(p => L[p], w, h, Math.max(8, Math.max(w, h) / 48)), w);
  const paper = bg || detectBg(d, w, h);
  const pl = Math.max(1, paper[0] * 0.299 + paper[1] * 0.587 + paper[2] * 0.114);
  const tr = paper[0] / pl, tg = paper[1] / pl, tb = paper[2] / pl;
  const lo = 0.30 - dark * 0.0024, hi = lo + 0.25, buf = new Float32Array(w);
  const fixed = INKS[ink] || null;
  for (let y = 0; y < h; y++) {
    row(y, buf);
    for (let x = 0, p = y * w; x < w; x++, p++) {
      const B = Math.max(buf[x], G * 0.6);
      const a = clamp((1 - L[p] / B - lo) / (hi - lo), 0, 1);
      put(d, p * 4, a, Math.min(255, B * tr), Math.min(255, B * tg), Math.min(255, B * tb), fixed);
    }
  }
}

/** 투명하지 않은 부분만 남기고 여백을 잘라냅니다. 남은 것이 없으면 null */
export function trimCanvas(c) {
  const w = c.width, h = c.height;
  const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0, i = y * w * 4 + 3; x < w; x++, i += 4) if (d[i] > 12) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return null;
  const pad = Math.max(2, Math.round(Math.max(w, h) * 0.008));
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  const out = newCanvas(x1 - x0 + 1, y1 - y0 + 1);
  out.getContext('2d').drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

/**
 * 배경을 투명하게 만든 새 캔버스. mode: 'color' | 'stamp' | 'sign'
 * 공통: bg([r,g,b], 없으면 자동), trim.  color: tol, feather, connected.  stamp: redTol, redGain, uniform.  sign: dark, ink
 */
export function removeBg(src, o = {}) {
  const out = cloneCanvas(src);
  const ctx = out.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, out.width, out.height);
  if (o.mode === 'stamp') keepRed(img.data, out.width, out.height, o);
  else if (o.mode === 'sign') keepDark(img.data, out.width, out.height, o);
  else keyColor(img.data, out.width, out.height, o);
  ctx.putImageData(img, 0, 0);
  if (!o.trim) return out;
  return trimCanvas(out) || out;
}

/** 붉은 잉크가 대부분이면 'stamp', 아니면 'color' */
export function guessMode(canvas) {
  const d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height).data;
  let red = 0, sat = 0, n = 0;
  for (let i = 0; i < d.length; i += 16) {
    n++;
    const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
    if (mx - mn > 70) { sat++; if (d[i] - Math.max(d[i + 1], d[i + 2]) > 60) red++; }
  }
  return red / n > 0.003 && red / Math.max(1, sat) > 0.7 ? 'stamp' : 'color';
}

async function open(files, api) {
  const it = await loadItem(files[0]);
  let bg = null, picking = false, holding = false, result = it.prev, seq = 0;
  const srcData = it.prev.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, it.prev.width, it.prev.height);
  const autoBg = detectBg(srcData.data, it.prev.width, it.prev.height);

  const view = newCanvas(1, 1);
  const wrap = h('div', { class: 'ix-wrap bg-checker checker' }, view);
  const fit = autoFit(wrap, view);
  const paint = c => { view.width = c.width; view.height = c.height; view.getContext('2d').drawImage(c, 0, 0); fit(); };

  const sw = h('span', { class: 'ix-bgsw' });
  const bgLab = h('span', { class: 'muted' });
  const pickBtn = h('button', { type: 'button', class: 'btn btn-sm', onclick: () => setPick(!picking) }, uiText('배경색 찍기'));
  const autoBtn = h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { bg = null; syncBg(); update(); } }, uiText('자동'));
  const bgRow = h('div', { class: 'field' }, h('div', { class: 'lab' }, h('span', null, uiText('지울 배경색'))), h('div', { class: 'ix-bgrow' }, sw, bgLab, pickBtn, autoBtn));
  function syncBg() { sw.style.background = hex(bg || autoBg); bgLab.textContent = bg ? uiText('직접 찍은 색') : uiText('자동으로 찾은 색'); autoBtn.hidden = !bg; }
  function setPick(on) {
    picking = on; pickBtn.classList.toggle('on', on); wrap.classList.toggle('pick', on);
    tip.textContent = on ? uiText('사진에서 지울 배경색이 있는 곳을 눌러 주세요.') : '';
    refresh();
  }
  view.addEventListener('click', e => {
    if (!picking) return;
    const r = view.getBoundingClientRect(), W = it.prev.width, H = it.prev.height;
    const x = clamp(Math.floor((e.clientX - r.left) / r.width * W), 1, W - 2), y = clamp(Math.floor((e.clientY - r.top) / r.height * H), 1, H - 2);
    const c = [0, 0, 0];
    for (let yy = y - 1; yy <= y + 1; yy++) for (let xx = x - 1; xx <= x + 1; xx++) { const i = (yy * W + xx) * 4; c[0] += srcData.data[i]; c[1] += srcData.data[i + 1]; c[2] += srcData.data[i + 2]; }
    bg = c.map(v => v / 9);
    syncBg(); setPick(false); update();
  });

  const isC = o => o.mode === 'color', isS = o => o.mode === 'stamp', isG = o => o.mode === 'sign';
  const form = optionsForm([
    { id: 'mode', type: 'seg', label: uiText('방법'), default: guessMode(it.prev), choices: [['color', uiText('배경색 지우기')], ['stamp', uiText('도장')], ['sign', uiText('서명')]] },
    { type: 'note', label: uiText('붉은 인주만 남기고 종이와 검은 글자는 지웁니다.'), showIf: isS },
    { type: 'note', label: uiText('펜으로 쓴 어두운 선만 남깁니다. 종이의 그림자나 얼룩은 걸러냅니다.'), showIf: isG },
    { id: 'tol', type: 'range', label: uiText('허용 범위'), min: 1, max: 100, default: 18, showIf: isC, hint: uiText('높이면 배경과 비슷한 색까지 더 많이 지웁니다.') },
    { id: 'feather', type: 'range', label: uiText('경계 부드럽게'), min: 0, max: 50, default: 12, showIf: isC },
    { id: 'connected', type: 'check', label: uiText('바깥과 이어진 배경만 지우기'), hint: uiText('그림 안쪽의 같은 색은 남깁니다. 끄면 같은 색을 모두 지웁니다.'), default: true, showIf: isC },
    { id: 'redTol', type: 'range', label: uiText('남길 범위'), min: 0, max: 100, default: 50, showIf: isS, hint: uiText('높이면 연한 붉은색까지 남깁니다.') },
    { id: 'redGain', type: 'range', label: uiText('진하기'), min: 0, max: 100, default: 50, showIf: isS },
    { id: 'uniform', type: 'check', label: uiText('색을 인주색으로 고르게'), hint: uiText('흐리거나 얼룩진 도장을 선명한 붉은색으로 맞춥니다.'), default: false, showIf: isS },
    { id: 'dark', type: 'range', label: uiText('선 굵기·진하기'), min: 0, max: 100, default: 50, showIf: isG },
    { id: 'ink', type: 'seg', label: uiText('잉크 색'), default: 'orig', choices: [['orig', uiText('원래 색')], ['black', uiText('검정')], ['blue', uiText('파랑')]], showIf: isG },
    { id: 'trim', type: 'check', label: uiText('여백 자동으로 잘라내기'), default: true },
    { id: 'pbg', type: 'seg', label: uiText('미리 보기 배경'), default: 'checker', choices: [['checker', uiText('투명 무늬')], ['white', uiText('흰색')], ['paper', uiText('문서색')], ['dark', uiText('어두운색')]] },
  ], {}, (v, id) => {
    if (id === 'pbg') return setBg();
    bgRow.hidden = !isC(v);
    if (!isC(v) && picking) setPick(false);
    update();
  });
  form.el.children[0].after(bgRow);
  bgRow.hidden = !isC(form.values);
  function setBg() { wrap.className = `ix-wrap bg-${form.values.pbg}` + (form.values.pbg === 'checker' ? ' checker' : '') + (picking ? ' pick' : ''); }

  const opts = () => ({ ...form.values, bg });
  const refresh = () => paint(picking || holding ? it.prev : result);
  const update = debounce(() => {
    const my = ++seq;
    try { const r = removeBg(it.prev, opts()); if (my === seq) { result = r; refresh(); } }
    catch (e) { console.error(e); toast(describeError(e), 'error'); }
  }, 80);

  const tip = h('span', { class: 'ix-tip' });
  const hold = holdButton(uiText('원본과 비교'), () => { holding = true; refresh(); }, () => { holding = false; refresh(); });

  async function run() {
    try {
      const o = opts();
      const outputs = await api.busy(async progress => {
        progress(null, uiText('배경을 지우는 중'));
        await tick();
        const full = await fileToCanvas(it.file);
        const out = removeBg(full, { ...o, trim: false });
        const cut = trimCanvas(out);
        const fin = o.trim ? cut : out;
        if (!cut) throw new UserError(uiText('남은 부분이 없습니다. 범위를 조절한 뒤 다시 해 주세요.'));
        return [{ name: uiText`${baseName(it.file.name)}_투명.png`, blob: await encode(fin, 'png'), note: `${fin.width}×${fin.height}px` }];
      }, uiText('배경을 지우고 있어요…'));
      api.result(outputs, { inputs: [it.file], note: uiText('배경이 투명한 PNG입니다. 한글·워드 문서나 ‘PDF 서명·도장 넣기’에 그대로 올려 쓸 수 있어요.') });
    } catch (e) { console.error(e); toast(describeError(e), 'error', 6000); }
  }

  const main = h('div', { class: 'work-main' }, h('div', { class: 'panel ix-pane' }, h('div', { class: 'ix-bar' }, tip, h('span', { class: 'spacer' }), hold), wrap));
  const side = h('aside', { class: 'work-side ix-side' },
    h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, uiText('지우는 방법')), form.el,
      h('button', { class: 'btn btn-primary btn-lg btn-block', onclick: run }, icon('download'), uiText('투명 PNG로 저장')),
      h('button', { class: 'btn btn-block ix-again', onclick: api.reset }, uiText('다른 이미지'))));
  const el = h('div', { class: 'work' }, main, side);
  syncBg(); setBg(); paint(it.prev); update();
  return { el, shown: fit, destroy: () => fit.stop() };
}

export default {
  help: [
    uiText('도장·서명을 찍거나 스캔한 이미지를 넣습니다.'),
    uiText('‘배경색 지우기 / 도장 / 서명’ 가운데 알맞은 방법을 고르고 미리 보기를 보며 범위를 맞춥니다.'),
    uiText('‘투명 PNG로 저장’을 누르면 배경이 투명한 이미지가 만들어집니다.'),
  ],
  mount(root, ctx) {
    imageShell(root, ctx, { open, title: uiText('배경을 지울 이미지를 골라 주세요'), hint: uiText('도장·서명·로고처럼 배경이 단순한 이미지에 알맞습니다. Ctrl+V 로 붙여 넣어도 됩니다.') });
  },
};
