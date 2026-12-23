import { uiText } from '../lang.js';
// 문서 사진 보정 — 휴대폰으로 찍은 문서를 네 귀퉁이에 맞춰 펴고, 스캔본처럼 깨끗하게
import { h, icon, toast, debounce, clamp, modal } from '../core/dom.js';
import { baseName, describeError, tick } from '../core/files.js';
import { fileToCanvas, newCanvas, scaleCanvas, encode } from '../core/image.js';
import { newPdf, savePdf, embedCanvas, PAPER } from '../core/pdf.js';
import { optionsForm } from '../core/ui.js';
import { imageShell, loadItem, autoFit, thumbStrip, lumaOf, percentileOf, paperGrid, gridRows } from './_ix-common.js';

const A4 = 210 / 297;
const INSET = () => [{ x: 0.04, y: 0.04 }, { x: 0.96, y: 0.04 }, { x: 0.96, y: 0.96 }, { x: 0.04, y: 0.96 }];   // 왼쪽 위부터 시계 방향

/** 네 점 짝(src→dst)으로 3×3 투영 행렬을 구합니다. → 길이 9 배열(마지막 = 1) */
export function homography(src, dst) {
  const A = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i], { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let c = 0; c < 8; c++) {                       // 가우스 소거
    let piv = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    if (Math.abs(A[piv][c]) < 1e-12) throw new Error(uiText('귀퉁이가 한 줄로 놓여 있습니다.'));
    [A[c], A[piv]] = [A[piv], A[c]];
    for (let r = 0; r < 8; r++) if (r !== c) {
      const f = A[r][c] / A[c][c];
      if (f) for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k];
    }
  }
  return [...A.map((row, i) => row[8] / row[i]), 1];
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** 네 귀퉁이(화소)로 본 종이의 크기: 마주 보는 변의 평균 */
export function quadSize(q) {
  return { w: (dist(q[0], q[1]) + dist(q[3], q[2])) / 2, h: (dist(q[0], q[3]) + dist(q[1], q[2])) / 2 };
}

/** 결과 크기: aspect 'auto' | 'a4p' | 'a4l', 긴 변은 maxSide 와 원본 해상도를 넘지 않게 */
export function outSize(q, aspect = 'auto', maxSide = 2400) {
  const s = quadSize(q);
  const long = Math.max(16, Math.min(maxSide, Math.max(s.w, s.h)));
  const r = aspect === 'a4p' ? A4 : aspect === 'a4l' ? 1 / A4 : s.w / Math.max(1, s.h);
  return r >= 1 ? { w: Math.round(long), h: Math.max(8, Math.round(long / r)) } : { w: Math.max(8, Math.round(long * r)), h: Math.round(long) };
}

/**
 * 사진의 네 귀퉁이(q: 화소, 왼쪽 위부터 시계 방향)를 outW×outH 직사각형으로 폅니다.
 * angle(°)만큼 결과를 살짝 돌릴 수 있습니다. onRow 는 진행 알림(비동기 가능).
 */
