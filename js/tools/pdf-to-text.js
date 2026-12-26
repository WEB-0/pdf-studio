import { uiText } from '../lang.js';
// PDF 글자 추출 — 본문 글자만 뽑아 TXT로
import { baseName, UserError, tick } from '../core/files.js';
import { openDoc, pageText, exportPages, formatPages } from '../core/pdf.js';
import { h } from '../core/dom.js';

/** 한 쪽의 글자. 줄마다 빈 줄이 끼어 나오는 문서는 빈 줄을 걷어 냅니다. */
async function readPage(doc, n) {
  const t = await pageText(doc, n);
  const lines = t.split('\n').filter(l => l.trim()).length;
  const gaps = (t.match(/\n\n/g) || []).length;
  return lines > 2 && gaps >= (lines - 1) * 0.8 ? t.replace(/\n{2,}/g, '\n') : t;
}

export default {
  action: uiText('글자 추출하기'),
  help: [
    uiText('PDF를 넣습니다.'),
    uiText('일부 쪽만 필요하면 ‘추출할 쪽’에 “1-3, 5” 처럼 적습니다.'),
    uiText('결과 화면에서 바로 복사하거나 TXT 파일로 내려받습니다.'),
  ],
  options: [
    { id: 'pages', type: 'pages', label: uiText('추출할 쪽'), hint: uiText('비워 두면 모든 쪽에서 추출합니다.') },
    { id: 'separate', type: 'check', label: uiText('쪽마다 TXT 파일 만들기'), hint: uiText('선택 순서와 원본 쪽 번호를 파일 이름에 넣습니다. 빈 쪽도 유지합니다.'), default: false },
    { id: 'formFeed', type: 'check', label: uiText('쪽 사이에 페이지 나눔 문자 넣기'), default: false,
      showIf: o => !o.separate, hint: uiText('한 TXT 파일에서 빈 쪽까지 구분합니다. 페이지 나눔 문자(FF)는 편집기에 따라 보이지 않을 수 있습니다.') },
    { id: 'marks', type: 'check', label: uiText('쪽 구분 표시 넣기'), hint: uiText('쪽이 바뀌는 곳에 “── 3쪽 ──” 줄을 넣습니다.'), default: false },
  ],
  note: uiText('스캔한 문서처럼 글자가 그림으로 들어 있는 PDF에서는 추출되지 않습니다. 그럴 때는 ‘글자 인식 (OCR)’ 도구를 써 주세요. 표나 여러 단으로 된 문서는 글자 순서가 원본과 다를 수 있습니다.'),
  // 고른 범위의 첫 쪽에서 뽑힌 글자를 보여 줍니다.
  async preview({ files, opts }) {
    const doc = await openDoc(files[0]);
    try {
      const first = exportPages(opts.pages, doc.numPages)[0];
      const text = await readPage(doc, first + 1);
      return h('div', { class: 'cv-textprev' },
        h('div', { class: 'cv-textprev-cap' }, uiText`${first + 1}쪽에서 찾은 글자`),
        text ? h('pre', null, text.length > 3000 ? text.slice(0, 3000) + '\n…' : text)
          : h('p', { class: 'muted' }, uiText('이 쪽에는 추출할 수 있는 글자가 없습니다.')));
    } finally { doc.destroy(); }
  },
  async run({ files, opts, progress }) {
    const file = files[0];
    const doc = await openDoc(file);
    try {
      const idx = exportPages(opts.pages, doc.numPages);
      const parts = [];
      const empty = [];
      let count = 0;
      for (let k = 0; k < idx.length; k++) {
        if (k % 5 === 0) { progress(k / idx.length, uiText`${k + 1} / ${idx.length}쪽 읽는 중`); await tick(); }
        const t = await readPage(doc, idx[k] + 1);
        // 합친 TXT가 아닌 원본에서 읽은 본문만 셉니다.
        if (!t) empty.push(idx[k]);
        for (const char of t) if (!/\s/.test(char)) count++;
        if (opts.marks) parts.push(uiText`── ${idx[k] + 1}쪽 ──` + (t ? '\n' + t : ''));
        else if (t || opts.separate || opts.formFeed) parts.push(t);
      }
      if (!count) throw new UserError(uiText('추출할 수 있는 글자가 없습니다. 스캔한 문서라면 ‘글자 인식 (OCR)’ 도구를 먼저 써 주세요.'));
      if (opts.separate) {
        const width = String(idx.length).length;
        return parts.map((part, i) => ({
          name: `${baseName(file.name)}_${String(i + 1).padStart(width, '0')}_p${idx[i] + 1}.txt`,
          text: part ? part + '\n' : '',
        }));
      }
      // 마지막 쪽이 비어 있으면 끝의 FF 뒤에 줄바꿈을 덧붙이지 않는다.
      const text = opts.formFeed ? parts.join('\f') : parts.join('\n\n') + '\n';
      return {
        name: baseName(file.name) + '.txt', text,
        note: uiText`본문 ${count.toLocaleString('ko-KR')}자 (공백 제외)`
          + (empty.length ? uiText` · 추출된 글자가 없는 쪽: ${formatPages(empty)}쪽` : ''),
      };
    } finally { doc.destroy(); }
  },
};
