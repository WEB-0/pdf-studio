import { uiText } from '../lang.js';
// PDF 합치기 — PDF·한글·이미지를 넣은 순서대로 하나의 PDF로
import { ACCEPT, baseName, isPdfFile, UserError, describeError } from '../core/files.js';
import { loadPdf, newPdf, savePdf, setOutline, PAPER, embedCanvas } from '../core/pdf.js';
import { fileToCanvas, hasAlpha } from '../core/image.js';

// 단면 스캐너로 앞면 묶음과 뒷면 묶음을 따로 읽은 경우입니다.
async function interleave(files, reverse, progress, rotate) {
  if (files.length !== 2 || !files.every(isPdfFile)) {
    throw new UserError(uiText('앞면 PDF와 뒷면 PDF를 순서대로 두 개만 넣어 주세요.'));
  }
  progress(0, uiText('앞면과 뒷면 쪽 수 확인 중'));
  const front = await loadPdf(files[0]);
  const back = await loadPdf(files[1]);
  const a = front.getPageCount(), b = back.getPageCount();
  if (!b || a < b || a > b + 1) {
    throw new UserError(uiText`앞면 ${a}쪽, 뒷면 ${b}쪽입니다. 두 파일의 쪽 수가 같거나 앞면이 한 쪽 더 많아야 합니다. 파일 순서와 빠진 쪽을 확인해 주세요.`);
  }
  const out = await newPdf();
  progress(0.25, uiText('앞면 복사 중'));
  const fronts = await out.copyPages(front, front.getPageIndices());
  progress(0.5, uiText('뒷면 복사 중'));
  const backs = await out.copyPages(back, back.getPageIndices());
  if (reverse) backs.reverse();
  if (rotate) for (const page of backs) {
    page.setRotation(window.PDFLib.degrees((page.getRotation().angle + 180) % 360));
  }
  fronts.forEach((page, i) => {
    out.addPage(page);
    if (backs[i]) out.addPage(backs[i]);
  });
  progress(1, uiText('저장 중'));
  return { name: baseName(files[0].name) + uiText('_양면스캔.pdf'), bytes: await savePdf(out), note: uiText`앞면 ${a}쪽 + 뒷면 ${b}쪽 · 총 ${a + b}쪽` };
}

export default {
  accept: ACCEPT.pdf + ',' + ACCEPT.image + ',.hwp,.hwpx',
  multiple: true,
  min: 2,
  dropTitle: uiText('합칠 자료를 골라 주세요'),
  dropHint: uiText('PDF · 한글(HWP·HWPX) · 이미지를 함께 넣을 수 있어요.'),
  action: uiText('하나로 합치기'),
  help: [
    uiText('PDF, 한글 문서, 이미지를 한 번에 넣습니다.'),
    uiText('목록에서 끌거나 화살표를 눌러 순서를 정합니다.'),
    uiText('앞면과 뒷면을 따로 스캔했다면 앞면 PDF를 먼저 놓고 ‘앞면·뒷면 번갈아’를 고르세요.'),
    uiText('‘하나로 합치기’를 누르고 결과를 내려받습니다.'),
  ],
  options: [
    { id: 'order', type: 'select', label: uiText('합치는 순서'), default: 'append',
      choices: [['append', uiText('파일 순서대로')], ['interleave', uiText('앞면·뒷면 번갈아 (PDF 2개)')]] },
    { type: 'note', label: uiText('앞면(1·3·5쪽) PDF를 위에, 뒷면(2·4·6쪽) PDF를 아래에 놓으세요. 마지막 장은 앞면만 있어도 됩니다.'), showIf: o => o.order === 'interleave' },
    { id: 'rotateBack', type: 'check', label: uiText('뒷면만 180도 회전'), default: false, showIf: o => o.order === 'interleave' },
    { id: 'reverseBack', type: 'check', label: uiText('뒷면 순서 뒤집기'), hint: uiText('뒷면이 6·4·2쪽처럼 뒤에서부터 스캔됐을 때 켜세요.'), default: false, showIf: o => o.order === 'interleave' },
    { type: 'note', label: uiText('한글 문서는 각 쪽을 그림으로 변환합니다. 글꼴과 줄바꿈을 확인하세요.'), showIf: o => o.order !== 'interleave' },
    { id: 'outline', type: 'check', label: uiText('파일 이름으로 책갈피 만들기'), hint: uiText('PDF 뷰어의 목차에서 문서별로 바로 이동할 수 있어요.'), default: false, showIf: o => o.order !== 'interleave' },
    { id: 'duplex', type: 'check', label: uiText('양면 인쇄용으로 맞추기'), hint: uiText('쪽 수가 홀수인 파일 뒤에 빈 쪽을 넣어, 다음 문서가 새 종이에서 시작하게 합니다.'), default: false, showIf: o => o.order !== 'interleave' },
  ],
  async run({ files, opts, progress }) {
    if (opts.order === 'interleave') return interleave(files, opts.reverseBack, progress, opts.rotateBack);
    const out = await newPdf();
    const marks = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      progress(i / files.length, uiText`${i + 1} / ${files.length} 합치는 중`);
      const start = out.getPageCount();
      if (/\.hwpx?$/i.test(f.name)) {
        try {
          const { appendHwp } = await import('./hwp-to-pdf.js');
          await appendHwp(out, f, (fraction, status) => progress((i + fraction) / files.length, f.name + ' · ' + status));
        } catch (error) {
          throw new UserError(f.name + ' — ' + describeError(error));
        }
      } else if (isPdfFile(f)) {
        const src = await loadPdf(f);
        (await out.copyPages(src, src.getPageIndices())).forEach(p => out.addPage(p));
      } else {
        // 이미지는 A4 한 쪽에 맞춰 넣습니다(가로 사진은 가로 용지).
        const c = await fileToCanvas(f, { maxSide: 3000 });
        const img = await embedCanvas(out, c, hasAlpha(c) ? { format: 'png' } : { format: 'jpeg', quality: 0.9 });
        const [pw, ph] = c.width > c.height ? [PAPER.A4[1], PAPER.A4[0]] : PAPER.A4;
        const k = Math.min(pw / c.width, ph / c.height);
        out.addPage([pw, ph]).drawImage(img, { x: (pw - c.width * k) / 2, y: (ph - c.height * k) / 2, width: c.width * k, height: c.height * k });
      }
      const added = out.getPageCount() - start;
      if (!added) throw new UserError(uiText`“${f.name}” 에는 쪽이 없습니다.`);
      marks.push({ title: baseName(f.name), page: start });
      if (opts.duplex && added % 2 === 1 && i < files.length - 1) {
        // 앞면의 용지와 표시 영역만 맞추고 내용이나 주석은 복사하지 않습니다.
        const last = out.getPage(out.getPageCount() - 1);
        const paper = last.getMediaBox(), crop = last.getCropBox();
        const blank = out.addPage([paper.width, paper.height]);
        blank.setMediaBox(paper.x, paper.y, paper.width, paper.height);
        blank.setCropBox(crop.x, crop.y, crop.width, crop.height);
        blank.setRotation(last.getRotation());
      }
    }
    if (opts.outline) setOutline(out, marks);
    progress(1, uiText('저장 중'));
    return { name: baseName(files[0].name) + uiText('_합침.pdf'), bytes: await savePdf(out) };
  },
};
