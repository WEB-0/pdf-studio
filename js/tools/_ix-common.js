import { uiText } from '../lang.js';
// 이미지 편집형 도구(자르기·모자이크·배경 지우기·보정·문서 사진)가 같이 쓰는 부품
import { h, fill, icon, toast } from '../core/dom.js';
import { ACCEPT, extOf, filterAccept, describeError } from '../core/files.js';
import { dropzone, withProgress, showResult } from '../core/ui.js';
import { fileToCanvas, newCanvas, scaleCanvas } from '../core/image.js';

/** 화면에서 만지는 사본의 긴 변(px). 저장할 때는 원본 크기로 다시 계산합니다. */
export const PREVIEW_SIDE = 1200;

/** ‘원래 형식 그대로’: jpg→jpg, png→png, webp→webp, 그 밖에는 jpg(투명한 곳이 있으면 png) */
export function origFmt(file, transparent = false) {
  const e = extOf(file.name);
  if (e === 'png' || e === 'webp') return e;
  if (e === 'jpg' || e === 'jpeg') return 'jpg';
  return transparent ? 'png' : 'jpg';
}
export const pickFmt = (want, file, transparent = false) => (!want || want === 'orig' ? origFmt(file, transparent) : want);

/** 저장 형식·화질 옵션(optionsForm 용) */
export const FORMAT_FIELDS = [
  { id: 'format', type: 'select', label: uiText('저장 형식'), default: 'orig', choices: [['orig', uiText('원래 형식 그대로')], ['jpg', 'JPG'], ['png', 'PNG'], ['webp', 'WEBP']] },
  { id: 'quality', type: 'range', label: uiText('화질'), min: 50, max: 100, step: 1, default: 92, unit: '%', showIf: o => o.format !== 'png' },
];

/** 파일 하나를 읽어 { file, prev(줄인 사본), W, H(원본 크기) } 로 */
export async function loadItem(file, side = PREVIEW_SIDE) {
  const prev = await fileToCanvas(file, { maxSide: side });
  return { file, prev, W: prev._orig.width, H: prev._orig.height };
}

/** 90° 단위 회전(시계 방향). 0이면 원본을 그대로 돌려줍니다. */
export function rotateCanvas(src, deg) {
  deg = ((deg % 360) + 360) % 360;
  if (!deg) return src;
  const swap = deg === 90 || deg === 270;
  const c = newCanvas(swap ? src.height : src.width, swap ? src.width : src.height);
  const ctx = c.getContext('2d');
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate(deg * Math.PI / 180);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

/**
 * 도구의 바깥 틀: 파일 고르기 → (open 이 만든) 작업 화면 → 결과.
 * open(files, api) → Promise<{ el, add?(files), shown?(), destroy?() }>
 * api: { reset(), busy(fn, 문구), result(outputs, { inputs, note }) }
 */
export function imageShell(root, ctx, { multiple = false, title, hint, open }) {
  const stage = h('div', { class: 'ix-tool' });
  root.append(stage);
  const accept = ACCEPT.image;
  let cur = null, loading = false;
  const big = dropzone({
    accept, multiple, onFiles: start,
    title: title || uiText('이미지를 골라 주세요'),
    hint: hint || uiText('여기로 끌어다 놓거나 눌러서 고르세요. Ctrl+V 로 붙여 넣어도 됩니다.'),
  });

  const close = () => { if (cur && cur.destroy) cur.destroy(); cur = null; };
  const api = {
    ctx,
    reset() { close(); fill(stage, big); },
    busy: (fn, message) => withProgress(stage, fn, message),
    result(outputs, opts = {}) {
      const my = cur;
      const out = showResult(stage, {
        outputs, ctx, onReset: api.reset,
        onBack: my ? () => { fill(stage, my.el); my.shown && my.shown(); } : null,
        ...opts,
      });
      ctx.done && ctx.done();
      return out;
    },
  };

  async function start(files) {
    if (loading) return;
    loading = true;
    close();
    fill(stage, h('div', { class: 'panel ix-loading' }, h('div', { class: 'spinner' }), h('div', { class: 'muted' }, uiText('이미지를 여는 중…'))));
    try {
      cur = await open(multiple ? files : files.slice(0, 1), api);
      fill(stage, cur.el);
      cur.shown && cur.shown();
    } catch (e) {
      console.error(e);
      cur = null;
      fill(stage, big);
      toast(describeError(e), 'error', 6000);
    } finally { loading = false; }
  }

  function incoming(list) {
    const fs = filterAccept(list, accept);
    if (!fs.length) return toast(uiText('이 도구에서 쓸 수 없는 파일 형식입니다.'), 'warn');
    if (cur && cur.add && stage.contains(cur.el)) cur.add(fs); else start(fs);
  }
  const busyNow = () => loading || stage.classList.contains('has-cover');
  const onDragOver = e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); };
  const onDrop = e => {
    if (!e.dataTransfer || !e.dataTransfer.files.length || busyNow()) return;
    e.preventDefault();
    incoming([...e.dataTransfer.files]);
  };
  const onPaste = e => {
    const fs = [...(e.clipboardData?.files || [])];
    if (fs.length && !busyNow() && filterAccept(fs, accept).length) { e.preventDefault(); incoming(fs); }
  };
  root.addEventListener('dragover', onDragOver);
  root.addEventListener('drop', onDrop);
  document.addEventListener('paste', onPaste);
  ctx.onCleanup(() => { document.removeEventListener('paste', onPaste); close(); });

  const first = ctx.initialFiles && ctx.initialFiles.length ? filterAccept(ctx.initialFiles, accept) : [];
  if (first.length) start(first); else api.reset();
  return api;
}

