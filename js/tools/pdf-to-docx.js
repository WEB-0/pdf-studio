import { uiText } from '../lang.js';
// PDF를 Word로 — 글자를 뽑아 문단으로 옮기거나(글자 위주), 쪽을 그림으로 넣거나(모양 그대로)
import { baseName, UserError, tick } from '../core/files.js';
import { openDoc, renderPage, exportPages, canvasBlob } from '../core/pdf.js';
import { lib } from '../core/libs.js';
import { h } from '../core/dom.js';
import { pageItems, joinItems } from './_cv-text.js';

const TW = 20;                       // 1pt = 20twip
const PX = 96 / 72;                  // 1pt = 1.333px (docx 의 그림 크기 단위)
const CJK = '\\u3131-\\u318E\\uAC00-\\uD7A3\\u4E00-\\u9FFF';
const CJK_END = new RegExp(`[${CJK}]$`), CJK_START = new RegExp(`^[${CJK}]`);
const BULLET = /^(?:[•·∙◦○●◎□■◇◆▶▷※☞\-–—*]|\(?\d{1,2}[.)]|\(?[가-하][.)]|[①-⑳]|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+\.)\s?/;
const clean = s => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '');

// ── 글자 위주: 조각 → 줄 → 문단 ────────────────────────────────────────
/** PDF에 적힌 순서대로 같은 높이의 조각을 한 줄로 묶습니다(여러 단 문서의 읽는 순서를 지키려고 정렬하지 않음). */
function streamLines(items) {
  const lines = [];
  let cur = null;
  for (const it of items) {
    const same = cur && !it.vertical && Math.abs(it.y - cur.y) <= Math.max(2, Math.min(it.size, cur.size) * 0.45)
      && it.x >= cur.last.x1 - it.size * 0.6;
    if (same) { cur.items.push(it); cur.last = it; cur.x1 = Math.max(cur.x1, it.x1); }
    else { cur = { y: it.y, x0: it.x, x1: it.x1, size: it.size, items: [it], last: it }; lines.push(cur); }
  }
  for (const l of lines) {
    l.text = clean(joinItems(l.items, '\t'));
    l.trail = l.last.trail;
    // 줄의 글자 크기는 가장 긴 조각의 것으로
    l.size = l.items.reduce((a, b) => (b.str.length > a.str.length ? b : a)).size;
  }
  return lines.filter(l => l.text);
}

function continues(p, b) {
  const a = p.lines[p.lines.length - 1];
  if (Math.abs(a.size - b.size) > 0.6) return false;
  if (a.text.includes('\t') || b.text.includes('\t')) return false;      // 표의 행처럼 보이는 줄
  const gap = b.y - a.y;
  if (gap < a.size * 0.6) return false;                                   // 위로 올라감(단이 바뀜)
  if (gap > (p.pitch ? p.pitch * 1.25 + 1 : a.size * 2.3)) return false;  // 문단 사이 간격
  if (b.x0 > a.x1 || b.x1 < a.x0) return false;                           // 가로로 겹치지 않음
  if (BULLET.test(b.text)) return false;
  // 앞줄 끝에 다음 줄 첫 낱말이 들어갈 자리가 남아 있었다면 앞줄에서 문단이 끝난 것
  const first = b.text.split(/\s/)[0];
  const cw = (b.x1 - b.x0) / Math.max(1, b.text.length);
  if (Math.max(p.maxX1, b.x1) - a.x1 > first.length * cw + a.size * 0.5) return false;
  return true;
}

function toParagraphs(lines) {
  const paras = [];
  let p = null;
  for (const ln of lines) {
    if (p && continues(p, ln)) {
      p.lines.push(ln);
      p.maxX1 = Math.max(p.maxX1, ln.x1);
      if (p.lines.length === 2) p.pitch = ln.y - p.lines[0].y;
    } else { p = { lines: [ln], size: ln.size, maxX1: ln.x1, pitch: 0 }; paras.push(p); }
  }
  return paras;
}

