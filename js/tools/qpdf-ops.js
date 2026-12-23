import { uiText } from '../lang.js';
// PDF 복구(repair) · 웹용 최적화(linearize) — 둘 다 qpdf 로 문서 구조를 다시 씁니다.
// 손상된 파일은 미리 보기(썸네일)를 만들 수 없으므로 기본 화면 대신 간단한 전용 화면을 씁니다.
import { h, fill, icon, toast } from '../core/dom.js';
import { ACCEPT, baseName, fmtBytes, readBytes, describeError, UserError, tick } from '../core/files.js';
import { openDoc, rasterizePdf } from '../core/pdf.js';
import { lib } from '../core/libs.js';
import { dropzone, withProgress, showResult } from '../core/ui.js';
import { looksEncrypted, qpdfSay as qpdf, plainBytes } from './_op-pdfimg.js';

const OPS = {
  repair: {
    action: uiText('복구하기'),
    drop: uiText('열리지 않는 PDF를 골라 주세요'),
    hint: uiText('여러 개를 한꺼번에 넣을 수 있어요.'),
    note: uiText('깨진 색인(xref)을 다시 만들고, 읽을 수 있는 쪽을 모아 새 PDF로 저장합니다. 내려받다 끊긴 파일이나 메일로 받다 깨진 파일에 잘 듣습니다.'),
    help: [
      uiText('열리지 않거나 오류가 나는 PDF를 넣습니다.'),
      uiText('‘복구하기’를 누르면 문서 구조를 다시 만들어 새 파일로 저장합니다.'),
      uiText('심하게 손상된 파일(내용 자체가 빠진 파일)은 되살리지 못할 수 있습니다.'),
    ],
  },
  linearize: {
    action: uiText('웹용으로 최적화하기'),
    drop: uiText('누리집에 올릴 PDF를 골라 주세요'),
    hint: uiText('여러 개를 한꺼번에 넣을 수 있어요.'),
    note: uiText('첫 쪽이 먼저 보이도록 문서 안의 순서를 정리합니다(빠른 웹 보기). 내용과 화질은 바뀌지 않습니다. 용량을 줄이려면 ‘PDF 용량 줄이기’를 먼저 쓰세요.'),
    help: [
      uiText('학교 누리집·알림장에 올릴 PDF를 넣습니다.'),
      uiText('‘웹용으로 최적화하기’를 누릅니다.'),
      uiText('받은 파일을 올리면, 다 내려받기 전에도 첫 쪽부터 바로 보입니다.'),
    ],
  },
};
const opOf = ctx => (ctx && ctx.preset && ctx.preset.op === 'linearize' ? 'linearize' : 'repair');

/** 결과가 실제로 열리는지 확인하고 쪽 수를 셉니다. 못 열면 0 */
async function countPages(bytes) {
  try {
    const d = await openDoc(bytes);
    const n = d.numPages;
    // 첫 쪽을 실제로 읽어 봅니다(쪽 목록만 있고 내용이 깨진 경우를 거르려고).
    await d.getPage(1);
    d.destroy();
    return n;
  } catch { return 0; }
}

async function repairOne(file, progress) {
  const raw = await readBytes(file);
  if (raw.length < 32) throw new UserError(uiText('내용이 거의 없는 파일이라 복구할 수 없습니다.'));
  let bytes = null, how = '';
  // 1) qpdf: 색인을 다시 만들어 줍니다.
  progress(0.1, uiText('문서 구조를 다시 만드는 중'));
  try {
    let src = raw;
    try { bytes = await qpdf(src, []); }
    catch (e) {
      if (!/password/i.test(e.message || '')) throw e;
      src = await plainBytes(file);            // 암호가 걸린 파일이면 암호를 물어 풀고 다시
      bytes = await qpdf(src, []);
    }
    if (!(await countPages(bytes))) bytes = null; else how = uiText('문서 구조를 다시 만들었습니다.');
  } catch (e) { if (e instanceof UserError) throw e; bytes = null; }
  // 2) pdf-lib: 깨진 객체를 건너뛰고 다시 저장
  if (!bytes) {
    progress(0.5, uiText('읽을 수 있는 부분을 모으는 중'));
    try {
      const { PDFDocument } = await lib.pdflib();
      const doc = await PDFDocument.load(raw, { ignoreEncryption: true, throwOnInvalidObject: false, updateMetadata: false });
      const out = await doc.save();
      if (await countPages(out)) { bytes = out; how = uiText('읽을 수 있는 객체만 모아 다시 저장했습니다.'); }
    } catch { /* 다음 방법으로 */ }
  }
  // 3) 화면에는 그릴 수 있다면 쪽을 이미지로라도 살립니다.
  if (!bytes) {
    progress(0.7, uiText('쪽을 이미지로 살려 내는 중'));
    try {
      const out = await rasterizePdf(raw, { dpi: 150, quality: 0.85 });
      if (await countPages(out)) { bytes = out; how = uiText('구조는 되살리지 못해 쪽을 이미지로 살려 냈습니다(글자 검색은 되지 않습니다).'); }
    } catch { /* 포기 */ }
  }
  if (!bytes) return null;
  return { name: uiText`${baseName(file.name)}_복구.pdf`, bytes, tip: how };
}

