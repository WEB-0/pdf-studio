import { uiText } from '../lang.js';
// 이미지 용량 줄이기 — 화질로 줄이거나 목표 용량(KB)에 맞추기
import { ACCEPT, baseName, extOf, fmtBytes, tick } from '../core/files.js';
import { fileToCanvas, fitCanvas, encode, encodeUnder } from '../core/image.js';

const outFormat = (file, want) => {
  if (want !== 'keep') return want;
  const e = extOf(file.name);
  return e === 'png' ? 'png' : e === 'webp' ? 'webp' : 'jpg';
};

export default {
  accept: ACCEPT.image,
  multiple: true,
  sortable: false,
  saving: true,
  dropTitle: uiText('용량을 줄일 이미지를 골라 주세요'),
  dropHint: uiText('여러 장을 한꺼번에 넣을 수 있어요. Ctrl+V 로 붙여 넣어도 됩니다.'),
  action: uiText('용량 줄이기'),
  help: [
    uiText('이미지를 넣습니다(여러 장 가능).'),
    uiText('‘목표 용량으로’를 고르면 “500KB 이하”처럼 첨부 제한에 딱 맞출 수 있습니다.'),
    uiText('결과를 하나씩 또는 ZIP으로 받습니다.'),
  ],
  options: [
    { id: 'mode', type: 'seg', label: uiText('줄이는 방법'), default: 'quality', choices: [['quality', uiText('화질로')], ['target', uiText('목표 용량으로')]] },
    { id: 'quality', type: 'range', label: uiText('화질'), min: 10, max: 100, step: 5, default: 75, unit: '%', showIf: o => o.mode === 'quality' },
    { id: 'target', type: 'number', label: uiText('목표 용량 (한 장당)'), default: 500, min: 10, max: 20000, step: 10, unit: uiText('KB 이하'), showIf: o => o.mode === 'target', hint: uiText('나이스·업무포털·누리집의 첨부 용량 제한에 맞출 때 쓰세요. 화질로 안 되면 크기도 함께 줄입니다.') },
    { id: 'format', type: 'select', label: uiText('저장 형식'), default: 'jpg', choices: [['jpg', uiText('JPG — 사진에 알맞음')], ['webp', uiText('WEBP — 더 작게')], ['keep', uiText('원래 형식 그대로')]], hint: uiText('PNG는 화질을 낮춰도 용량이 거의 줄지 않습니다. 크게 줄이려면 JPG나 WEBP를 고르세요.') },
    { id: 'max', type: 'select', label: uiText('긴 변의 최대 크기'), default: 0, choices: [[0, uiText('원래 크기 그대로')], [3000, '3000px'], [2000, '2000px'], [1600, '1600px'], [1280, '1280px'], [1024, '1024px'], [800, '800px']] },
  ],
  async run({ files, opts, progress }) {
    const out = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      progress(i / files.length, uiText`${i + 1} / ${files.length}장 줄이는 중`);
      const fmt = outFormat(f, opts.format);
      const canvas = fitCanvas(await fileToCanvas(f), +opts.max);
      let blob, note, w = canvas.width, h = canvas.height;
      if (opts.mode === 'target') {
        const r = await encodeUnder(canvas, { fmt, maxBytes: opts.target * 1024 });
        blob = r.blob; w = r.width; h = r.height;
        note = r.reached ? `${w}×${h}` : uiText`${w}×${h} · 목표까지 줄이지 못했어요`;
      } else {
        blob = await encode(canvas, fmt, opts.quality / 100);
        note = `${w}×${h}`;
      }
      // 줄였는데 오히려 커졌고 형식·크기가 그대로라면 원본을 돌려줍니다.
      const sameFmt = fmt === (extOf(f.name) === 'jpeg' ? 'jpg' : extOf(f.name));
      const origOk = opts.mode !== 'target' || f.size <= opts.target * 1024;
      if (blob.size >= f.size && sameFmt && !+opts.max && origOk) {
        out.push({ name: f.name, blob: f, note: uiText('이미 충분히 작아 원본 그대로') });
      } else {
        out.push({ name: uiText`${baseName(f.name)}_줄임.${fmt}`, blob, note: `${note} · ${fmtBytes(f.size)} → ${fmtBytes(blob.size)}` });
      }
      canvas.width = canvas.height = 0;
      await tick();
    }
    return out;
  },
};