/**
 * 캔버스를 틀(wrap)의 너비와 화면 높이(약 70%)에 맞춰 보여 줍니다.
 * 돌려주는 함수를 부르면 다시 맞추고, .stop() 으로 끝냅니다.
 */
export function autoFit(wrap, canvas, { maxVh = 0.7, minH = 260, zoom = 3 } = {}) {
  const fit = () => {
    const cs = getComputedStyle(wrap);
    const avail = wrap.clientWidth - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0);
    if (avail <= 0 || !canvas.width || !canvas.height) return;
    const maxH = Math.max(minH, window.innerHeight * maxVh);
    const w = Math.min(avail, maxH * canvas.width / canvas.height, canvas.width * zoom);
    canvas.style.width = Math.max(40, Math.floor(w)) + 'px';
    canvas.style.height = 'auto';
  };
  const ro = new ResizeObserver(fit);
  ro.observe(wrap);
  window.addEventListener('resize', fit);
  fit();
  fit.stop = () => { ro.disconnect(); window.removeEventListener('resize', fit); };
  return fit;
}

/** 여러 장일 때 아래에 깔리는 작은 그림 줄. badge(item) → 글자(없으면 안 보임) */
export function thumbStrip({ items, current, onPick, onRemove, onAdd, badge }) {
  const input = onAdd ? h('input', {
    type: 'file', accept: ACCEPT.image, multiple: true, hidden: true,
    onchange: () => { const fs = [...input.files]; input.value = ''; if (fs.length) onAdd(fs); },
  }) : null;
  const el = h('div', { class: 'ix-strip' });
  const thumb = it => {
    if (!it._th) {
      const k = Math.min(1, 144 / it.prev.height, 220 / it.prev.width);
      it._th = scaleCanvas(it.prev, it.prev.width * k, it.prev.height * k);
    }
    return it._th;
  };
  function render() {
    const cur = current();
    fill(el, items.map((it, i) => {
      const b = badge ? badge(it) : '';
      return h('div', { class: 'ix-th' + (i === cur ? ' on' : '') },
        h('button', { type: 'button', class: 'ix-th-b', title: it.file.name, 'aria-label': uiText`${i + 1}번째 이미지`, onclick: () => onPick(i) }, thumb(it)),
        b ? h('span', { class: 'ix-th-badge' }, b) : null,
        onRemove && items.length > 1 ? h('button', { type: 'button', class: 'ix-th-x', 'aria-label': uiText('이 이미지 빼기'), onclick: () => onRemove(i) }, '×') : null);
    }), onAdd ? h('button', { type: 'button', class: 'ix-th-add', onclick: () => input.click() }, icon('plus'), h('span', null, uiText('더 넣기'))) : null, input);
  }
  render();
  return { el, render };
}

/** 누르고 있는 동안만 켜지는 단추(전/후 비교) */
export function holdButton(label, onDown, onUp) {
  let down = false;
  const start = () => { if (down) return; down = true; btn.classList.add('on'); onDown(); };
  const end = () => { if (!down) return; down = false; btn.classList.remove('on'); onUp(); };
  const btn = h('button', {
    type: 'button', class: 'btn btn-sm ix-hold', title: uiText('누르고 있는 동안 원본을 보여 줍니다'),
    onpointerdown: e => { try { btn.setPointerCapture(e.pointerId); } catch { /* 무시 */ } start(); },
    onpointerup: end, onpointercancel: end, onlostpointercapture: end, onblur: end,
    onkeydown: e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); start(); } },
    onkeyup: end,
    oncontextmenu: e => e.preventDefault(),
  }, icon('eye'), label);
  return btn;
}

// ── 화소 계산 도우미 ────────────────────────────────────────────────────

