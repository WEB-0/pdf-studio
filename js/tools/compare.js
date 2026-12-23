import { uiText } from '../lang.js';
// PDF 비교 — 두 문서를 같은 쪽끼리 맞대어 달라진 곳을 찾습니다
import { h, fill, icon, toast, debounce, clamp } from '../core/dom.js';
import { ACCEPT, baseName, describeError, filterAccept, tick } from '../core/files.js';
import { openDoc, renderPage, pageText, newPdf, savePdf, embedCanvas, koreanFont, drawTextAt } from '../core/pdf.js';
import { newCanvas, scaleCanvas } from '../core/image.js';
import { dropzone, withProgress, showResult, fileMeta } from '../core/ui.js';

const SCORE_W = 420;     // 쪽별 점수를 낼 때 그리는 너비(px)
const SCORE_TOL = 28;

/** 캔버스의 화소. 크기가 다르면 w×h 로 늘려서 돌려줍니다. */
function pixels(canvas, w = canvas.width, hh = canvas.height) {
  let c = canvas;
  if (c.width !== w || c.height !== hh) {
    c = newCanvas(w, hh);
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, w, hh);
    x.drawImage(canvas, 0, 0, w, hh);
  }
  return c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, hh);
}

function diffMask(a, b, tol) {
  const n = a.length >> 2, mask = new Uint8Array(n);
  let count = 0;
  for (let i = 0, p = 0; p < n; i += 4, p++) {
    const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
    if (d > tol) { mask[p] = 1; count++; }
  }
  return { mask, count };
}

/** 차이 강조: B를 옅은 회색으로, 다른 곳은 빨갛게 */
function drawDiff(ca, cb, tol) {
  const w = cb.width, hh = cb.height;
  const A = pixels(ca, w, hh).data, img = pixels(cb), B = img.data;
  const { mask } = diffMask(A, B, tol);
  for (let p = 0, i = 0; p < mask.length; p++, i += 4) {
    if (mask[p]) { B[i] = 224; B[i + 1] = 36; B[i + 2] = 48; continue; }
    const x = p % w;
    if ((x > 0 && mask[p - 1]) || (x < w - 1 && mask[p + 1]) || (p >= w && mask[p - w]) || (p + w < mask.length && mask[p + w])) { B[i] = 255; B[i + 1] = 140; B[i + 2] = 140; continue; }
    const g = 255 - (255 - (B[i] * 0.299 + B[i + 1] * 0.587 + B[i + 2] * 0.114)) * 0.4;
    B[i] = B[i + 1] = B[i + 2] = g;
  }
  const out = newCanvas(w, hh);
  out.getContext('2d').putImageData(img, 0, 0);
  out._pt = cb._pt;
  return out;
}

/** 겹쳐 보기: A는 파랑, B는 빨강. 같은 곳은 어둡게 겹칩니다. */
function drawOverlay(ca, cb) {
  const w = cb.width, hh = cb.height;
  const A = pixels(ca, w, hh).data, img = pixels(cb), B = img.data;
  for (let i = 0; i < B.length; i += 4) {
    const ia = 1 - (A[i] * 0.299 + A[i + 1] * 0.587 + A[i + 2] * 0.114) / 255;
    const ib = 1 - (B[i] * 0.299 + B[i + 1] * 0.587 + B[i + 2] * 0.114) / 255;
    B[i] = 255 * (1 - ia * 0.87) * (1 - ib * 0.12);
    B[i + 1] = 255 * (1 - ia * 0.59) * (1 - ib * 0.85);
    B[i + 2] = 255 * (1 - ia * 0.09) * (1 - ib * 0.83);
  }
  const out = newCanvas(w, hh);
  out.getContext('2d').putImageData(img, 0, 0);
  return out;
}

/** 줄 단위 비교(LCS) → [[' '|'-'|'+', 줄], …] */
function lineDiff(a, b) {
  a = a.slice(0, 1500); b = b.slice(0, 1500);
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { out.push([' ', a[i]]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) out.push(['-', a[i++]]);
    else out.push(['+', b[j++]]);
  }
  while (i < n) out.push(['-', a[i++]]);
  while (j < m) out.push(['+', b[j++]]);
  return out;
}
const linesOf = t => t.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);

