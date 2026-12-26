import { uiText } from '../lang.js';
import { ACCEPT, baseName, describeError, tick, UserError } from '../core/files.js';
import { fileToCanvas, encode, hasAlpha } from '../core/image.js';
import { lib } from '../core/libs.js';

function captionFor(file, index, mode) {
  if (mode === 'number') return uiText`사진 ${index + 1}`;
  if (mode !== 'name') return '';
  const name = Array.from(baseName(file.name).replace(/[\u0000-\u001f]/g, ' '));
  return name.length <= 40 ? name.join('') : name.slice(0, 39).join('') + '…';
}

// Inserting a break into a paragraph that already contains a picture can
// move that picture across the break. Lay out all the paragraphs first.
function preparePages(doc, files, mode) {
  return files.map((file, i) => {
    let p = doc.getParagraphCount(0) - 1;
    if (i) p = JSON.parse(doc.insertPageBreak(0, p, 0)).paraIdx;
    const caption = captionFor(file, i, mode);
    if (caption) {
      doc.insertText(0, p, 0, caption);
      doc.splitParagraph(0, p, doc.getParagraphLength(0, p));
      p = doc.getParagraphCount(0) - 1;
    }
    return p;
  });
}

export default {
  accept: ACCEPT.image,
  multiple: true,
  dropTitle: uiText('한글 문서에 넣을 사진을 고르세요'),
  action: uiText('사진으로 한글 문서 만들기'),
  help: [
    uiText('이미지를 넣고 순서를 정합니다.'),
    uiText('사진 위에 넣을 제목을 고르세요. 제목은 한글에서 고칠 수 있습니다.'),
    uiText('한 쪽에 한 장씩 담은 HWPX를 내려받습니다.'),
  ],
  options: [
    { id: 'caption', type: 'select', label: uiText('사진 위 제목'), default: 'none',
      choices: [['none', uiText('없음')], ['number', uiText('사진 번호')], ['name', uiText('파일 이름 (최대 40자)')]] },
    { id: 'width', type: 'seg', label: uiText('사진 최대 너비'), default: 140, choices: [[90, '90 mm'], [120, '120 mm'], [140, '140 mm']] },
  ],
  note: uiText('사진을 자르지 않고 비율을 유지합니다. 그림 속 글자는 편집되지 않습니다. 배포하기 전에 한글에서 쪽 배치를 확인하세요.'),
  async run({ files, opts, progress }) {
    progress(null, uiText('한글 문서 엔진을 불러오는 중… (처음 한 번, 약 8MB)'));
    const { HwpDocument } = await lib.rhwp();
    const doc = HwpDocument.createEmpty();
    try {
      doc.createBlankDocument();
      const targets = preparePages(doc, files, opts.caption);
      // HWPUNIT is 1/7200 inch. Leave room for a heading and its line spacing.
      const unit = 7200 / 25.4;
      const width = [90, 120, 140].includes(opts.width) ? opts.width : 140;
      for (const [i, file] of files.entries()) {
        progress(i / files.length, uiText`${i + 1} / ${files.length}장 넣는 중`);
        let c;
        try {
          c = await fileToCanvas(file, { maxSide: 2400 });
          const format = hasAlpha(c) ? 'png' : 'jpg';
          const data = new Uint8Array(await (await encode(c, format, 0.92)).arrayBuffer());
          const scale = unit * Math.min(width / c.width, 185 / c.height);
          const result = doc.insertPicture(0, targets[i], 0, '', data,
            Math.max(1, Math.round(c.width * scale)), Math.max(1, Math.round(c.height * scale)),
            c.width, c.height, format, uiText`사진 ${i + 1}`);
          if (!JSON.parse(result).ok) throw new UserError(uiText('사진을 문서에 넣지 못했습니다.'));
        } catch (error) {
          throw new UserError(file.name + ' — ' + describeError(error));
        } finally { if (c) c.width = c.height = 0; }
        await tick();
      }
      progress(1, uiText('저장 중'));
      const bytes = doc.exportHwpx();
      if (!bytes.length) throw new UserError(uiText('한글 문서를 만들지 못했습니다.'));
      return { bytes, name: baseName(files[0].name) + '.hwpx' };
    } finally { doc.free(); }
  },
};
