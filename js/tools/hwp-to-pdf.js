import { uiText } from '../lang.js';
// 한글(HWP·HWPX)을 PDF로 — rhwp 로 문서를 그려서 PDF·이미지로 저장하거나 인쇄합니다
import { baseName, readBytes, padNum, UserError, describeError, tick } from '../core/files.js';
import { newPdf, savePdf, exportPages, canvasBlob } from '../core/pdf.js';
import { flatten } from '../core/image.js';
import { lib } from '../core/libs.js';
import { h, fill, icon, toast } from '../core/dom.js';
import { dropzone, optionsForm, withProgress, showResult } from '../core/ui.js';
import { frameHtml, makeFrame, printFrame } from './_cv-print.js';

const ACCEPT = '.hwp,.hwpx';
const LOADING = uiText('한글 문서 엔진을 불러오는 중… (처음 한 번, 약 8MB)');

/** 문서를 엽니다. → { doc, count, sizes: [{ w, h }] (px, 96dpi), fonts } */
export async function openHwp(file) {
  const mod = await lib.rhwp();
  const bytes = await readBytes(file);
  let doc;
  try { doc = new mod.HwpDocument(bytes); }
  catch (e) {
    const m = String(e?.message || e);
    throw new UserError(/암호|password|encrypt/i.test(m)
      ? uiText('암호가 걸린 한글 문서는 열 수 없습니다. 한글 프로그램에서 암호를 푼 뒤 다시 넣어 주세요.')
      : uiText`한글 문서를 열지 못했습니다. 파일이 손상되었거나 지원하지 않는 형식일 수 있습니다. (${m.slice(0, 120)})`);
  }
  const count = doc.pageCount();
  if (!count) { doc.free(); throw new UserError(uiText('쪽이 없는 문서입니다.')); }
  const sizes = [];
  for (let i = 0; i < count; i++) {
    let w = 793.7, hgt = 1122.5;
    try { const info = JSON.parse(doc.getPageInfo(i)); w = info.width || w; hgt = info.height || hgt; } catch { /* 기본 A4 */ }
    sizes.push({ w, h: hgt });
  }
  let fonts = [];
  try { fonts = JSON.parse(doc.getDocumentInfo()).fontsUsed || []; } catch { /* 없어도 됨 */ }
  return { doc, count, sizes, fonts };
}

/** 이 컴퓨터에 설치되지 않은 글꼴 이름들(글자 너비가 기본 글꼴과 똑같으면 없는 것으로 봅니다). */
function missingFonts(names) {
  const g = document.createElement('canvas').getContext('2d');
  const probe = '가나다라한글ABCabc123';
  const width = font => { g.font = font; return g.measureText(probe).width; };
  const base = ['monospace', 'serif'].map(f => width(`40px ${f}`));
  return names.filter(n => n && ['monospace', 'serif'].every((f, i) => width(`40px "${n.replace(/"/g, '')}", ${f}`) === base[i]));
}

/** 한 쪽을 캔버스로 그립니다(흰 바탕). */
async function pageCanvas(hw, i, dpi) {
  const scale = dpi / 96;
  let c = document.createElement('canvas');
  try {
    hw.doc.renderPageToCanvas(i, c, scale);
    if (!c.width || !c.height) throw new Error('empty');
  } catch {
    // 직접 그리기가 안 되면 SVG 를 그림으로 바꿔 그립니다.
    const url = URL.createObjectURL(new Blob([hw.doc.renderPageSvg(i)], { type: 'image/svg+xml' }));
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      c = document.createElement('canvas');
      c.width = Math.round(hw.sizes[i].w * scale);
      c.height = Math.round(hw.sizes[i].h * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    } finally { URL.revokeObjectURL(url); }
  }
  const out = flatten(c, '#ffffff');
  if (out !== c) c.width = c.height = 0;
  return out;
}

