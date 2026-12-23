import { uiText } from '../lang.js';
// 이미지 글자 인식(OCR) — 사진·캡처 속 글자를 복사할 수 있는 글로
import { ACCEPT, baseName, tick, UserError } from '../core/files.js';
import { fileToCanvas, scaleCanvas, flatten } from '../core/image.js';
import { lib } from '../core/libs.js';
import { free } from './_im-util.js';

const STATUS = {
  'loading tesseract core': uiText('글자 인식 엔진을 불러오는 중'),
  'initializing tesseract': uiText('글자 인식 엔진을 준비하는 중'),
  'loading language traineddata': uiText('언어 자료를 내려받는 중 (처음 한 번만)'),
  'initializing api': uiText('글자 인식 엔진을 준비하는 중'),
};

/** 인식 결과를 읽기 좋게 다듬습니다. */
function tidy(text, joinKorean) {
  let t = String(text || '').replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  // 한글 낱자 사이에 잘못 끼어든 빈칸(“학 교 운 영”)을 붙입니다. 낱말 사이 빈칸은 두 글자 이상일 때 그대로 둡니다.
  if (joinKorean) t = t.replace(/(^|[^가-힣])((?:[가-힣] ){2,}[가-힣])(?![가-힣])/gm, (m, a, b) => a + b.replace(/ /g, ''));
  return t;
}

export default {
  accept: ACCEPT.image,
  multiple: true,
  sortable: true,
  dropTitle: uiText('글자를 읽어 낼 이미지를 골라 주세요'),
  dropHint: uiText('사진·화면 캡처·스캔한 문서를 넣으세요. Ctrl+V 로 붙여 넣어도 됩니다.'),
  action: uiText('글자 인식하기'),
  help: [
    uiText('글자가 들어 있는 사진이나 캡처를 넣습니다(여러 장 가능).'),
    uiText('언어를 고르고 ‘글자 인식하기’를 누릅니다. 처음에는 언어 자료를 내려받느라 조금 걸립니다.'),
    uiText('결과 글을 복사하거나 TXT 파일로 받습니다.'),
  ],
  note: uiText('글자가 또렷하고 반듯하게 찍힌 이미지일수록 잘 읽힙니다. 처음 쓸 때는 언어 자료(약 15MB)를 내려받습니다. 이미지는 어디에도 전송되지 않습니다.'),
  resultNote: uiText('인식 결과에는 틀린 글자가 있을 수 있습니다. 이름·숫자·날짜는 원본과 꼭 견주어 보세요.'),
  options: [
    { id: 'lang', type: 'select', label: uiText('언어'), default: 'kor+eng', choices: [['kor+eng', uiText('한국어 + 영어')], ['kor', uiText('한국어')], ['eng', uiText('영어')]] },
    { id: 'out', type: 'seg', label: uiText('결과'), default: 'each', choices: [['each', uiText('이미지마다 TXT')], ['one', uiText('하나의 TXT로 합치기')]] },
    { id: 'join', type: 'check', label: uiText('한 글자씩 떨어진 한글 붙이기'), hint: uiText('“학 교 운 영” 처럼 낱자 사이에 빈칸이 들어간 곳을 붙입니다.'), default: true, showIf: o => o.lang !== 'eng' },
  ],
  async run({ files, opts, progress }) {
    progress(null, uiText('글자 인식 엔진을 불러오는 중'));
    const Tesseract = await lib.tesseract();
    let cur = 0;                                         // 지금 읽고 있는 이미지 번호
    const share = 0.9 / files.length;
    let worker;
    try {
      worker = await Tesseract.createWorker(opts.lang.split('+'), 1, {
        logger: m => {
          if (m.status === 'recognizing text') progress(0.1 + (cur + (m.progress || 0)) * share, uiText`${cur + 1} / ${files.length}장 읽는 중`);
          else if (STATUS[m.status]) progress(0.1 * (m.progress || 0), STATUS[m.status]);
        },
      });
    } catch (e) {
      console.error(e);
      throw new UserError(uiText('글자 인식 엔진이나 언어 자료를 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 다시 해 주세요.'));
    }
    const texts = [];
    try {
      for (cur = 0; cur < files.length; cur++) {
        const f = files[cur];
        progress(0.1 + cur * share, uiText`${cur + 1} / ${files.length}장 읽는 중`);
        const src = await fileToCanvas(f, { maxSide: 4000 });
        // 작은 이미지는 두 배로 키워야 잘 읽힙니다. 투명한 배경은 흰색으로.
        const big = Math.max(src.width, src.height) < 1200 ? scaleCanvas(src, src.width * 2, src.height * 2) : src;
        const flat = flatten(big);
        const { data } = await worker.recognize(flat);
        texts.push(tidy(data.text, opts.join && opts.lang !== 'eng'));
        free(src, big, flat);
        await tick();
      }
    } finally {
      try { await worker.terminate(); } catch { /* 이미 끝남 */ }
    }
    const count = t => t.replace(/\s/g, '').length;
    if (opts.out === 'one' && files.length > 1) {
      const text = texts.map((t, i) => `── ${files[i].name} ──\n${t || uiText('(글자를 찾지 못했습니다)')}`).join('\n\n');
      return { name: uiText`${baseName(files[0].name)}_글자인식.txt`, text, note: uiText`${files.length}장 · 글자 ${count(texts.join('')).toLocaleString()}자` };
    }
    return files.map((f, i) => ({
      name: uiText`${baseName(f.name)}_글자.txt`,
      text: texts[i],
      note: texts[i] ? uiText`글자 ${count(texts[i]).toLocaleString()}자` : uiText('글자를 찾지 못했습니다'),
    }));
  },
};
