// PDF 합치기 — PDF와 이미지를 넣은 순서대로 하나의 PDF로
import { ACCEPT, baseName, isPdfFile, UserError } from '../core/files.js';
import { loadPdf, newPdf, savePdf, setOutline, PAPER, embedCanvas } from '../core/pdf.js';
import { fileToCanvas, hasAlpha } from '../core/image.js';

export default {
  accept: ACCEPT.pdf + ',' + ACCEPT.image,
  multiple: true,
  min: 2,
  dropTitle: '합칠 PDF를 모두 골라 주세요',
  dropHint: '여러 파일을 한꺼번에 끌어다 놓을 수 있어요. 이미지(JPG·PNG)도 함께 넣을 수 있습니다.',
  action: '하나로 합치기',
  help: [
    '합칠 PDF(이미지도 가능)를 모두 넣습니다.',
    '목록에서 끌거나 화살표를 눌러 순서를 정합니다.',
    '‘하나로 합치기’를 누르고 결과를 내려받습니다.',
  ],
  options: [
    { id: 'outline', type: 'check', label: '파일 이름으로 책갈피 만들기', hint: 'PDF 뷰어의 목차에서 문서별로 바로 이동할 수 있어요.', default: false },
    { id: 'duplex', type: 'check', label: '양면 인쇄용으로 맞추기', hint: '쪽 수가 홀수인 파일 뒤에 빈 쪽을 넣어, 다음 문서가 새 종이에서 시작하게 합니다.', default: false },
  ],
  async run({ files, opts, progress }) {
    const out = await newPdf();
    const marks = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      progress(i / files.length, `${i + 1} / ${files.length} 합치는 중`);
      const start = out.getPageCount();
      if (isPdfFile(f)) {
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
      if (!added) throw new UserError(`“${f.name}” 에는 쪽이 없습니다.`);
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
    progress(1, '저장 중');
    return { name: baseName(files[0].name) + '_합침.pdf', bytes: await savePdf(out) };
  },
};