/** 쪽들을 읽어 문단 모형을 만듭니다. → { pages: [{ n, width, height, paras, left, right }], body } */
async function readModel(doc, idx, progress = () => {}) {
  const pages = [];
  const sizes = new Map();
  let cont = 0, contTrail = 0;
  for (let k = 0; k < idx.length; k++) {
    if (k % 4 === 0) { progress(k / idx.length, uiText`${k + 1} / ${idx.length}쪽 읽는 중`); await tick(); }
    const page = await doc.getPage(idx[k] + 1);
    const { items, width, height } = await pageItems(page);
    page.cleanup();
    const lines = streamLines(items);
    const paras = toParagraphs(lines);
    for (const l of lines) { const s = Math.round(l.size * 2) / 2; sizes.set(s, (sizes.get(s) || 0) + l.text.length); }
    for (const p of paras) for (let i = 0; i < p.lines.length - 1; i++) { cont++; if (p.lines[i].trail) contTrail++; }
    pages.push({
      n: idx[k] + 1, width, height, paras,
      left: lines.length ? Math.min(...lines.map(l => l.x0)) : 0,
      right: lines.length ? Math.max(...lines.map(l => l.x1)) : width,
    });
  }
  const body = [...sizes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 11;
  // 줄 끝의 빈칸 정보가 믿을 만하면(한글 문서) 낱말 중간에서 끊긴 줄을 붙여 씁니다.
  const trust = cont >= 3 && contTrail / cont >= 0.2;
  for (const pg of pages) {
    const span = Math.max(1, pg.right - pg.left);
    for (const p of pg.paras) {
      let s = p.lines[0].text;
      for (let i = 1; i < p.lines.length; i++) {
        const glue = trust && !p.lines[i - 1].trail && CJK_END.test(s) && CJK_START.test(p.lines[i].text);
        s += (glue ? '' : ' ') + p.lines[i].text;
      }
      p.text = s;
      p.bold = p.size >= body * 1.2;
      const first = p.lines[0], rest = p.lines.slice(1);
      const left = rest.length ? Math.min(...rest.map(l => l.x0)) : first.x0;
      p.align = 'left';
      if (p.lines.length === 1 && !first.text.includes('\t')) {
        const mid = (first.x0 + first.x1) / 2, c = (pg.left + pg.right) / 2;
        if (Math.abs(mid - c) < first.size * 1.5 && first.x0 - pg.left > first.size * 3) p.align = 'center';
        else if (pg.right - first.x1 < first.size && first.x0 - pg.left > span * 0.5) p.align = 'right';
      }
      // 들여쓰기(오른쪽 단처럼 너무 멀리 있으면 무시)
      const off = left - pg.left;
      p.indent = p.align === 'left' && off > p.size * 0.8 && off < span * 0.4 ? off : 0;
      p.firstLine = p.align === 'left' && rest.length && Math.abs(first.x0 - left) > p.size * 0.5 && Math.abs(first.x0 - left) < span * 0.3 ? first.x0 - left : 0;
    }
  }
  return { pages, body };
}

/** docx 의 쪽 크기. 가로 문서는 짧은 변·긴 변을 바꿔 적어야 합니다(라이브러리가 다시 뒤집음). */
function pageSize(D, w, hgt) {
  const land = w > hgt;
  return { width: Math.round(Math.min(w, hgt) * TW), height: Math.round(Math.max(w, hgt) * TW), orientation: land ? D.PageOrientation.LANDSCAPE : D.PageOrientation.PORTRAIT };
}

async function pageJpeg(doc, n, dpi) {
  const c = await renderPage(doc, n, { dpi });
  const bytes = new Uint8Array(await (await canvasBlob(c, 'image/jpeg', 0.88)).arrayBuffer());
  c.width = c.height = 0;
  return bytes;
}

function textRun(D, text, opt) {
  if (!text.includes('\t') || !D.Tab) return new D.TextRun({ text: text.replace(/\t/g, '    '), ...opt });
  const kids = [];
  text.split('\t').forEach((t, i) => { if (i) kids.push(new D.Tab()); if (t) kids.push(t); });
  return new D.TextRun({ children: kids, ...opt });
}

async function buildText(D, doc, idx, progress) {
  const { pages, body } = await readModel(doc, idx, (f, m) => progress(f * 0.7, m));
  if (!pages.some(p => p.paras.length)) throw new UserError(uiText('추출할 수 있는 글자가 없습니다. ‘모양 그대로’ 방식을 쓰거나, ‘글자 인식 (OCR)’ 도구를 먼저 써 주세요.'));
  const p0 = pages.find(p => p.paras.length);
  const clampM = v => Math.round(Math.min(90, Math.max(36, v)) * TW);
  const margin = { top: 1134, bottom: 1134, left: clampM(p0.left), right: clampM(p0.width - p0.right) };
  const contentW = p0.width - (margin.left + margin.right) / TW, contentH = p0.height - 2268 / TW;
  const kids = [];
  let nPara = 0, nImg = 0;
  for (let i = 0; i < pages.length; i++) {
    const pg = pages[i];
    let brk = i > 0;
    if (!pg.paras.length) {
      // 글자가 없는 쪽(스캔·그림)은 쪽 전체를 그림으로 넣습니다.
      progress(0.7 + 0.25 * i / pages.length, uiText`${pg.n}쪽은 그림으로 넣는 중`);
      const k = Math.min(contentW / pg.width, (contentH - 4) / pg.height);
      kids.push(new D.Paragraph({
        pageBreakBefore: brk, alignment: D.AlignmentType.CENTER,
        children: [new D.ImageRun({ type: 'jpg', data: await pageJpeg(doc, pg.n, 150), transformation: { width: pg.width * k * PX, height: pg.height * k * PX } })],
      }));
      nImg++;
      continue;
    }
    for (const p of pg.paras) {
      const size = Math.min(72, Math.max(6, Math.round(p.size * 2) / 2));
      kids.push(new D.Paragraph({
        pageBreakBefore: brk,
        alignment: p.align === 'center' ? D.AlignmentType.CENTER : p.align === 'right' ? D.AlignmentType.RIGHT : D.AlignmentType.LEFT,
        indent: p.indent || p.firstLine ? {
          left: Math.round(Math.max(p.indent, p.firstLine < 0 ? -p.firstLine : 0) * TW),
          ...(p.firstLine > 0 ? { firstLine: Math.round(p.firstLine * TW) } : p.firstLine < 0 ? { hanging: Math.round(-p.firstLine * TW) } : {}),
        } : undefined,
        spacing: { after: Math.round(Math.min(10, size * 0.5) * TW) },
        children: [textRun(D, p.text, { size: Math.round(size * 2), bold: p.bold || undefined })],
      }));
      brk = false;
      nPara++;
    }
  }
  const docx = new D.Document({
    styles: { default: { document: { run: { font: uiText('맑은 고딕'), size: Math.round(body * 2) } } } },
    sections: [{ properties: { page: { size: pageSize(D, p0.width, p0.height), margin } }, children: kids }],
  });
  return { docx, note: uiText`문단 ${nPara}개` + (nImg ? uiText` · 그림으로 넣은 쪽 ${nImg}개` : '') };
}

async function buildImage(D, doc, idx, dpi, progress) {
  const sections = [];
  for (let k = 0; k < idx.length; k++) {
    progress(k / idx.length * 0.95, uiText`${k + 1} / ${idx.length}쪽 그림으로 넣는 중`);
    const page = await doc.getPage(idx[k] + 1);
    const v = page.getViewport({ scale: 1 });
    // 그림이 다음 쪽으로 밀리지 않도록 쪽보다 아주 조금(2pt) 작게 넣습니다.
    const s = (v.height - 2) / v.height;
    sections.push({
      properties: { page: { size: pageSize(D, v.width, v.height), margin: { top: 0, right: 0, bottom: 0, left: 0, header: 0, footer: 0, gutter: 0 } } },
      children: [new D.Paragraph({
        alignment: D.AlignmentType.CENTER, spacing: { before: 0, after: 0 }, run: { size: 2 },
        children: [new D.ImageRun({ type: 'jpg', data: await pageJpeg(doc, idx[k] + 1, dpi), transformation: { width: v.width * s * PX, height: v.height * s * PX } })],
      })],
    });
    await tick();
  }
  return { docx: new D.Document({ sections }), note: uiText`${idx.length}쪽 · 그림` };
}

export default {
  action: uiText('Word로 바꾸기'),
  help: [
    uiText('PDF를 넣고 변환 방식을 고릅니다.'),
    uiText('내용을 고쳐 쓰려면 ‘글자 위주’, 모양을 그대로 두려면 ‘모양 그대로’를 고릅니다.'),
    uiText('미리 보기로 확인한 뒤 ‘Word로 바꾸기’를 누릅니다.'),
  ],
  options: [
    { id: 'mode', type: 'seg', label: uiText('변환 방식'), default: 'text', choices: [['text', uiText('글자 위주 (고칠 수 있게)')], ['image', uiText('모양 그대로 (쪽을 그림으로)')]] },
    { id: 'dpi', type: 'seg', label: uiText('선명도'), default: 150, choices: [[150, uiText('보통')], [200, uiText('선명하게')]], showIf: o => o.mode === 'image' },
    { id: 'pages', type: 'pages', label: uiText('바꿀 쪽') },
    { type: 'note', label: uiText('글자 위주: 글자와 문단만 옮깁니다. 표·여러 단·그림 배치는 단순해지고 글꼴은 맑은 고딕으로 바뀝니다. 글자가 없는 쪽은 그림으로 들어갑니다.'), showIf: o => o.mode === 'text' },
    { type: 'note', label: uiText('모양 그대로: 원본과 똑같이 보이지만, 쪽 전체가 그림이라 Word에서 글자를 고칠 수 없습니다.'), showIf: o => o.mode === 'image' },
  ],
  async preview({ files, opts }) {
    const doc = await openDoc(files[0]);
    try {
      const first = exportPages(opts.pages, doc.numPages)[0];
      if (opts.mode === 'image') return await renderPage(doc, first + 1, { width: 900 });
      const { pages } = await readModel(doc, [first]);
      const paras = pages[0].paras;
      return h('div', { class: 'cv-docprev' },
        paras.length ? paras.slice(0, 80).map(p => h('p', {
          style: { fontSize: Math.min(26, Math.max(10, p.size * 1.15)) + 'px', fontWeight: p.bold ? '700' : '400', textAlign: p.align, paddingLeft: Math.round(p.indent) + 'px', textIndent: Math.round(p.firstLine) + 'px' },
        }, p.text.replace(/\t/g, '    ')))
          : h('p', { class: 'muted' }, uiText`${first + 1}쪽에는 글자가 없어 쪽 전체가 그림으로 들어갑니다.`));
    } finally { doc.destroy(); }
  },
  async run({ files, opts, progress }) {
    const file = files[0];
    const doc = await openDoc(file);
    try {
      const idx = exportPages(opts.pages, doc.numPages);
      progress(null, uiText('Word 도구를 불러오는 중'));
      const D = await lib.docx();
      const { docx, note } = opts.mode === 'image'
        ? await buildImage(D, doc, idx, opts.dpi, progress)
        : await buildText(D, doc, idx, progress);
      progress(0.97, uiText('Word 파일로 묶는 중'));
      return { name: baseName(file.name) + '.docx', blob: await D.Packer.toBlob(docx), note };
    } finally { doc.destroy(); }
  },
};
