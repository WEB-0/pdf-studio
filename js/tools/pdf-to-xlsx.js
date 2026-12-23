import { uiText } from '../lang.js';
// PDF 표를 Excel로 — 글자의 위치를 보고 행과 열을 나눠 칸에 옮깁니다
import { baseName, UserError, tick } from '../core/files.js';
import { openDoc, exportPages } from '../core/pdf.js';
import { lib } from '../core/libs.js';
import { h } from '../core/dom.js';
import { pageItems, groupRows, joinItems, median } from './_cv-text.js';

/** 한 행 안에 칸을 나눌 만큼 큰 틈이 있는지 */
function hasBigGap(row, em) {
  for (let i = 1; i < row.items.length; i++) if (row.items[i].x - row.items[i - 1].x1 >= em) return true;
  return false;
}

/**
 * 표처럼 생긴 행들에서 “어느 행의 글자도 지나가지 않는 세로 띠”를 찾아 열의 경계로 삼습니다.
 * → 경계의 x 좌표 배열(오름차순)
 */
function findSeparators(rows, em) {
  const table = rows.filter(r => hasBigGap(r, em));
  if (!table.length) return [];
  const lo = Math.floor(Math.min(...table.map(r => r.x0))), hi = Math.ceil(Math.max(...table.map(r => r.x1)));
  const cover = new Uint16Array(Math.max(1, hi - lo + 1));
  for (const r of table) for (const it of r.items) {
    for (let x = Math.max(lo, Math.floor(it.x)); x <= Math.min(hi, Math.ceil(it.x1)); x++) cover[x - lo]++;
  }
  // 행이 많으면 한두 행이 삐져나와도 봐줍니다.
  const allow = Math.floor(table.length * 0.04);
  const seps = [];
  let start = -1;
  for (let i = 0; i <= cover.length; i++) {
    const empty = i < cover.length && cover[i] <= allow;
    if (empty && start < 0) start = i;
    if (!empty && start >= 0) {
      if (i - start >= em * 0.75 && start > 0 && i < cover.length) seps.push(lo + (start + i) / 2);
      start = -1;
    }
  }
  return seps;
}

function toValue(s) {
  const t = s.trim();
  if (t.length <= 15 && /^-?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/.test(t) && !/^-?0\d/.test(t)) return Number(t.replace(/,/g, ''));
  return t;
}

/** 행들을 칸 배열(aoa)로 바꿉니다. */
function toGrid(rows, seps, em) {
  const colOf = x => { let c = 0; while (c < seps.length && x > seps[c]) c++; return c; };
  return rows.map(r => {
    const cells = [];
    if (!hasBigGap(r, em)) cells[colOf(r.x0 + 0.5)] = [...r.items];     // 제목·문장 줄은 한 칸에 통째로
    else for (const it of r.items) (cells[colOf((it.x + it.x1) / 2)] ||= []).push(it);
    const out = [];
    for (let c = 0; c <= seps.length; c++) out.push(cells[c] ? toValue(joinItems(cells[c])) : null);
    return out;
  });
}

/** 쪽들을 읽어 표로 만듭니다. → [{ n, grid }] */
async function readTables(doc, idx, oneSheet, progress = () => {}) {
  const pages = [];
  for (let k = 0; k < idx.length; k++) {
    if (k % 4 === 0) { progress(k / idx.length, uiText`${k + 1} / ${idx.length}쪽 읽는 중`); await tick(); }
    const page = await doc.getPage(idx[k] + 1);
    const { items } = await pageItems(page);
    page.cleanup();
    pages.push({ n: idx[k] + 1, rows: groupRows(items.filter(i => !i.vertical)) });
  }
  const emOf = rows => median(rows.flatMap(r => r.items.map(i => i.size))) || 10;
  if (oneSheet) {
    // 여러 쪽에 걸친 표의 열이 어긋나지 않도록 모든 쪽을 함께 보고 열을 정합니다.
    const all = pages.flatMap(p => p.rows), em = emOf(all), seps = findSeparators(all, em);
    for (const p of pages) p.grid = toGrid(p.rows, seps, em);
  } else {
    for (const p of pages) { const em = emOf(p.rows); p.grid = toGrid(p.rows, findSeparators(p.rows, em), em); }
  }
  return pages;
}

function sheetOf(XLSX, grid) {
  const ws = XLSX.utils.aoa_to_sheet(grid);
  const n = Math.max(0, ...grid.map(r => r.length));
  ws['!cols'] = Array.from({ length: n }, (_, c) => {
    let w = 6;
    for (const r of grid) { const v = r[c]; if (v != null) w = Math.max(w, [...String(v)].reduce((s, ch) => s + (ch.charCodeAt(0) > 255 ? 2 : 1.1), 1)); }
    return { wch: Math.min(60, Math.ceil(w)) };
  });
  return ws;
}