// Draw straight into the destination to avoid building and reparsing an intermediate PDF.
async function appendPages(pdf, hw, idx, dpi, progress) {
  for (let k = 0; k < idx.length; k++) {
    progress(k / idx.length, uiText`${k + 1} / ${idx.length}쪽 그리는 중`);
    const i = idx[k], c = await pageCanvas(hw, i, dpi);
    // JPEG 과 PNG 중 작은 쪽을 넣습니다(글자만 있는 쪽은 PNG 가 더 작고 또렷함).
    let blob = await canvasBlob(c, 'image/jpeg', 0.92), png = false;
    if (idx.length <= 40) { const p = await canvasBlob(c, 'image/png'); if (p.size < blob.size) { blob = p; png = true; } }
    c.width = c.height = 0;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const img = png ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
    const w = hw.sizes[i].w * 0.75, hgt = hw.sizes[i].h * 0.75;      // px(96dpi) → pt
    pdf.addPage([w, hgt]).drawImage(img, { x: 0, y: 0, width: w, height: hgt });
    await tick();
  }
}

export async function appendHwp(pdf, file, progress) {
  progress(0, LOADING);
  const hw = await openHwp(file);
  try {
    await appendPages(pdf, hw, hw.sizes.map((_, i) => i), 200, progress);
  } finally { hw.doc.free(); }
}

async function toPdf(hw, idx, dpi, progress) {
  const pdf = await newPdf();
  await appendPages(pdf, hw, idx, dpi, progress);
  progress(1, uiText('저장 중'));
  return savePdf(pdf);
}

async function toText(hw, idx, base, marks, progress) {
  const pages = [];
  let hasText = false;
  for (const [k, i] of idx.entries()) {
    if (k % 10 === 0) {
      progress(k / idx.length, uiText`${k + 1} / ${idx.length}쪽 읽는 중`);
      await tick();
    }
    // rhwp 0.9.1 returns a JSON-encoded string, including line breaks.
    const text = JSON.parse(hw.doc.getPageText(i)).replace(/\r\n?/g, '\n').replace(/\n+$/, '');
    if (text.trim()) hasText = true;
    pages.push(marks ? uiText`── ${i + 1}쪽 ──` + (text ? '\n' + text : '') : text);
  }
  if (!hasText) throw new UserError(uiText('선택한 쪽에서 글자를 찾지 못했습니다. 그림 문서는 PDF로 저장한 뒤 OCR을 이용하세요.'));
  return { name: base + '.txt', text: pages.join('\n\n') + '\n', note: uiText`${idx.length}쪽` };
}

async function toPngs(hw, idx, dpi, base, progress) {
  const out = [];
  for (let k = 0; k < idx.length; k++) {
    progress(k / idx.length, uiText`${k + 1} / ${idx.length}쪽 그리는 중`);
    const c = await pageCanvas(hw, idx[k], dpi);
    out.push({ name: `${base}_${padNum(idx[k] + 1, hw.count)}.png`, blob: await canvasBlob(c, 'image/png'), note: `${c.width}×${c.height}` });
    c.width = c.height = 0;
    await tick();
  }
  return out;
}

/** 인쇄용 틀(글자가 글자로 남는 SVG 쪽들)을 만듭니다. */
export async function buildPrintFrame(hw, idx, title) {
  const kinds = [];
  const body = idx.map(i => {
    const s = hw.sizes[i], key = `${s.w.toFixed(1)}x${s.h.toFixed(1)}`;
    let k = kinds.indexOf(key);
    if (k < 0) k = kinds.push(key) - 1;
    return `<div class="pg s${k}">${hw.doc.renderPageSvg(i)}</div>`;
  }).join('');
  const mmOf = px => (px * 25.4 / 96).toFixed(2) + 'mm';
  const css = 'html,body{margin:0;padding:0;background:#fff}.pg{break-after:page;overflow:hidden}.pg:last-child{break-after:auto}.pg svg{display:block;width:100%;height:100%}'
    + kinds.map((key, k) => { const [w, hgt] = key.split('x').map(Number); return `@page s${k}{size:${mmOf(w)} ${mmOf(hgt)};margin:0}.s${k}{page:s${k};width:${mmOf(w)};height:${mmOf(hgt)}}`; }).join('');
  return makeFrame(frameHtml({ title, css, body }));
}

