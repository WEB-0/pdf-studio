import { uiText } from '../lang.js';
// PDF 편집기 — 글자·필기·도형·이미지·서명을 쪽 위에 얹어 저장합니다.
// 도구 id: edit / fill(글자) / annotate(형광펜) / sign(서명). 같은 화면을 시작 도구만 바꿔 씁니다.
import { h, fill, icon, toast, confirmBox, debounce, clamp, typing, bindSaveShortcut } from '../core/dom.js';
import { ACCEPT, baseName, describeError, filterAccept, isImageFile, isPdfFile } from '../core/files.js';
import { openDoc, renderPage, canvasBlob } from '../core/pdf.js';
import { dropzone, withProgress, showResult } from '../core/ui.js';
import { fileToCanvas, hasAlpha, flatten } from '../core/image.js';
import { LH, r2, pathOf, simplify, boundsOf, arrowParts, markPath, markWidth } from './_ed-geom.js';
import { thumbStrip } from './_ed-pages.js';
import { exportEdited } from './_ed-export.js';
import { askSignature } from './_ed-sign.js';

const FAMILY = '"Pretendard Variable", Pretendard, -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}, ...kids) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null && v !== false) el.setAttribute(k, v);
  el.append(...kids.filter(k => k != null));
  return el;
};
const ic = html => { const e = icon('file'); e.innerHTML = html; return e; };
const clone = o => JSON.parse(JSON.stringify(o));

const COLORS = ['#111111', '#2268e8', '#d92d20', '#1e8e5a'];
const HL_COLORS = ['#ffe100', '#8df07c', '#ff9fd6', '#86cdff'];
const COVER_COLORS = ['#ffffff', '#f2f2f2', '#111111'];
const DRAWS = new Set(['pen', 'highlight']);
const SHAPES = new Set(['rect', 'ellipse', 'line', 'arrow', 'cover']);
const MARKS = new Set(['check', 'circle', 'cross']);
const ZOOMS = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 3];
const HINTS = {
  select: uiText('얹은 것을 눌러 고르고, 끌어서 옮기거나 모서리를 끌어 크기를 바꿉니다.'),
  text: uiText('글자를 넣을 곳을 누르고 바로 입력하세요. 다른 곳을 누르면 이어서 넣을 수 있습니다.'),
  pen: uiText('쪽 위에서 끌어 손글씨를 씁니다.'),
  highlight: uiText('강조할 글자 위를 끌어 칠합니다. 옆으로 곧게 끌면 반듯한 띠가 됩니다.'),
  rect: uiText('끌어서 사각형을 그립니다.'), ellipse: uiText('끌어서 타원을 그립니다.'),
  line: uiText('끌어서 선을 긋습니다. Shift 를 누르면 반듯하게 그어집니다.'), arrow: uiText('끌어서 화살표를 그립니다.'),
  cover: uiText('가릴 곳을 끌어 덮습니다. 덮기만 하므로, 내용을 완전히 지우려면 ‘개인정보 가리기’를 쓰세요.'),
  check: uiText('표시할 칸을 누르세요.'), circle: uiText('표시할 곳을 누르세요.'), cross: uiText('표시할 곳을 누르세요.'),
};

// 글자 첫 줄의 기준선이 줄 상자 위에서 얼마나 내려와 있는지(글자 크기의 배수). 화면과 PDF가 같은 값을 씁니다.
const blCache = {};
function baselineRatio(bold) {
  const k = bold ? 'bold' : 'regular';
  if (blCache[k] != null) return blCache[k];
  const mark = h('span', { style: 'display:inline-block;width:0;height:0' });
  const box = h('div', { style: `position:absolute;left:-9999px;top:0;font:${bold ? 700 : 400} 100px/${LH} ${FAMILY};white-space:pre;letter-spacing:0` }, uiText('가'), mark);
  document.body.append(box);
  const v = (mark.getBoundingClientRect().bottom - box.getBoundingClientRect().top) / 100;
  box.remove();
  return (blCache[k] = v > 0.5 && v < 1.4 ? v : 1.05);
}
const mctx = document.createElement('canvas').getContext('2d');
function measureText(o) {
  mctx.font = `${o.bold ? 700 : 400} 100px ${FAMILY}`;
  try { mctx.fontKerning = 'none'; mctx.letterSpacing = '0px'; } catch { /* 옛 브라우저 */ }
  const lines = o.text.split('\n');
  o.w = Math.max(Math.max(0, ...lines.map(l => mctx.measureText(l).width)) * o.size / 100, o.size * 0.5);
  o.h = lines.length * LH * o.size;
}
const cleanText = t => String(t).replace(/\t/g, '    ').replace(/\r/g, '').replace(/[\u0000-\u0009\u000b-\u001f]/g, '');
const kindOf = o => (o.type === 'pen' ? (o.hl ? 'highlight' : 'pen') : o.type);
const toolKind = t => (MARKS.has(t) ? 'mark' : t);
function lineBox(o) { o.x = Math.min(o.x1, o.x2); o.y = Math.min(o.y1, o.y2); o.w = Math.abs(o.x2 - o.x1); o.h = Math.abs(o.y2 - o.y1); }

