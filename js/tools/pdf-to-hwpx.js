import { uiText } from '../lang.js';
// PDF를 한글(HWPX)로 — rhwp 의 PDF 가져오기 기능을 씁니다 (시험판)
import { baseName, UserError, tick } from '../core/files.js';
import { pdfBytes, openDoc, exportPages } from '../core/pdf.js';
import { lib } from '../core/libs.js';

/** rhwp 가 알려 주는 오류 코드를 쉬운 말로 바꿉니다. */
function friendly(e) {
  const m = String(e?.message || e);
  if (/PDF_PASSWORD/.test(m)) return uiText('암호가 걸린 PDF입니다. ‘PDF 암호 풀기’ 도구로 먼저 풀어 주세요.');
  if (/PDF_RESOURCE_LIMIT|out of memory|unreachable|allocation/i.test(m)) return uiText('PDF가 너무 크거나 복잡해서 바꾸지 못했습니다. 쪽 범위를 나눠서 다시 해 보세요.');
  if (/PDF_INVALID_INPUT/.test(m)) return uiText('PDF 파일이 손상되었거나 PDF 형식이 아닙니다. ‘PDF 복구’ 도구를 먼저 써 보세요.');
  if (/PDF_\w*UNSUPPORTED/.test(m)) return uiText('이 PDF에는 아직 지원하지 않는 요소가 들어 있어 바꾸지 못했습니다. (') + (/PDF_\w+/.exec(m) || [''])[0] + ')';
  if (/PDF_IMPORT/.test(m)) return uiText('이 브라우저에서는 PDF 가져오기 기능을 쓸 수 없습니다. (') + m.slice(0, 100) + ')';
  return uiText('PDF를 한글 문서로 바꾸지 못했습니다. (') + m.slice(0, 140) + ')';
}

export default {
  action: uiText('한글(HWPX)로 바꾸기'),
  help: [
    uiText('PDF를 넣고 변환 방식을 고릅니다.'),
    uiText('모양이 중요하면 ‘모양 우선’, 내용을 많이 고칠 거라면 ‘고치기 쉽게’를 고릅니다.'),
    uiText('내려받은 HWPX 파일을 한글에서 열어 어긋난 곳을 손봅니다.'),
  ],
  options: [
    { id: 'layout', type: 'seg', label: uiText('변환 방식'), default: 'fidelity', choices: [['fidelity', uiText('모양 우선')], ['editable', uiText('고치기 쉽게')]], hint: uiText('모양 우선: 글자를 원래 자리에 그대로 놓습니다. 고치기 쉽게: 글을 문단으로 이어 붙여 쪽 나눔이 달라질 수 있습니다.') },
    { id: 'pages', type: 'pages', label: uiText('바꿀 쪽') },
  ],
  note: uiText('시험판 기능입니다. 스캔본(이미지 PDF)은 글자가 변환되지 않으며, 표·글꼴·줄 간격은 원본과 다를 수 있습니다. 중요한 문서는 한글에서 열어 꼭 확인해 주세요.'),
  resultNote: uiText('HWPX는 한글 2014 이상(한컴오피스)에서 열 수 있습니다. 열었을 때 모양이 많이 어긋나면 다른 변환 방식으로 다시 해 보세요.'),
  async run({ files, opts, progress }) {
    const file = files[0];
    const bytes = await pdfBytes(file);
    // 쪽 수 확인(쪽 범위를 풀기 위해)
    const pj = await openDoc(file);
    const total = pj.numPages;
    pj.destroy();
    const idx = [...new Set(exportPages(opts.pages, total))].sort((a, b) => a - b);
    if (idx.length > 1024) throw new UserError(uiText('한 번에 1,024쪽까지만 바꿀 수 있습니다. 쪽 범위를 나눠 주세요.'));
    progress(null, uiText('한글 문서 엔진을 불러오는 중… (처음 한 번, 약 8MB)'));
    const mod = await lib.rhwp();
    if (typeof mod.HwpDocument?.importPdf !== 'function') throw new UserError(uiText('이 브라우저에서는 PDF 가져오기 기능을 쓸 수 없습니다.'));
    progress(null, uiText`${idx.length}쪽을 한글 문서로 바꾸는 중… (화면이 잠시 멈출 수 있어요)`);
    await tick();
    await new Promise(r => setTimeout(r, 30));          // 진행 문구가 화면에 그려질 틈
    let doc;
    try {
      const o = { layout: opts.layout === 'editable' ? 'editable' : 'fidelity' };
      if (idx.length < total) o.sourcePages = idx;
      doc = mod.HwpDocument.importPdf(bytes.slice(), o);
    } catch (e) { console.error(e); throw new UserError(friendly(e)); }
    try {
      const pages = doc.pageCount();
      const out = doc.exportHwpx();
      if (!out || !out.length) throw new UserError(uiText('한글 문서를 만들지 못했습니다.'));
      return { name: baseName(file.name) + '.hwpx', bytes: out, note: uiText`한글 문서 ${pages}쪽` };
    } catch (e) {
      if (e instanceof UserError) throw e;
      console.error(e);
      throw new UserError(friendly(e));
    } finally { doc.free(); }
  },
};
