import { uiText } from '../lang.js';
// 문서 정보 보기·수정 / 작성자 정보 지우기
import { ACCEPT, baseName, fmtBytes, readBytes, isPdfFile, describeError, UserError } from '../core/files.js';
import { h, fill, icon, toast } from '../core/dom.js';
import { loadPdf, savePdf, pdfBytes, viewInfo, toMm, formatPages } from '../core/pdf.js';
import { dropzone, withProgress, showResult } from '../core/ui.js';

const EDIT = [['Title', uiText('제목')], ['Author', uiText('작성자')], ['Subject', uiText('주제')], ['Keywords', uiText('키워드')]];
const MORE = [['Creator', uiText('만든 프로그램')], ['Producer', uiText('PDF 변환기')], ['CreationDate', uiText('만든 날짜')], ['ModDate', uiText('고친 날짜')]];
const SIZES = [['A3', 297, 420], ['A4', 210, 297], ['A5', 148, 210], ['A6', 105, 148], ['B4', 257, 364], ['B5', 182, 257], ['B6', 128, 182], ['Letter', 216, 279], ['Legal', 216, 356]];

function paperName(w, hh) {
  const a = Math.min(w, hh), b = Math.max(w, hh);
  const hit = SIZES.find(s => Math.abs(s[1] - a) <= 2 && Math.abs(s[2] - b) <= 2);
  const dir = Math.abs(w - hh) < 1 ? '' : w > hh ? uiText(' 가로') : uiText(' 세로');
  return `${hit ? hit[0] + dir + ' · ' : ''}${Math.round(w)} × ${Math.round(hh)} mm`;
}

function fmtDate(d) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}. ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Info 사전의 값을 사람이 읽을 글자로 */
function infoText(doc, key) {
  const { PDFName, PDFString, PDFHexString } = window.PDFLib;
  const info = doc.context.lookup(doc.context.trailerInfo.Info);
  const v = info && info.lookup ? info.lookup(PDFName.of(key)) : null;
  if (!(v instanceof PDFString || v instanceof PDFHexString)) return '';
  if (/Date$/.test(key)) { try { return fmtDate(v.decodeDate()); } catch { /* 형식이 다르면 적힌 그대로 */ } }
  try { return v.decodeText().trim(); } catch { return ''; }
}

/** 파일의 문서 정보를 읽습니다. */
export async function readInfo(file) {
  const { PDFName, PDFDict, PDFArray } = window.PDFLib || {};
  const raw = file instanceof Uint8Array ? file : await readBytes(file);
  const head = new TextDecoder('latin1').decode(raw.subarray(0, 1024));
  const tail = new TextDecoder('latin1').decode(raw.subarray(Math.max(0, raw.length - 4096)));
  const doc = await loadPdf(file);
  const L = window.PDFLib;
  const N = s => L.PDFName.of(s);
  const groups = new Map(), rotations = new Map();
  for (const [index, p] of doc.getPages().entries()) {
    const v = viewInfo(p);
    if (v.rot) {
      if (!rotations.has(v.rot)) rotations.set(v.rot, []);
      rotations.get(v.rot).push(index);
    }
    const key = paperName(toMm(v.W), toMm(v.H));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(index);
  }
  const sizes = [...groups].map(([name, indices]) => [name, indices.length, formatPages(indices)]).sort((a, b) => b[1] - a[1]);
  const outlines = doc.catalog.lookup(N('Outlines'));
  let marks = 0;
  try { marks = Math.abs(outlines instanceof L.PDFDict ? outlines.lookup(N('Count')).asNumber() : 0); } catch { marks = outlines ? -1 : 0; }
  let fields = 0;
  try { const af = doc.catalog.lookup(N('AcroForm')); const fs = af instanceof L.PDFDict ? af.lookup(N('Fields')) : null; fields = fs instanceof L.PDFArray ? fs.size() : 0; } catch { /* 없음 */ }
  const info = {};
  for (const [k] of [...EDIT, ...MORE]) info[k] = infoText(doc, k);
  void PDFName; void PDFDict; void PDFArray;
  return {
    info, doc,
    pages: doc.getPageCount(), sizes,
    rotations: [...rotations].map(([angle, indices]) => [angle, formatPages(indices)]),
    version: (/%PDF-(\d\.\d)/.exec(head) || [, '?'])[1],
    encrypted: /\/Encrypt\b/.test(tail) || /\/Encrypt\b/.test(head),
    xmp: !!doc.catalog.get(N('Metadata')),
    marks, fields,
  };
}