async function mount(root, ctx) {
  const host = h('div', { class: 'ed' });
  root.append(host);
  const st = {
    file: null, doc: null, pageNo: 1, sizes: [], pages: [], sel: null, tool: 'select', zoom: 1, scale: 1, fitW: 800,
    hist: [], hi: -1, dirty: false, edit: null, drag: null, token: 0, images: new Map(), clip: null, urls: [], uid: 0,
  };
  const style = {
    text: { color: '#111111', size: 12, bold: false },
    pen: { color: '#1d3fbf', width: 2 },
    highlight: { color: HL_COLORS[0], width: 14 },
    rect: { color: '#d92d20', width: 1.5, fill: '' }, ellipse: { color: '#d92d20', width: 1.5, fill: '' },
    line: { color: '#d92d20', width: 1.5 }, arrow: { color: '#d92d20', width: 1.5 },
    cover: { fill: '#ffffff' }, mark: { color: '#111111' }, image: {},
  };
  let strip = null, ro = null, ui = null;

  const objs = () => st.pages[st.pageNo - 1] || (st.pages[st.pageNo - 1] = []);
  const selObj = () => (st.sel ? objs().find(o => o.id === st.sel) : null);
  const size = () => st.sizes[st.pageNo - 1] || { W: 595, H: 842 };
  const newId = () => 'o' + (++st.uid);

  // ── 시작 화면 ──
  function showStart() {
    fill(host, dropzone({
      accept: ACCEPT.pdf, title: uiText('PDF를 골라 주세요'),
      hint: ctx.id === 'sign' ? uiText('서명이나 도장을 넣을 PDF를 여기로 끌어다 놓거나 눌러서 고르세요') : uiText('편집할 PDF를 여기로 끌어다 놓거나 눌러서 고르세요'),
      onFiles: fs => load(fs[0]),
    }));
  }

  async function load(file) {
    try {
      const doc = await withProgress(host, () => openDoc(file), uiText('PDF를 여는 중…'));
      close();
      Object.assign(st, { file, doc, pageNo: 1, sizes: [], pages: Array.from({ length: doc.numPages }, () => []), sel: null, zoom: 1, hist: [], hi: -1, dirty: false });
      pushHist(true);
      st.tool = ['text', 'highlight'].includes(ctx.preset.tool) ? ctx.preset.tool : 'select';
      build();
      await goPage(1);
      if (ctx.preset.tool === 'sign') addSignature();
    } catch (e) { toast(describeError(e), 'error'); }
  }

  function close() {
    if (strip) strip.destroy();
    if (ro) ro.disconnect();
    if (st.doc) st.doc.destroy();
    st.urls.forEach(u => URL.revokeObjectURL(u));
    st.urls = []; st.images.clear();
    strip = ro = ui = null; st.doc = null; st.edit = null;
  }

  // ── 화면 만들기 ──
  function build() {
    const u = ui = { toolBtns: {} };
    const tb = (id, label, ico, title) => (u.toolBtns[id] = h('button', { class: 'ed-tool', type: 'button', title: title || label, onclick: () => pickTool(id) }, ico, h('span', null, label)));
    const mb = (id, label, ico) => (u.toolBtns[id] = h('button', { class: 'icon-btn sm', type: 'button', title: label, 'aria-label': label, onclick: () => pickTool(id) }, ico));
    const group = (label, ...btns) => h('div', { class: 'ed-group' }, h('div', { class: 'ed-group-b' }, btns), h('span', { class: 'ed-group-l' }, label));
    u.undo = h('button', { class: 'icon-btn', type: 'button', title: uiText('되돌리기 (Ctrl+Z)'), 'aria-label': uiText('되돌리기'), onclick: undo }, icon('undo'));
    u.redo = h('button', { class: 'icon-btn', type: 'button', title: uiText('다시 하기 (Ctrl+Shift+Z)'), 'aria-label': uiText('다시 하기'), onclick: redo }, icon('redo'));
    u.props = h('div', { class: 'ed-props' });
    u.pageLab = h('span', { class: 'count' });
    u.zoomLab = h('button', { class: 'btn btn-sm btn-ghost ed-zoom', type: 'button', title: uiText('너비에 맞춤'), onclick: () => setZoom(1) }, '100%');
    u.prev = h('button', { class: 'icon-btn sm', type: 'button', title: uiText('앞쪽'), 'aria-label': uiText('앞쪽'), onclick: () => goPage(st.pageNo - 1) }, icon('arrowL'));
    u.next = h('button', { class: 'icon-btn sm', type: 'button', title: uiText('뒤쪽'), 'aria-label': uiText('뒤쪽'), onclick: () => goPage(st.pageNo + 1) }, icon('arrowR'));
    u.top = h('div', { class: 'toolbar sticky ed-bar' },
      h('div', { class: 'ed-row' },
        tb('select', uiText('선택'), icon('cursor')), tb('text', uiText('글자'), icon('type')), tb('pen', uiText('펜'), icon('pen')), tb('highlight', uiText('형광펜'), icon('highlight')),
        h('span', { class: 'sep' }),
        group(uiText('도형'), mb('rect', uiText('사각형'), icon('square')), mb('ellipse', uiText('타원'), icon('circle')), mb('line', uiText('선'), icon('line')), mb('arrow', uiText('화살표'), icon('arrow'))),
        group(uiText('표시'), mb('check', uiText('✓ 표시'), icon('check')), mb('circle', uiText('○ 표시'), ic('<circle cx="12" cy="12" r="7.500"/>')), mb('cross', uiText('✕ 표시'), icon('close'))),
        h('span', { class: 'sep' }),
        tb('cover', uiText('가리개'), icon('eraser'), uiText('흰 상자로 덮어 가립니다. 덮기만 하므로, 내용을 완전히 지우려면 ‘개인정보 가리기’를 쓰세요.')),
        tb('image', uiText('이미지'), icon('image')), tb('sign', uiText('서명·도장'), icon('sign')), tb('date', uiText('날짜'), icon('calendar'), uiText('오늘 날짜 넣기')),
        h('span', { class: 'spacer' }), u.undo, u.redo,
        h('button', { class: 'btn btn-primary', type: 'button', onclick: save,
          title: uiText('저장하기 (Ctrl+S / ⌘S)'), 'aria-keyshortcuts': 'Control+S Meta+S' }, icon('download'), uiText('저장하기'))),
      h('div', { class: 'ed-row ed-row2' }, u.props, h('span', { class: 'spacer' }),
        u.prev, u.pageLab, u.next, h('span', { class: 'sep' }),
        h('button', { class: 'icon-btn sm', type: 'button', title: uiText('작게'), 'aria-label': uiText('작게'), onclick: () => stepZoom(-1) }, icon('zoomOut')),
        u.zoomLab,
        h('button', { class: 'icon-btn sm', type: 'button', title: uiText('크게'), 'aria-label': uiText('크게'), onclick: () => stepZoom(1) }, icon('zoomIn'))));

    u.svg = s('svg', { class: 'ed-svg' });
    u.layer = h('div', { class: 'ed-ui' });
    u.stage = h('div', { class: 'ed-stage' }, u.svg, u.layer);
    u.scroll = h('div', { class: 'ed-scroll' }, u.stage);
    strip = thumbStrip(st.doc, { onPick: goPage });
    u.body = h('div', { class: 'ed-body' },
      h('aside', { class: 'ed-side' }, strip.el,
        h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: changeFile }, icon('file'), uiText('다른 파일'))),
      u.scroll);
    fill(host, u.top, u.body);

    const stg = u.stage;
    stg.addEventListener('pointerdown', onDown);
    stg.addEventListener('pointermove', onMove);
    stg.addEventListener('pointerup', onUp);
    stg.addEventListener('pointercancel', onUp);
    stg.addEventListener('mousedown', e => { if (e.target !== (st.edit && st.edit.ta)) e.preventDefault(); });
    stg.addEventListener('dblclick', e => { const o = hitObj(e); if (o && o.type === 'text' && !st.edit) { select(o.id); startEdit(o); } });
    stg.addEventListener('dragover', e => e.preventDefault());
    stg.addEventListener('drop', e => {
      e.preventDefault(); e.stopPropagation();
      const f = [...e.dataTransfer.files].find(isImageFile);
      if (f) addImageFile(f, pt(e));
    });
    ro = new ResizeObserver(debounce(() => { if (u.scroll.isConnected && fitWidth() !== st.fitW) renderPageView(); }, 120));
    ro.observe(u.scroll);
    refreshTools(); renderProps(); refreshHist();
  }

  const fitWidth = () => Math.max(240, Math.min(ui.scroll.clientWidth - 34, 900));

  // ── 쪽 그리기 ──
  async function goPage(n) {
    n = clamp(n, 1, st.doc.numPages);
    commitEdit();
    st.sel = null; st.pageNo = n;
    if (!st.sizes[n - 1]) {
      const p = await st.doc.getPage(n);
      const v = p.getViewport({ scale: 1 });
      st.sizes[n - 1] = { W: v.width, H: v.height };
    }
    ui.pageLab.textContent = `${n} / ${st.doc.numPages}`;
    ui.prev.disabled = n <= 1; ui.next.disabled = n >= st.doc.numPages;
    strip.setCurrent(n);
    renderProps();
    await renderPageView();
  }

  async function renderPageView() {
    const token = ++st.token, u = ui, { W, H } = size();
    st.fitW = fitWidth();
    const cssW = Math.round(Math.min(st.fitW, W * 2.6) * st.zoom);
    st.scale = cssW / W;
    u.stage.style.width = cssW + 'px';
    u.stage.style.height = Math.round(cssW * H / W) + 'px';
    u.svg.setAttribute('viewBox', `0 0 ${r2(W)} ${r2(H)}`);
    u.zoomLab.textContent = Math.round(st.zoom * 100) + '%';
    renderObjects();
    try {
      const c = await renderPage(st.doc, st.pageNo, { width: Math.round(cssW * Math.min(window.devicePixelRatio || 1, 2)) });
      if (token !== st.token || ui !== u) return;
      c.className = 'ed-canvas';
      const old = u.stage.querySelector('.ed-canvas');
      if (old) old.replaceWith(c); else u.stage.prepend(c);
    } catch (e) { if (token === st.token) toast(describeError(e), 'error'); }
  }

  function drawObj(o) {
    const g = s('g', { 'data-id': o.id });
    const hit = (el, w) => { el.setAttribute('class', 'ed-hit'); el.setAttribute('stroke-width', Math.max(w + 6, 12 / st.scale)); return el; };
    const box = () => s('rect', { x: r2(o.x), y: r2(o.y), width: r2(o.w), height: r2(o.h), class: 'ed-hitbox' });
    if (o.type === 'text') {
      const bl = baselineRatio(o.bold);
      const t = s('text', { 'font-size': o.size, 'font-weight': o.bold ? 700 : 400, fill: o.color, class: 'ed-t' });
      o.text.split('\n').forEach((line, i) => t.append(s('tspan', { x: r2(o.x), y: r2(o.y + (bl + i * LH) * o.size) }, line)));
      if (st.edit && st.edit.o === o) t.style.visibility = 'hidden';
      g.append(box(), t);
    } else if (o.type === 'pen') {
      const d = pathOf(o.pts);
      const p = s('path', { d, fill: 'none', stroke: o.color, 'stroke-width': o.width, 'stroke-linejoin': 'round', 'stroke-linecap': o.straight ? 'butt' : 'round' });
      if (o.hl) { p.setAttribute('stroke-opacity', 0.4); p.style.mixBlendMode = 'multiply'; }
      g.append(p, hit(s('path', { d, fill: 'none' }), o.width));
    } else if (o.type === 'rect' || o.type === 'ellipse') {
      const a = { fill: o.fill || 'none', stroke: o.color, 'stroke-width': o.width };
      const mk = () => (o.type === 'rect'
        ? s('rect', { x: r2(o.x), y: r2(o.y), width: r2(o.w), height: r2(o.h) })
        : s('ellipse', { cx: r2(o.x + o.w / 2), cy: r2(o.y + o.h / 2), rx: r2(o.w / 2), ry: r2(o.h / 2) }));
      const el = mk();
      for (const k in a) el.setAttribute(k, a[k]);
      if (o.fill) el.setAttribute('class', 'ed-solid');
      const hh = mk(); hh.setAttribute('fill', 'none');
      g.append(el, hit(hh, o.width));
    } else if (o.type === 'cover') {
      g.append(s('rect', { x: r2(o.x), y: r2(o.y), width: r2(o.w), height: r2(o.h), fill: o.fill, class: 'ed-cover' }));
    } else if (o.type === 'line' || o.type === 'arrow') {
      let ex = o.x2, ey = o.y2;
      if (o.type === 'arrow') { const a = arrowParts(o); ex = a.ex; ey = a.ey; g.append(s('path', { d: a.head, fill: o.color })); }
      g.append(s('line', { x1: r2(o.x1), y1: r2(o.y1), x2: r2(ex), y2: r2(ey), stroke: o.color, 'stroke-width': o.width, 'stroke-linecap': o.type === 'arrow' ? 'butt' : 'round' }),
        hit(s('line', { x1: r2(o.x1), y1: r2(o.y1), x2: r2(o.x2), y2: r2(o.y2) }), o.width));
    } else if (o.type === 'mark') {
      const w = markWidth(o), a = { fill: 'none', stroke: o.color, 'stroke-width': r2(w), 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
      g.append(box(), o.kind === 'circle'
        ? s('ellipse', { cx: r2(o.x + o.w / 2), cy: r2(o.y + o.h / 2), rx: r2((o.w - w) / 2), ry: r2((o.h - w) / 2), ...a })
        : s('path', { d: markPath(o), ...a }));
    } else if (o.type === 'image') {
      const im = st.images.get(o.img);
      g.append(s('image', { href: im ? im.url : '', x: r2(o.x), y: r2(o.y), width: r2(o.w), height: r2(o.h), preserveAspectRatio: 'none', class: 'ed-img' }));
    }
    return g;
  }
  function renderObjects() { ui.svg.replaceChildren(...objs().map(drawObj)); layoutUi(); }
  function redraw(o) {
    const old = ui.svg.querySelector(`[data-id="${o.id}"]`), g = drawObj(o);
    if (old) old.replaceWith(g); else ui.svg.append(g);
    layoutUi();
  }

  // 고른 것의 테두리·손잡이, 입력 중인 글상자의 위치
  function layoutUi() {
    const L = ui.layer, sc = st.scale;
    L.querySelectorAll('.ed-sel,.box-h').forEach(el => el.remove());
    if (st.edit) placeEditor();
    const o = selObj();
    if (!o || st.edit) return;
    if (o.type === 'line' || o.type === 'arrow') {
      for (const k of ['p1', 'p2']) L.append(h('span', { class: 'box-h ed-pt', dataset: { k }, style: { left: o['x' + k[1]] * sc + 'px', top: o['y' + k[1]] * sc + 'px' } }));
      return;
    }
    const corners = ['text', 'pen', 'mark', 'image'].includes(o.type);
    const pad = o.type === 'text' ? 3 : 0;
    const f = h('div', { class: 'ed-sel', style: { left: o.x * sc - pad + 'px', top: o.y * sc - pad + 'px', width: o.w * sc + pad * 2 + 'px', height: o.h * sc + pad * 2 + 'px' } });
    for (const k of corners ? ['nw', 'ne', 'se', 'sw'] : ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) f.append(h('span', { class: 'box-h ' + k, dataset: { k } }));
    L.append(f);
  }

  // ── 고르기·기록 ──
  function select(id) {
    if (st.sel === id) return;
    st.sel = id;
    layoutUi(); renderProps();
  }
  let lastNudge = null;
  function pushHist(silent, nudgeId) {
    // 연속 이동은 한 번에 되돌리되, 곧바로 저장하거나 취소해도 지연된 기록이 남지 않게 합니다.
    const now = performance.now();
    if (nudgeId && lastNudge?.id === nudgeId && now - lastNudge.time < 500) {
      st.hist[st.hi] = JSON.stringify(st.pages);
      lastNudge.time = now;
      return;
    }
    lastNudge = nudgeId ? { id: nudgeId, time: now } : null;
    st.hist.length = st.hi + 1;
    st.hist.push(JSON.stringify(st.pages));
    if (st.hist.length > 120) st.hist.shift();
    st.hi = st.hist.length - 1;
    if (!silent) { st.dirty = true; refreshHist(); refreshDots(); }
  }
  function restore(i) {
    if (i < 0 || i >= st.hist.length) return;
    commitEdit();
    lastNudge = null;
    st.hi = i; st.pages = JSON.parse(st.hist[i]); st.sel = null; st.dirty = true;
    renderObjects(); renderProps(); refreshHist(); refreshDots();
  }
  const undo = () => restore(st.hi - 1), redo = () => restore(st.hi + 1);
  function refreshHist() { if (!ui) return; ui.undo.disabled = st.hi <= 0; ui.redo.disabled = st.hi >= st.hist.length - 1; }
  function refreshDots() { if (strip) st.pages.forEach((a, i) => strip.setBadge(i + 1, a && a.length ? true : '')); }
  function refreshTools() { for (const [id, b] of Object.entries(ui.toolBtns)) b.classList.toggle('on', id === st.tool); ui.stage.dataset.tool = st.tool; }

  function pickTool(id) {
    commitEdit();
    if (id === 'image') return pickImage();
    if (id === 'sign') return addSignature();
    if (id === 'date') return addDate();
    st.tool = id;
    const o = selObj();
    if (id !== 'select' && o && kindOf(o) !== toolKind(id)) st.sel = null;
    refreshTools(); layoutUi(); renderProps();
  }

  // ── 속성 줄 ──
  function renderProps() {
    if (!ui) return;
    const o = selObj();
    const kind = o ? kindOf(o) : toolKind(st.tool);
    const def = style[kind] || {};
    const cur = o || def;
    const set = (key, val, keep) => {
      def[key] = val;
      if (o) { o[key] = val; if (o.type === 'text') measureText(o); redraw(o); if (!keep) pushHist(); }
      if (!keep) renderProps();
    };
    const sw = (label, key, colors, none) => h('div', { class: 'ed-prop' }, h('span', { class: 'ed-prop-l' }, label),
      h('div', { class: 'swatches' },
        none ? h('button', { class: 'swatch ed-none' + (!cur[key] ? ' on' : ''), type: 'button', title: uiText('없음'), onclick: () => set(key, '') }) : null,
        colors.map(c => h('button', { class: 'swatch' + (cur[key] === c ? ' on' : ''), type: 'button', title: c, style: { background: c }, onclick: () => set(key, c) })),
        h('input', { type: 'color', value: cur[key] || '#ffffff', title: uiText('다른 색'), oninput: e => set(key, e.target.value, true), onchange: e => set(key, e.target.value) })));
    const seg = (label, key, choices) => h('div', { class: 'ed-prop' }, h('span', { class: 'ed-prop-l' }, label),
      h('div', { class: 'seg' }, choices.map(([v, lab]) => h('button', { class: 'seg-b' + (cur[key] === v ? ' on' : ''), type: 'button', onclick: () => set(key, v) }, lab))));
    const items = [];
    if (kind === 'text') {
      const inp = h('input', { class: 'inp ed-num', type: 'number', min: 4, max: 200, step: 1, value: Math.round(cur.size * 10) / 10, 'aria-label': uiText('글자 크기'),
        onchange: () => set('size', clamp(+inp.value || 12, 4, 200)) });
      items.push(sw(uiText('색'), 'color', COLORS),
        h('div', { class: 'ed-prop' }, h('span', { class: 'ed-prop-l' }, uiText('크기')),
          h('button', { class: 'icon-btn sm', type: 'button', 'aria-label': uiText('글자 작게'), onclick: () => set('size', clamp(Math.round(cur.size) - 1, 4, 200)) }, icon('minus')), inp,
          h('button', { class: 'icon-btn sm', type: 'button', 'aria-label': uiText('글자 크게'), onclick: () => set('size', clamp(Math.round(cur.size) + 1, 4, 200)) }, icon('plus'))),
        h('button', { class: 'btn btn-sm' + (cur.bold ? ' on' : ''), type: 'button', onclick: () => set('bold', !cur.bold) }, h('b', null, uiText('굵게'))));
    } else if (kind === 'pen') items.push(sw(uiText('색'), 'color', ['#1d3fbf', ...COLORS.filter(c => c !== '#2268e8')]), seg(uiText('굵기'), 'width', [[1.2, uiText('가늘게')], [2, uiText('보통')], [3.5, uiText('굵게')]]));
    else if (kind === 'highlight') items.push(sw(uiText('색'), 'color', HL_COLORS), seg(uiText('굵기'), 'width', [[9, uiText('가늘게')], [14, uiText('보통')], [22, uiText('굵게')]]));
    else if (kind === 'rect' || kind === 'ellipse') items.push(sw(uiText('선'), 'color', COLORS), seg(uiText('굵기'), 'width', [[0.8, uiText('가늘게')], [1.5, uiText('보통')], [3, uiText('굵게')]]), sw(uiText('채우기'), 'fill', ['#ffffff', '#fff3b0', '#dbeaff'], true));
    else if (kind === 'line' || kind === 'arrow') items.push(sw(uiText('색'), 'color', COLORS), seg(uiText('굵기'), 'width', [[0.8, uiText('가늘게')], [1.5, uiText('보통')], [3, uiText('굵게')]]));
    else if (kind === 'cover') items.push(sw(uiText('가리개 색'), 'fill', COVER_COLORS));
    else if (kind === 'mark') items.push(sw(uiText('색'), 'color', COLORS));
    if (o) {
      items.push(h('span', { class: 'sep' }),
        st.doc.numPages > 1 ? h('button', { class: 'btn btn-sm', type: 'button', title: uiText('고른 것을 모든 쪽의 같은 자리에 넣습니다'), onclick: toAllPages }, icon('files'), uiText('모든 쪽에 넣기')) : null,
        h('button', { class: 'btn btn-sm', type: 'button', onclick: duplicate }, icon('copy'), uiText('복제')),
        h('button', { class: 'btn btn-sm btn-danger', type: 'button', onclick: removeSel }, icon('trash'), uiText('삭제')));
    } else items.push(h('span', { class: 'ed-hint' }, HINTS[st.tool] || ''));
    fill(ui.props, items);
  }

  // ── 글자 입력 ──
  function newText(p) {
    const d = style.text;
    const o = { id: newId(), type: 'text', x: p.x, y: p.y - d.size * LH / 2, w: 0, h: 0, text: '', size: d.size, color: d.color, bold: d.bold };
    measureText(o);
    objs().push(o);
    st.sel = o.id;
    startEdit(o, true);
  }
  function startEdit(o, isNew) {
    const ta = h('textarea', { class: 'ed-ta', spellcheck: false, wrap: 'off', rows: 1, 'aria-label': uiText('글자 입력') });
    ta.value = o.text;
    st.edit = { o, ta, isNew, before: o.text };
    st.sel = o.id;
    ta.addEventListener('input', () => { o.text = cleanText(ta.value); measureText(o); redraw(o); });
    ta.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); commitEdit(); }
    });
    ta.addEventListener('blur', () => setTimeout(() => { if (st.edit && st.edit.ta === ta && document.activeElement !== ta) commitEdit(); }, 0));
    ui.layer.append(ta);
    redraw(o); renderProps();
    ta.focus({ preventScroll: true });
    if (!isNew) ta.select();
  }
  function placeEditor() {
    const { o, ta } = st.edit, sc = st.scale;
    Object.assign(ta.style, {
      left: o.x * sc + 'px', top: o.y * sc + 'px', width: (o.w + o.size * 1.5) * sc + 'px', height: o.h * sc + 'px',
      font: `${o.bold ? 700 : 400} ${o.size * sc}px/${LH} ${FAMILY}`, color: o.color,
    });
  }
  function commitEdit() {
    const e = st.edit;
    if (!e) return;
    st.edit = null;
    e.ta.remove();
    const o = e.o;
    o.text = cleanText(o.text).replace(/\s+$/, '');
    if (!o.text.trim()) {
      const list = st.pages.find(a => a && a.includes(o));
      if (list) list.splice(list.indexOf(o), 1);
      if (st.sel === o.id) st.sel = null;
      if (!e.isNew) pushHist();
    } else {
      measureText(o);
      if (e.isNew || e.before !== o.text) pushHist();
      if (st.tool === 'text') st.sel = null;
    }
    if (ui) { renderObjects(); renderProps(); }
  }

  // ── 마우스·터치 ──
  const pt = e => { const r = ui.stage.getBoundingClientRect(); return { x: (e.clientX - r.left) / st.scale, y: (e.clientY - r.top) / st.scale }; };
  const hitObj = e => { const g = e.target.closest && e.target.closest('[data-id]'); return g ? objs().find(o => o.id === g.dataset.id) : null; };
  const inBox = (o, p, pad) => p.x >= o.x - pad && p.x <= o.x + o.w + pad && p.y >= o.y - pad && p.y <= o.y + o.h + pad;
  const snap45 = (ax, ay, p) => {
    const dx = p.x - ax, dy = p.y - ay, a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), len = Math.hypot(dx, dy);
    return { x: ax + Math.cos(a) * len, y: ay + Math.sin(a) * len };
  };

  function onDown(e) {
    if (e.button || (st.edit && e.target === st.edit.ta)) return;
    const p = pt(e);
    commitEdit();
    const k = e.target.dataset && e.target.dataset.k;
    const cur = selObj(), tool = st.tool;
    let d = null;
    if (k && cur) d = { mode: 'resize', k, o: cur, o0: clone(cur), p };
    else if (tool === 'select') {
      const o = hitObj(e) || (cur && inBox(cur, p, 3 / st.scale) ? cur : null);
      if (o) { select(o.id); d = { mode: 'move', o, o0: clone(o), p }; } else select(null);
    } else if (cur && !DRAWS.has(tool) && inBox(cur, p, 3 / st.scale)) d = { mode: 'move', o: cur, o0: clone(cur), p };
    else if (tool === 'text') {
      const o = hitObj(e);
      if (o && o.type === 'text') startEdit(o); else newText(p);
    } else if (DRAWS.has(tool)) {
      const hl = tool === 'highlight', df = style[tool];
      const o = { id: newId(), type: 'pen', pts: [p.x, p.y], color: df.color, width: df.width, x: p.x, y: p.y, w: 0, h: 0 };
      if (hl) o.hl = true;
      st.sel = null; objs().push(o); redraw(o); renderProps();
      d = { mode: 'stroke', o, p };
    } else if (SHAPES.has(tool)) {
      const o = { id: newId(), type: tool, x: p.x, y: p.y, w: 0, h: 0, ...clone(style[tool]) };
      if (tool === 'line' || tool === 'arrow') Object.assign(o, { x1: p.x, y1: p.y, x2: p.x, y2: p.y });
      st.sel = null; objs().push(o);
      d = { mode: 'shape', o, p };
    } else if (MARKS.has(tool)) {
      const sz = 16;
      const o = { id: newId(), type: 'mark', kind: tool, x: p.x - sz / 2, y: p.y - sz / 2, w: sz, h: sz, color: style.mark.color };
      objs().push(o); st.sel = o.id; redraw(o); renderProps(); pushHist();
    }
    if (d) { st.drag = d; try { ui.stage.setPointerCapture(e.pointerId); } catch { /* 합성 이벤트 */ } }
    e.preventDefault();
  }

  function onMove(e) {
    const d = st.drag;
    if (!d) return;
    const p = pt(e), o = d.o;
    if (d.mode === 'move') {
      let dx = p.x - d.p.x, dy = p.y - d.p.y;
      if (!d.moved && Math.hypot(dx, dy) * st.scale < 3) return;
      d.moved = true;
      moveBy(o, d.o0, dx, dy);
    } else if (d.mode === 'resize') { d.moved = true; resize(o, d.o0, d.k, p, e.shiftKey); }
    else if (d.mode === 'stroke') {
      for (const ev of (e.getCoalescedEvents && e.getCoalescedEvents().length ? e.getCoalescedEvents() : [e])) {
        const q = pt(ev), n = o.pts.length;
        if (Math.hypot(q.x - o.pts[n - 2], q.y - o.pts[n - 1]) * st.scale > 1.5) o.pts.push(r2(q.x), r2(q.y));
      }
    } else if (d.mode === 'shape') {
      if (o.type === 'line' || o.type === 'arrow') {
        const q = e.shiftKey ? snap45(o.x1, o.y1, p) : p;
        o.x2 = q.x; o.y2 = q.y; lineBox(o);
      } else {
        let w = Math.abs(p.x - d.p.x), hh = Math.abs(p.y - d.p.y);
        if (e.shiftKey && o.type !== 'cover') w = hh = Math.max(w, hh);
        o.x = p.x < d.p.x ? d.p.x - w : d.p.x; o.y = p.y < d.p.y ? d.p.y - hh : d.p.y; o.w = w; o.h = hh;
      }
    }
    redraw(o);
  }

  function onUp() {
    const d = st.drag;
    if (!d) return;
    st.drag = null;
    const o = d.o, list = objs();
    if (d.mode === 'move' || d.mode === 'resize') { if (d.moved) pushHist(); return; }
    if (d.mode === 'stroke') {
      let b = boundsOf(o.pts);
      if (o.hl && b.w > 12 && b.h < Math.max(5, b.w * 0.1)) {     // 옆으로 곧게 그은 형광펜은 반듯한 띠로
        const y = r2(b.y + b.h / 2);
        o.pts = [r2(b.x), y, r2(b.x + b.w), y]; o.straight = true;
      } else o.pts = simplify(o.pts, 0.25);
      b = boundsOf(o.pts);
      const m = o.width / 2;
      Object.assign(o, { x: b.x - m, y: b.y - m, w: b.w + m * 2, h: b.h + m * 2 });
      redraw(o); pushHist();
      return;
    }
    // 도형: 너무 작으면(그냥 누른 것) 버립니다.
    const len = o.type === 'line' || o.type === 'arrow' ? Math.hypot(o.x2 - o.x1, o.y2 - o.y1) : Math.min(o.w, o.h);
    if (len * st.scale < 5) { list.splice(list.indexOf(o), 1); renderObjects(); return; }
    st.sel = o.id;
    redraw(o); renderProps(); pushHist();
  }

  function moveBy(o, o0, dx, dy) {
    const { W, H } = size();
    dx = clamp(dx, 8 - o0.x - o0.w, W - 8 - o0.x); dy = clamp(dy, 8 - o0.y - o0.h, H - 8 - o0.y);
    o.x = o0.x + dx; o.y = o0.y + dy;
    if (o0.pts) o.pts = o0.pts.map((v, i) => r2(v + (i % 2 ? dy : dx)));
    if ('x1' in o0) { o.x1 = o0.x1 + dx; o.y1 = o0.y1 + dy; o.x2 = o0.x2 + dx; o.y2 = o0.y2 + dy; }
  }

  function resize(o, o0, k, p, shift) {
    if (k === 'p1' || k === 'p2') {
      const other = k === 'p1' ? '2' : '1', me = k[1];
      const q = shift ? snap45(o['x' + other], o['y' + other], p) : p;
      o['x' + me] = q.x; o['y' + me] = q.y; lineBox(o);
      return;
    }
    const min = 4;
    let l = o0.x, t = o0.y, r = o0.x + o0.w, b = o0.y + o0.h;
    if (k.includes('w')) l = Math.min(p.x, r - min);
    if (k.includes('e')) r = Math.max(p.x, l + min);
    if (k.includes('n')) t = Math.min(p.y, b - min);
    if (k.includes('s')) b = Math.max(p.y, t + min);
    let w = r - l, hh = b - t;
    const lock = ['text', 'pen', 'mark', 'image'].includes(o0.type) && o0.w > 0 && o0.h > 0;
    if (lock) {
      const sc = Math.max(w / o0.w, hh / o0.h, 0.05);
      w = o0.w * sc; hh = o0.h * sc;
      if (k.includes('w')) l = r - w;
      if (k.includes('n')) t = b - hh;
    }
    if (o.type === 'text') {
      o.size = clamp(Math.round(o0.size * hh / o0.h * 10) / 10, 4, 200);
      measureText(o);
      o.x = k.includes('w') ? o0.x + o0.w - o.w : o0.x;
      o.y = k.includes('n') ? o0.y + o0.h - o.h : o0.y;
      return;
    }
    if (o0.pts) {
      const fx = o0.w ? w / o0.w : 1, fy = o0.h ? hh / o0.h : 1;
      o.pts = o0.pts.map((v, i) => r2(i % 2 ? t + (v - o0.y) * fy : l + (v - o0.x) * fx));
    }
    Object.assign(o, { x: l, y: t, w, h: hh });
  }

  // ── 넣기·지우기 ──
  function place(o) {
    const { W, H } = size();
    o.x = clamp(o.x, 0, Math.max(0, W - o.w)); o.y = clamp(o.y, 0, Math.max(0, H - o.h));
    objs().push(o);
    st.tool = 'select'; st.sel = o.id;
    refreshTools(); redraw(o); renderProps(); pushHist();
  }
  // 지금 화면에 보이는 쪽의 가운데(쪽 좌표)
  function viewCenter() {
    const r = ui.stage.getBoundingClientRect(), { W, H } = size();
    const top = Math.max(r.top, 120), bottom = Math.min(r.bottom, window.innerHeight);
    const cy = bottom > top ? ((top + bottom) / 2 - r.top) / st.scale : H / 2;
    return { x: W / 2, y: clamp(cy, 0, H) };
  }
  async function addCanvasImage(canvas, at, maxFrac, alpha) {
    const png = alpha ?? hasAlpha(canvas);
    const blob = png ? await canvasBlob(canvas, 'image/png') : await canvasBlob(flatten(canvas), 'image/jpeg', 0.9);
    const key = 'i' + (++st.uid), url = URL.createObjectURL(blob);
    st.urls.push(url);
    st.images.set(key, { bytes: new Uint8Array(await blob.arrayBuffer()), kind: png ? 'png' : 'jpg', url });
    const { W, H } = size();
    let w = Math.min(W * maxFrac, canvas.width * 0.75), hh = w * canvas.height / canvas.width;
    if (hh > H * 0.6) { hh = H * 0.6; w = hh * canvas.width / canvas.height; }
    const c = at || viewCenter();
    place({ id: newId(), type: 'image', img: key, x: c.x - w / 2, y: c.y - hh / 2, w, h: hh });
  }
  async function addImageFile(f, at) {
    try { await addCanvasImage(await fileToCanvas(f, { maxSide: 2000 }), at, 0.5); }
    catch (e) { toast(describeError(e), 'error'); }
  }
  function pickImage() {
    const inp = h('input', { type: 'file', accept: ACCEPT.image, onchange: () => { if (inp.files[0]) addImageFile(inp.files[0]); } });
    inp.click();
  }
  async function addSignature() {
    const c = await askSignature();
    if (c && ui) { try { await addCanvasImage(c, null, 0.28, true); } catch (e) { toast(describeError(e), 'error'); } }
  }
  function addDate() {
    const d = new Date(), df = style.text;
    const o = { id: newId(), type: 'text', text: `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`, size: df.size, color: df.color, bold: df.bold, x: 0, y: 0, w: 0, h: 0 };
    measureText(o);
    const c = viewCenter();
    o.x = c.x - o.w / 2; o.y = c.y - o.h / 2;
    place(o);
  }
  function removeSel() {
    const o = selObj();
    if (!o) return;
    objs().splice(objs().indexOf(o), 1);
    st.sel = null;
    renderObjects(); renderProps(); pushHist();
  }
  function shifted(o, d) {
    const c = clone(o);
    c.id = newId();
    moveBy(c, clone(o), d, d);
    return c;
  }
  function duplicate() {
    const o = selObj();
    if (!o) return;
    const c = shifted(o, 12);
    objs().push(c); st.sel = c.id;
    redraw(c); renderProps(); pushHist();
  }
  function toAllPages() {
    const o = selObj();
    if (!o) return;
    let n = 0;
    st.pages.forEach((list, i) => { if (i !== st.pageNo - 1) { const c = clone(o); c.id = newId(); list.push(c); n++; } });
    pushHist();
    toast(uiText`다른 ${n}쪽의 같은 자리에도 넣었습니다.`, 'ok');
  }

  // ── 자판 ──
  const isOpen = () => ui?.stage.isConnected;
  const active = () => isOpen() && !document.querySelector('.modal-back');
  function onKey(e) {
    if (!active() || ui.saving || typing(e.target)) return;
    const mod = e.metaKey || e.ctrlKey, key = e.key.toLowerCase(), o = selObj();
    if (mod && key === 'z') { e.preventDefault(); return e.shiftKey ? redo() : undo(); }
    if (mod && key === 'y') { e.preventDefault(); return redo(); }
    if (mod && key === 'd' && o) { e.preventDefault(); return duplicate(); }
    if (mod || e.altKey) return;
    if (e.key === 'Escape') { if (o) select(null); else if (st.tool !== 'select') pickTool('select'); return; }
    if (e.key === 'PageDown' || e.key === 'PageUp') { e.preventDefault(); return goPage(st.pageNo + (e.key === 'PageDown' ? 1 : -1)); }
    if (!o) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeSel(); }
    else if (e.key === 'Enter' && o.type === 'text') { e.preventDefault(); startEdit(o); }
    else if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      const n = e.shiftKey ? 10 : 1;
      moveBy(o, clone(o), e.key === 'ArrowLeft' ? -n : e.key === 'ArrowRight' ? n : 0, e.key === 'ArrowUp' ? -n : e.key === 'ArrowDown' ? n : 0);
      redraw(o); pushHist(false, o.id);
    }
  }
  function onCopy(e) { if (active() && !typing(e.target) && selObj()) st.clip = clone(selObj()); }
  function onPaste(e) {
    if (!active() || ui.saving || typing(e.target)) return;
    const f = [...(e.clipboardData ? e.clipboardData.files : [])].find(isImageFile);
    if (f) { e.preventDefault(); return addImageFile(f); }
    if (st.clip) {
      e.preventDefault();
      const c = shifted(st.clip, 12);
      st.clip = clone(c);
      objs().push(c); st.sel = c.id;
      redraw(c); renderProps(); pushHist();
    }
  }
  const onLeave = e => { if (st.dirty && st.doc) { e.preventDefault(); e.returnValue = ''; } };
  // 글꼴이 늦게 도착하면 글자 너비가 달라지므로 다시 잽니다.
  const onFonts = () => {
    delete blCache.regular; delete blCache.bold;
    if (!ui || !ui.stage.isConnected) return;
    st.pages.forEach(list => list && list.forEach(o => { if (o.type === 'text') measureText(o); }));
    renderObjects();
  };
  bindSaveShortcut(ctx, host, isOpen, save);
  document.addEventListener('keydown', onKey);
  document.addEventListener('copy', onCopy);
  document.addEventListener('paste', onPaste);
  window.addEventListener('beforeunload', onLeave);
  if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', onFonts);
  ctx.onCleanup(() => {
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('copy', onCopy);
    document.removeEventListener('paste', onPaste);
    window.removeEventListener('beforeunload', onLeave);
    if (document.fonts && document.fonts.removeEventListener) document.fonts.removeEventListener('loadingdone', onFonts);
    close();
  });
  if (document.fonts && document.fonts.load) {
    document.fonts.load('400 20px "Pretendard Variable"', uiText('가A1')).catch(() => {});
    document.fonts.load('700 20px "Pretendard Variable"', uiText('가A1')).catch(() => {});
  }

  // ── 확대 ──
  function setZoom(z) { st.zoom = z; renderPageView(); }
  function stepZoom(dir) {
    const i = ZOOMS.reduce((best, z, k) => (Math.abs(z - st.zoom) < Math.abs(ZOOMS[best] - st.zoom) ? k : best), 0);
    setZoom(ZOOMS[clamp(i + dir, 0, ZOOMS.length - 1)]);
  }

  // ── 저장 ──
  const exportBytes = progress => exportEdited({
    file: st.file, pages: st.pages, sizes: st.sizes, images: st.images, progress,
    baseline: { regular: baselineRatio(false), bold: baselineRatio(true) },
  });
  async function save() {
    if (!active() || ui.saving || st.drag) return;
    commitEdit();
    if (!st.pages.some(a => a && a.length)) return toast(uiText('아직 넣은 것이 없습니다. 글자나 서명 등을 넣은 뒤 저장해 주세요.'), 'warn');
    lastNudge = null;
    const current = ui;
    current.saving = current.top.inert = current.body.inert = true;
    try {
      const bytes = await withProgress(host, async progress => {
        await document.fonts.ready;
        if (ui === current) return exportBytes(progress);
      }, uiText('저장할 PDF를 만드는 중…'));
      if (ui !== current) return;
      st.dirty = false;
      const top = ui.top, body = ui.body;
      showResult(host, {
        outputs: { name: baseName(st.file.name) + (ctx.id === 'sign' ? uiText('_서명.pdf') : uiText('_편집.pdf')), bytes },
        inputs: [st.file], ctx,
        onBack: () => { fill(host, top, body); renderPageView(); },
        onReset: () => { close(); showStart(); },
      });
      const back = host.querySelector('.result-foot .btn');
      if (back && back.lastChild && back.lastChild.nodeType === 3) back.lastChild.textContent = uiText('계속 편집하기');
      window.scrollTo({ top: 0 });
    } catch (e) {
      if (ui === current) toast(describeError(e), 'error');
    } finally {
      current.saving = current.top.inert = current.body.inert = false;
    }
  }

  async function changeFile() {
    if (st.dirty && !(await confirmBox(uiText('다른 파일 열기'), uiText('지금까지 넣은 것은 사라집니다. 다른 파일을 열까요?'), uiText('다른 파일 열기')))) return;
    close(); showStart();
  }

  host._editor = { st, style, goPage, pickTool, save, select, exportBytes };   // 점검용
  showStart();
  const first = filterAccept(ctx.initialFiles || [], ACCEPT.pdf).find(isPdfFile);
  if (first) await load(first);
}

export default {
  help: [
    uiText('PDF를 넣고 위쪽에서 도구(글자·펜·형광펜·도형·서명 등)를 고릅니다.'),
    uiText('쪽 위를 누르거나 끌어서 넣습니다. 넣은 것은 ‘선택’ 도구로 옮기고 크기를 바꿀 수 있습니다.'),
    uiText('도장·서명처럼 모든 쪽에 필요한 것은 고른 뒤 ‘모든 쪽에 넣기’를 누릅니다.'),
    uiText('‘저장하기’ 또는 Ctrl+S(Mac은 ⌘S)를 누르고 결과 화면에서 새 PDF를 내려받으세요. 원본 파일은 바뀌지 않습니다.'),
  ],
  mount,
};
