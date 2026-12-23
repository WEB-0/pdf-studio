import { uiText } from '../lang.js';
// PDF 쪽 정리 — 순서 바꾸기·회전·삭제·복제·끼워 넣기
// ‘쪽 추출’·‘쪽 삭제’·‘쪽 회전’ 도구도 이 화면을 씁니다(preset.mode 로 구분).
import { ACCEPT, baseName, padNum, isPdfFile, filterAccept, describeError, UserError, tick } from '../core/files.js';
import { h, fill, icon, toast, modal } from '../core/dom.js';
import { openDoc, renderPage, loadPdf, newPdf, savePdf, canvasBlob, embedCanvas, readOutline, setOutline, parsePages, formatPages, PAPER } from '../core/pdf.js';
import { fileToCanvas, hasAlpha, newCanvas } from '../core/image.js';
import { queue, dropzone, progressBox, withProgress, showResult } from '../core/ui.js';

const MODES = {
  organize: { suffix: uiText('정리'), drop: uiText('정리할 PDF를 골라 주세요'), hint: uiText('쪽을 끌어서 순서를 바꾸고, 돌리고, 지우고, 다른 파일을 끼워 넣을 수 있습니다.') },
  extract: { suffix: uiText('추출'), drop: uiText('쪽을 뽑아낼 PDF를 골라 주세요'), hint: uiText('남길 쪽을 눌러서 고르세요. 고른 쪽만 새 PDF로 저장합니다.') },
  delete: { suffix: uiText('삭제'), drop: uiText('쪽을 지울 PDF를 골라 주세요'), hint: uiText('지울 쪽을 눌러서 고르세요. 고른 쪽을 뺀 나머지를 저장합니다.') },
  rotate: { suffix: uiText('회전'), drop: uiText('쪽을 돌릴 PDF를 골라 주세요'), hint: uiText('돌릴 쪽을 고른 뒤 회전 단추를 누르세요. 아래 단추로 전체를 한꺼번에 돌릴 수도 있습니다.') },
};
const ACCEPTS = ACCEPT.pdf + ',' + ACCEPT.image;
const SRC_COLORS = ['#2268e8', '#cf3d5e', '#0b8a8a', '#b26a00', '#6b4fd8', '#1e8e5a', '#c43f96', '#4a5d7a'];
const letter = i => String.fromCharCode(65 + (i % 26)) + (i >= 26 ? Math.floor(i / 26) : '');
const norm = d => ((d % 360) + 360) % 360;
const blankUrl = ({ w, h: hh }) => 'data:image/svg+xml,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(w)}" height="${Math.round(hh)}"><rect width="100%" height="100%" fill="#fff"/></svg>`);

/** 캔버스를 90° 단위로 돌린 새 캔버스 */
function turned(c, rot) {
  if (!rot) return c;
  const swap = rot === 90 || rot === 270;
  const out = newCanvas(swap ? c.height : c.width, swap ? c.width : c.height);
  const x = out.getContext('2d');
  x.translate(out.width / 2, out.height / 2);
  x.rotate(rot * Math.PI / 180);
  x.drawImage(c, -c.width / 2, -c.height / 2);
  return out;
}

