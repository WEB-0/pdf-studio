import { uiText } from '../lang.js';
// PDF 나누기 — 한 쪽씩 · N쪽마다 · 범위 · 홀짝 · 책갈피 기준 · 반으로
import { baseName, padNum, safeName, outputNames, UserError, tick } from '../core/files.js';
import { loadPdf, newPdf, savePdf, normalizePageRange, parsePages, openDoc, readOutline } from '../core/pdf.js';
import { h } from '../core/dom.js';

// 쪽 수와 최상위 책갈피는 파일마다 한 번만 읽습니다.
const infoCache = new WeakMap();
function info(file) {
  if (!infoCache.has(file)) {
    infoCache.set(file, (async () => {
      const doc = await openDoc(file);
      try { return { total: doc.numPages, outline: await readOutline(doc) }; }
      finally { doc.destroy(); }
    })());
  }
  return infoCache.get(file);
}

const span = (a, b) => (a === b ? `${a + 1}` : `${a + 1}-${b + 1}`);
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

/** 쉼표나 줄바꿈마다 PDF 하나를 만들고, 같은 묶음 안의 쪽 순서는 입력한 대로 둡니다. */
export function splitRanges(value, total) {
  const parts = normalizePageRange(value).split(/[,\r\n]+/).map(s => s.trim()).filter(Boolean);
  if (!parts.length) throw new UserError(uiText('나눌 범위를 적어 주세요. 예: 1-3, 4-8, 9-'));
  return parts.map((part, index) => {
    let pages;
    try {
      pages = parsePages(part, total, { strict: true });
    } catch (error) {
      if (!(error instanceof UserError)) throw error;
      throw new UserError(uiText`${index + 1}번째 파일: ${error.message}`);
    }
    const asc = pages.every((p, i) => i === 0 || p === pages[i - 1] + 1);
    return { label: asc ? span(pages[0], pages[pages.length - 1]) : part.replace(/\s+/g, '+'), pages };
  });
}

// 새 파일이 시작될 쪽만 지정해도 첫 쪽부터 끝까지 빠짐없이 나눕니다.
export function splitAtStarts(value, total) {
  const tokens = normalizePageRange(value).split(/[,;\s]+/).filter(Boolean);
  const starts = [0];
  for (const token of tokens) {
    const page = Number(token);
    if (!/^\d+$/.test(token) || page < 2 || page > total) {
      throw new UserError(uiText`새 파일의 시작 쪽은 2~${total} 사이의 정수로 입력하세요.`);
    }
    if (page - 1 <= starts[starts.length - 1]) {
      throw new UserError(uiText('시작 쪽을 중복 없이 작은 번호부터 적어 주세요.'));
    }
    starts.push(page - 1);
  }
  if (!tokens.length) throw new UserError(uiText('두 번째 파일부터 시작 쪽을 적어 주세요.'));
  return starts.map((first, i) => {
    const last = (starts[i + 1] ?? total) - 1;
    return { label: span(first, last), pages: range(first, last) };
  });
}

/** 옵션에 따라 [{ label, pages:[0부터] }] 를 만듭니다. label 은 파일 이름 뒤에 붙습니다. */
async function plan(file, opts) {
  const { total, outline } = await info(file);
  const mode = opts.mode;
  if (total < 2 && mode !== 'ranges') throw new UserError(uiText('한 쪽짜리 문서라서 나눌 수 없습니다.'));
  const groups = [];
  if (mode === 'each') {
    for (let i = 0; i < total; i++) groups.push({ label: padNum(i + 1, total), pages: [i] });
  } else if (mode === 'parts') {
    const count = opts.parts;
    if (!Number.isInteger(count) || count < 2 || count > total) {
      throw new UserError(uiText`파일 수는 2~${total} 사이의 정수로 입력하세요.`);
    }
    let start = 0;
    for (let i = 0; i < count; i++) {
      const size = Math.floor(total / count) + (i < total % count ? 1 : 0);
      groups.push({ label: span(start, start + size - 1), pages: range(start, start + size - 1) });
      start += size;
    }
  } else if (mode === 'every') {
    const n = Math.max(1, Math.floor(opts.n) || 1);
    for (let a = 0; a < total; a += n) { const b = Math.min(total, a + n) - 1; groups.push({ label: span(a, b), pages: range(a, b) }); }
  } else if (mode === 'starts') {
    return splitAtStarts(opts.starts, total);
  } else if (mode === 'ranges') {
    return splitRanges(opts.ranges, total);
  } else if (mode === 'oddeven') {
    groups.push({ label: uiText('홀수'), pages: range(0, total - 1).filter(i => i % 2 === 0) });
    groups.push({ label: uiText('짝수'), pages: range(0, total - 1).filter(i => i % 2 === 1) });
  } else if (mode === 'outline') {
    if (!outline.length) throw new UserError(uiText('이 PDF에는 책갈피가 없습니다. 다른 방법을 고르거나 ‘책갈피 넣기’로 먼저 만들어 주세요.'));
    // 같은 쪽에서 시작하는 책갈피는 하나로 봅니다.
    const starts = [];
    for (const it of [...outline].sort((a, b) => a.page - b.page)) {
      if (!starts.length || starts[starts.length - 1].page !== it.page) starts.push(it);
    }
    if (starts[0].page > 0) starts.unshift({ title: uiText('앞부분'), page: 0 });
    starts.forEach((it, k) => {
      const end = (k + 1 < starts.length ? starts[k + 1].page : total) - 1;
      const title = safeName(it.title || uiText('제목 없음')).replace(/\s+/g, ' ').slice(0, 50);
      groups.push({ label: `${padNum(k + 1, starts.length)}_${title}`, pages: range(it.page, end) });
    });
  } else {   // half
    const at = Math.min(total - 1, opts.at > 0 ? Math.floor(opts.at) : Math.ceil(total / 2));
    groups.push({ label: uiText`앞_${span(0, at - 1)}`, pages: range(0, at - 1) });
    groups.push({ label: uiText`뒤_${span(at, total - 1)}`, pages: range(at, total - 1) });
  }
  return groups.filter(g => g.pages.length);
}