/** 제목·작성자·주제·키워드를 고칩니다. values: { Title, Author, Subject, Keywords } (빈 글자는 지움) */
export async function editInfo(file, values) {
  const { PDFName, PDFHexString, PDFRef } = window.PDFLib || (await loadPdf(file), window.PDFLib);
  const doc = await loadPdf(file);
  const info = doc.getInfoDict();
  for (const [k] of EDIT) {
    if (!(k in values)) continue;
    const v = String(values[k] ?? '').trim();
    if (v) info.set(PDFName.of(k), PDFHexString.fromText(v)); else info.delete(PDFName.of(k));
  }
  doc.setModificationDate(new Date());
  // XMP 에는 예전 값이 남아 있어 뷰어에 따라 그쪽을 보여 주므로 없앱니다.
  const m = doc.catalog.get(PDFName.of('Metadata'));
  doc.catalog.delete(PDFName.of('Metadata'));
  if (m instanceof PDFRef) doc.context.delete(m);
  return savePdf(doc);
}

/** 문서 정보(Info·XMP·프로그램 흔적)를 모두 지웁니다. → { bytes, removed: { xmp, piece, authors } } */
export async function stripInfo(file, { annotAuthors = true } = {}) {
  const doc = await loadPdf(file);
  const { PDFName, PDFDict, PDFStream, PDFRef } = window.PDFLib;
  const N = s => PDFName.of(s);
  const ctx = doc.context;
  const removed = { xmp: 0, piece: 0, authors: 0 };
  // 1) 문서 정보 사전은 개체째로 없앱니다(파일 안에 찌꺼기로도 남지 않게).
  const infoRef = ctx.trailerInfo.Info;
  if (infoRef instanceof PDFRef) ctx.delete(infoRef);
  ctx.trailerInfo.Info = undefined;
  // 2) XMP(문서·쪽·그림에 붙은 것 모두), 프로그램이 남긴 자료(PieceInfo), 마지막 수정 시각
  const kill = [];
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    const d = obj instanceof PDFStream ? obj.dict : obj instanceof PDFDict ? obj : null;
    if (!d) continue;
    if (obj instanceof PDFStream && d.get(N('Type')) === N('Metadata')) { kill.push(ref); removed.xmp++; continue; }
    if (d.has(N('Metadata'))) d.delete(N('Metadata'));
    if (d.has(N('PieceInfo'))) { d.delete(N('PieceInfo')); d.delete(N('LastModified')); removed.piece++; }
    // 3) 메모·주석에 적힌 작성자 이름(입력 칸은 이름표라서 건드리지 않음)
    if (annotAuthors && d.get(N('Type')) === N('Annot') || (annotAuthors && d.has(N('Subtype')) && d.has(N('Rect')))) {
      if (d.get(N('Subtype')) !== N('Widget') && !d.has(N('FT')) && d.has(N('T'))) { d.delete(N('T')); removed.authors++; }
    }
  }
  kill.forEach(r => ctx.delete(r));
  return { bytes: await savePdf(doc), removed };
}

