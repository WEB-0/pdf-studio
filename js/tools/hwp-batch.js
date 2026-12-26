import { uiText } from '../lang.js';
import { describeError, UserError } from '../core/files.js';
import hangul from './hwp-to-pdf.js';

export default {
  accept: '.hwp,.hwpx',
  multiple: true,
  action: uiText('문서별로 변환하기'),
  dropTitle: uiText('변환할 한글 파일을 골라 주세요'),
  dropHint: uiText('HWP · HWPX 여러 개를 함께 넣어도 됩니다.'),
  help: [
    uiText('한글 문서를 넣고 문서마다 받을 파일 형식을 고릅니다.'),
    uiText('문서마다 같은 쪽을 뽑으려면 범위를 적습니다. 비워 두면 전부 변환합니다.'),
    uiText('변환한 파일을 하나씩 받거나 ZIP으로 한꺼번에 받습니다.'),
  ],
  options: [
    { id: 'output', type: 'seg', label: uiText('문서별 저장 형식'), default: 'pdf',
      choices: [['pdf', 'PDF'], ['txt', 'TXT'], ['png', 'PNG']] },
    { id: 'pages', type: 'pages', label: uiText('저장할 쪽'), hint: uiText('모든 문서에 같은 범위를 적용합니다. 첫 쪽만 필요하면 1을 입력하세요.') },
    { id: 'dpi', type: 'seg', label: uiText('해상도'), default: 150, choices: [[150, '150'], [200, '200'], [300, '300']], showIf: o => o.output !== 'txt' },
    { id: 'marks', type: 'check', label: uiText('쪽 구분 표시 넣기'), default: false, showIf: o => o.output === 'txt' },
  ],
  note: uiText('PDF는 문서별로, PNG는 쪽별로 저장합니다. TXT는 본문 글자를 추출하며 표와 그림의 배치는 유지되지 않습니다. 스캔한 그림의 글자는 OCR을 이용하세요.'),
  async run({ files, opts, progress }) {
    const results = [];
    // Process one document at a time. Release the WASM handle before opening the next.
    for (const [i, file] of files.entries()) {
      try {
        const out = await hangul.run({ files: [file], opts, progress: (fraction, label) =>
          progress((i + (fraction ?? 0)) / files.length, `${i + 1} / ${files.length} · ${file.name} · ${label}`) });
        results.push(...(Array.isArray(out) ? out : [out]));
      } catch (error) {
        throw new UserError(file.name + ' — ' + describeError(error));
      }
    }
    return results;
  },
};