/** 한 채널(Float32Array)을 상자 흐림. r: 반지름(px). passes 3이면 가우시안과 비슷합니다. → 새 Float32Array */
export function boxBlur(src, w, h, r, passes = 2) {
  r = Math.max(1, Math.round(r));
  const n = 2 * r + 1;
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  let from = src;
  for (let p = 0; p < passes; p++) {
    // 가로
    for (let y = 0; y < h; y++) {
      const o = y * w;
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += from[o + (k < 0 ? 0 : k > w - 1 ? w - 1 : k)];
      for (let x = 0; x < w; x++) {
        tmp[o + x] = sum / n;
        const xa = x - r, xb = x + r + 1;
        sum += from[o + (xb > w - 1 ? w - 1 : xb)] - from[o + (xa < 0 ? 0 : xa)];
      }
    }
    // 세로
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += tmp[(k < 0 ? 0 : k > h - 1 ? h - 1 : k) * w + x];
      for (let y = 0; y < h; y++) {
        out[y * w + x] = sum / n;
        const ya = y - r, yb = y + r + 1;
        sum += tmp[(yb > h - 1 ? h - 1 : yb) * w + x] - tmp[(ya < 0 ? 0 : ya) * w + x];
      }
    }
    from = out;
  }
  return out;
}

/** RGBA 화소에서 밝기(0~255) 배열을 만듭니다. */
export function lumaOf(d, n) {
  const L = new Float32Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) L[p] = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
  return L;
}

/** 밝기 히스토그램에서 백분위(0~1) 값 */
export function percentileOf(hist, total, q) {
  let acc = 0;
  const target = total * q;
  for (let v = 0; v < hist.length; v++) { acc += hist[v]; if (acc >= target) return v; }
  return hist.length - 1;
}

/**
 * ‘종이 밝기’ 지도: 그림을 cell×cell 칸으로 나눠 칸마다 밝은 쪽 백분위 값을 구하고,
 * 글자에 가려진 칸은 이웃의 밝은 값으로 메운 뒤 부드럽게 폅니다(그림자·조명 얼룩 추정용).
 * get(p) 는 화소 p 의 값(0~255)을 돌려주는 함수입니다.
 * → { g: Float32Array(gw*gh), gw, gh, cell }
 */
export function paperGrid(get, w, h, cell, q = 0.9) {
  cell = Math.max(4, Math.round(cell));
  const gw = Math.max(1, Math.ceil(w / cell)), gh = Math.max(1, Math.ceil(h / cell));
  let g = new Float32Array(gw * gh);
  const hist = new Uint32Array(256);
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      hist.fill(0);
      const x1 = Math.min(w, (gx + 1) * cell), y1 = Math.min(h, (gy + 1) * cell);
      let cnt = 0;
      for (let y = gy * cell; y < y1; y++) for (let x = gx * cell, p = y * w + x; x < x1; x++, p++) { hist[get(p) | 0]++; cnt++; }
      g[gy * gw + gx] = percentileOf(hist, cnt, q);
    }
  }
  // 이웃 3×3 가운데 가장 밝은 값(글자·그림이 가린 칸 메우기)
  const dil = new Float32Array(g.length);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    let m = 0;
    for (let yy = Math.max(0, gy - 1); yy <= Math.min(gh - 1, gy + 1); yy++)
      for (let xx = Math.max(0, gx - 1); xx <= Math.min(gw - 1, gx + 1); xx++) m = Math.max(m, g[yy * gw + xx]);
    dil[gy * gw + gx] = m;
  }
  g = gw > 2 && gh > 2 ? boxBlur(dil, gw, gh, 1, 2) : dil;
  return { g, gw, gh, cell };
}

/** paperGrid 를 화소 줄 단위로 부드럽게 늘려 읽는 도우미. row(y, out) 가 out[0..w) 를 채웁니다. */
export function gridRows(grid, w) {
  const { g, gw, gh, cell } = grid;
  const xi = new Int32Array(w), xf = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const t = Math.min(gw - 1, Math.max(0, (x + 0.5) / cell - 0.5));
    xi[x] = Math.min(Math.max(0, gw - 2), Math.floor(t));
    xf[x] = gw > 1 ? t - xi[x] : 0;
  }
  return function row(y, out) {
    const t = Math.min(gh - 1, Math.max(0, (y + 0.5) / cell - 0.5));
    const y0 = Math.min(Math.max(0, gh - 2), Math.floor(t)), fy = gh > 1 ? t - y0 : 0;
    const a = y0 * gw, b = Math.min(gh - 1, y0 + 1) * gw;
    for (let x = 0; x < w; x++) {
      const i = xi[x], f = xf[x], j = Math.min(gw - 1, i + 1);
      const top = g[a + i] * (1 - f) + g[a + j] * f, bot = g[b + i] * (1 - f) + g[b + j] * f;
      out[x] = top * (1 - fy) + bot * fy;
    }
    return out;
  };
}
