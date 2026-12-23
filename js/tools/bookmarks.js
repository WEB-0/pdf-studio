import { uiText } from '../lang.js';
// 책갈피(목차) 넣기 — 누르면 그 쪽으로 이동하는 목차를 만들거나 고칩니다
import { ACCEPT, baseName, describeError, tick } from '../core/files.js';
import { h, fill, icon, toast, modal, confirmBox, clamp, debounce } from '../core/dom.js';
import { openDoc, renderPage, loadPdf, savePdf, readOutline, setOutline } from '../core/pdf.js';
import { dropzone, withProgress, showResult } from '../core/ui.js';

const MAX_LEVEL = 4;

/** 글자 크기가 본문보다 큰 줄을 제목 후보로 찾습니다. → [{ title, page(1부터), level }] */
async function findHeadings(doc, progress) {
  const lines = [];
  const weight = new Map();            // 글자 크기 → 글자 수(본문 크기를 알아내려고)
  for (let n = 1; n <= doc.numPages; n++) {
    if (n % 5 === 1) { progress(n / doc.numPages, uiText`${n} / ${doc.numPages}쪽 읽는 중`); await tick(); }
    const page = await doc.getPage(n);
    const tc = await page.getTextContent();
    let cur = null;
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const size = Math.round((it.height || Math.hypot(it.transform[2], it.transform[3])) * 2) / 2;
      const y = it.transform[5], x = it.transform[4];
      weight.set(size, (weight.get(size) || 0) + it.str.trim().length);
      if (cur && Math.abs(cur.y - y) < Math.max(2, size * 0.4) && Math.abs(cur.size - size) < 1) {
        cur.text += (x - cur.end > size * 0.25 ? ' ' : '') + it.str;
        cur.end = x + (it.width || 0);
      } else {
        cur = { text: it.str, y, size, end: x + (it.width || 0), page: n };
        lines.push(cur);
      }
    }
    page.cleanup();
  }
  if (!lines.length) return [];
  const body = [...weight.entries()].sort((a, b) => b[1] - a[1])[0][0];
  let cand = lines.map(l => ({ ...l, text: l.text.replace(/\s+/g, ' ').trim() }))
    .filter(l => l.size >= body * 1.18 && l.text.length >= 2 && l.text.length <= 70 && !/^[\d\s.\-–·/()]+$/.test(l.text));
  // 여러 쪽에 똑같이 되풀이되는 줄(머리말)은 뺍니다.
  const seen = new Map();
  cand.forEach(l => seen.set(l.text, (seen.get(l.text) || 0) + 1));
  cand = cand.filter(l => !(seen.get(l.text) >= 4 && seen.get(l.text) > doc.numPages * 0.3));
  const sizes = [...new Set(cand.map(l => l.size))].sort((a, b) => b - a);
  return cand.slice(0, 300).map(l => ({ title: l.text, page: l.page, level: Math.min(2, sizes.indexOf(l.size)) }));
}