const OPTIONS = [
  { id: 'pages', type: 'pages', label: uiText('저장할 쪽'), hint: uiText('비워 두면 모든 쪽을 저장합니다.') },
  { id: 'dpi', type: 'seg', label: uiText('해상도'), default: 200, choices: [[150, '150'], [200, '200'], [300, '300']], hint: uiText('화면으로 볼 문서는 150, 인쇄할 문서는 300을 권합니다.') },
];

export default {
  help: [
    uiText('HWP 또는 HWPX 파일을 넣으면 화면에 문서가 보입니다.'),
    uiText('‘PDF로 저장’을 누르면 보이는 모양 그대로 PDF가 만들어집니다.'),
    uiText('PDF에서 글자를 선택·검색해야 하면 ‘인쇄해서 PDF로 저장’을 쓰세요.'),
  ],
  // 화면 없이 실행(점검·다른 도구에서 넘겨받을 때): opts.output = 'pdf' | 'png' | 'txt'
  async run({ files, opts = {}, progress = () => {} }) {
    progress(null, LOADING);
    const hw = await openHwp(files[0]);
    try {
      const idx = [...new Set(exportPages(opts.pages, hw.count))].sort((a, b) => a - b);
      const base = baseName(files[0].name);
      if (opts.output === 'txt') return await toText(hw, idx, base, opts.marks, progress);
      if (opts.output === 'png') return await toPngs(hw, idx, opts.dpi || 200, base, progress);
      return { name: base + '.pdf', bytes: await toPdf(hw, idx, opts.dpi || 200, progress) };
    } finally { hw.doc.free(); }
  },

  async mount(root, ctx) {
    let hw = null, file = null, io = null, urls = [], printFrameEl = null;
    const close = () => {
      io?.disconnect(); io = null;
      urls.forEach(u => URL.revokeObjectURL(u)); urls = [];
      printFrameEl?.remove(); printFrameEl = null;
      try { hw?.doc.free(); } catch { /* 이미 닫힘 */ }
      hw = null;
    };
    ctx.onCleanup(close);

    const drop = dropzone({
      accept: ACCEPT, title: uiText('한글 파일을 골라 주세요'), hint: uiText('HWP · HWPX 파일을 여기로 끌어다 놓거나 눌러서 고르세요'),
      onFiles: fs => load(fs[0]),
    });
    const showDrop = () => { close(); file = null; fill(root, drop); };

    async function load(f) {
      close();
      fill(root, drop);
      try {
        hw = await withProgress(root, async p => { p(null, LOADING); const r = await openHwp(f); p(null, uiText('문서를 여는 중')); return r; }, LOADING);
        file = f;
        showDoc();
      } catch (e) { console.error(e); toast(describeError(e), 'error', 7000); }
    }

    function showDoc() {
      const form = optionsForm(OPTIONS, {});
      const selected = () => [...new Set(exportPages(form.values.pages, hw.count))].sort((a, b) => a - b);
      const base = baseName(file.name);

      // 쪽 미리 보기: 화면에 들어올 때 SVG 를 그림으로 만들어 넣습니다.
      const list = h('div', { class: 'cv-pages' });
      const paint = cell => {
        if (!hw || cell.dataset.done) return;
        cell.dataset.done = '1';
        try {
          const url = URL.createObjectURL(new Blob([hw.doc.renderPageSvg(+cell.dataset.i)], { type: 'image/svg+xml' }));
          urls.push(url);
          cell.querySelector('.cv-page-in').append(h('img', { src: url, alt: uiText`${+cell.dataset.i + 1}쪽`, draggable: false }));
        } catch (err) { console.warn(err); }
      };
      io = new IntersectionObserver(es => {
        for (const e of es) if (e.isIntersecting) { io.unobserve(e.target); paint(e.target); }
      }, { root: list, rootMargin: '600px' });
      hw.sizes.forEach((s, i) => {
        const cell = h('div', { class: 'cv-page', dataset: { i } },
          h('div', { class: 'cv-page-in', style: { aspectRatio: `${s.w} / ${s.h}` } }), h('span', { class: 'cv-page-no' }, `${i + 1} / ${hw.count}`));
        list.append(cell);
        if (i < 2) paint(cell); else io.observe(cell);      // 앞의 두 쪽은 바로 그립니다
      });

      const work = h('div', { class: 'work' });
      const act = async (label, fn) => {
        let idx;
        try { idx = selected(); } catch (e) { return toast(describeError(e), 'warn'); }
        try {
          const outputs = await withProgress(work, p => fn(idx, p), label);
          if (outputs) showResult(root, { outputs, inputs: [file], ctx, onBack: () => { fill(root, work); }, onReset: showDrop });
        } catch (e) { console.error(e); toast(describeError(e), 'error', 7000); }
      };
      const miss = missingFonts(hw.fonts);
      const side = h('aside', { class: 'work-side' }, h('div', { class: 'panel' },
        h('div', { class: 'panel-h' }, uiText('저장')),
        form.el,
        h('button', { class: 'btn btn-primary btn-lg btn-block', onclick: () => act(uiText('PDF를 만드는 중'), async (idx, p) => ({ name: base + '.pdf', bytes: await toPdf(hw, idx, form.values.dpi, p), note: uiText`${idx.length}쪽` })) }, icon('download'), uiText('PDF로 저장')),
        h('div', { class: 'cv-actions' },
          h('button', {
            class: 'btn btn-block', onclick: () => act(uiText('인쇄할 문서를 준비하는 중'), async idx => {
              printFrameEl?.remove();
              printFrameEl = await buildPrintFrame(hw, idx, base);
              printFrame(printFrameEl, base);
              return null;
            }),
          }, icon('print'), uiText('인쇄해서 PDF로 저장 (글자 선택 가능)')),
          h('button', { class: 'btn btn-block', onclick: () => act(uiText('이미지를 만드는 중'), (idx, p) => toPngs(hw, idx, form.values.dpi, base, p)) }, icon('image'), uiText('이미지(PNG)로 저장'))),
        h('p', { class: 'note' }, uiText('‘PDF로 저장’은 쪽을 그림으로 담습니다. 글자를 선택·검색할 수 있는 PDF가 필요하면 ‘인쇄해서 PDF로 저장’을 누르고, 인쇄 창의 ‘대상(프린터)’을 “PDF로 저장”으로 고르세요.')),
        miss.length ? h('p', { class: 'note warn' }, uiText`이 컴퓨터에 없는 글꼴: ${miss.slice(0, 6).join(', ')}${miss.length > 6 ? uiText(' 등') : ''}. 비슷한 글꼴로 바뀌어 줄 바꿈이나 모양이 조금 달라질 수 있습니다.`) : null,
        h('p', { class: 'hint' }, uiText('복잡한 표·그림·수식이 있는 문서는 한글 프로그램에서 볼 때와 다르게 보일 수 있습니다. 저장하기 전에 왼쪽 미리 보기를 꼭 확인해 주세요.'))));
      const main = h('div', { class: 'work-main' }, h('div', { class: 'panel' },
        h('div', { class: 'cv-filebar' }, icon('hwp'), h('span', { class: 'cv-filebar-name', title: file.name }, file.name), h('span', { class: 'muted small' }, uiText`${hw.count}쪽`),
          h('span', { class: 'grow' }), h('button', { class: 'btn btn-sm', onclick: showDrop }, uiText('다른 파일'))),
        list));
      fill(work, main, side);
      fill(root, work);
    }

    // 화면 어디에 놓아도 열리게
    root.addEventListener('dragover', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
    root.addEventListener('drop', e => {
      const f = [...(e.dataTransfer?.files || [])].find(x => /\.hwpx?$/i.test(x.name));
      if (!e.dataTransfer?.files.length) return;
      e.preventDefault();
      if (f) load(f); else toast(uiText('HWP·HWPX 파일만 열 수 있습니다.'), 'warn');
    });

    const first = (ctx.initialFiles || []).find(x => /\.hwpx?$/i.test(x.name));
    fill(root, drop);
    if (first) load(first);
  },
};