export async function warpQuad(src, q, outW, outH, { angle = 0, onRow } = {}) {
  const sw = src.width, sh = src.height;
  const S = src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, sw, sh).data;
  const H = homography([{ x: 0, y: 0 }, { x: outW, y: 0 }, { x: outW, y: outH }, { x: 0, y: outH }], q);
  const out = newCanvas(outW, outH), octx = out.getContext('2d');
  const img = octx.createImageData(outW, outH), D = img.data;
  const rad = -angle * Math.PI / 180, cs = Math.cos(rad), sn = Math.sin(rad), cx = outW / 2, cy = outH / 2;
  for (let y = 0; y < outH; y++) {
    if (onRow && y % 200 === 0) await onRow(y / outH);
    const dy = y + 0.5 - cy;
    for (let x = 0, o = y * outW * 4; x < outW; x++, o += 4) {
      const dx = x + 0.5 - cx;
      const u = cx + dx * cs - dy * sn, v = cy + dx * sn + dy * cs;
      const ww = H[6] * u + H[7] * v + 1;
      let fx = (H[0] * u + H[1] * v + H[2]) / ww - 0.5, fy = (H[3] * u + H[4] * v + H[5]) / ww - 0.5;
      fx = fx < 0 ? 0 : fx > sw - 1 ? sw - 1 : fx; fy = fy < 0 ? 0 : fy > sh - 1 ? sh - 1 : fy;
      const x0 = fx | 0, y0 = fy | 0, x1 = x0 < sw - 1 ? x0 + 1 : x0, y1 = y0 < sh - 1 ? y0 + 1 : y0;
      const ax = fx - x0, ay = fy - y0;
      const i00 = (y0 * sw + x0) * 4, i10 = (y0 * sw + x1) * 4, i01 = (y1 * sw + x0) * 4, i11 = (y1 * sw + x1) * 4;
      const w00 = (1 - ax) * (1 - ay), w10 = ax * (1 - ay), w01 = (1 - ax) * ay, w11 = ax * ay;
      D[o] = S[i00] * w00 + S[i10] * w10 + S[i01] * w01 + S[i11] * w11;
      D[o + 1] = S[i00 + 1] * w00 + S[i10 + 1] * w10 + S[i01 + 1] * w01 + S[i11 + 1] * w11;
      D[o + 2] = S[i00 + 2] * w00 + S[i10 + 2] * w10 + S[i01 + 2] * w01 + S[i11 + 2] * w11;
      D[o + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  return out;
}

/**
 * 스캔본처럼 보정(캔버스를 직접 바꿉니다).
 * filter: 'orig' | 'color'(조명 얼룩을 펴고 종이를 희게) | 'gray' | 'bw'(주변 밝기와 견주는 2단계),  strength: 0~100
 */
export function enhance(canvas, { filter = 'color', strength = 50 } = {}) {
  if (filter === 'orig') return canvas;
  const w = canvas.width, h = canvas.height, n = w * h, s = clamp(strength, 0, 100) / 100;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  if (filter === 'bw') {
    // 적분 영상으로 주변 평균을 구해, 그보다 일정 비율 어두우면 검정
    const L = lumaOf(d, n), I = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) {
      let rs = 0;
      for (let x = 0; x < w; x++) { rs += L[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + rs; }
    }
    const r = Math.max(7, Math.round(Math.min(w, h) / 24)), t = 0.06 + s * 0.2, soft = 0.035;
    for (let y = 0; y < h; y++) {
      const ya = Math.max(0, y - r), yb = Math.min(h, y + r + 1);
      for (let x = 0, p = y * w; x < w; x++, p++) {
        const xa = Math.max(0, x - r), xb = Math.min(w, x + r + 1);
        const mean = (I[yb * (w + 1) + xb] - I[ya * (w + 1) + xb] - I[yb * (w + 1) + xa] + I[ya * (w + 1) + xa]) / ((xb - xa) * (yb - ya));
        const v = clamp((L[p] - mean * (1 - t)) / (mean * soft + 1) + 0.5, 0, 1) * 255;
        d[p * 4] = d[p * 4 + 1] = d[p * 4 + 2] = v;
      }
    }
  } else {
    // 채널마다 ‘종이 밝기’ 지도로 나눠 조명 얼룩·색 치우침을 없앤 뒤 대비를 폅니다.
    const cell = Math.max(8, Math.max(w, h) / 40), hist = new Uint32Array(256);
    const white = 0.97 - 0.12 * s, black = 0.05 + 0.2 * s, k = 255 / (white - black);
    const bufs = [], rows = [], G = [];
    for (let c = 0; c < 3; c++) {
      hist.fill(0);
      for (let i = c; i < n * 4; i += 4) hist[d[i]]++;
      G[c] = Math.max(40, percentileOf(hist, n, 0.9)) * 0.5;
      rows[c] = gridRows(paperGrid(p => d[p * 4 + c], w, h, cell), w);
      bufs[c] = new Float32Array(w);
    }
    for (let y = 0; y < h; y++) {
      for (let c = 0; c < 3; c++) rows[c](y, bufs[c]);
      for (let x = 0, i = y * w * 4; x < w; x++, i += 4) {
        let r = (d[i] / Math.max(bufs[0][x], G[0]) - black) * k, g = (d[i + 1] / Math.max(bufs[1][x], G[1]) - black) * k, b = (d[i + 2] / Math.max(bufs[2][x], G[2]) - black) * k;
        if (filter === 'gray') r = g = b = clamp(r, 0, 255) * 0.299 + clamp(g, 0, 255) * 0.587 + clamp(b, 0, 255) * 0.114;
        d[i] = r; d[i + 1] = g; d[i + 2] = b;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** 밝은 종이가 어두운 바탕 위에 있을 때 네 귀퉁이를 찾습니다(0~1 비율). 확실하지 않으면 null */
export function findPaperQuad(src) {
  const k = 200 / Math.max(src.width, src.height);
  const c = scaleCanvas(src, src.width * k, src.height * k), w = c.width, h = c.height, n = w * h;
  const L = lumaOf(c.getContext('2d').getImageData(0, 0, w, h).data, n);
  // 오쓰(Otsu) 문턱값
  const hist = new Uint32Array(256);
  let sum = 0;
  for (let p = 0; p < n; p++) { hist[L[p] | 0]++; sum += L[p] | 0; }
  let wB = 0, sB = 0, best = 0, thr = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = n - wB; if (!wF) break;
    sB += t * hist[t];
    const v = wB * wF * (sB / wB - (sum - sB) / wF) ** 2;
    if (v > best) { best = v; thr = t; }
  }
  // 가운데 근처에서 시작하는 밝은 덩어리
  const seen = new Uint8Array(n), stack = new Int32Array(n);
  let start = -1;
  for (let r = 0; r < Math.min(w, h) / 4 && start < 0; r += 2) for (const [dx, dy] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) {
    const p = Math.round(h / 2 + dy) * w + Math.round(w / 2 + dx);
    if (L[p] > thr) { start = p; break; }
  }
  if (start < 0) return null;
  let sp = 0, area = 0;
  const ext = [[Infinity, 0], [-Infinity, 0], [-Infinity, 0], [Infinity, 0]];   // x+y 최소, x−y 최대, x+y 최대, x−y 최소
  seen[start] = 1; stack[sp++] = start;
  while (sp) {
    const p = stack[--sp], x = p % w, y = (p - x) / w;
    area++;
    if (x + y < ext[0][0]) ext[0] = [x + y, p];
    if (x - y > ext[1][0]) ext[1] = [x - y, p];
    if (x + y > ext[2][0]) ext[2] = [x + y, p];
    if (x - y < ext[3][0]) ext[3] = [x - y, p];
    for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < n && !seen[q] && L[q] > thr) { seen[q] = 1; stack[sp++] = q; }
  }
  const pts = ext.map(e => ({ x: e[1] % w, y: Math.floor(e[1] / w) }));
  let qa = 0;
  for (let i = 0; i < 4; i++) { const a = pts[i], b = pts[(i + 1) % 4]; qa += a.x * b.y - b.x * a.y; }
  qa = Math.abs(qa) / 2;
  // 덩어리가 사각형과 거의 같고, 사진의 15~92%를 차지할 때만 믿습니다.
  if (area < n * 0.15 || area > n * 0.92 || qa < 1 || area / qa < 0.88 || area / qa > 1.1) return null;
  return pts.map(p => ({ x: clamp((p.x + 0.5) / w, 0, 1), y: clamp((p.y + 0.5) / h, 0, 1) }));
}

const toPx = (quad, c) => quad.map(p => ({ x: p.x * c.width, y: p.y * c.height }));

/** 한 장 처리: 펴기 + 보정 */
export async function scanCanvas(src, quad, { aspect = 'auto', filter = 'color', strength = 50, angle = 0, maxSide = 2400, onRow } = {}) {
  const q = toPx(quad, src), size = outSize(q, aspect, maxSide);
  return enhance(await warpQuad(src, q, size.w, size.h, { angle, onRow }), { filter, strength });
}

const SVGNS = 'http://www.w3.org/2000/svg';

async function open(files, api) {
  const items = [];
  const load = async f => { const it = await loadItem(f); const found = findPaperQuad(it.prev); it.quad = found || INSET(); it.auto = !!found; it.angle = 0; return it; };
  for (const f of files) items.push(await load(f));
  let cur = 0;

  // ── 왼쪽: 사진 + 네 귀퉁이 ──
  const photo = newCanvas(1, 1);
  const svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('preserveAspectRatio', 'none');
  svg.innerHTML = '<path class="q-dim" fill-rule="evenodd"/><polygon class="q-line"/><polygon class="q-line2"/>';
  const loupe = h('canvas', { class: 'ix-loupe', width: 240, height: 240, hidden: true });
  const names = [uiText('왼쪽 위'), uiText('오른쪽 위'), uiText('오른쪽 아래'), uiText('왼쪽 아래')];
  const handles = names.map((nm, i) => h('button', { type: 'button', class: 'ix-qh', 'aria-label': nm + uiText(' 귀퉁이'), dataset: { i } }));
  const quadEl = h('div', { class: 'ix-quad' }, photo, svg, handles, loupe);
  const wrap = h('div', { class: 'ix-wrap' }, quadEl);
  const fit = autoFit(wrap, photo);
  const tip = h('span', { class: 'ix-tip' });

  function drawQuad() {
    const q = items[cur].quad, pts = q.map(p => `${p.x * 100},${p.y * 100}`).join(' ');
    svg.children[0].setAttribute('d', `M0 0H100V100H0Z M${pts.replace(/ /g, ' L')}Z`);
    svg.children[1].setAttribute('points', pts); svg.children[2].setAttribute('points', pts);
    handles.forEach((el, i) => { el.style.left = q[i].x * 100 + '%'; el.style.top = q[i].y * 100 + '%'; });
  }
  function drawLoupe(p) {
    const it = items[cur], x = loupe.getContext('2d'), s = 48;     // 사본 화소 48×48 을 크게
    x.fillStyle = '#fff'; x.fillRect(0, 0, 240, 240);
    x.imageSmoothingEnabled = true;
    x.drawImage(it.prev, p.x * it.prev.width - s / 2, p.y * it.prev.height - s / 2, s, s, 0, 0, 240, 240);
    x.strokeStyle = '#2268e8'; x.lineWidth = 2;
    x.beginPath(); x.moveTo(120, 96); x.lineTo(120, 144); x.moveTo(96, 120); x.lineTo(144, 120); x.stroke();
    loupe.classList.toggle('right', p.x < 0.5 && p.y < 0.5);
  }
  for (const el of handles) {
    const i = +el.dataset.i;
    const move = e => {
      const r = photo.getBoundingClientRect();
      const p = { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) };
      items[cur].quad[i] = p; items[cur].auto = false;
      drawQuad(); drawLoupe(p); update();
    };
    el.addEventListener('pointerdown', e => { if (e.button) return; e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add('drag'); loupe.hidden = false; drawLoupe(items[cur].quad[i]); el._on = true; });
    el.addEventListener('pointermove', e => { if (el._on) move(e); });
    const end = () => { if (!el._on) return; el._on = false; el.classList.remove('drag'); loupe.hidden = true; update(); };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    el.addEventListener('keydown', e => {                // 화살표로 미세 조정
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!d) return;
      e.preventDefault();
      const q = items[cur].quad[i], st = e.shiftKey ? 0.01 : 0.002;
      items[cur].quad[i] = { x: clamp(q.x + d[0] * st, 0, 1), y: clamp(q.y + d[1] * st, 0, 1) };
      drawQuad(); update();
    });
  }

  // ── 오른쪽: 결과 + 옵션 ──
  const outC = newCanvas(1, 1);
  const outBox = h('button', { type: 'button', class: 'ix-out', title: uiText('눌러서 크게 보기'), onclick: zoom }, outC);
  const form = optionsForm([
    { id: 'aspect', type: 'seg', label: uiText('종이 비율'), default: 'auto', choices: [['auto', uiText('자동')], ['a4p', uiText('A4 세로')], ['a4l', uiText('A4 가로')]] },
    { id: 'filter', type: 'seg', label: uiText('보정'), default: 'color', choices: [['orig', uiText('원본')], ['color', uiText('선명한 컬러')], ['gray', uiText('회색')], ['bw', uiText('흑백')]] },
    { id: 'strength', type: 'range', label: uiText('보정 강도'), min: 0, max: 100, step: 5, default: 50, showIf: o => o.filter !== 'orig' },
    { id: 'angle', type: 'range', label: uiText('기울기 미세 조정'), min: -10, max: 10, step: 0.1, default: 0, fmt: v => (v > 0 ? '+' : '') + (+v).toFixed(1) + '°', hint: uiText('사진마다 따로 기억합니다.') },
  ], {}, (v, id) => { if (id === 'angle') items[cur].angle = v.angle; update(); });
  const opts = it => ({ aspect: form.values.aspect, filter: form.values.filter, strength: form.values.strength, angle: it.angle });

  let seq = 0;
  const update = debounce(async () => {
    const my = ++seq, it = items[cur];
    outBox.classList.add('loading');
    try {
      const c = await scanCanvas(it.prev, it.quad, { ...opts(it), maxSide: 640 });
      if (my !== seq) return;
      outC.width = c.width; outC.height = c.height; outC.getContext('2d').drawImage(c, 0, 0);
      tip.textContent = it.auto ? uiText('종이의 네 귀퉁이를 자동으로 찾았습니다. 어긋났으면 동그라미를 끌어 맞춰 주세요.') : uiText('동그라미 네 개를 끌어 종이의 귀퉁이에 맞춰 주세요.');
    } catch { if (my === seq) tip.textContent = uiText('귀퉁이 위치가 올바르지 않습니다. 네 점이 사각형이 되게 놓아 주세요.'); }
    finally { if (my === seq) outBox.classList.remove('loading'); }
  }, 70);

  async function zoom() {
    const it = items[cur];
    try {
      const c = await scanCanvas(it.prev, it.quad, { ...opts(it), maxSide: 1200 });
      modal({ title: uiText('보정 결과 크게 보기'), wide: true, body: h('div', { class: 'ix-big' }, c), actions: [{ label: uiText('닫기'), value: true, primary: true }] });
    } catch (e) { toast(describeError(e), 'error'); }
  }

  const strip = thumbStrip({
    items, current: () => cur,
    onPick: i => { cur = i; show(); },
    onRemove: i => { items.splice(i, 1); cur = Math.min(cur, items.length - 1); show(); },
    onAdd: add,
  });
  function show() {
    const it = items[cur];
    photo.width = it.prev.width; photo.height = it.prev.height;
    photo.getContext('2d').drawImage(it.prev, 0, 0);
    fit(); drawQuad();
    if (form.values.angle !== it.angle) form.set('angle', it.angle);
    strip.render();
    pdfBtn.lastChild.textContent = items.length > 1 ? uiText`PDF 한 개로 저장 (${items.length}쪽)` : uiText('PDF로 저장');
    update();
  }
  async function add(fs) {
    try { for (const f of fs) items.push(await load(f)); }
    catch (e) { toast(describeError(e), 'error', 6000); }
    show();
  }

  async function run(kind) {
    const base = { aspect: form.values.aspect, filter: form.values.filter, strength: form.values.strength };
    try {
      const outputs = await api.busy(async progress => {
        const outs = [], doc = kind === 'pdf' ? await newPdf() : null;
        for (let i = 0; i < items.length; i++) {
          const it = items[i], msg = items.length > 1 ? uiText`${i + 1} / ${items.length}장 보정하는 중` : uiText('보정하는 중');
          progress(i / items.length, msg);
          await tick();
          const full = await fileToCanvas(it.file, { maxSide: 4000 });
          const c = await scanCanvas(full, it.quad, { ...base, angle: it.angle, onRow: async f => { progress((i + f * 0.8) / items.length, msg); await tick(); } });
          full.width = full.height = 0;
          if (doc) {
            const land = c.width > c.height, [pw, ph] = land ? [PAPER.A4[1], PAPER.A4[0]] : PAPER.A4;
            const emb = await embedCanvas(doc, c, { format: 'jpeg', quality: base.filter === 'color' || base.filter === 'orig' ? 0.85 : 0.8 });
            const k = Math.min(pw / c.width, ph / c.height), w = c.width * k, hh = c.height * k;
            doc.addPage([pw, ph]).drawImage(emb, { x: (pw - w) / 2, y: (ph - hh) / 2, width: w, height: hh });
          } else {
            const fmt = base.filter === 'bw' ? 'png' : 'jpg';
            outs.push({ name: uiText`${baseName(it.file.name)}_스캔.${fmt}`, blob: await encode(c, fmt, 0.9), note: `${c.width}×${c.height}px` });
          }
          c.width = c.height = 0;
        }
        if (doc) { progress(1, uiText('PDF로 묶는 중')); outs.push({ name: uiText`${baseName(items[0].file.name)}_스캔.pdf`, bytes: await savePdf(doc), note: uiText`${items.length}쪽` }); }
        return outs;
      }, uiText('보정하고 있어요…'));
      api.result(outputs, { inputs: items.map(i => i.file) });
    } catch (e) { console.error(e); toast(describeError(e), 'error', 6000); }
  }

  const setQuad = q => { items[cur].quad = q; items[cur].auto = false; drawQuad(); update(); };
  const pdfBtn = h('button', { class: 'btn btn-primary btn-lg btn-block', onclick: () => run('pdf') }, icon('download'), uiText('PDF로 저장'));
  const main = h('div', { class: 'work-main' },
    h('div', { class: 'panel ix-pane' },
      h('div', { class: 'ix-bar' }, tip, h('span', { class: 'spacer' }),
        h('button', { class: 'btn btn-sm', onclick: () => { const q = findPaperQuad(items[cur].prev); if (q) { setQuad(q); items[cur].auto = true; } else toast(uiText('자동으로 찾지 못했습니다. 귀퉁이를 직접 맞춰 주세요.'), 'warn'); } }, icon('scan'), uiText('자동으로 찾기')),
        h('button', { class: 'btn btn-sm', onclick: () => setQuad(INSET()) }, uiText('사진 전체'))),
      wrap, strip.el));
  const side = h('aside', { class: 'work-side ix-side' },
    h('div', { class: 'panel' },
      h('div', { class: 'panel-h' }, uiText('보정 결과')), outBox, form.el, pdfBtn,
      h('button', { class: 'btn btn-block', onclick: () => run('image') }, icon('image'), uiText('이미지로 저장')),
      h('button', { class: 'btn btn-block ix-again', onclick: api.reset }, uiText('다른 이미지'))));
  const el = h('div', { class: 'work' }, main, side);
  show();
  return { el, add, shown: fit, destroy: () => fit.stop() };
}

export default {
  help: [
    uiText('휴대폰으로 찍은 문서 사진을 넣습니다(여러 장이면 PDF 한 개로 묶을 수 있어요).'),
    uiText('사진 위의 동그라미 네 개를 종이의 귀퉁이에 맞춥니다. 오른쪽에 편 결과가 바로 보입니다.'),
    uiText('보정 방법(선명한 컬러·회색·흑백)을 고르고 PDF나 이미지로 저장합니다.'),
  ],
  mount(root, ctx) {
    imageShell(root, ctx, { multiple: true, open, title: uiText('문서를 찍은 사진을 골라 주세요'), hint: uiText('비스듬히 찍혔거나 그림자가 진 사진도 스캔본처럼 펴 줍니다. 여러 장도 됩니다.') });
  },
};
