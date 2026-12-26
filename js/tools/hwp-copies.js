import { english, uiText } from '../lang.js';
import { h } from '../core/dom.js';
import { baseName, tick, UserError } from '../core/files.js';
import { openHwp } from './hwp-to-pdf.js';

function settings(opts) {
  const marker = opts.marker || '';
  if (!marker.trim()) throw new UserError(uiText('원본에 있는 표시 문구를 입력하세요.'));
  const values = (opts.values || '').split(/\r\n?|\n/).map(line => line.trim()).filter(Boolean);
  if (values.some(value => value.includes(marker))) {
    throw new UserError(uiText('바꿀 내용에 표시 문구가 그대로 들어 있습니다.'));
  }
  return { marker, values };
}

function matches(doc, marker) {
  const count = JSON.parse(doc.searchAllText(marker, true, true)).length;
  if (!count) throw new UserError(uiText('표시 문구를 찾지 못했습니다. 원본의 띄어쓰기와 대소문자를 확인하세요.'));
  return count;
}

export default {
  accept: '.hwp,.hwpx',
  action: uiText('한글 사본 만들기'),
  dropTitle: uiText('사본을 만들 한글 양식을 고르세요'),
  dropHint: uiText('HWP 또는 HWPX 한 개를 넣으세요.'),
  help: [
    uiText('한글 문서에서 바꿔 넣을 곳에 {{학급}}처럼 고유한 문구를 적어 두세요.'),
    uiText('표시 문구를 원본과 똑같이 적고 아래 칸에 반 이름을 한 줄씩 입력하세요.'),
    uiText('바뀔 곳의 개수를 확인하고 사본을 만드세요. 각 파일과 ZIP을 내려받을 수 있습니다.'),
  ],
  options: [
    { id: 'marker', type: 'text', label: uiText('원본의 표시 문구'), default: english ? '{{class}}' : '{{학급}}' },
    { id: 'values', type: 'textarea', label: uiText('사본마다 넣을 내용'), rows: 6,
      placeholder: english ? 'Class 1\nClass 2' : '1학년 1반\n1학년 2반',
      hint: uiText('한 줄에 한 사본을 만듭니다. 빈 줄은 건너뜁니다.') },
  ],
  note: uiText('시험판입니다. 표시 문구와 일치하는 글자를 모두 바꿉니다. 그림 속 글자는 바뀌지 않습니다. 서식과 쪽 배치를 배포 전에 확인하세요.'),
  async preview({ files, opts }) {
    const { marker, values } = settings(opts);
    const { doc } = await openHwp(files[0]);
    try {
      const count = matches(doc, marker);
      return h('div', { class: 'cv-textprev' },
        h('div', { class: 'cv-textprev-cap' }, uiText`바뀔 곳 ${count}개 · 사본 ${values.length}개`),
        h('pre', null, values.slice(0, 5).map(value => marker + ' → ' + value).join('\n') + (values.length > 5 ? '\n…' : '')));
    } finally { doc.free(); }
  },
  async run({ files, opts, progress }) {
    const { marker, values } = settings(opts);
    if (!values.length) throw new UserError(uiText('사본에 넣을 내용을 한 줄 이상 입력하세요.'));
    const results = [];
    const width = Math.max(2, String(values.length).length);
    for (const [i, value] of values.entries()) {
      progress(i / values.length, uiText`사본 ${i + 1} / ${values.length}`);
      await tick();
      // Always start from the unmodified input so replacements cannot cascade.
      const { doc } = await openHwp(files[0]);
      try {
        const expected = matches(doc, marker);
        const result = JSON.parse(doc.replaceAll(marker, value, true));
        if (!result.ok || result.count !== expected) {
          throw new UserError(uiText('일부 위치를 바꾸지 못했습니다. 원본에서 표시 문구의 위치를 확인하세요.'));
        }
        const bytes = doc.exportHwpx();
        if (!bytes.length) throw new UserError(uiText('한글 문서를 만들지 못했습니다.'));
        // Avoid copying the inserted text into filenames.
        const name = baseName(files[0].name) + '_' + String(i + 1).padStart(width, '0') + '.hwpx';
        results.push({ bytes, name, note: value });
      } finally { doc.free(); }
    }
    return results;
  },
};