const def = {
  action: uiText('Excel로 바꾸기'),
  help: [
    uiText('표가 들어 있는 PDF를 넣습니다.'),
    uiText('미리 보기에서 칸이 제대로 나뉘는지 확인합니다.'),
    uiText('‘Excel로 바꾸기’를 누르고, 내려받은 파일에서 어긋난 곳만 손봅니다.'),
  ],
  options: [
    { id: 'pages', type: 'pages', label: uiText('바꿀 쪽') },
    { id: 'sheets', type: 'seg', label: uiText('시트 구성'), default: 'page', choices: [['page', uiText('쪽마다 시트')], ['one', uiText('한 시트에 이어서')]], hint: uiText('명렬표처럼 표가 여러 쪽에 이어지면 ‘한 시트에 이어서’가 편합니다.') },
    { id: 'format', type: 'seg', label: uiText('형식'), default: 'xlsx', choices: [['xlsx', 'Excel (XLSX)'], ['csv', 'CSV']] },
  ],
  note: uiText('글자의 위치만 보고 칸을 나눕니다. 선이 복잡한 표나 병합된 칸은 어긋날 수 있고, 한 칸 안에서 줄이 바뀐 글은 여러 행으로 나뉩니다. 스캔한 PDF는 ‘글자 인식 (OCR)’ 을 먼저 해 주세요.'),
  // 첫 쪽이 어떻게 나뉘는지 표로 보여 줍니다.
  async preview({ files, opts }) {
    const doc = await openDoc(files[0]);
    try {
      const first = exportPages(opts.pages, doc.numPages)[0];
      const [pg] = await readTables(doc, [first], false);
      if (!pg.grid.length) return h('p', { class: 'muted' }, uiText`${first + 1}쪽에는 옮길 글자가 없습니다.`);
      const rows = pg.grid.slice(0, 40);
      return h('div', { class: 'cv-gridprev' },
        h('div', { class: 'cv-textprev-cap' }, uiText`${first + 1}쪽 · ${pg.grid.length}행 × ${pg.grid[0].length}열` + (pg.grid.length > 40 ? uiText(' (앞 40행만 표시)') : '')),
        h('div', { class: 'cv-grid-scroll' }, h('table', { class: 'cv-grid' },
          rows.map(r => h('tr', null, r.map(v => h('td', { class: typeof v === 'number' ? 'num' : '' }, v == null ? '' : String(v))))))));
    } finally { doc.destroy(); }
  },
  async run({ files, opts, progress }) {
    const file = files[0], base = baseName(file.name);
    const doc = await openDoc(file);
    try {
      const idx = [...new Set(exportPages(opts.pages, doc.numPages))];
      const one = opts.sheets === 'one';
      const pages = (await readTables(doc, idx, one, (f, m) => progress(f * 0.9, m))).filter(p => p.grid.length);
      if (!pages.length) throw new UserError(uiText('옮길 수 있는 글자가 없습니다. 스캔한 문서라면 ‘글자 인식 (OCR)’ 도구를 먼저 써 주세요.'));
      progress(0.92, uiText('표 파일을 만드는 중'));
      const XLSX = await lib.xlsx();
      const sheets = one
        ? [{ name: uiText('표'), grid: pages.flatMap(p => p.grid) }]
        : pages.map(p => ({ name: uiText`${p.n}쪽`, grid: p.grid }));
      const note = s => uiText`${s.grid.length}행 × ${Math.max(...s.grid.map(r => r.length))}열`;
      if (opts.format === 'csv') {
        // 엑셀이 한글을 제대로 읽도록 BOM 을 붙입니다.
        return sheets.map(s => ({
          name: sheets.length > 1 ? `${base}_${s.name}.csv` : `${base}.csv`,
          blob: new Blob(['﻿' + XLSX.utils.sheet_to_csv(XLSX.utils.aoa_to_sheet(s.grid))], { type: 'text/csv;charset=utf-8' }),
          note: note(s),
        }));
      }
      const wb = XLSX.utils.book_new();
      for (const s of sheets) XLSX.utils.book_append_sheet(wb, sheetOf(XLSX, s.grid), s.name);
      return {
        name: base + '.xlsx', bytes: new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true })),
        note: sheets.length > 1 ? uiText`시트 ${sheets.length}개` : note(sheets[0]),
      };
    } finally { doc.destroy(); }
  },
};
export default def;