export default {
  help: [
    uiText('PDF를 넣으면 쪽 수·용지 크기·작성자·만든 프로그램 같은 문서 정보를 보여 줍니다.'),
    uiText('제목·작성자 등을 고친 뒤 ‘저장하기’를 누르면 정보가 바뀐 PDF를 받습니다.'),
    uiText('외부로 보내는 파일은 ‘문서 정보 모두 지우기’로 작성자·프로그램 기록을 지울 수 있습니다.'),
  ],
  // 화면 없이 실행(점검용): opts.mode 'remove' | 'edit'
  async run({ files, opts, ctx }) {
    const mode = opts.mode || (ctx && ctx.preset && ctx.preset.mode) || 'edit';
    if (mode === 'remove') return { name: baseName(files[0].name) + uiText('_정보삭제.pdf'), bytes: (await stripInfo(files[0], { annotAuthors: opts.annotAuthors !== false })).bytes };
    return { name: baseName(files[0].name) + uiText('_정보수정.pdf'), bytes: await editInfo(files[0], opts) };
  },
  mount(root, ctx) {
    const removeMode = ctx.preset && ctx.preset.mode === 'remove';
    const dz = dropzone({ accept: ACCEPT.pdf, title: uiText('PDF를 골라 주세요'), hint: removeMode ? uiText('작성자·프로그램 기록을 지울 PDF를 끌어다 놓거나 눌러서 고르세요') : uiText('문서 정보를 볼 PDF를 끌어다 놓거나 눌러서 고르세요'), onFiles: fs => open(fs[0]) });
    const showEmpty = () => fill(root, dz);

    const row = (k, v, cls) => h('tr', cls ? { class: cls } : null, h('th', null, k), h('td', null, v || h('span', { class: 'muted' }, uiText('없음'))));

    async function open(file) {
      let d;
      try { d = await withProgress(root, async () => { await pdfBytes(file); return readInfo(file); }, uiText('문서를 읽고 있어요…')); }
      catch (e) { console.error(e); toast(describeError(e), 'error', 6000); return; }
      render(file, d);
    }

    function render(file, d) {
      const sizeText = d.sizes.length === 1 ? d.sizes[0][0]
        : h('div', null, d.sizes.map(([s, n, range]) =>
          h('details', null, h('summary', null, uiText`${s} (${n}쪽)`), h('div', { class: 'muted' }, uiText`원본 쪽 번호 · ${range}`))));
      const basic = h('table', { class: 'ly-info' }, h('tbody', null,
        row(uiText('파일 이름'), file.name),
        row(uiText('파일 크기'), fmtBytes(file.size)),
        row(uiText('쪽 수'), uiText`${d.pages}쪽`),
        row(uiText('쪽 크기'), sizeText),
        row(uiText('쪽 회전 설정'), d.rotations.length ? h('div', null, d.rotations.map(([angle, range]) =>
          h('div', null, uiText`${angle}° · 원본 ${range}쪽`))) : uiText('없음')),
        row(uiText('PDF 버전'), d.version),
        row(uiText('암호'), d.encrypted ? uiText('걸려 있음 (저장하면 암호가 풀린 파일이 됩니다)') : uiText('없음')),
        row(uiText('책갈피'), d.marks ? (d.marks > 0 ? uiText`${d.marks}개` : uiText('있음')) : uiText('없음')),
        row(uiText('입력 칸'), d.fields ? uiText`${d.fields}개` : uiText('없음'))));

      const inputs = {};
      const hasAny = [...EDIT, ...MORE].some(([k]) => d.info[k]) || d.xmp;
      const personal = h('table', { class: 'ly-info' }, h('tbody', null,
        EDIT.map(([k, label]) => removeMode
          ? row(label, d.info[k], d.info[k] ? 'ly-hit' : '')
          : h('tr', null, h('th', null, label), h('td', null, inputs[k] = h('input', { class: 'inp', type: 'text', value: d.info[k], placeholder: uiText('없음'), spellcheck: false })))),
        MORE.map(([k, label]) => row(label, d.info[k], removeMode && d.info[k] ? 'ly-hit' : '')),
        row(uiText('숨은 정보(XMP)'), d.xmp ? uiText('있음') : '', removeMode && d.xmp ? 'ly-hit' : '')));

      const again = h('button', { class: 'btn', onclick: showEmpty }, icon('plus'), uiText('다른 파일'));
      const author = h('input', { type: 'checkbox', checked: true });
      const doRemove = async () => {
        try {
          const res = await withProgress(root, () => stripInfo(file, { annotAuthors: author.checked }), uiText('문서 정보를 지우고 있어요…'));
          const after = await readInfo(res.bytes);
          const out = showResult(root, {
            outputs: { name: baseName(file.name) + uiText('_정보삭제.pdf'), bytes: res.bytes }, inputs: [file], ctx,
            onBack: () => render(file, d), onReset: showEmpty,
            note: uiText('문서 정보만 지웁니다. 본문에 적힌 이름이나 사진 속 정보는 그대로이니 필요하면 ‘개인정보 가리기’를 함께 쓰세요.'),
          });
          void out;
          // 지우기 전·후 비교
          const cmp = h('table', { class: 'ly-info ly-cmp' },
            h('thead', null, h('tr', null, h('th', null, uiText('항목')), h('th', null, uiText('지우기 전')), h('th', null, uiText('지운 뒤')))),
            h('tbody', null,
              [...EDIT, ...MORE].map(([k, label]) => h('tr', null, h('th', null, label), h('td', null, d.info[k] || h('span', { class: 'muted' }, uiText('없음'))), h('td', null, after.info[k] || h('span', { class: 'ly-ok' }, uiText('없음'))))),
              h('tr', null, h('th', null, uiText('숨은 정보(XMP)')), h('td', null, d.xmp ? uiText`있음${res.removed.xmp > 1 ? uiText` (${res.removed.xmp}개)` : ''}` : h('span', { class: 'muted' }, uiText('없음'))), h('td', null, after.xmp ? uiText('있음') : h('span', { class: 'ly-ok' }, uiText('없음')))),
              res.removed.piece ? h('tr', null, h('th', null, uiText('프로그램 작업 기록')), h('td', null, uiText`${res.removed.piece}곳`), h('td', null, h('span', { class: 'ly-ok' }, uiText('없음')))) : null,
              res.removed.authors ? h('tr', null, h('th', null, uiText('주석 작성자 이름')), h('td', null, uiText`${res.removed.authors}개`), h('td', null, h('span', { class: 'ly-ok' }, uiText('없음')))) : null));
          root.append(h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, uiText('지운 내용')), cmp));
          ctx.done && ctx.done();
        } catch (e) { console.error(e); toast(describeError(e), 'error', 6000); }
      };
      const doSave = async () => {
        const values = Object.fromEntries(EDIT.map(([k]) => [k, inputs[k].value]));
        try {
          const bytes = await withProgress(root, () => editInfo(file, values), uiText('저장하고 있어요…'));
          showResult(root, { outputs: { name: baseName(file.name) + uiText('_정보수정.pdf'), bytes }, inputs: [file], ctx, onBack: () => open(file), onReset: showEmpty });
          ctx.done && ctx.done();
        } catch (e) { console.error(e); toast(describeError(e), 'error', 6000); }
      };

      const authorOpt = h('label', { class: 'field field-check' }, author, h('span', { class: 'switch' }), h('span', { class: 'check-lab' }, uiText('메모·주석에 남은 작성자 이름도 지우기')));
      const side = removeMode
        ? h('div', { class: 'panel' },
          h('div', { class: 'panel-h' }, uiText('지우기')),
          h('p', { class: 'note' + (hasAny ? '' : ' warn') }, hasAny ? uiText('파란색으로 표시된 정보가 모두 지워집니다. 원본 파일은 바뀌지 않고 새 파일이 만들어집니다.') : uiText('이 파일에는 눈에 띄는 문서 정보가 없습니다. 그래도 숨은 기록까지 한 번 더 정리할 수 있습니다.')),
          authorOpt,
          h('button', { class: 'btn btn-primary btn-lg btn-block', onclick: doRemove }, uiText('문서 정보 모두 지우기')),
          h('div', { class: 'ly-foot' }, again))
        : h('div', { class: 'panel' },
          h('div', { class: 'panel-h' }, uiText('저장')),
          h('p', { class: 'note' }, uiText('제목·작성자·주제·키워드를 고친 뒤 저장하세요. 칸을 비우면 그 정보는 지워집니다.')),
          h('button', { class: 'btn btn-primary btn-lg btn-block', onclick: doSave }, uiText('저장하기')),
          h('div', { class: 'form-h' }, uiText('외부로 보낼 파일이라면')),
          authorOpt,
          h('button', { class: 'btn btn-block', onclick: doRemove }, icon('eraser'), uiText('문서 정보 모두 지우기')),
          h('div', { class: 'ly-foot' }, again));

      fill(root, h('div', { class: 'work' },
        h('div', { class: 'work-main' },
          h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, removeMode ? uiText('지워질 정보') : uiText('문서 정보 (고칠 수 있음)')), personal),
          h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, uiText('파일')), basic)),
        h('aside', { class: 'work-side' }, side)));
    }

    const first = (ctx.initialFiles || []).find(isPdfFile);
    showEmpty();
    if (first) open(first);
    void UserError;
  },
};
