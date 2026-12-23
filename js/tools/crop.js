import { uiText } from '../lang.js';
// PDF 자르기 — 여백을 잘라내거나 한 영역만 남기기
import { ACCEPT, baseName, describeError, UserError, tick } from '../core/files.js';
import { h, fill, icon, toast, clamp, debounce } from '../core/dom.js';
import { openDoc, renderPage, loadPdf, savePdf, parsePages, viewInfo, viewRectToUser, toMm, mm } from '../core/pdf.js';
import { dropzone, withProgress, showResult } from '../core/ui.js';
import { boxEditor } from '../core/boxes.js';

export function cropTargets(range, total) {
  if (!range.trim()) throw new UserError(uiText('적용할 쪽 범위를 적어 주세요. 예: 2-5, 8'));
  return [...new Set(parsePages(range, total, { strict: true }))].sort((a, b) => a - b);
}

/** 낮은 해상도로 그려 흰색이 아닌 부분의 범위를 찾습니다. → { x, y, w, h } (0~1) | null(빈 쪽) */
async function contentBox(doc, n) {
  const c = await renderPage(doc, n, { width: 300 });
  const { width: W, height: H } = c;
  const d = c.getContext('2d').getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) {
    for (let x = 0, i = y * W * 4; x < W; x++, i += 4) {
      if (d[i] < 242 || d[i + 1] < 242 || d[i + 2] < 242) {
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  const pt = c._pt;
  c.width = c.height = 0;
  if (x1 < 0) return null;
  return { x: x0 / W, y: y0 / H, w: (x1 + 1 - x0) / W, h: (y1 + 1 - y0) / H, pw: pt.width, ph: pt.height };
}

/** 상자를 pad(pt)만큼 넓힙니다. */
function padded(b, pad) {
  const px = pad / b.pw, py = pad / b.ph;
  const x = Math.max(0, b.x - px), y = Math.max(0, b.y - py);
  return { x, y, w: Math.min(1, b.x + b.w + px) - x, h: Math.min(1, b.y + b.h + py) - y };
}

export default {
  help: [
    uiText('PDF를 넣고, 쪽 그림 위에서 남길 영역을 끌어서 지정합니다. ‘흰 여백 자동으로 찾기’를 눌러도 됩니다.'),
    uiText('상자의 모서리를 끌어 다듬거나 오른쪽에 잘라낼 여백(mm)을 직접 적습니다.'),
    uiText('적용할 쪽을 고르고 ‘자르기’를 누릅니다.'),
  ],

  async mount(root, ctx) {
    const st = { file: null, doc: null, n: 1, box: null, each: null, pt: { width: 595, height: 842 }, seq: 0, dead: false, apply: 'all', autoMode: 'common' };
    const big = dropzone({ accept: ACCEPT.pdf, title: uiText('자를 PDF를 골라 주세요'), onFiles: fs => open(fs[0]) });
    const stage = h('div', { class: 'og-crop' }, big);
    root.append(stage);

    const total = () => st.doc.numPages;
    /** 지금 쪽에 적용되는 상자 */
    const curBox = () => (st.each ? st.each.get(st.n - 1) || null : st.box);
    function setBox(b) { if (st.each) { b ? st.each.set(st.n - 1, b) : st.each.delete(st.n - 1); } else st.box = b; }

    const boxStage = h('div', { class: 'box-stage og-crop-stage' });
    const tip = h('div', { class: 'og-crop-tip' }, uiText('남길 영역을 끌어서 지정하세요'));
    let ed = null;
    const pageInp = h('input', { class: 'inp og-crop-pg', type: 'number', min: 1, 'aria-label': uiText('쪽'), oninput: () => { const v = parseInt(pageInp.value, 10); if (v) go(v, false); } });
    const pageTotal = h('span', { class: 'muted small' });
    const prevBtn = h('button', { type: 'button', class: 'icon-btn', 'aria-label': uiText('앞 쪽'), onclick: () => go(st.n - 1) }, icon('arrowL'));
    const nextBtn = h('button', { type: 'button', class: 'icon-btn', 'aria-label': uiText('다음 쪽'), onclick: () => go(st.n + 1) }, icon('arrowR'));
    const modeNote = h('span', { class: 'chip og-crop-mode', hidden: true }, uiText('쪽마다 다른 영역'));

    // 여백 입력 칸(mm) — 상자와 서로 맞춰집니다.
    const sides = [['top', uiText('위')], ['bottom', uiText('아래')], ['left', uiText('왼쪽')], ['right', uiText('오른쪽')]];
    const mIn = {};
    const sizeOut = h('div', { class: 'og-crop-size' });
    const marginGrid = h('div', { class: 'og-crop-margins' }, sides.map(([k, label]) => {
      mIn[k] = h('input', { class: 'inp', type: 'number', min: 0, step: 1, value: 0, 'aria-label': label + uiText(' 여백'), oninput: () => fromInputs() });
      return h('label', { class: 'og-crop-m' }, h('span', null, label), h('div', { class: 'inp-unit' }, mIn[k], h('span', null, 'mm')));
    }));
    const runBtn = h('button', { type: 'button', class: 'btn btn-primary btn-lg btn-block', onclick: () => run() }, uiText('자르기'));
    const rangeInp = h('input', { class: 'inp', type: 'text', placeholder: uiText('예: 2-5, 8  ·  홀수  ·  짝수'), hidden: true, autocomplete: 'off', spellcheck: false });
    const seg = (choices, get, set) => {
      const btns = choices.map(([v, l]) => h('button', { type: 'button', class: 'seg-b' + (get() === v ? ' on' : ''), onclick: () => { set(v); btns.forEach((b, i) => b.classList.toggle('on', choices[i][0] === v)); } }, l));
      return h('div', { class: 'seg', role: 'group' }, btns);
    };
    const padInp = h('input', { class: 'inp', type: 'number', min: 0, max: 50, step: 1, value: 3, 'aria-label': uiText('남길 여유') });

    const work = h('div', { class: 'work' },
      h('div', { class: 'work-main' },
        h('div', { class: 'panel og-crop-panel' },
          h('div', { class: 'og-crop-nav' }, prevBtn, pageInp, pageTotal, nextBtn, h('span', { class: 'grow' }), modeNote,
            h('button', { type: 'button', class: 'btn btn-sm', onclick: () => resetBox() }, icon('undo'), uiText('초기화'))),
          h('div', { class: 'og-crop-view' }, boxStage, tip))),
      h('aside', { class: 'work-side' },
        h('div', { class: 'panel' },
          h('div', { class: 'form' },
            h('div', { class: 'field' }, h('div', { class: 'lab' }, uiText('흰 여백 자동으로 찾기')),
              seg([['common', uiText('전체 공통')], ['each', uiText('쪽마다 따로')]], () => st.autoMode, v => { st.autoMode = v; }),
              h('div', { class: 'og-crop-auto' }, h('div', { class: 'inp-unit' }, h('span', null, uiText('여유')), padInp, h('span', null, 'mm')),
                h('button', { type: 'button', class: 'btn', onclick: () => auto() }, icon('spark'), uiText('자동으로 찾기'))),
              h('p', { class: 'hint' }, uiText('‘전체 공통’은 모든 쪽의 내용이 다 들어가는 한 영역을, ‘쪽마다 따로’는 쪽마다 딱 맞는 영역을 찾습니다.'))),
            h('div', { class: 'field' }, h('div', { class: 'lab' }, uiText('잘라낼 여백')), marginGrid, sizeOut),
            h('div', { class: 'field' }, h('div', { class: 'lab' }, uiText('적용할 쪽')),
              seg([['all', uiText('모든 쪽')], ['cur', uiText('지금 쪽만')], ['range', uiText('범위 지정')]], () => st.apply, v => { st.apply = v; rangeInp.hidden = v !== 'range'; }),
              rangeInp)),
          h('p', { class: 'note' }, uiText('보이는 영역만 줄입니다. 잘라낸 부분의 내용은 파일 안에 남아 있으니, 완전히 지우려면 ‘개인정보 가리기’를 쓰세요.')),
          runBtn,
          dropzone({ accept: ACCEPT.pdf, title: uiText('다른 파일로 바꾸기'), compact: true, onFiles: fs => open(fs[0]) }))));

    // ── 상자 ↔ 여백 칸 ─────────────────────────────────────────────────
    function syncInputs() {
      const b = curBox();
      const W = toMm(st.pt.width), H = toMm(st.pt.height);
      const v = b ? { top: b.y * H, bottom: (1 - b.y - b.h) * H, left: b.x * W, right: (1 - b.x - b.w) * W } : { top: 0, bottom: 0, left: 0, right: 0 };
      for (const k in mIn) if (document.activeElement !== mIn[k]) mIn[k].value = Math.round(v[k] * 10) / 10;
      const w = b ? b.w * W : W, hh = b ? b.h * H : H;
      sizeOut.textContent = b ? uiText`남는 크기 ${Math.round(w)} × ${Math.round(hh)} mm  (원래 ${Math.round(W)} × ${Math.round(H)} mm)` : uiText`지금 크기 ${Math.round(W)} × ${Math.round(H)} mm`;
      tip.hidden = !!b;
      modeNote.hidden = !st.each;
      runBtn.disabled = st.each ? !st.each.size : !st.box;
    }
    function fromInputs() {
      const W = toMm(st.pt.width), H = toMm(st.pt.height);
      const v = k => Math.max(0, parseFloat(mIn[k].value) || 0);
      const x = clamp(v('left') / W, 0, 0.95), y = clamp(v('top') / H, 0, 0.95);
      const b = { x, y, w: Math.max(0.02, 1 - x - clamp(v('right') / W, 0, 0.95)), h: Math.max(0.02, 1 - y - clamp(v('bottom') / H, 0, 0.95)) };
      b.w = Math.min(b.w, 1 - b.x); b.h = Math.min(b.h, 1 - b.y);
      const full = !v('left') && !v('top') && !v('right') && !v('bottom');
      setBox(full ? null : b);
      if (ed) ed.set(full ? [] : [b]);
      syncInputs();
    }
    function resetBox() { st.box = null; st.each = null; if (ed) ed.set([]); syncInputs(); }

    // ── 쪽 보기 ────────────────────────────────────────────────────────
    const draw = debounce(async () => {
      const my = ++st.seq;
      try {
        const c = await renderPage(st.doc, st.n, { width: Math.round(680 * Math.min(2, window.devicePixelRatio || 1)) });
        if (my !== st.seq || st.dead) return;
        st.pt = c._pt;
        if (ed) ed.destroy();
        fill(boxStage, c);
        ed = boxEditor(boxStage, { multiple: false, cls: 'dim', onChange: list => { setBox(list[0] || null); syncInputs(); } });
        const b = curBox();
        if (b) ed.set([b]);
        syncInputs();
      } catch (e) { if (my === st.seq) toast(describeError(e), 'error'); }
    }, 60);
    function go(n, sync = true) {
      st.n = clamp(n | 0, 1, total());
      if (sync) pageInp.value = st.n;
      prevBtn.disabled = st.n <= 1;
      nextBtn.disabled = st.n >= total();
      draw();
    }

    /** 적용할 쪽(0부터) */
    function targets() {
      if (st.apply === 'cur') return [st.n - 1];
      if (st.apply === 'range') {
        return cropTargets(rangeInp.value, total());
      }
      return Array.from({ length: total() }, (_, i) => i);
    }

    async function auto() {
      let idx;
      try { idx = targets(); } catch (e) { return toast(describeError(e), 'warn'); }
      const pad = mm(clamp(parseFloat(padInp.value) || 0, 0, 50));
      try {
        const found = await withProgress(stage, async p => {
          const res = new Map();
          for (let k = 0; k < idx.length; k++) {
            if (k % 3 === 0) { p(k / idx.length, uiText`${k + 1} / ${idx.length}쪽 살펴보는 중`); await tick(); }
            const b = await contentBox(st.doc, idx[k] + 1);
            if (b) res.set(idx[k], b);
          }
          return res;
        }, uiText('여백을 찾는 중…'));
        if (!found.size) return toast(uiText('내용이 있는 쪽을 찾지 못했습니다.'), 'warn');
        if (st.autoMode === 'each') {
          st.each = new Map([...found].map(([i, b]) => [i, padded(b, pad)]));
          st.box = null;
        } else {
          // 모든 쪽의 내용을 감싸는 한 영역
          let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
          for (const b of found.values()) { const q = padded(b, pad); x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x + q.w); y1 = Math.max(y1, q.y + q.h); }
          st.each = null;
          st.box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
        }
        const b = curBox();
        if (ed) ed.set(b ? [b] : []);
        syncInputs();
        toast(st.each ? uiText`${found.size}쪽의 여백을 쪽마다 찾았습니다. 쪽을 넘겨 확인해 보세요.` : uiText('모든 쪽의 내용이 들어가는 영역을 찾았습니다.'), 'ok', 4000);
      } catch (e) { console.error(e); toast(describeError(e), 'error', 6000); }
    }

    // ── 열기·자르기 ────────────────────────────────────────────────────
    async function open(file) {
      let doc;
      try { await withProgress(root, async () => { doc = await openDoc(file); }, uiText('파일을 여는 중…')); }
      catch (e) { console.error(e); return toast(describeError(e), 'error', 6000); }
      if (st.dead) return doc.destroy();
      if (st.doc) st.doc.destroy();
      Object.assign(st, { file, doc, box: null, each: null, n: 1 });
      pageInp.max = doc.numPages;
      pageTotal.textContent = uiText`/ ${doc.numPages}쪽`;
      fill(root, stage);
      fill(stage, work);
      go(1);
    }

    async function run() {
      let idx;
      try { idx = targets(); } catch (e) { return toast(describeError(e), 'warn'); }
      const boxOf = i => (st.each ? st.each.get(i) : st.box);
      if (!idx.some(boxOf)) return toast(st.each ? uiText('고른 쪽에는 지정된 영역이 없습니다.') : uiText('먼저 남길 영역을 지정해 주세요.'), 'warn');
      try {
        let done = 0;
        const bytes = await withProgress(stage, async p => {
          p(null, uiText('자르는 중…'));
          const doc = await loadPdf(st.file);
          const pages = doc.getPages();
          const N = window.PDFLib.PDFName;
          for (const i of idx) {
            const b = boxOf(i), page = pages[i];
            if (!b || !page) continue;
            const v = viewInfo(page);
            // 화면 기준(왼쪽 위) 비율 → 보이는 좌표(왼쪽 아래, pt) → 쪽의 원래 좌표
            const u = viewRectToUser(v, { x: b.x * v.W, y: (1 - b.y - b.h) * v.H, width: b.w * v.W, height: b.h * v.H });
            if (u.width < 1 || u.height < 1) continue;
            page.setMediaBox(u.x, u.y, u.width, u.height);
            page.setCropBox(u.x, u.y, u.width, u.height);
            for (const k of ['TrimBox', 'BleedBox', 'ArtBox']) page.node.delete(N.of(k));
            done++;
          }
          return savePdf(doc);
        });
        showResult(root, {
          outputs: { name: baseName(st.file.name) + uiText('_자르기.pdf'), bytes, note: uiText`${done}쪽 자름` },
          inputs: [st.file], ctx,
          note: uiText('보이는 영역만 줄였습니다. 잘라낸 부분의 내용은 파일 안에 남아 있습니다.'),
          onBack: () => { fill(root, stage); },
          onReset: () => { fill(root, stage); fill(stage, big); },
        });
        if (ctx.done) ctx.done();
      } catch (e) { console.error(e); toast(describeError(e), 'error', 6000); }
    }

    ctx.onCleanup(() => { st.dead = true; if (st.doc) st.doc.destroy(); });
    const first = (ctx.initialFiles || []).find(f => /\.pdf$/i.test(f.name) || /pdf/.test(f.type));
    if (first) await open(first);
  },
};