export default {
  help: [
    uiText('PDF를 넣으면 이미 들어 있는 책갈피가 목록으로 나옵니다.'),
    uiText('‘책갈피 추가’로 제목과 쪽 번호를 적습니다. 오른쪽 미리 보기에서 쪽을 넘겨 보며 ‘이 쪽에 책갈피 추가’를 눌러도 됩니다.'),
    uiText('들여쓰기로 단계를 만들고 ‘책갈피 저장하기’를 누릅니다. 목록을 모두 지우고 저장하면 책갈피가 없는 파일이 됩니다.'),
  ],

  async mount(root, ctx) {
    const st = { file: null, doc: null, rows: [], cur: -1, view: 1, seq: 0, pseq: 0, dead: false };
    const big = dropzone({ accept: ACCEPT.pdf, title: uiText('책갈피를 넣을 PDF를 골라 주세요'), onFiles: fs => open(fs[0]) });
    const stage = h('div', { class: 'og-bm' }, big);
    root.append(stage);

    const listEl = h('div', { class: 'og-bm-list' });
    const headCount = h('span', { class: 'og-bm-count' });
    const pageStage = h('div', { class: 'og-bm-stage' });
    const pageInp = h('input', { class: 'inp og-bm-pg', type: 'number', min: 1, 'aria-label': uiText('미리 볼 쪽'), oninput: () => { const n = parseInt(pageInp.value, 10); if (n) show(n, false); } });
    const pageTotal = h('span', { class: 'muted small' });
    const prevBtn = h('button', { type: 'button', class: 'icon-btn', 'aria-label': uiText('앞 쪽'), onclick: () => show(st.view - 1) }, icon('arrowL'));
    const nextBtn = h('button', { type: 'button', class: 'icon-btn', 'aria-label': uiText('다음 쪽'), onclick: () => show(st.view + 1) }, icon('arrowR'));
    const total = () => (st.doc ? st.doc.numPages : 1);

    const work = h('div', { class: 'work' },
      h('div', { class: 'work-main' },
        h('div', { class: 'panel' },
          h('div', { class: 'og-bm-head' }, headCount, h('span', { class: 'grow' }),
            h('button', { type: 'button', class: 'btn btn-sm', onclick: () => addRow('', st.view) }, icon('plus'), uiText('책갈피 추가')),
            h('button', { type: 'button', class: 'btn btn-sm', onclick: () => auto() }, icon('spark'), uiText('글자 크기로 자동 찾기')),
            h('button', { type: 'button', class: 'btn btn-sm btn-danger', onclick: async () => { if (st.rows.length && await confirmBox(uiText('모두 지우기'), uiText('목록의 책갈피를 모두 지울까요?'), uiText('모두 지우기'), true)) { st.rows = []; st.cur = -1; renderList(); } } }, icon('trash'), uiText('모두 지우기'))),
          listEl)),
      h('aside', { class: 'work-side' },
        h('div', { class: 'panel' },
          h('div', { class: 'panel-h' }, uiText('쪽 미리 보기')),
          pageStage,
          h('div', { class: 'og-bm-nav' }, prevBtn, pageInp, pageTotal, nextBtn),
          h('button', { type: 'button', class: 'btn btn-block', onclick: () => addRow('', st.view) }, icon('bookmark'), uiText('이 쪽에 책갈피 추가')),
          h('button', { type: 'button', class: 'btn btn-primary btn-lg btn-block', onclick: () => save() }, uiText('책갈피 저장하기')),
          dropzone({ accept: ACCEPT.pdf, title: uiText('다른 파일로 바꾸기'), compact: true, onFiles: fs => open(fs[0]) }))));

    // ── 쪽 미리 보기 ───────────────────────────────────────────────────
    const draw = debounce(async () => {
      const my = ++st.pseq;
      try {
        const c = await renderPage(st.doc, st.view, { width: 560 });
        if (my === st.pseq && !st.dead) fill(pageStage, c);
      } catch { /* 그리지 못한 쪽 */ }
    }, 80);
    function show(n, sync = true) {
      if (!st.doc) return;
      st.view = clamp(n | 0, 1, total());
      if (sync) pageInp.value = st.view;
      prevBtn.disabled = st.view <= 1;
      nextBtn.disabled = st.view >= total();
      draw();
    }

    // ── 목록 ───────────────────────────────────────────────────────────
    const maxLevel = i => (i === 0 ? 0 : Math.min(MAX_LEVEL, st.rows[i - 1].level + 1));
    function fixLevels() { st.rows.forEach((r, i) => { r.level = clamp(r.level, 0, maxLevel(i)); }); }

    function renderList(focusId) {
      fixLevels();
      headCount.textContent = uiText`책갈피 ${st.rows.length}개`;
      if (!st.rows.length) {
        fill(listEl, h('div', { class: 'empty' }, h('h3', null, uiText('아직 책갈피가 없습니다')), h('p', null, uiText('‘책갈피 추가’를 누르거나, 제목 글자가 큰 문서라면 ‘글자 크기로 자동 찾기’를 써 보세요.'))));
        return;
      }
      fill(listEl, st.rows.map((r, i) => {
        const pick = () => { if (st.cur !== i) { st.cur = i; [...listEl.children].forEach((el, k) => el.classList.toggle('on', k === i)); } show(r.page); };
        const title = h('input', { class: 'inp og-bm-title', type: 'text', value: r.title, placeholder: uiText('제목'), 'aria-label': uiText('제목'), oninput: () => { r.title = title.value; }, onfocus: pick });
        const page = h('input', {
          class: 'inp og-bm-page', type: 'number', min: 1, max: total(), value: r.page, 'aria-label': uiText('쪽'), onfocus: pick,
          oninput: () => { const n = parseInt(page.value, 10); if (n) { r.page = clamp(n, 1, total()); show(r.page); } },
          onblur: () => { page.value = r.page; },
        });
        const b = (label, ic, fn, dis, cls = '') => h('button', { type: 'button', class: 'icon-btn sm ' + cls, title: label, 'aria-label': label, disabled: dis, onclick: fn }, icon(ic));
        const move = d => { const j = i + d; [st.rows[i], st.rows[j]] = [st.rows[j], st.rows[i]]; st.cur = j; renderList(r.id); };
        const row = h('div', { class: 'og-bm-row' + (i === st.cur ? ' on' : ''), dataset: { id: r.id }, style: { paddingLeft: 8 + r.level * 22 + 'px' } },
          h('span', { class: 'og-bm-lv' }, icon('bookmark')),
          title, page, h('span', { class: 'muted small' }, uiText('쪽')),
          b(uiText('내어쓰기 (한 단계 위로)'), 'arrowL', () => { r.level--; renderList(r.id); }, r.level === 0),
          b(uiText('들여쓰기 (한 단계 아래로)'), 'arrowR', () => { r.level++; renderList(r.id); }, r.level >= maxLevel(i)),
          b(uiText('위로'), 'up', () => move(-1), i === 0),
          b(uiText('아래로'), 'down', () => move(1), i === st.rows.length - 1),
          b(uiText('지우기'), 'trash', () => { st.rows.splice(i, 1); st.cur = -1; renderList(); }, false, 'og-danger'));
        return row;
      }));
      if (focusId != null) { const el = listEl.querySelector(`[data-id="${focusId}"] .og-bm-title`); if (el) el.focus(); }
    }

    function addRow(title, page) {
      const at = st.cur >= 0 ? st.cur + 1 : st.rows.length;
      const r = { id: ++st.seq, title, page: clamp(page, 1, total()), level: at > 0 ? st.rows[at - 1].level : 0 };
      st.rows.splice(at, 0, r);
      st.cur = at;
      renderList(r.id);
    }

    async function auto() {
      let found;
      try { found = await withProgress(stage, p => findHeadings(st.doc, p), uiText('제목을 찾는 중…')); }
      catch (e) { return toast(describeError(e), 'error'); }
      if (!found.length) return toast(uiText('본문보다 글자가 큰 제목을 찾지 못했습니다. (스캔한 문서는 글자를 읽을 수 없어요.)'), 'warn', 5000);
      const body = h('div', { class: 'stack' },
        h('p', null, uiText`제목으로 보이는 줄 ${found.length}개를 찾았습니다.`),
        h('div', { class: 'og-bm-found' }, found.slice(0, 80).map(f => h('div', { style: { paddingLeft: f.level * 16 + 'px' } }, h('span', null, f.title), h('i', null, uiText`${f.page}쪽`))),
          found.length > 80 ? h('div', { class: 'muted' }, uiText`… 외 ${found.length - 80}개`) : null));
      const actions = [{ label: uiText('취소'), value: null }];
      if (st.rows.length) actions.push({ label: uiText('뒤에 더하기'), value: 'add' });
      actions.push({ label: st.rows.length ? uiText('지금 목록을 바꾸기') : uiText('목록에 넣기'), value: 'replace', primary: true });
      const how = await modal({ title: uiText('글자 크기로 자동 찾기'), body, actions });
      if (!how) return;
      const rows = found.map(f => ({ id: ++st.seq, ...f }));
      st.rows = how === 'add' ? [...st.rows, ...rows] : rows;
      st.cur = -1;
      renderList();
    }

    // ── 열기·저장 ──────────────────────────────────────────────────────
    async function open(file) {
      let doc, outline;
      try {
        await withProgress(root, async () => { doc = await openDoc(file); outline = await readOutline(doc); }, uiText('파일을 여는 중…'));
      } catch (e) { console.error(e); return toast(describeError(e), 'error', 6000); }
      if (st.dead) return doc.destroy();
      if (st.doc) st.doc.destroy();
      Object.assign(st, { file, doc, rows: [], cur: -1 });
      const flat = (list, level) => list.forEach(it => {
        st.rows.push({ id: ++st.seq, title: it.title, page: clamp(it.page + 1, 1, doc.numPages), level: Math.min(level, MAX_LEVEL) });
        flat(it.children || [], level + 1);
      });
      flat(outline, 0);
      pageInp.max = doc.numPages;
      pageTotal.textContent = uiText`/ ${doc.numPages}쪽`;
      fill(root, stage);
      fill(stage, work);
      renderList();
      show(1);
    }

    function toTree() {
      const top = [];
      const stack = [{ level: -1, children: top }];
      for (const r of st.rows) {
        const title = r.title.trim();
        if (!title) continue;
        const lv = Math.min(r.level, stack[stack.length - 1].level + 1);
        while (stack[stack.length - 1].level >= lv) stack.pop();
        const node = { title, page: r.page - 1, children: [] };
        stack[stack.length - 1].children.push(node);
        stack.push({ level: lv, children: node.children });
      }
      return top;
    }

    async function save() {
      const blank = st.rows.filter(r => !r.title.trim()).length;
      if (blank && !await confirmBox(uiText('제목이 빈 책갈피'), uiText`제목을 적지 않은 책갈피 ${blank}개는 빼고 저장합니다.`, uiText('저장하기'))) return;
      const tree = toTree();
      try {
        const bytes = await withProgress(stage, async p => {
          p(null, uiText('책갈피를 넣는 중…'));
          const doc = await loadPdf(st.file);
          setOutline(doc, tree);
          return savePdf(doc);
        });
        showResult(root, {
          outputs: { name: baseName(st.file.name) + uiText('_책갈피.pdf'), bytes },
          inputs: [st.file], ctx,
          note: tree.length ? uiText('PDF 뷰어의 ‘책갈피(목차)’ 창에서 제목을 누르면 그 쪽으로 이동합니다.') : uiText('책갈피를 모두 지운 파일입니다.'),
          onBack: () => fill(root, stage),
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