// 미리 보기의 표시 개수를 제한하기 전에 전체 파일의 이름을 확정합니다.
async function namedGroups(file, opts) {
  const groups = await plan(file, opts);
  const base = baseName(file.name);
  const names = outputNames(groups.map(g => ({ name: `${base}_${g.label}.pdf` })));
  return groups.map((g, i) => ({ name: names[i], pages: g.pages }));
}

const def = {
  action: uiText('PDF 나누기'),
  help: [
    uiText('PDF를 넣고 나누는 방법을 고릅니다.'),
    uiText('‘범위 지정’에서는 쉼표나 줄바꿈으로 파일을 나눕니다. 떨어진 쪽을 한 파일에 넣을 때는 띄어 쓰세요.'),
    uiText('아래 ‘이렇게 나뉩니다’를 확인하고 ‘PDF 나누기’를 누릅니다. 여러 파일은 ZIP으로 한꺼번에 받을 수 있어요.'),
  ],
  options: [
    {
      id: 'mode', type: 'select', label: uiText('나누는 방법'), default: 'each',
      choices: [['each', uiText('한 쪽씩 모두 나누기')], ['every', uiText('몇 쪽씩 묶어서 나누기')], ['parts', uiText('파일 개수로 균등 분할')], ['starts', uiText('시작 쪽으로 나누기')], ['ranges', uiText('범위 지정')], ['oddeven', uiText('홀수 쪽 · 짝수 쪽으로')], ['outline', uiText('책갈피(목차) 기준으로')], ['half', uiText('앞 · 뒤 두 파일로')]],
    },
    { id: 'parts', type: 'number', label: uiText('만들 파일 수'), default: 2, min: 2, max: 9999, hint: uiText('남는 쪽은 앞 파일부터 한 쪽씩 더 담습니다.'), showIf: o => o.mode === 'parts' },
    { id: 'n', type: 'number', label: uiText('한 파일에 담을 쪽 수'), default: 2, min: 1, max: 9999, unit: uiText('쪽'), showIf: o => o.mode === 'every' },
    { id: 'ranges', type: 'textarea', rows: 3, label: uiText('범위'), default: '', placeholder: '1-3 7\n4-6', showIf: o => o.mode === 'ranges',
      hint: uiText('쉼표나 줄바꿈으로 파일을 나누세요. 1-3 7처럼 띄어 쓰면 1~3쪽과 7쪽을 한 파일에 담습니다.') },
    { id: 'starts', type: 'textarea', rows: 2, label: uiText('새 파일이 시작되는 쪽'), default: '', placeholder: '4, 7', showIf: o => o.mode === 'starts',
      hint: uiText('첫 파일은 1쪽부터입니다. 4, 7을 적으면 1~3쪽, 4~6쪽, 7쪽부터 끝까지로 나눕니다.') },
    { id: 'at', type: 'number', label: uiText('앞 파일에 담을 쪽 수'), default: 0, min: 0, max: 99999, unit: uiText('쪽'), showIf: o => o.mode === 'half', hint: uiText('0이면 정확히 절반으로 나눕니다.') },
    { type: 'note', label: uiText('양면 스캔본은 ‘홀수 쪽 · 짝수 쪽으로’ 나누면 앞면과 뒷면을 따로 받을 수 있습니다.'), showIf: o => o.mode === 'oddeven' },
    { type: 'note', label: uiText('가장 위 단계 책갈피가 시작하는 쪽마다 파일을 나눕니다. 파일 이름은 책갈피 제목이 됩니다.'), showIf: o => o.mode === 'outline' },
  ],
  // 미리 보기: 어떤 파일들이 나오는지 목록으로
  async preview({ files, opts }) {
    const groups = await namedGroups(files[0], opts);
    const MAX = 60;
    return h('div', { class: 'og-plan' },
      h('div', { class: 'og-plan-h' }, uiText`이렇게 나뉩니다 — 파일 ${groups.length}개`),
      h('div', { class: 'og-plan-list' },
        groups.slice(0, MAX).map(g => h('div', { class: 'og-plan-item' },
          h('span', { class: 'og-plan-name', title: g.name }, g.name),
          h('span', { class: 'og-plan-n' }, uiText`${g.pages.length}쪽`))),
        groups.length > MAX ? h('div', { class: 'og-plan-item muted' }, uiText`… 외 ${groups.length - MAX}개`) : null));
  },
  async run({ files, opts, progress }) {
    const file = files[0];
    const groups = await namedGroups(file, opts);
    const src = await loadPdf(file);
    const outputs = [];
    for (let k = 0; k < groups.length; k++) {
      progress(k / groups.length, uiText`${k + 1} / ${groups.length} 파일 만드는 중`);
      const out = await newPdf();
      (await out.copyPages(src, groups[k].pages)).forEach(p => out.addPage(p));
      outputs.push({ name: groups[k].name, bytes: await savePdf(out), note: uiText`${groups[k].pages.length}쪽` });
      await tick();
    }
    return outputs;
  },
};
export default def;
