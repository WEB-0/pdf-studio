import { uiText } from '../lang.js';
// PDF 보기·인쇄 — 이어서 넘겨 보기 · 찾기 · 책갈피 · 인쇄 · 전체 화면
import { h, fill, icon, toast, debounce, clamp } from '../core/dom.js';
import { ACCEPT, describeError, filterAccept, tick } from '../core/files.js';
import { openDoc, pdfBytes, renderPage, readOutline } from '../core/pdf.js';
import { dropzone, queue, withProgress } from '../core/ui.js';

const CSS_PT = 96 / 72;      // 100% = 종이 실제 크기(1pt = 1/72인치)
const PAD = 16;              // 쪽 둘레 여백(px) — css 의 .vw-pages padding 과 같아야 합니다
const NEAR = 700;            // 화면 위아래로 이만큼(px)까지 미리 그립니다
const MAX_HITS = 1000;
const LIST_HITS = 300;

/** 찾기용: 공백을 빼고 소문자로 바꾼 문자열. map[k] = 원래 문자열에서의 위치 */
function squash(str) {
  let norm = '';
  const map = [];
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === ' ' || ch === '\n' || ch === '\t' || ch === '\r' || ch === ' ' || ch === '　') continue;
    const lo = ch.toLowerCase();
    norm += lo.length === 1 ? lo : ch;
    map.push(i);
  }
  return { norm, map };
}

// 글자 너비 어림(한글·한자 1, 영문·숫자 약 절반) — 한 줄 안에서 낱말 위치를 짐작할 때 씁니다.
const widthOf = ch => { const c = ch.charCodeAt(0); return c > 0x2e7f ? 1 : c === 32 ? 0.3 : (c >= 65 && c <= 90) || (c >= 48 && c <= 57) ? 0.62 : 0.5; };
function fracAt(str, k) {
  let a = 0, t = 0;
  for (let i = 0; i < str.length; i++) { const w = widthOf(str[i]); if (i < k) a += w; t += w; }
  return t ? a / t : 0;
}

/** 보기 회전(시계 방향 rot도)에 맞춰 비율 사각형 [x, y, w, h] 을 돌립니다. */
const turn = ([x, y, w, hh], rot) =>
  rot === 90 ? [1 - y - hh, x, hh, w] : rot === 180 ? [1 - x - w, 1 - y - hh, w, hh] : rot === 270 ? [y, 1 - x - w, hh, w] : [x, y, w, hh];

const collapse = s => s.replace(/\s+/g, ' ');
function snippet(str, a, b) {
  const from = Math.max(0, a - 14), to = Math.min(str.length, b + 26);
  return [(from > 0 ? '…' : '') + collapse(str.slice(from, a)), collapse(str.slice(a, b)), collapse(str.slice(b, to)) + (to < str.length ? '…' : '')];
}

