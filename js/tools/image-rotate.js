import { uiText } from '../lang.js';
// 이미지 회전·뒤집기 — 90° 단위 회전, 미세 각도, 좌우·상하 뒤집기
import { ACCEPT, baseName, tick, UserError } from '../core/files.js';
import { fileToCanvas, encode } from '../core/image.js';
import { keepFormat, checkSize, free, blankCanvas, previewFrame, smallCanvas } from './_im-util.js';

/** 뒤집은 다음 돌린 새 캔버스. clear 가 참이면 빈 모서리를 투명하게 둡니다. */
function transform(src, o, clear) {
  const deg = (+o.turn || 0) + (+o.angle || 0);
  const rad = deg * Math.PI / 180;
  const w = src.width, h = src.height;
  let W, H;
  if (deg % 90 === 0) {                       // 90° 단위는 화소가 딱 맞게
    [W, H] = Math.abs(deg) % 180 === 90 ? [h, w] : [w, h];
  } else {
    const c = Math.abs(Math.cos(rad)), s = Math.abs(Math.sin(rad));
    W = Math.ceil(w * c + h * s - 1e-6); H = Math.ceil(w * s + h * c - 1e-6);
  }
  checkSize(W, H);
  // 기울였을 때만 빈 모서리가 생깁니다. 90° 단위 회전은 원래의 투명한 부분을 그대로 둡니다.
  const out = blankCanvas(W, H, deg % 90 !== 0 && !clear ? o.bg : null);
  const ctx = out.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(W / 2, H / 2);
  ctx.rotate(rad);
  ctx.scale(o.flipH ? -1 : 1, o.flipV ? -1 : 1);
  ctx.drawImage(src, -w / 2, -h / 2);
  return out;
}

const tilted = o => !!+o.angle;
const nothing = o => !+o.turn && !+o.angle && !o.flipH && !o.flipV;

export default {
  accept: ACCEPT.image,
  multiple: true,
  sortable: false,
  dropTitle: uiText('돌리거나 뒤집을 이미지를 골라 주세요'),
  dropHint: uiText('여러 장을 넣으면 모두 같은 방향으로 돌립니다.'),
  action: uiText('회전·뒤집기'),
  help: [
    uiText('이미지를 넣습니다(여러 장 가능).'),
    uiText('회전 방향을 고르거나, 삐뚤게 찍힌 사진은 ‘미세 각도’로 바로잡습니다.'),
    uiText('미리 보기로 확인한 뒤 결과를 받습니다.'),
  ],
  options: [
    { id: 'turn', type: 'seg', label: uiText('회전'), default: 90, choices: [[0, uiText('없음')], [-90, uiText('왼쪽 90°')], [90, uiText('오른쪽 90°')], [180, '180°']] },
    { id: 'angle', type: 'range', label: uiText('미세 각도'), min: -45, max: 45, step: 0.5, default: 0, unit: '°', hint: uiText('+ 는 시계 방향입니다. 기울이면 그림이 잘리지 않도록 캔버스가 조금 커집니다.') },
    { id: 'clear', type: 'check', label: uiText('빈 모서리를 투명하게'), hint: uiText('PNG·WEBP 이미지에만 적용됩니다. JPG는 아래 색으로 채웁니다.'), default: false, showIf: tilted },
    { id: 'bg', type: 'color', label: uiText('빈 모서리 색'), default: '#ffffff', swatches: ['#ffffff', '#000000', '#f3f6fa', '#8a94a6'], showIf: tilted },
    { id: 'flipH', type: 'check', label: uiText('좌우 뒤집기'), default: false },
    { id: 'flipV', type: 'check', label: uiText('상하 뒤집기'), default: false },
  ],
  async preview({ files, opts }) {
    const src = await smallCanvas(files[0], 900, fileToCanvas);
    const clear = tilted(opts) && opts.clear && keepFormat(files[0], src) !== 'jpg';
    return previewFrame(transform(src, opts, clear));
  },
  async run({ files, opts, progress }) {
    if (nothing(opts)) throw new UserError(uiText('회전이나 뒤집기를 하나 이상 골라 주세요.'));
    const out = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      progress(i / files.length, uiText`${i + 1} / ${files.length}장 돌리는 중`);
      const src = await fileToCanvas(f);
      const fmt = keepFormat(f, src);
      const canvas = transform(src, opts, tilted(opts) && opts.clear && fmt !== 'jpg');
      const blob = await encode(canvas, fmt, 0.92, opts.bg);
      out.push({ name: uiText`${baseName(f.name)}_회전.${fmt}`, blob, note: `${src.width}×${src.height} → ${canvas.width}×${canvas.height}` });
      free(src, canvas);
      await tick();
    }
    return out;
  },
};