function label(r) {
  if (r.kind === 'added') return uiText('추가됨');
  if (r.kind === 'removed') return uiText('없어짐');
  if (r.same) return uiText('같음');
  if (r.pct >= 0.1) return uiText`${r.pct.toFixed(r.pct < 10 ? 1 : 0)}% 다름`;
  if (r.count > 3) return uiText('0.1% 미만 다름');
  return r.textDiff ? uiText('글자 다름') : uiText('크기 다름');
}

function mount(root, ctx) {
  const files = { a: null, b: null };
  let docs = null, rows = [], cur = 0, mode = 'side', tol = 32, onlyDiff = false, seq = 0, dead = false, cache = null, view = null;
  const stage = h('div', { class: 'vw-stage' });
  root.append(stage);
  ctx.onCleanup(() => { dead = true; closeDocs(); });

  function closeDocs() {
    if (docs) { docs.A.destroy(); docs.B.destroy(); docs = null; }
    cache = null; rows = [];
  }

  // ── 파일 두 개 고르기 ──
  function pickView() {
    const slot = (key, name, sub) => {
      const f = files[key];
      const tag = h('div', { class: 'vw-cmp-tag' }, name);
      if (!f) return h('div', { class: 'vw-cmp-slot' }, tag,
        dropzone({ accept: ACCEPT.pdf, multiple: true, title: sub, hint: uiText('여기로 끌어다 놓거나 눌러서 고르세요'), onFiles: fs => take(key, fs) }));
      const m = fileMeta(f);
      return h('div', { class: 'vw-cmp-slot' }, tag,
        h('div', { class: 'vw-cmp-file' }, m.thumb, h('div', { class: 'fi-main' }, h('div', { class: 'fi-name', title: f.name }, f.name), m.info),
          h('button', { class: 'btn btn-sm', onclick: () => { files[key] = null; pickView(); } }, uiText('바꾸기'))));
    };
    fill(stage, h('div', { class: 'vw-cmp-pick' }, slot('a', uiText('원본 (A)'), uiText('원본 PDF')), slot('b', uiText('바꾼 문서 (B)'), uiText('바꾼 PDF'))));
  }
  function take(key, fs) {
    const other = key === 'a' ? 'b' : 'a';
    files[key] = fs[0];
    if (fs[1] && !files[other]) files[other] = fs[1];
    if (files.a && files.b) start(); else pickView();
  }

  async function start() {
    pickView();
    closeDocs();
    try {
      await withProgress(stage, async progress => {
        const A = await openDoc(files.a);
        let B;
        try { B = await openDoc(files.b); } catch (e) { A.destroy(); throw e; }
        docs = { A, B };
        rows = await analyze(progress);
      }, uiText('두 문서를 여는 중'));
    } catch (e) {
      console.error(e);
      closeDocs();
      if (!dead) { toast(describeError(e), 'error', 6000); pickView(); }
      return;
    }
    if (dead) return closeDocs();
    cur = Math.max(0, rows.findIndex(r => !r.same));
    const k = rows.filter(r => !r.same).length;
    onlyDiff = k > 0 && k < rows.length && rows.length > 8;
    mainView();
  }

  async function analyze(progress) {
    const { A, B } = docs, n = Math.max(A.numPages, B.numPages), out = [];
    const thumb = c => scaleCanvas(c, 76, 76 * c.height / c.width);
    for (let i = 0; i < n; i++) {
      progress(i / n, uiText`${i + 1} / ${n}쪽 비교 중`);
      const inA = i < A.numPages, inB = i < B.numPages;
      const r = { i, inA, inB, kind: inA && inB ? 'both' : inB ? 'added' : 'removed', pct: 0, count: 0, same: false, textDiff: false, sizeDiff: false };
      if (inA && inB) {
        const ca = await renderPage(A, i + 1, { width: SCORE_W }), cb = await renderPage(B, i + 1, { width: SCORE_W });
        r.sizeDiff = Math.abs(ca._pt.width - cb._pt.width) > 1 || Math.abs(ca._pt.height - cb._pt.height) > 1;
        r.count = diffMask(pixels(ca, cb.width, cb.height).data, pixels(cb).data, SCORE_TOL).count;
        r.pct = r.count / (cb.width * cb.height) * 100;
        r.textDiff = (await pageText(A, i + 1)) !== (await pageText(B, i + 1));
        r.same = r.count <= 3 && !r.textDiff && !r.sizeDiff;
        r.thumb = thumb(cb);
      } else r.thumb = thumb(await renderPage(inB ? B : A, i + 1, { width: 160 }));
      out.push(r);
      await tick();
      if (dead) break;
    }
    return out;
  }

  // ── 비교 화면 ──
  function mainView() {
    const k = rows.filter(r => !r.same).length;
    const listEl = h('div', { class: 'vw-cmp-list' });
    const area = h('div', { class: 'vw-cmp-area' });
    const info = h('span', { class: 'vw-cmp-info' });
    const MODES = [['side', uiText('나란히')], ['diff', uiText('차이 강조')], ['overlay', uiText('겹쳐 보기')], ['text', uiText('글자 차이')]];
    const segBtns = MODES.map(([v, l]) => h('button', { type: 'button', class: 'seg-b' + (v === mode ? ' on' : ''), onclick: () => { mode = v; segBtns.forEach((b, i) => b.classList.toggle('on', MODES[i][0] === v)); tolBox.hidden = v !== 'diff'; paint(); } }, l));
    const tolInp = h('input', { type: 'range', min: 5, max: 120, step: 1, value: tol, 'aria-label': uiText('작은 차이 무시'), oninput: debounce(() => { tol = +tolInp.value; paint(); }, 90) });
    const tolBox = h('label', { class: 'vw-cmp-tol', hidden: mode !== 'diff', title: uiText('오른쪽으로 갈수록 흐릿한 차이는 무시합니다') }, uiText('작은 차이 무시'), tolInp);
    const onlyBox = h('input', { type: 'checkbox', checked: onlyDiff, onchange: () => { onlyDiff = onlyBox.checked; renderList(); } });

    function renderList() {
      const shown = rows.filter(r => !onlyDiff || !r.same);
      fill(listEl, shown.length ? shown.map(r => (r.el = h('button', { type: 'button', class: 'vw-cmp-item' + (r.i === cur ? ' on' : ''), onclick: () => select(r.i) },
        h('span', { class: 'vw-cmp-thumb' }, r.thumb), h('span', { class: 'vw-cmp-no' }, uiText`${r.i + 1}쪽`),
        h('span', { class: 'vw-badge' + (r.same ? ' same' : r.kind !== 'both' ? ' only' : '') }, label(r))))) : h('div', { class: 'muted small' }, uiText('다른 쪽이 없습니다.')));
    }
    function select(i) {
      cur = clamp(i, 0, rows.length - 1);
      rows.forEach(r => r.el && r.el.classList.toggle('on', r.i === cur));
      const el = rows[cur].el;
      if (el && el.isConnected) listEl.scrollTop = clamp(listEl.scrollTop, el.offsetTop - listEl.offsetTop - listEl.clientHeight + el.offsetHeight + 4, el.offsetTop - listEl.offsetTop - 4);
      paint();
    }
    function stepDiff(d) {
      const n = rows.length;
      for (let s = 1; s <= n; s++) { const j = (cur + d * s + n * s) % n; if (!rows[j].same) return select(j); }
      toast(uiText('다른 쪽이 없습니다.'), 'info');
    }

    async function pair(r) {
      const px = Math.min(1800, Math.round(clamp(Math.ceil((area.clientWidth || 800) / 100) * 100, 500, 1100) * Math.min(2, window.devicePixelRatio || 1)));
      if (cache && cache.i === r.i && cache.px === px) return cache;
      const ca = r.inA ? await renderPage(docs.A, r.i + 1, { width: px }) : null;
      const cb = r.inB ? await renderPage(docs.B, r.i + 1, { width: px }) : null;
      return (cache = { i: r.i, px, ca, cb });
    }
    const legend = (...items) => h('div', { class: 'vw-legend' }, items.map(([c, t]) => h('span', null, h('i', { style: { background: c } }), t)));
    const col = (cap, c, none) => h('div', { class: 'vw-cmp-col' }, h('div', { class: 'vw-cmp-cap' }, cap), c || h('div', { class: 'vw-cmp-none' }, none));

    async function paint() {
      const my = ++seq, r = rows[cur];
      if (!r || !docs) return;
      info.textContent = uiText`${r.i + 1}쪽 · ${label(r)}` + (r.sizeDiff ? uiText(' · 쪽 크기가 다름') : '');
      area.classList.add('vw-loading');
      try {
        let node;
        if (mode === 'text') {
          const ta = r.inA ? await pageText(docs.A, r.i + 1) : '', tb = r.inB ? await pageText(docs.B, r.i + 1) : '';
          if (!ta && !tb) node = h('div', { class: 'vw-cmp-none' }, uiText('이 쪽에는 글자가 없습니다(스캔본이면 ‘차이 강조’로 보세요).'));
          else {
            const d = lineDiff(linesOf(ta), linesOf(tb));
            node = [h('div', { class: 'vw-tdiff' }, d.map(([op, t]) => h('div', { class: op === '-' ? 'del' : op === '+' ? 'add' : 'eq' }, (op === ' ' ? '' : op === '-' ? '− ' : '+ ') + t))),
              d.some(x => x[0] !== ' ') ? legend(['#f3c5ca', uiText('원본에서 없어진 줄')], ['#bfe6d2', uiText('새로 생긴 줄')]) : h('div', { class: 'vw-legend' }, uiText('글자는 똑같습니다.'))];
          }
        } else {
          const { ca, cb } = await pair(r);
          if (my !== seq || dead) return;
          if (mode === 'side' || !ca || !cb) {
            node = h('div', { class: 'vw-cmp-side' }, col(uiText('원본 (A)'), ca, uiText('원본에는 이 쪽이 없습니다')), col(uiText('바꾼 문서 (B)'), cb, uiText('바꾼 문서에는 이 쪽이 없습니다')));
          } else if (mode === 'diff') {
            node = [drawDiff(ca, cb, tol), legend(['#e02430', uiText('달라진 곳')], ['#c9ced6', uiText('그대로인 곳(바꾼 문서 기준)')])];
          } else node = [drawOverlay(ca, cb), legend(['#2268e8', uiText('원본에만 있음')], ['#e02630', uiText('바꾼 문서에만 있음')], ['#1c1022', uiText('둘 다 같음')])];
        }
        if (my !== seq || dead) return;
        fill(area, node);
      } catch (e) {
        if (my !== seq) return;
        console.error(e);
        fill(area, h('div', { class: 'vw-cmp-none' }, describeError(e)));
      } finally { if (my === seq) area.classList.remove('vw-loading'); }
    }

    async function exportPdf() {
      const list = rows.filter(r => !r.same);
      if (!list.length) return toast(uiText('두 문서가 같아서 저장할 차이가 없습니다.'), 'info');
      try {
        const out = await withProgress(stage, async progress => {
          const pdf = await newPdf();
          const caps = list.map(r => uiText`${r.i + 1}쪽 — ${label(r)}` + (r.kind === 'added' ? uiText(' (바꾼 문서에만 있는 쪽)') : r.kind === 'removed' ? uiText(' (원본에만 있는 쪽)') : ''));
          const font = await koreanFont(pdf, caps.join(''));
          for (let n = 0; n < list.length; n++) {
            progress(n / list.length, uiText`${n + 1} / ${list.length}쪽 만드는 중`);
            const r = list[n];
            const ca = r.inA ? await renderPage(docs.A, r.i + 1, { width: 1400 }) : null;
            const cb = r.inB ? await renderPage(docs.B, r.i + 1, { width: 1400 }) : null;
            const c = ca && cb ? drawDiff(ca, cb, tol) : (cb || ca);
            const { width: pw, height: ph } = (cb || ca)._pt, head = 26;
            const page = pdf.addPage([pw, ph + head]);
            page.drawImage(await embedCanvas(pdf, c, { format: 'jpeg', quality: 0.85 }), { x: 0, y: 0, width: pw, height: ph });
            drawTextAt(page, caps[n], { x: 12, y: ph + head / 2, font, size: 10, anchor: 'lm', hex: '#b94552' });
            await tick();
          }
          progress(1, uiText('저장 중'));
          return { name: baseName(files.b.name) + uiText('_차이표시.pdf'), bytes: await savePdf(pdf) };
        }, uiText('차이 표시를 만드는 중'));
        showResult(stage, { outputs: out, ctx, onBack: () => fill(stage, view), onReset: reset, note: uiText('달라진 쪽만 모았습니다. 빨간 부분이 원본과 다른 곳입니다.') });
      } catch (e) { console.error(e); fill(stage, view); toast(describeError(e), 'error', 6000); }
    }

    view = h('div', { class: 'vw-cmp' },
      h('div', { class: 'vw-cmp-head' },
        h('span', null, uiText('원본 '), h('b', { title: files.a.name }, files.a.name)), icon('arrowR'),
        h('span', null, uiText('바꾼 문서 '), h('b', { title: files.b.name }, files.b.name)),
        h('span', { class: 'grow' }),
        h('button', { class: 'btn btn-sm', onclick: () => { [files.a, files.b] = [files.b, files.a]; start(); } }, icon('swap'), uiText('A·B 맞바꾸기')),
        h('button', { class: 'btn btn-sm', onclick: reset }, icon('plus'), uiText('다른 파일로 비교'))),
      h('div', { class: 'vw-cmp-body' },
        h('div', { class: 'panel vw-cmp-listbox' },
          h('div', { class: 'vw-cmp-sum' + (k ? '' : ' ok') }, k ? uiText`전체 ${rows.length}쪽 중 ${k}쪽이 다릅니다` : uiText`두 문서가 같습니다 (전체 ${rows.length}쪽)`),
          h('label', { class: 'field field-check' }, onlyBox, h('span', { class: 'switch' }), h('span', { class: 'check-lab' }, uiText('다른 쪽만'))),
          listEl),
        h('div', { class: 'vw-cmp-main' },
          h('div', { class: 'toolbar vw-cmp-bar' },
            h('div', { class: 'seg', role: 'group' }, segBtns), tolBox,
            h('span', { class: 'spacer' }), info,
            h('button', { class: 'icon-btn', title: uiText('이전 다른 쪽'), 'aria-label': uiText('이전 다른 쪽'), onclick: () => stepDiff(-1) }, icon('up')),
            h('button', { class: 'icon-btn', title: uiText('다음 다른 쪽'), 'aria-label': uiText('다음 다른 쪽'), onclick: () => stepDiff(1) }, icon('down')),
            h('button', { class: 'btn btn-sm btn-primary', disabled: !k, onclick: exportPdf }, icon('download'), uiText('차이 표시를 PDF로 저장'))),
          area)));
    fill(stage, view);
    renderList();
    paint();
  }

  function reset() { closeDocs(); files.a = files.b = null; pickView(); }

  const init = filterAccept(ctx.initialFiles || [], ACCEPT.pdf);
  files.a = init[0] || null; files.b = init[1] || null;
  if (files.a && files.b) start(); else pickView();
}

export default {
  help: [
    uiText('왼쪽에 원본, 오른쪽에 바꾼 문서를 넣습니다(두 파일을 한꺼번에 놓아도 됩니다).'),
    uiText('쪽 목록에서 ‘다름’으로 표시된 쪽을 누르고, 나란히·차이 강조·겹쳐 보기·글자 차이로 살펴봅니다.'),
    uiText('‘차이 표시를 PDF로 저장’으로 달라진 쪽만 모아 내려받을 수 있습니다. 같은 번호의 쪽끼리 비교합니다.'),
  ],
  mount,
};