function mount(root, ctx) {
  let s = null, dead = false, opening = 0;
  const stage = h('div', { class: 'vw-stage' });
  const big = dropzone({
    accept: ACCEPT.pdf, title: uiText('볼 PDF를 골라 주세요'),
    hint: uiText('여기로 끌어다 놓거나 눌러서 고르세요. 암호가 걸린 파일도 열 수 있습니다.'),
    onFiles: fs => open(fs[0]),
  });
  const pick = h('input', { type: 'file', accept: ACCEPT.pdf, hidden: true, onchange: () => { const f = pick.files[0]; pick.value = ''; if (f) open(f); } });
  root.append(stage, pick);
  fill(stage, big);

  // 보는 중에도 다른 PDF를 끌어다 놓으면 바꿔 엽니다.
  root.addEventListener('dragover', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
  root.addEventListener('drop', e => {
    const fs = filterAccept([...(e.dataTransfer?.files || [])], ACCEPT.pdf);
    if (!fs.length) return;
    e.preventDefault();
    open(fs[0]);
  });
  ctx.onCleanup(() => { dead = true; close(); });

  function close() {
    if (!s) return;
    const old = s;
    s = null;
    old.dead = true;
    old.destroy();
  }

  async function open(file) {
    const my = ++opening;
    let loaded;
    try {
      loaded = await withProgress(stage, async progress => {
        const doc = await openDoc(file);
        try {
          const pages = [];
          for (let i = 1; i <= doc.numPages; i++) {
            const p = await doc.getPage(i);
            const vp = p.getViewport({ scale: 1, rotation: 0 });
            pages.push({ w: vp.width, h: vp.height, rot: ((p.rotate % 360) + 360) % 360 });
            if (i % 50 === 0) { progress(i / doc.numPages, uiText`${i} / ${doc.numPages}쪽 확인 중`); await tick(); }
          }
          const outline = await readOutline(doc).catch(() => []);
          return { doc, pages, outline };
        } catch (e) { doc.destroy(); throw e; }
      }, uiText('문서를 여는 중'));
    } catch (e) {
      console.error(e);
      if (!dead) toast(describeError(e), 'error', 6000);
      return;
    }
    if (dead || my !== opening) { loaded.doc.destroy(); return; }
    close();
    show(file, loaded);
  }

  function show(file, { doc, pages, outline }) {
    const N = doc.numPages;
    const st = s = {
      dead: false, rot: 0, fit: 'width', scale: 1, cur: 1, gen: 0, jump: null,
      tops: new Array(N).fill(0), heights: new Array(N).fill(0),
      want: new Set(), live: new Set(),
      text: [], hits: [], hitIdx: -1, curEls: [], query: '', seq: 0,
      side: null, saved: null, printUrl: null, frame: null,
    };

    // ── 화면 요소 ──
    const ib = (name, label, fn, cls = '') => h('button', { type: 'button', class: 'icon-btn ' + cls, title: label, 'aria-label': label, onclick: fn }, icon(name));
    const pageInp = h('input', {
      class: 'inp vw-pageinp', type: 'text', inputMode: 'numeric', value: '1', 'aria-label': uiText('쪽 번호'), autocomplete: 'off',
      onfocus: () => pageInp.select(),
      onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); goPage(parseInt(pageInp.value, 10) || st.cur); scroll.focus(); } },
      onblur: () => { pageInp.value = st.cur; },
    });
    const zoomLab = h('button', { type: 'button', class: 'vw-zoom', title: uiText('실제 크기(100%)로 보기'), onclick: () => setZoom(CSS_PT) }, '100%');
    const fitW = h('button', { type: 'button', class: 'btn btn-sm', onclick: () => setFit('width') }, uiText('너비 맞춤'));
    const fitP = h('button', { type: 'button', class: 'btn btn-sm', onclick: () => setFit('page') }, uiText('한 쪽 맞춤'));
    const outBtn = outline.length ? ib('bookmark', uiText('책갈피'), () => toggleSide('outline')) : null;
    const findBtn = ib('search', uiText('찾기 (Ctrl+F)'), () => toggleSide('search'));
    const fsBtn = ib('expand', uiText('전체 화면'), toggleFs);
    const toolbar = h('div', { class: 'toolbar vw-bar' },
      outBtn, findBtn, h('span', { class: 'sep' }),
      ib('up', uiText('이전 쪽 (←)'), () => goPage(st.cur - 1)),
      h('span', { class: 'vw-pageno' }, pageInp, h('span', null, '/ ' + N)),
      ib('down', uiText('다음 쪽 (→)'), () => goPage(st.cur + 1)),
      h('span', { class: 'sep' }),
      ib('zoomOut', uiText('축소 (-)'), () => zoomBy(1 / 1.2)), zoomLab, ib('zoomIn', uiText('확대 (+)'), () => zoomBy(1.2)),
      fitW, fitP,
      ib('rotate', uiText('보기 회전 (파일은 바뀌지 않습니다)'), rotate),
      h('span', { class: 'spacer' }),
      h('span', { class: 'vw-name', title: file.name }, file.name),
      h('button', { type: 'button', class: 'btn btn-sm', onclick: print }, icon('print'), uiText('인쇄')),
      fsBtn,
      h('button', { type: 'button', class: 'btn btn-sm', onclick: () => pick.click() }, icon('file'), uiText('다른 파일')));

    const cells = pages.map((p, i) => ({ el: h('div', { class: 'vw-page', dataset: { n: i + 1 } }, h('span', { class: 'vw-page-no' }, String(i + 1))), canvas: null, gen: -1, busy: -1, hl: null }));
    const pagesEl = h('div', { class: 'vw-pages' }, cells.map(c => c.el));
    const scroll = h('div', { class: 'vw-scroll', tabIndex: 0, 'aria-label': uiText('문서 내용') }, pagesEl);

    // 옆 칸: 책갈피 또는 찾기
    const sideTitle = h('strong');
    const sideBody = h('div', { class: 'vw-side-body' });
    const side = h('aside', { class: 'vw-side', hidden: true },
      h('div', { class: 'vw-side-head' }, sideTitle, ib('close', uiText('닫기'), () => openSide(null), 'sm')),
      sideBody);
    const outlineEl = outline.length ? h('div', { class: 'vw-outline' }, (function walk(items, depth) {
      return items.map(it => [
        h('button', { type: 'button', class: 'vw-ol', style: { paddingLeft: 10 + depth * 14 + 'px' }, title: it.title, onclick: () => goPage(it.page + 1) },
          h('span', { class: 'grow' }, it.title || uiText('(제목 없음)')), h('span', { class: 'vw-ol-no' }, String(it.page + 1))),
        it.children.length ? walk(it.children, depth + 1) : null]);
    })(outline, 0)) : null;
    let composing = false;
    const searchSoon = debounce(() => {
      if (st.dead || composing) return;
      const q = findInp.value.trim();
      // Enter로 이미 찾았다면 예약된 검색이 현재 결과를 첫 번째로 되돌리지 않게 합니다.
      if (q !== st.query) search(q);
    }, 280);
    const findInp = h('input', {
      class: 'inp', type: 'search', placeholder: uiText('찾을 낱말'), 'aria-label': uiText('찾을 낱말'), autocomplete: 'off', spellcheck: false,
      oncompositionstart: () => { composing = true; },
      oncompositionend: () => { composing = false; searchSoon(); },
      oninput: searchSoon,
      onkeydown: e => {
        if (composing || e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Enter') { e.preventDefault(); const q = findInp.value.trim(); if (q !== st.query) search(q); else stepHit(e.shiftKey ? -1 : 1); }
        else if (e.key === 'Escape') { openSide(null); scroll.focus(); }
      },
    });
    const hitInfo = h('div', { class: 'vw-hitinfo' }, uiText('문서 안의 글자를 찾습니다. 띄어쓰기는 달라도 됩니다.'));
    const hitList = h('div', { class: 'vw-hits' });
    const searchEl = h('div', { class: 'vw-search' },
      h('div', { class: 'vw-find-row' }, findInp, ib('up', uiText('이전 결과 (Shift+Enter)'), () => stepHit(-1), 'sm'), ib('down', uiText('다음 결과 (Enter)'), () => stepHit(1), 'sm')),
      hitInfo, hitList);

    const viewer = h('div', { class: 'vw-viewer' }, toolbar, h('div', { class: 'vw-body' }, side, scroll));

    // ── 크기·배치 ──
    const dims = i => { const p = pages[i]; return (p.rot + st.rot) % 180 ? [p.h, p.w] : [p.w, p.h]; };
    function fitScale() {
      const availW = Math.max(120, scroll.clientWidth - PAD * 2);
      if (st.fit === 'width') { let maxW = 1; for (let i = 0; i < N; i++) maxW = Math.max(maxW, dims(i)[0]); return availW / maxW; }
      if (st.fit === 'page') { const [w, hh] = dims(st.cur - 1); return Math.min(availW / w, Math.max(120, scroll.clientHeight - PAD * 2) / hh); }
      return st.scale;
    }
    let lastW = 0, lastH = 0;
    function layout() {
      if (st.dead) return;
      const i0 = st.cur - 1, off = scroll.scrollTop - st.tops[i0];
      const frac = st.heights[i0] ? off / st.heights[i0] : 0;
      st.scale = clamp(fitScale(), 0.08, 8);
      cells.forEach((c, i) => {
        const [w, hh] = dims(i);
        c.el.style.width = Math.max(1, Math.round(w * st.scale)) + 'px';
        c.el.style.height = Math.max(1, Math.round(hh * st.scale)) + 'px';
      });
      cells.forEach((c, i) => { st.tops[i] = c.el.offsetTop; st.heights[i] = c.el.offsetHeight; });
      lastW = scroll.clientWidth; lastH = scroll.clientHeight;
      zoomLab.textContent = Math.round(st.scale / CSS_PT * 100) + '%';
      fitW.classList.toggle('on', st.fit === 'width');
      fitP.classList.toggle('on', st.fit === 'page');
      // 보던 자리를 지킵니다(한 쪽 맞춤이면 쪽 머리에 맞춤).
      st.jump = null;
      scroll.scrollTop = Math.max(0, st.fit === 'page' || off < 0 ? st.tops[i0] - PAD + Math.min(0, off + PAD) : st.tops[i0] + frac * st.heights[i0]);
      if (st.fit) centerX(i0);
      st.gen++;
      refresh();
    }
    const setFit = mode => { st.fit = mode; layout(); if (mode === 'page') goPage(st.cur); };
    const setZoom = v => { st.fit = null; st.scale = clamp(v, 0.15 * CSS_PT, 6 * CSS_PT); layout(); };
    const zoomBy = k => setZoom(st.scale * k);
    function rotate() {
      st.rot = (st.rot + 90) % 360;
      for (const k of [...st.live]) release(k);      // 방향이 바뀌므로 그려 둔 것을 비웁니다
      layout();
      goPage(st.cur);
      paintHits();
    }

    // ── 쪽 이동 ──
    function setCur(n) {
      if (n === st.cur) return;
      st.cur = n;
      if (document.activeElement !== pageInp) pageInp.value = n;
    }
    function goPage(n) {
      n = clamp(n | 0, 1, N);
      scroll.scrollTop = Math.max(0, st.tops[n - 1] - PAD);
      centerX(n - 1);
      st.jump = { n, top: scroll.scrollTop };      // 문서 끝이라 덜 내려가도 가려던 쪽으로 표시
      setCur(n);
      refresh();
    }
    /** 크기가 다른 쪽이 섞여 가로로 넘칠 때, 보려는 쪽이 가운데 오게 */
    function centerX(i) {
      if (scroll.scrollWidth <= scroll.clientWidth + 2) return;
      const el = cells[i].el;
      scroll.scrollLeft = Math.max(0, el.offsetLeft + el.offsetWidth / 2 - scroll.clientWidth / 2);
    }
    /** 세로 위치 y 가 들어 있는(또는 바로 앞의) 쪽 번호(0부터) */
    function pageAt(y) {
      let lo = 0, hi = N - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (st.tops[mid] <= y) lo = mid; else hi = mid - 1; }
      return lo;
    }
    function onScroll() {
      if (st.dead) return;
      if (st.jump && Math.abs(scroll.scrollTop - st.jump.top) < 2) setCur(st.jump.n);
      else {
        st.jump = null;
        const atEnd = scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 2;
        setCur(atEnd && scroll.scrollTop > 0 ? N : pageAt(scroll.scrollTop + scroll.clientHeight * 0.3) + 1);
      }
      refresh();
    }
    scroll.addEventListener('scroll', onScroll, { passive: true });
    scroll.addEventListener('wheel', e => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1);
    }, { passive: false });

    // ── 가까운 쪽만 그리기 ──
    function refresh() {
      if (st.dead) return;
      const top = scroll.scrollTop - NEAR, bot = scroll.scrollTop + scroll.clientHeight + NEAR;
      const want = new Set();
      for (let i = pageAt(Math.max(0, top)); i < N && st.tops[i] <= bot; i++) want.add(i);
      st.want = want;
      if (N > 12) for (const k of [...st.live]) if (!want.has(k)) release(k);   // 긴 문서는 멀어진 쪽을 비워 메모리를 아낍니다
      for (const k of want) request(k);
    }
    const refreshSoon = debounce(refresh, 60);
    function release(i) {
      const c = cells[i];
      if (c.canvas) { c.canvas.width = c.canvas.height = 0; c.canvas.remove(); c.canvas = null; }
      c.gen = -1;
      c.el.classList.remove('vw-ready');
      st.live.delete(i);
    }
    function request(i) {
      const c = cells[i], gen = st.gen;
      if (c.gen === gen || c.busy === gen) return;
      c.busy = gen;
      queue(async () => {
        try {
          if (st.dead || gen !== st.gen || !st.want.has(i)) return;
          const dpr = Math.min(window.devicePixelRatio || 1, 3);
          const canvas = await renderPage(doc, i + 1, { scale: st.scale * dpr, rotation: (pages[i].rot + st.rot) % 360, maxPixels: 1.4e7 });
          if (st.dead || gen !== st.gen) { canvas.width = canvas.height = 0; return; }   // 그리는 사이에 크기가 바뀜
          if (c.canvas) { c.canvas.width = c.canvas.height = 0; c.canvas.remove(); }
          c.canvas = canvas;
          c.el.prepend(canvas);
          c.el.classList.add('vw-ready');
          c.el.classList.remove('vw-fail');
          c.gen = gen;
          st.live.add(i);
        } catch (e) {
          if (!st.dead) { console.warn(e); c.el.classList.add('vw-fail'); }
        } finally {
          if (c.busy === gen) c.busy = -1;
          if (!st.dead && gen !== st.gen) refreshSoon();      // 바뀐 크기로 다시
        }
      });
    }
    const io = new IntersectionObserver(() => refresh(), { root: scroll, rootMargin: NEAR + 'px 0px' });
    const ro = new ResizeObserver(() => {
      if (scroll.clientWidth === lastW && scroll.clientHeight === lastH) return;
      if (st.fit) layout(); else { lastW = scroll.clientWidth; lastH = scroll.clientHeight; refresh(); }
    });

    // ── 옆 칸 ──
    const toggleSide = mode => openSide(st.side === mode ? null : mode);
    function openSide(mode) {
      st.side = mode;
      side.hidden = !mode;
      if (outBtn) outBtn.classList.toggle('on', mode === 'outline');
      findBtn.classList.toggle('on', mode === 'search');
      if (mode) {
        sideTitle.textContent = mode === 'outline' ? uiText('책갈피') : uiText('찾기');
        fill(sideBody, mode === 'outline' ? outlineEl : searchEl);
      }
      if (mode === 'search') setTimeout(() => { findInp.focus(); findInp.select(); }, 0);
      if (st.fit && (scroll.clientWidth !== lastW || scroll.clientHeight !== lastH)) layout();
    }

    // ── 찾기 ──
    async function textOf(i) {
      if (st.text[i]) return st.text[i];
      const page = await doc.getPage(i + 1);
      const vp = page.getViewport({ scale: 1 });            // 쪽의 원래 방향(보기 회전 전)
      const tc = await page.getTextContent();
      let str = '';
      const items = [];
      for (const it of tc.items) {
        if (typeof it.str !== 'string') continue;
        if (it.str) { items.push({ at: str.length, len: it.str.length, t: it.transform, w: it.width, h: it.height }); str += it.str; }
        if (it.hasEOL) str += '\n';
      }
      return (st.text[i] = { str, items, vp, ...squash(str) });
    }
    /** 찾은 범위 [a, b) 가 놓인 자리를 쪽 크기에 대한 비율 사각형들로 */
    function rectsOf(t, a, b) {
      const out = [];
      for (const it of t.items) {
        const x0 = Math.max(a, it.at), x1 = Math.min(b, it.at + it.len);
        if (x0 >= x1) continue;
        const sub = t.str.substr(it.at, it.len);
        const f0 = fracAt(sub, x0 - it.at), f1 = fracAt(sub, x1 - it.at);
        const [ma, mb, mc, md, me, mf] = it.t;
        const la = Math.hypot(ma, mb) || 1, lc = Math.hypot(mc, md) || 1;
        const fh = it.h || lc;
        const pt = (u, v) => t.vp.convertToViewportPoint(me + ma / la * it.w * u + mc / lc * fh * v, mf + mb / la * it.w * u + md / lc * fh * v);
        const ps = [pt(f0, -0.25), pt(f1, -0.25), pt(f0, 0.9), pt(f1, 0.9)];
        const xs = ps.map(p => p[0]), ys = ps.map(p => p[1]);
        const x = Math.min(...xs), y = Math.min(...ys);
        out.push([x / t.vp.width, y / t.vp.height, (Math.max(...xs) - x) / t.vp.width, (Math.max(...ys) - y) / t.vp.height]);
      }
      return out;
    }
    async function search(q) {
      const my = ++st.seq;
      st.query = q;
      st.hits = []; st.hitIdx = -1;
      paintHits();
      fill(hitList);
      const nq = squash(q).norm;
      if (!nq) { hitInfo.textContent = uiText('문서 안의 글자를 찾습니다. 띄어쓰기는 달라도 됩니다.'); return; }
      let chars = 0, full = false;
      try {
        for (let i = 0; i < N && !full; i++) {
          const t = await textOf(i);
          if (my !== st.seq || st.dead) return;
          chars += t.norm.length;
          for (let from = 0, k; (k = t.norm.indexOf(nq, from)) >= 0; from = k + nq.length) {
            const a = t.map[k], b = t.map[k + nq.length - 1] + 1;
            st.hits.push({ page: i, rects: rectsOf(t, a, b), snip: snippet(t.str, a, b), els: [] });
            if (st.hits.length >= MAX_HITS) { full = true; break; }
          }
          if (i % 10 === 9) { hitInfo.textContent = uiText`찾는 중… (${i + 1} / ${N}쪽, ${st.hits.length}곳)`; await tick(); }
        }
      } catch (e) { console.warn(e); hitInfo.textContent = describeError(e); return; }
      if (my !== st.seq || st.dead) return;
      paintHits();
      fill(hitList, st.hits.slice(0, LIST_HITS).map((hit, k) =>
        h('button', { type: 'button', class: 'vw-hit', onclick: () => showHit(k) },
          h('span', { class: 'vw-hit-no' }, uiText`${hit.page + 1}쪽`),
          h('span', { class: 'vw-hit-text' }, hit.snip[0], h('mark', null, hit.snip[1]), hit.snip[2]))),
        st.hits.length > LIST_HITS ? h('div', { class: 'muted small vw-hit-more' }, uiText`… 외 ${st.hits.length - LIST_HITS}곳 (Enter 로 차례로 볼 수 있습니다)`) : null);
      if (st.hits.length) { hitInfoText(); showHit(firstHitFrom(st.cur - 1)); return; }
      if (!chars) {
        fill(hitInfo, uiText('스캔본이라 글자가 없습니다. 글자 인식(OCR)을 거치면 찾을 수 있습니다.'),
          ctx.tool && ctx.tool('ocr') ? h('button', { type: 'button', class: 'chip vw-ocr', onclick: () => ctx.go('ocr', [file]) }, icon('ocr'), uiText('글자 인식(OCR)으로 보내기')) : null);
      } else hitInfo.textContent = uiText`“${q}” 을(를) 찾지 못했습니다.`;
    }
    const firstHitFrom = page => { const k = st.hits.findIndex(x => x.page >= page); return k < 0 ? 0 : k; };
    function hitInfoText() {
      const n = st.hits.length;
      hitInfo.textContent = uiText`${n}${n >= MAX_HITS ? uiText('곳 이상') : uiText('곳')} 찾음` + (st.hitIdx >= 0 ? uiText` · ${st.hitIdx + 1}번째` : '');
    }
    function paintHits() {
      for (const c of cells) if (c.hl) { c.hl.remove(); c.hl = null; }
      st.curEls = [];
      for (const hit of st.hits) {
        const c = cells[hit.page];
        if (!c.hl) { c.hl = h('div', { class: 'vw-hl' }); c.el.append(c.hl); }
        hit.els = hit.rects.map(r => {
          const [x, y, w, hh] = turn(r, st.rot);
          const el = h('i', { style: { left: x * 100 + '%', top: y * 100 + '%', width: w * 100 + '%', height: hh * 100 + '%' } });
          c.hl.append(el);
          return el;
        });
      }
      markCur();
    }
    function markCur() {
      st.curEls.forEach(el => el.classList.remove('cur'));
      st.curEls = st.hitIdx >= 0 && st.hits[st.hitIdx] ? st.hits[st.hitIdx].els : [];
      st.curEls.forEach(el => el.classList.add('cur'));
      [...hitList.children].forEach((el, k) => el.classList.toggle('on', k === st.hitIdx));
    }
    function showHit(k) {
      const hit = st.hits[k];
      if (!hit) return;
      st.hitIdx = k;
      markCur();
      hitInfoText();
      const [x, y] = turn(hit.rects[0] || [0, 0, 0, 0], st.rot);
      st.jump = null;
      scroll.scrollTop = Math.max(0, st.tops[hit.page] + y * st.heights[hit.page] - scroll.clientHeight * 0.35);
      if (scroll.scrollWidth > scroll.clientWidth + 2) scroll.scrollLeft = Math.max(0, cells[hit.page].el.offsetLeft + x * cells[hit.page].el.offsetWidth - scroll.clientWidth / 2);
      onScroll();
      const item = hitList.children[k];
      if (item && item.scrollIntoView) item.scrollIntoView({ block: 'nearest' });
    }
    function stepHit(d) {
      const n = st.hits.length;
      if (!n) return;
      showHit(st.hitIdx < 0 ? firstHitFrom(st.cur - 1) : (st.hitIdx + d + n) % n);
    }

    // ── 인쇄 ──
    async function print() {
      try {
        if (viewer.classList.contains('vw-fs')) exitFs();
        if (!st.printUrl) st.printUrl = URL.createObjectURL(new Blob([await pdfBytes(file)], { type: 'application/pdf' }));
        if (st.frame) st.frame.remove();
        const url = st.printUrl;
        const fallback = () => { if (!window.open(url, '_blank')) toast(uiText('인쇄 창을 열지 못했습니다. 팝업 차단을 풀고 다시 눌러 주세요.'), 'warn', 5000); };
        const fr = st.frame = h('iframe', { class: 'vw-print', title: uiText('인쇄용'), tabIndex: -1 });
        fr.setAttribute('aria-hidden', 'true');
        fr.onload = () => setTimeout(() => {
          if (st.dead) return;
          try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch { fallback(); }
        }, 350);
        fr.onerror = fallback;
        fr.src = url;
        document.body.append(fr);
        toast(uiText('인쇄 창을 여는 중입니다…'), 'info', 1800);
      } catch (e) { toast(describeError(e), 'error'); }
    }

    // ── 전체 화면 ──
    const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
    async function toggleFs() {
      if (viewer.classList.contains('vw-fs')) return exitFs();
      const req = viewer.requestFullscreen || viewer.webkitRequestFullscreen;
      try {
        if (!req) throw new Error('no fullscreen');
        await req.call(viewer);
        applyFs(true);
      } catch { viewer.classList.add('vw-fake'); applyFs(true); }     // 전체 화면을 못 쓰는 곳에서는 창 안에 가득 채웁니다
    }
    function exitFs() {
      if (fsEl() === viewer) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else { viewer.classList.remove('vw-fake'); applyFs(false); }
    }
    const onFs = () => { if (!viewer.classList.contains('vw-fake')) applyFs(fsEl() === viewer); };
    function applyFs(on) {
      if (st.dead || on === viewer.classList.contains('vw-fs')) return;
      viewer.classList.toggle('vw-fs', on);
      fill(fsBtn, icon(on ? 'shrink' : 'expand'));
      fsBtn.title = on ? uiText('전체 화면 끝내기 (Esc)') : uiText('전체 화면');
      fsBtn.setAttribute('aria-label', fsBtn.title);
      const n = st.cur;
      if (on) { st.saved = { fit: st.fit, scale: st.scale }; st.fit = 'page'; scroll.focus(); }
      else if (st.saved) { st.fit = st.saved.fit; st.scale = st.saved.scale; st.saved = null; }
      layout();
      goPage(n);
    }
    document.addEventListener('fullscreenchange', onFs);
    document.addEventListener('webkitfullscreenchange', onFs);

    // ── 키보드 ──
    const onKey = e => {
      if (st.dead || !viewer.isConnected || e.defaultPrevented) return;
      if (composing || e.isComposing || e.keyCode === 229 || document.querySelector('.modal-back')) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key.toLowerCase() === 'f' || e.code === 'KeyF')) {
        e.preventDefault();
        openSide('search');
        return;
      }
      const t = e.target;
      if (e.ctrlKey || e.metaKey || e.altKey || (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable))) return;
      const fs = viewer.classList.contains('vw-fs');
      switch (e.key) {
        case '+': case '=': zoomBy(1.2); break;
        case '-': case '_': zoomBy(1 / 1.2); break;
        case 'ArrowRight': goPage(st.cur + 1); break;
        case 'ArrowLeft': goPage(st.cur - 1); break;
        case 'ArrowDown': case 'PageDown': if (!fs) return; goPage(st.cur + 1); break;
        case 'ArrowUp': case 'PageUp': if (!fs) return; goPage(st.cur - 1); break;
        case ' ': if (!fs) return; goPage(st.cur + (e.shiftKey ? -1 : 1)); break;
        case 'Home': if (!fs && t !== scroll) return; goPage(1); break;
        case 'End': if (!fs && t !== scroll) return; goPage(N); break;
        case 'Escape': if (!viewer.classList.contains('vw-fake')) return; exitFs(); break;
        default: return;
      }
      e.preventDefault();
    };
    document.addEventListener('keydown', onKey);

    st.destroy = () => {
      io.disconnect();
      ro.disconnect();
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onFs);
      document.removeEventListener('webkitfullscreenchange', onFs);
      if (fsEl() === viewer) { try { (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch { /* 이미 닫힘 */ } }
      if (st.frame) st.frame.remove();
      if (st.printUrl) URL.revokeObjectURL(st.printUrl);
      for (const c of cells) if (c.canvas) c.canvas.width = c.canvas.height = 0;
      doc.destroy();
    };

    // ── 시작 ──
    fill(stage, viewer);
    layout();
    cells.forEach(c => io.observe(c.el));
    ro.observe(scroll);
    if (viewer.scrollIntoView) viewer.scrollIntoView({ block: 'start' });
    scroll.focus({ preventScroll: true });
  }

  const first = filterAccept(ctx.initialFiles || [], ACCEPT.pdf)[0];
  if (first) open(first);
}

export default {
  help: [
    uiText('PDF를 넣으면 바로 펼쳐집니다. 스크롤하거나 ← → 키로 넘겨 봅니다.'),
    uiText('돋보기 단추(Ctrl+F)로 낱말을 찾고, 책갈피가 있는 문서는 목차에서 바로 이동합니다.'),
    uiText('‘전체 화면’은 수업 화면에 띄울 때(방향키·스페이스로 넘김), ‘인쇄’는 종이로 뽑을 때 씁니다.'),
  ],
  mount,
};