export default {
  help: [
    uiText('PDF를 넣으면 모든 쪽이 작은 그림으로 펼쳐집니다. 여러 파일이나 이미지도 함께 넣을 수 있어요.'),
    uiText('쪽을 눌러 고르고(Shift+누르기: 범위), 끌어서 순서를 바꾸거나 위쪽 단추로 돌리고 지웁니다. 잘못했으면 ‘되돌리기’.'),
    uiText('아래 저장 단추를 눌러 새 PDF로 내려받습니다. 원본 파일은 바뀌지 않습니다.'),
  ],

  async mount(root, ctx) {
    const mode = MODES[ctx.preset && ctx.preset.mode] ? ctx.preset.mode : 'organize';
    const M = MODES[mode];
    const st = { sources: [], items: [], sel: new Set(), anchor: null, undo: [], redo: [], seq: 0, busy: false, dead: false, each: false };
    const cells = new Map();     // 쪽 id → 칸 요소
    const thumbs = new Map();    // "원본:쪽" → Promise<{ url }>
    const urls = [];
    let drag = null;

    const indexOf = id => st.items.findIndex(it => it.id === id);
    const srcOf = it => st.sources[it.src];

    // ── 화면 뼈대 ──────────────────────────────────────────────────────
    const big = dropzone({
      accept: ACCEPTS, multiple: true, title: M.drop,
      hint: uiText('여러 파일을 한꺼번에 넣어도 됩니다. 이미지(JPG·PNG)도 한 쪽으로 넣을 수 있어요.'),
      onFiles: fs => addFiles(fs),
    });
    const tb = (label, ic, fn, title, cls = 'btn btn-sm') => h('button', { type: 'button', class: cls, title: title || label, 'aria-label': title || label, onclick: fn }, ic ? icon(ic) : null, cls.startsWith('icon-btn') ? null : label);
    const needSel = [];          // 고른 쪽이 있어야 켜지는 단추
    const sel = b => (needSel.push(b), b);

    const insertInput = h('input', {
      type: 'file', accept: ACCEPTS, multiple: true, hidden: true,
      onchange: () => { const fs = [...insertInput.files]; insertInput.value = ''; if (fs.length) addFiles(fs, insertPos()); },
    });
    const undoBtn = tb(uiText('되돌리기'), 'undo', () => undo(), uiText('되돌리기 (Ctrl+Z)'), 'icon-btn');
    const redoBtn = tb(uiText('다시 하기'), 'redo', () => redo(), uiText('다시 하기 (Ctrl+Shift+Z)'), 'icon-btn');
    const countEl = h('span', { class: 'count' });
    const sizeBtns = [[uiText('작게'), false], [uiText('크게'), true]].map(([label, on]) =>
      h('button', { type: 'button', class: 'seg-b' + (on ? '' : ' on'), onclick: () => { grid.style.setProperty('--tw', on ? '210px' : '132px'); sizeBtns.forEach((b, i) => b.classList.toggle('on', !!i === on)); } }, label));
    const full = mode === 'organize' || mode === 'extract';
    const rangeBtn = tb(uiText('범위 선택'), null, chooseRange, uiText('범위 선택'));
    let rangeDialog = null;
    const toolbar = h('div', { class: 'toolbar sticky og-toolbar' },
      tb(uiText('전체 선택'), null, () => setSel(st.items.map(it => it.id)), uiText('전체 선택 (Ctrl+A)')),
      sel(tb(uiText('선택 해제'), null, () => setSel([]), uiText('선택 해제 (Esc)'))),
      rangeBtn,
      tb(uiText('홀수'), null, () => setSel(st.items.filter((_, i) => i % 2 === 0).map(it => it.id)), uiText('홀수 번째 쪽 고르기')),
      tb(uiText('짝수'), null, () => setSel(st.items.filter((_, i) => i % 2 === 1).map(it => it.id)), uiText('짝수 번째 쪽 고르기')),
      h('span', { class: 'sep' }),
      sel(tb('', 'rotate', () => rotate(st.sel, -90), uiText('고른 쪽 왼쪽으로 돌리기'), 'icon-btn og-ccw')),
      sel(tb('', 'rotate', () => rotate(st.sel, 90), uiText('고른 쪽 오른쪽으로 돌리기'), 'icon-btn')),
      sel(tb('', 'trash', () => remove(new Set(st.sel)), uiText('고른 쪽 지우기 (Delete)'), 'icon-btn og-danger')),
      full ? [
        h('span', { class: 'sep' }),
        sel(tb('', 'arrowL', () => nudge(-1), uiText('고른 쪽을 앞으로 한 칸'), 'icon-btn')),
        sel(tb('', 'arrowR', () => nudge(1), uiText('고른 쪽을 뒤로 한 칸'), 'icon-btn')),
        h('span', { class: 'sep' }),
        mode === 'organize' ? tb(uiText('빈 쪽'), 'plus', () => addBlank(), uiText('빈 쪽 넣기 (고른 쪽 뒤 · 없으면 맨 끝)')) : null,
        tb(uiText('파일 끼워 넣기'), 'files', () => insertInput.click(), uiText('PDF·이미지 끼워 넣기 (고른 쪽 뒤 · 없으면 맨 끝)')),
        mode === 'organize' ? tb(uiText('순서 뒤집기'), 'sort', () => reverse(), uiText('전체 순서 뒤집기')) : null,
      ] : null,
      h('span', { class: 'sep' }), undoBtn, redoBtn,
      h('span', { class: 'spacer' }),
      h('div', { class: 'seg og-size', role: 'group', 'aria-label': uiText('쪽 그림 크기') }, sizeBtns),
      countEl, insertInput);

    const legend = h('div', { class: 'og-legend', hidden: true });
    const grid = h('div', { class: 'thumbs og-grid og-mode-' + mode, role: 'listbox', 'aria-multiselectable': 'true', 'aria-label': uiText('쪽 목록') });
    const mark = h('div', { class: 'og-ins', hidden: true });
    const emptyNote = h('div', { class: 'empty', hidden: true }, h('h3', null, uiText('쪽이 하나도 없습니다')), h('p', null, uiText('‘되돌리기’를 누르거나 파일을 다시 넣어 주세요.')));
    const wrap = h('div', { class: 'og-wrap' }, grid, mark, emptyNote);

    // 아래 막대: 방식별 단추
    const primary = h('button', { type: 'button', class: 'btn btn-primary btn-lg' });
    const second = mode === 'organize' ? h('button', { type: 'button', class: 'btn', onclick: () => save('picked') }, uiText('선택한 쪽만 저장')) : null;
    if (second) needSel.push(second);
    primary.onclick = () => save(mode === 'extract' ? 'picked' : mode === 'delete' ? 'rest' : 'all');
    let footLeft = null;
    if (mode === 'rotate') {
      footLeft = h('div', { class: 'row' },
        tb(uiText('모두 왼쪽으로'), 'rotate', () => rotate(null, -90), uiText('모든 쪽을 왼쪽으로 90° 돌리기'), 'btn btn-sm og-ccw'),
        tb(uiText('모두 오른쪽으로'), 'rotate', () => rotate(null, 90), uiText('모든 쪽을 오른쪽으로 90° 돌리기')),
        tb(uiText('모두 180°'), 'sort', () => rotate(null, 180), uiText('모든 쪽을 거꾸로 뒤집기')));
    } else if (mode === 'extract') {
      const box = h('input', { type: 'checkbox', onchange: () => { st.each = box.checked; updateBars(); } });
      footLeft = h('label', { class: 'field field-check og-each' }, box, h('span', { class: 'switch' }), h('span', { class: 'check-lab' }, uiText('쪽마다 따로 저장')));
    }
    const foot = h('div', { class: 'og-foot' }, footLeft, h('span', { class: 'grow' }),
      h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => reset() }, uiText('처음부터 다시')), second, primary);

    const work = h('div', { class: 'og-work' }, h('p', { class: 'og-hint' }, icon('info'), M.hint), toolbar, legend, wrap, foot);
    const stage = h('div', { class: 'og-root' }, big);
    root.append(stage);

    // ── 썸네일: 화면에 가까운 칸만, 한 번에 하나씩 그립니다 ────────────
    const io = new IntersectionObserver(es => {
      for (const e of es) { e.target._near = e.isIntersecting; if (e.isIntersecting) want(e.target); }
    }, { rootMargin: '700px 0px' });

    async function imagePage(s, maxSide) {       // 이미지 원본 → A4 한 쪽 모습
      const c = await fileToCanvas(s.file, { maxSide });
      const [pw, ph] = s.land ? [PAPER.A4[1], PAPER.A4[0]] : PAPER.A4;
      const k = maxSide / Math.max(pw, ph);
      const out = newCanvas(Math.round(pw * k), Math.round(ph * k));
      const x = out.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, out.width, out.height);
      const f = Math.min(out.width / c.width, out.height / c.height);
      x.drawImage(c, (out.width - c.width * f) / 2, (out.height - c.height * f) / 2, c.width * f, c.height * f);
      c.width = c.height = 0;
      return out;
    }

    function thumb(src, page) {
      const key = src + ':' + page;
      if (!thumbs.has(key)) {
        thumbs.set(key, (async () => {
          const s = st.sources[src];
          const c = s.image ? await imagePage(s, 420) : await renderPage(s.doc, page + 1, { width: 320 });
          const blob = await canvasBlob(c, 'image/jpeg', 0.82);
          c.width = c.height = 0;
          const url = URL.createObjectURL(blob);
          urls.push(url);
          return { url };
        })());
      }
      return thumbs.get(key);
    }

    function want(cell) {
      const it = cell._item;
      if (!it || it.blank || cell._pic || cell._wait) return;
      cell._wait = true;
      queue(async () => {
        cell._wait = false;
        if (st.dead || !cell._near || !cell.isConnected || cell._pic) return;
        try { const t = await thumb(it.src, it.page); if (!st.dead && !cell._pic) setPic(cell, t.url); } catch { /* 못 그린 쪽은 빈칸 */ }
      });
    }

    function setPic(cell, url) {
      cell._pic = h('img', { src: url, alt: '', draggable: false, decoding: 'async' });
      fill(cell._box, cell._pic);
      applyRot(cell);
    }
    function applyRot(cell) {
      cell.classList.toggle('og-side', cell._rot === 90 || cell._rot === 270);
      if (cell._pic) cell._pic.style.transform = cell._deg % 360 ? `rotate(${cell._deg}deg)` : '';
    }

    function makeCell(it) {
      const box = h('div', { class: 'thumb-img' });
      const no = h('span', { class: 'thumb-no' });
      const org = h('span', { class: 'og-org' });
      const act = (name, label, ic, cls = '') => h('button', { type: 'button', class: 'og-act ' + cls, title: label, 'aria-label': label, dataset: { act: name } }, icon(ic));
      const cell = h('div', { class: 'thumb og-cell', tabIndex: 0, draggable: true, role: 'option', dataset: { id: it.id } },
        box, h('div', { class: 'og-meta' }, no, org),
        h('span', { class: 'thumb-check' }, icon(mode === 'delete' ? 'close' : 'check')),
        act('zoom', uiText('크게 보기'), 'zoomIn', 'og-zoom'),
        h('div', { class: 'og-acts' },
          act('left', uiText('왼쪽으로 돌리기'), 'rotate', 'og-ccw'), act('right', uiText('오른쪽으로 돌리기'), 'rotate'),
          act('dup', uiText('복제'), 'copy'), act('del', uiText('지우기'), 'trash', 'og-danger')));
      Object.assign(cell, { _box: box, _no: no, _org: org, _rot: it.rot, _deg: it.rot, _pic: null, _near: false, _wait: false, _item: it });
      if (it.blank) setPic(cell, blankUrl(it.blank));
      return cell;
    }

    // ── 그리기 ─────────────────────────────────────────────────────────
    function render() {
      const multi = st.sources.length > 1;
      const live = new Set(st.items.map(it => it.id));
      for (const [id, cell] of cells) if (!live.has(id)) { io.unobserve(cell); cell.remove(); cells.delete(id); }
      st.items.forEach((it, i) => {
        let cell = cells.get(it.id);
        if (!cell) { cell = makeCell(it); cells.set(it.id, cell); io.observe(cell); }
        cell._item = it;
        if (grid.children[i] !== cell) grid.insertBefore(cell, grid.children[i] || null);
        cell._no.textContent = String(i + 1);
        const org = it.blank ? uiText('빈 쪽') : multi ? `${letter(it.src)}·${it.page + 1}` : it.page !== i ? uiText`원본 ${it.page + 1}` : '';
        if (cell._org.textContent !== org) cell._org.textContent = org;
        cell._org.style.color = multi && !it.blank ? SRC_COLORS[it.src % SRC_COLORS.length] : '';
        cell._org.title = it.blank ? '' : uiText`${srcOf(it).file.name} · ${it.page + 1}쪽`;
        if (cell._rot !== it.rot) {
          cell._deg += ((it.rot - cell._rot + 540) % 360) - 180;   // 가까운 방향으로 돌아가게
          cell._rot = it.rot;
          applyRot(cell);
        }
      });
      for (const id of [...st.sel]) if (!live.has(id)) st.sel.delete(id);
      legend.hidden = !multi;
      if (multi) {
        fill(legend, st.sources.map((s, i) => {
          const n = st.items.filter(it => it.src === i && !it.blank).length;
          return h('span', { class: 'og-src' + (n ? '' : ' off'), title: s.file.name },
            h('b', { style: { background: SRC_COLORS[i % SRC_COLORS.length] } }, letter(i)), h('span', { class: 'og-src-name' }, s.file.name), h('i', null, uiText`${n}쪽`));
        }));
      }
      emptyNote.hidden = st.items.length > 0;
      paintSel();
    }

    function paintSel() {
      for (const [id, cell] of cells) { const on = st.sel.has(id); cell.classList.toggle('sel', on); cell.setAttribute('aria-selected', String(on)); }
      updateBars();
    }

    function updateBars() {
      const n = st.sel.size, total = st.items.length;
      countEl.textContent = uiText`선택 ${n} / 전체 ${total}쪽`;
      needSel.forEach(b => { b.disabled = !n; });
      rangeBtn.disabled = !total;
      undoBtn.disabled = !st.undo.length;
      redoBtn.disabled = !st.redo.length;
      if (mode === 'extract') { primary.textContent = n ? uiText`선택한 ${n}쪽${st.each ? uiText('을 따로따로') : uiText('만')} 저장` : uiText('선택한 쪽만 저장'); primary.disabled = !n; }
      else if (mode === 'delete') { primary.textContent = n ? uiText`선택한 ${n}쪽 지우고 저장` : uiText('선택한 쪽 지우고 저장'); primary.disabled = !n && !st.undo.length; }
      else { primary.textContent = uiText('저장하기'); primary.disabled = !total; }
    }

    function setSel(ids) { st.sel = new Set(ids); st.anchor = null; paintSel(); }

    async function chooseRange() {
      if (st.busy || rangeDialog) return;
      const total = st.items.length;
      const input = h('textarea', { class: 'inp', rows: 2, spellcheck: false,
        'aria-label': uiText('쪽 범위'), 'aria-describedby': 'og-range-info og-range-preview',
        placeholder: uiText('예: 1-3, 5, 8-') });
      const preview = h('p', { class: 'hint', id: 'og-range-preview', role: 'status' });
      const info = h('p', { id: 'og-range-info' },
        uiText`현재 목록의 1~${total}쪽에서 고릅니다. 적용하면 기존 선택을 바꾸고 목록 순서는 유지합니다.`);
      const dialog = rangeDialog = modal({
        title: uiText('쪽 범위 선택'),
        body: h('div', { class: 'field' }, info, input, preview),
        actions: [{ label: uiText('취소'), value: false }, { label: uiText('선택 적용'), value: true, primary: true }],
      });
      const apply = dialog.box.querySelector('.btn-primary');
      let ids;
      function update() {
        ids = [];
        try {
          // 붙여 넣은 끝 번호가 잘리지 않도록 maxlength 대신 전체 입력을 검사합니다.
          if (input.value.length > 512) throw new UserError(uiText('쪽 범위를 512자 이내로 입력하세요.'));
          const indices = [...new Set(parsePages(input.value, total, { strict: true }))].sort((a, b) => a - b);
          ids = indices.map(i => st.items[i].id);
          const pages = formatPages(indices);
          preview.textContent = pages.length > 80 ? uiText`총 ${ids.length}쪽 선택` : uiText`선택할 쪽 ${pages} · 총 ${ids.length}쪽`;
        } catch (err) {
          preview.textContent = describeError(err);
        }
        apply.disabled = !ids.length;
        input.setAttribute('aria-invalid', String(!!input.value.trim() && apply.disabled));
      }
      input.addEventListener('input', update);
      input.addEventListener('keydown', e => {
        if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        if (!apply.disabled) apply.click();
      });
      update();
      const confirmed = await dialog;
      rangeDialog = null;
      if (st.dead) return;
      if (confirmed && ids.length) setSel(ids);
      rangeBtn.focus({ preventScroll: true });
    }

    // ── 바꾸기(되돌릴 수 있게) ─────────────────────────────────────────
    const snap = () => st.items.map(it => ({ ...it }));
    function pushHistory() { st.undo.push(snap()); if (st.undo.length > 100) st.undo.shift(); st.redo.length = 0; }
    function change(fn) { pushHistory(); fn(); render(); }
    function undo() { if (!st.undo.length || st.busy) return; st.redo.push(snap()); st.items = st.undo.pop(); render(); }
    function redo() { if (!st.redo.length || st.busy) return; st.undo.push(snap()); st.items = st.redo.pop(); render(); }

    /** ids 가 null 이면 모든 쪽 */
    function rotate(ids, d) {
      if (ids && !ids.size) return;
      change(() => { for (const it of st.items) if (!ids || ids.has(it.id)) it.rot = norm(it.rot + d); });
    }
    function remove(ids) { if (ids.size) change(() => { st.items = st.items.filter(it => !ids.has(it.id)); }); }
    function duplicate(id) { const i = indexOf(id); if (i >= 0) change(() => { st.items.splice(i + 1, 0, { ...st.items[i], id: ++st.seq }); }); }
    function reverse() { if (st.items.length > 1) change(() => { st.items.reverse(); }); }
    function nudge(d) {
      const a = st.items, on = it => st.sel.has(it.id);
      const next = [...a];
      // 한 칸씩 자리 바꾸기(끝에 닿은 쪽은 그대로)
      if (d < 0) { for (let i = 1; i < next.length; i++) if (on(next[i]) && !on(next[i - 1])) [next[i - 1], next[i]] = [next[i], next[i - 1]]; }
      else { for (let i = next.length - 2; i >= 0; i--) if (on(next[i]) && !on(next[i + 1])) [next[i + 1], next[i]] = [next[i], next[i + 1]]; }
      if (next.some((it, i) => it !== a[i])) change(() => { st.items = next; });
    }
    function insertPos() {
      let last = -1;
      st.items.forEach((it, i) => { if (st.sel.has(it.id)) last = i; });
      return last < 0 ? st.items.length : last + 1;
    }

    /** 쪽이 보이는 크기(pt) */
    async function sizeOf(it) {
      let w, hh;
      if (it.blank) ({ w, h: hh } = it.blank);
      else if (srcOf(it).image) [w, hh] = srcOf(it).land ? [PAPER.A4[1], PAPER.A4[0]] : PAPER.A4;
      else { const p = await srcOf(it).doc.getPage(it.page + 1); const vp = p.getViewport({ scale: 1 }); w = vp.width; hh = vp.height; }
      return it.rot === 90 || it.rot === 270 ? { w: hh, h: w } : { w, h: hh };
    }
    async function addBlank() {
      const at = insertPos();
      const near = st.items[at - 1] || st.items[at];
      let size = { w: PAPER.A4[0], h: PAPER.A4[1] };
      try { if (near) size = await sizeOf(near); } catch { /* 크기를 모르면 A4 */ }
      change(() => { st.items.splice(at, 0, { id: ++st.seq, src: -1, page: 0, rot: 0, blank: size }); });
    }

    // ── 파일 넣기 ──────────────────────────────────────────────────────
    async function addSource(file) {
      if (isPdfFile(file)) {
        const doc = await openDoc(file);
        st.sources.push({ file, doc, n: doc.numPages });
      } else {
        const c = await fileToCanvas(file, { maxSide: 64 });
        st.sources.push({ file, image: true, n: 1, land: c.width > c.height });
      }
      return st.sources.length - 1;
    }

    async function addFiles(files, at = null) {
      files = filterAccept(files, ACCEPTS);
      if (!files.length) return toast(uiText('PDF나 이미지 파일을 넣어 주세요.'), 'warn');
      if (st.busy) return;
      st.busy = true;
      work.classList.add('og-busy');
      const added = [];
      const load = async () => {
        for (const f of files) {
          try {
            const s = await addSource(f);
            for (let p = 0; p < st.sources[s].n; p++) added.push({ id: ++st.seq, src: s, page: p, rot: 0 });
          } catch (e) { console.error(e); toast(`“${f.name}” — ${describeError(e)}`, 'error', 6000); }
        }
      };
      try {
        if (st.items.length) await load();
        else await withProgress(root, load, uiText('파일을 여는 중…'));
      } finally { st.busy = false; work.classList.remove('og-busy'); }
      if (st.dead || !added.length) return;
      const first = !st.items.length && !st.undo.length;
      if (!first) pushHistory();
      st.items.splice(at == null ? st.items.length : Math.min(at, st.items.length), 0, ...added);
      if (!work.isConnected) fill(stage, work);
      render();
      if (!first) toast(uiText`${added.length}쪽을 넣었습니다.`, 'ok');
    }

    function reset() {
      st.sources.forEach(s => s.doc && s.doc.destroy());
      urls.splice(0).forEach(u => URL.revokeObjectURL(u));
      thumbs.clear();
      for (const cell of cells.values()) { io.unobserve(cell); cell.remove(); }
      cells.clear();
      Object.assign(st, { sources: [], items: [], sel: new Set(), anchor: null, undo: [], redo: [], busy: false });
      fill(root, stage);
      fill(stage, big);
    }

    // ── 누르기·끌기 ────────────────────────────────────────────────────
    function toggle(id, shift) {
      const i = indexOf(id), j = st.anchor == null ? -1 : indexOf(st.anchor);
      if (shift && j >= 0) { for (let k = Math.min(i, j); k <= Math.max(i, j); k++) st.sel.add(st.items[k].id); }
      else { st.sel.has(id) ? st.sel.delete(id) : st.sel.add(id); st.anchor = id; }
      paintSel();
    }
    grid.addEventListener('click', e => {
      const cell = e.target.closest('.og-cell');
      if (!cell) return;
      const id = +cell.dataset.id;
      const a = e.target.closest('[data-act]');
      if (!a) return toggle(id, e.shiftKey);
      const act = a.dataset.act;
      if (act === 'left') rotate(new Set([id]), -90);
      else if (act === 'right') rotate(new Set([id]), 90);
      else if (act === 'dup') duplicate(id);
      else if (act === 'del') remove(new Set([id]));
      else if (act === 'zoom') zoom(id);
    });
    grid.addEventListener('dblclick', e => {
      const cell = e.target.closest('.og-cell');
      if (cell && !e.target.closest('[data-act]')) zoom(+cell.dataset.id);
    });
    grid.addEventListener('keydown', e => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('og-cell')) { e.preventDefault(); toggle(+e.target.dataset.id, e.shiftKey); }
    });

    let dragImg = null;
    function endDrag() {
      if (!drag) return;
      for (const id of drag.ids) { const c = cells.get(id); if (c) c.classList.remove('og-drag'); }
      drag = null;
      mark.hidden = true;
      if (dragImg) { dragImg.remove(); dragImg = null; }
    }
    function placeMark(cell, after) {
      mark.style.left = cell.offsetLeft + (after ? cell.offsetWidth + 5 : -9) + 'px';
      mark.style.top = cell.offsetTop + 'px';
      mark.style.height = cell.offsetHeight + 'px';
      mark.hidden = false;
    }
    grid.addEventListener('dragstart', e => {
      const cell = e.target.closest && e.target.closest('.og-cell');
      if (!cell || st.busy) return e.preventDefault();
      const id = +cell.dataset.id;
      const ids = st.sel.has(id) ? new Set(st.sel) : new Set([id]);   // 고른 쪽을 끌면 고른 쪽 모두 함께
      drag = { ids, at: null };
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', '');
      if (ids.size > 1) {
        dragImg = h('div', { class: 'og-dragimg' }, uiText`${ids.size}쪽 옮기기`);
        document.body.append(dragImg);
        e.dataTransfer.setDragImage(dragImg, 16, 16);
      }
      requestAnimationFrame(() => { if (drag) for (const i of ids) { const c = cells.get(i); if (c) c.classList.add('og-drag'); } });
    });
    wrap.addEventListener('dragover', e => {
      if (!drag) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const cell = e.target.closest && e.target.closest('.og-cell');
      if (cell) {
        const r = cell.getBoundingClientRect();
        const after = e.clientX > r.left + r.width / 2;
        drag.at = indexOf(+cell.dataset.id) + (after ? 1 : 0);
        placeMark(cell, after);
      } else if (st.items.length) {
        const last = cells.get(st.items[st.items.length - 1].id);
        const r = last.getBoundingClientRect();
        if (e.clientY > r.bottom || (e.clientY > r.top && e.clientX > r.right)) { drag.at = st.items.length; placeMark(last, true); }
      }
    });
    wrap.addEventListener('drop', e => {
      if (!drag) return;
      e.preventDefault(); e.stopPropagation();
      const { ids, at } = drag;
      endDrag();
      if (at == null) return;
      const moving = st.items.filter(it => ids.has(it.id));
      const rest = st.items.filter(it => !ids.has(it.id));
      const before = st.items.slice(0, at).filter(it => !ids.has(it.id)).length;
      const next = [...rest.slice(0, before), ...moving, ...rest.slice(before)];
      if (next.some((it, i) => it !== st.items[i])) change(() => { st.items = next; });
    });
    grid.addEventListener('dragend', endDrag);

    // 파일을 화면에 끌어다 놓으면 끼워 넣기
    root.addEventListener('dragover', e => { if (!drag && work.isConnected && e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
    root.addEventListener('drop', e => {
      if (drag || !work.isConnected || !e.dataTransfer || !e.dataTransfer.files.length) return;
      e.preventDefault();
      addFiles([...e.dataTransfer.files], insertPos());
    });

    const onKey = e => {
      if (!work.isConnected || st.busy || document.querySelector('.modal-back')) return;
      const t = e.target;
      if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
      const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if (mod && k === 'y') { e.preventDefault(); redo(); }
      else if (mod && k === 'a') { e.preventDefault(); setSel(st.items.map(it => it.id)); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && st.sel.size) { e.preventDefault(); remove(new Set(st.sel)); }
      else if (e.key === 'Escape' && st.sel.size) setSel([]);
    };
    document.addEventListener('keydown', onKey);
    ctx.onCleanup(() => {
      document.removeEventListener('keydown', onKey);
      st.dead = true;
      rangeDialog?.close(null);
      io.disconnect();
      st.sources.forEach(s => s.doc && s.doc.destroy());
      urls.forEach(u => URL.revokeObjectURL(u));
    });

    // ── 크게 보기 ──────────────────────────────────────────────────────
    async function bigCanvas(it) {
      if (it.blank) {
        const k = 900 / Math.max(it.blank.w, it.blank.h);
        const c = newCanvas(Math.round(it.blank.w * k), Math.round(it.blank.h * k));
        const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
        return turned(c, it.rot);
      }
      const s = srcOf(it);
      if (s.image) return turned(await imagePage(s, 1400), it.rot);
      const p = await s.doc.getPage(it.page + 1);
      return renderPage(s.doc, it.page + 1, { scale: 1.6, rotation: norm(p.rotate + it.rot) });
    }
    function zoom(id) {
      let i = indexOf(id), seq = 0;
      if (i < 0) return;
      const view = h('div', { class: 'og-zoom-stage' });
      const cap = h('span', { class: 'og-zoom-cap' });
      const prev = h('button', { type: 'button', class: 'icon-btn', 'aria-label': uiText('앞 쪽'), onclick: () => { i--; show(); } }, icon('arrowL'));
      const next = h('button', { type: 'button', class: 'icon-btn', 'aria-label': uiText('다음 쪽'), onclick: () => { i++; show(); } }, icon('arrowR'));
      async function show() {
        const it = st.items[i], my = ++seq;
        cap.textContent = uiText`${i + 1} / ${st.items.length}쪽` + (it.blank ? uiText(' · 빈 쪽') : st.sources.length > 1 ? ` · ${srcOf(it).file.name}` : '');
        prev.disabled = i === 0; next.disabled = i === st.items.length - 1;
        fill(view, h('div', { class: 'spinner' }));
        try { const c = await bigCanvas(it); if (my === seq) fill(view, c); }
        catch (e) { if (my === seq) fill(view, h('p', { class: 'muted' }, describeError(e))); }
      }
      modal({ title: uiText('크게 보기'), wide: true, actions: [], body: h('div', { class: 'og-zoom' }, h('div', { class: 'og-zoom-nav' }, prev, cap, next), view) });
      show();
    }

    // ── 저장 ───────────────────────────────────────────────────────────
    const degOf = (page, rot) => window.PDFLib.degrees(norm(page.getRotation().angle + rot));

    /** 쪽 목록으로 새 PDF 를 만듭니다. */
    async function build(list, progress = () => {}, { outline = true } = {}) {
      if (!list.length) throw new UserError(uiText('저장할 쪽이 없습니다.'));
      // 한 파일의 모든 쪽이 제자리에 있으면(돌리기만 했으면) 원본을 그대로 고칩니다 — 책갈피·입력 칸이 그대로 남습니다.
      const s0 = st.sources[list[0].src];
      if (s0 && !s0.image && list.length === s0.n && list.every((it, i) => !it.blank && it.src === list[0].src && it.page === i)) {
        const doc = await loadPdf(s0.file);
        const pages = doc.getPages();
        if (pages.length === list.length) {
          list.forEach((it, i) => { if (it.rot) pages[i].setRotation(degOf(pages[i], it.rot)); });
          progress(0.9, uiText('저장 중'));
          return savePdf(doc);
        }
      }
      const out = await newPdf();
      // 1) 원본별로 필요한 쪽을 한 번에 복사합니다(글꼴·그림이 겹쳐 들어가지 않게). 같은 쪽을 여러 번 쓰면 번째마다 따로.
      const bySrc = new Map();
      for (const it of list) {
        if (it.blank || srcOf(it).image) continue;
        let batches = bySrc.get(it.src);
        if (!batches) bySrc.set(it.src, batches = []);
        let k = 0;
        while (batches[k] && batches[k].pages.has(it.page)) k++;
        if (!batches[k]) batches[k] = { pages: new Set(), items: [] };
        batches[k].pages.add(it.page);
        batches[k].items.push(it);
      }
      const copies = new Map();
      let n = 0;
      for (const [src, batches] of bySrc) {
        progress(n / list.length * 0.7, uiText`“${st.sources[src].file.name}” 읽는 중`);
        const doc = await loadPdf(st.sources[src].file);
        for (const b of batches) {
          const pages = await out.copyPages(doc, b.items.map(it => it.page));
          b.items.forEach((it, i) => copies.set(it, pages[i]));
          n += b.items.length;
          progress(n / list.length * 0.7);
          await tick();
        }
        if (bySrc.size === 1) {   // 한 파일에서 나온 결과면 제목·지은이를 이어받습니다.
          try { const t = doc.getTitle(), a = doc.getAuthor(); if (t) out.setTitle(t); if (a) out.setAuthor(a); } catch { /* 정보가 깨진 파일 */ }
        }
      }
      // 2) 순서대로 붙이기
      const imgs = new Map();
      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        let page;
        if (it.blank) page = out.addPage([it.blank.w, it.blank.h]);
        else if (srcOf(it).image) {
          let e = imgs.get(it.src);
          if (!e) {
            const c = await fileToCanvas(srcOf(it).file, { maxSide: 3000 });
            e = { w: c.width, h: c.height, img: await embedCanvas(out, c, hasAlpha(c) ? { format: 'png' } : { format: 'jpeg', quality: 0.9 }) };
            c.width = c.height = 0;
            imgs.set(it.src, e);
          }
          const [pw, ph] = e.w > e.h ? [PAPER.A4[1], PAPER.A4[0]] : PAPER.A4;
          const k = Math.min(pw / e.w, ph / e.h);
          page = out.addPage([pw, ph]);
          page.drawImage(e.img, { x: (pw - e.w * k) / 2, y: (ph - e.h * k) / 2, width: e.w * k, height: e.h * k });
        } else page = out.addPage(copies.get(it));
        if (it.rot) page.setRotation(degOf(page, it.rot));
        if (i % 50 === 49) { progress(0.7 + i / list.length * 0.2); await tick(); }
      }
      // 3) 책갈피: 남아 있는 쪽을 가리키는 것만 새 위치로 옮깁니다.
      if (outline) {
        try {
          const pos = new Map();
          list.forEach((it, i) => { const k = it.src + ':' + it.page; if (!it.blank && !pos.has(k)) pos.set(k, i); });
          const tree = [];
          for (const [src] of bySrc) {
            const s = st.sources[src];
            if (!s.outline) s.outline = await readOutline(s.doc);
            const walk = nodes => nodes.flatMap(nd => {
              const kids = walk(nd.children || []);
              let p = pos.get(src + ':' + nd.page);
              if (p == null) { if (!kids.length) return []; p = kids[0].page; }
              return [{ title: nd.title, page: p, children: kids }];
            });
            tree.push(...walk(s.outline));
          }
          if (tree.length) setOutline(out, tree);
        } catch (e) { console.warn(uiText('책갈피를 옮기지 못했습니다.'), e); }
      }
      progress(0.92, uiText('저장 중'));
      return savePdf(out);
    }

    async function save(kind) {
      if (st.busy) return;
      const picked = st.items.filter(it => st.sel.has(it.id));
      const list = kind === 'picked' ? picked : kind === 'rest' ? st.items.filter(it => !st.sel.has(it.id)) : st.items;
      if (kind === 'picked' && !list.length) return toast(uiText('먼저 저장할 쪽을 골라 주세요.'), 'warn');
      if (kind === 'rest' && !list.length) return toast(uiText('모든 쪽을 지울 수는 없습니다. 적어도 한 쪽은 남겨 주세요.'), 'warn');
      if (!list.length) return toast(uiText('저장할 쪽이 없습니다.'), 'warn');
      const firstSrc = (list.find(it => !it.blank) || st.items.find(it => !it.blank) || { src: 0 }).src;
      const base = baseName(st.sources[firstSrc] ? st.sources[firstSrc].file.name : uiText('문서'));
      const suffix = kind === 'picked' ? MODES.extract.suffix : M.suffix;
      const scrollY = window.scrollY;
      const back = () => { fill(root, stage); window.scrollTo(0, scrollY); };
      st.busy = true;
      const p = progressBox(uiText('PDF를 만드는 중…'));
      fill(root, h('div', { class: 'panel' }, p.el));
      p.set(null);
      const progress = (f, m) => p.set(f, m);
      try {
        let outputs;
        if (kind === 'picked' && st.each && mode === 'extract' && list.length > 1) {
          outputs = [];
          for (let i = 0; i < list.length; i++) {
            progress(i / list.length, uiText`${i + 1} / ${list.length}쪽 저장 중`);
            const no = indexOf(list[i].id) + 1;
            outputs.push({ name: uiText`${base}_${padNum(no, st.items.length)}쪽.pdf`, bytes: await build([list[i]], undefined, { outline: false }) });
            await tick();
          }
        } else outputs = { name: `${base}_${suffix}.pdf`, bytes: await build(list, progress), note: uiText`${list.length}쪽` };
        showResult(root, { outputs, inputs: st.sources.map(s => s.file), ctx, onBack: back, onReset: reset });
        window.scrollTo(0, 0);
        if (ctx.done) ctx.done();
      } catch (e) {
        console.error(e);
        back();
        toast(describeError(e), 'error', 6000);
      } finally { st.busy = false; }
    }

    updateBars();
    if (ctx.initialFiles && ctx.initialFiles.length) await addFiles(ctx.initialFiles);
  },
};