async function linearizeOne(file) {
  const raw = await readBytes(file);
  const bytes = await plainBytes(file);
  let out;
  try { out = await qpdf(bytes, ['--linearize']); }
  catch (e) {
    if (e.name === 'LibError') throw e;
    throw new UserError(uiText`“${file.name}” 을 처리하지 못했습니다. 파일이 손상되었다면 ‘PDF 복구’를 먼저 써 보세요.`);
  }
  return {
    name: uiText`${baseName(file.name)}_웹용.pdf`, bytes: out,
    tip: looksEncrypted(raw) ? uiText('암호가 풀린 상태로 저장되었습니다. 필요하면 ‘PDF 암호 걸기’로 다시 걸어 주세요.') : '',
  };
}

async function run({ files, progress = () => {}, ctx }) {
  const op = opOf(ctx);
  const outs = [], failed = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const p = (frac, msg) => progress((i + frac) / files.length, (files.length > 1 ? `(${i + 1}/${files.length}) ` : '') + msg);
    if (op === 'linearize') { p(0.2, uiText('순서를 정리하는 중')); outs.push(await linearizeOne(f)); }
    else {
      const r = await repairOne(f, p);
      if (r) outs.push(r); else failed.push(f.name);
    }
    await tick();
  }
  if (!outs.length) throw new UserError(uiText('복구하지 못했습니다. 파일의 내용 자체가 빠져 있거나 PDF가 아닌 파일일 수 있습니다. 보낸 사람에게 다시 받아 보세요.'));
  if (failed.length) outs[0].failed = failed;
  return outs;
}

function resultNote(outs, op) {
  const parts = [];
  if (op === 'repair') {
    if (outs.length === 1 && outs[0].tip) parts.push(outs[0].tip);
    parts.push(uiText('열어서 쪽이 모두 있는지 꼭 확인하세요. 심하게 손상된 파일은 일부 쪽이나 그림이 빠질 수 있습니다.'));
    if (outs[0].failed) parts.push(uiText`복구하지 못한 파일: ${outs[0].failed.join(', ')}`);
  } else {
    parts.push(uiText('‘빠른 웹 보기’가 켜진 PDF입니다. 누리집에 올리면 첫 쪽부터 바로 보입니다.'));
    const tip = outs.find(o => o.tip);
    if (tip) parts.push(tip.tip);
  }
  return parts.join(' ');
}

export default {
  // 사용법은 도구(복구·웹용 최적화)에 따라 다릅니다.
  get help() { return OPS[/web-optimize/.test(location.hash) ? 'linearize' : 'repair'].help; },
  options: [],
  run,
  mount(root, ctx) {
    const op = opOf(ctx), o = OPS[op];
    let files = [];
    const stage = h('div', { class: 'simple' });
    root.append(stage);

    const add = fs => { files = [...files, ...fs]; showWork(); };
    const big = dropzone({ accept: ACCEPT.pdf, multiple: true, title: o.drop, hint: o.hint, onFiles: add });
    const showEmpty = () => { files = []; fill(stage, big); };

    function showWork() {
      const list = h('div', { class: 'filelist' }, files.map((f, i) => h('div', { class: 'fileitem' },
        h('div', { class: 'fi-thumb' }, icon(op === 'repair' ? 'wrench' : 'file')),
        h('div', { class: 'fi-main' }, h('div', { class: 'fi-name', title: f.name }, f.name), h('span', { class: 'fi-meta' }, fmtBytes(f.size))),
        h('button', { class: 'icon-btn sm', 'aria-label': uiText('목록에서 빼기'), onclick: () => { files.splice(i, 1); files.length ? showWork() : showEmpty(); } }, icon('close')))));
      fill(stage, h('div', { class: 'work' },
        h('div', { class: 'work-main' }, h('div', { class: 'panel' }, list,
          dropzone({ accept: ACCEPT.pdf, multiple: true, title: uiText('파일 더 넣기'), onFiles: add, compact: true }))),
        h('aside', { class: 'work-side' }, h('div', { class: 'panel' },
          h('p', { class: 'note op-first' }, o.note),
          h('button', { class: 'btn btn-primary btn-lg btn-block', onclick: go }, o.action)))));
    }

    let running = false;
    async function go() {
      if (running || !files.length) return;
      running = true;
      const inputs = [...files];
      try {
        const outs = await withProgress(stage, progress => run({ files: inputs, progress, ctx }));
        showResult(stage, { outputs: outs, inputs, ctx, onBack: showWork, onReset: showEmpty, note: resultNote(outs, op) });
        ctx.done && ctx.done();
      } catch (e) {
        console.error(e);
        toast(describeError(e), 'error', 7000);
      } finally { running = false; }
    }

    // 화면 어디에 놓아도 파일이 들어가게
    root.addEventListener('dragover', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
    root.addEventListener('drop', e => {
      if (!e.dataTransfer || !e.dataTransfer.files.length || running) return;
      e.preventDefault();
      const fs = [...e.dataTransfer.files].filter(f => /\.pdf$/i.test(f.name) || /pdf/i.test(f.type));
      if (fs.length) add(fs); else toast(uiText('PDF 파일만 넣을 수 있습니다.'), 'warn');
    });

    if (ctx.initialFiles && ctx.initialFiles.length) add(ctx.initialFiles); else showEmpty();
  },
};
