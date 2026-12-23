import { uiText } from '../lang.js';
// 이미지 일괄 도구들이 함께 쓰는 작은 기능
import { h } from '../core/dom.js';
import { extOf, UserError } from '../core/files.js';
import { hasAlpha, newCanvas } from '../core/image.js';

/** 한 장의 최대 넓이(화소). 이보다 크면 브라우저가 그리지 못할 수 있습니다. */
export const MAX_PIXELS = 6e7;
export const MAX_SIDE = 30000;

/** 결과가 너무 크면 알기 쉬운 말로 멈춥니다. */
export function checkSize(w, h2, what = uiText('결과 이미지')) {
  if (!(w >= 1 && h2 >= 1)) throw new UserError(uiText('크기를 1px 이상으로 정해 주세요.'));
  if (w * h2 > MAX_PIXELS || w > MAX_SIDE || h2 > MAX_SIDE) {
    throw new UserError(uiText`${what}가 너무 큽니다(${Math.round(w).toLocaleString()}×${Math.round(h2).toLocaleString()}px). 크기를 줄여서 다시 해 주세요.`);
  }
}

/**
 * ‘원래 형식 그대로’ 일 때의 저장 형식.
 * jpg→jpg, png→png, webp→webp, 그 밖(heic·gif·bmp·svg…)은 jpg(투명한 부분이 있으면 png)
 */
export function keepFormat(file, canvas) {
  const e = extOf(file.name), t = (file.type || '').toLowerCase();
  if (e === 'png' || t === 'image/png') return 'png';
  if (e === 'webp' || t === 'image/webp') return 'webp';
  if (e === 'jpg' || e === 'jpeg' || t === 'image/jpeg') return 'jpg';
  return canvas && hasAlpha(canvas) ? 'png' : 'jpg';
}
export const outFormat = (file, want, canvas) => (!want || want === 'keep' ? keepFormat(file, canvas) : want);

export const FORMAT_CHOICES = [['keep', uiText('원래 형식 그대로')], ['jpg', 'JPG'], ['png', 'PNG'], ['webp', 'WEBP']];

/** 미리 보기용 틀. 투명한 부분이 보이도록 바둑무늬를 깝니다. cls: 'im-tall' | 'im-wide' (길쭉한 그림은 스크롤) */
export function previewFrame(canvas, checker = true, cls = '') {
  return h('div', { class: 'im-pv' + (checker ? ' checker' : '') + (cls ? ' ' + cls : '') }, canvas);
}

/**
 * 결과 크기(W×H)에 알맞은 미리 보기 축소 비율. 아주 길쭉한 그림은 좁게 줄이지 않고 스크롤하게 합니다.
 * → { k, cls }
 */
export function previewScale(W, H, side = 1000) {
  if (H > W * 2.5) return { k: Math.min(1, 440 / W, 9000 / H), cls: 'im-tall' };
  if (W > H * 3.5) return { k: Math.min(1, 300 / H, 9000 / W), cls: 'im-wide' };
  return { k: Math.min(1, side / Math.max(W, H)), cls: '' };
}

/** 캔버스를 비워 메모리를 돌려줍니다. */
export function free(...canvases) {
  for (const c of canvases) if (c && c.width) c.width = c.height = 0;
}

/** 배경색을 칠한(또는 투명한) 새 캔버스 */
export function blankCanvas(w, h2, bg) {
  const c = newCanvas(w, h2);
  if (bg) { const x = c.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height); }
  return c;
}

/** 미리 보기용으로 줄여 읽은 캔버스를 파일마다 기억해 둡니다(옵션을 바꿀 때마다 다시 읽지 않도록). */
const smallCache = new WeakMap();
export async function smallCanvas(file, maxSide, load) {
  let m = smallCache.get(file);
  if (!m) smallCache.set(file, m = new Map());
  if (!m.has(maxSide)) m.set(maxSide, load(file, { maxSide }));
  try { return await m.get(maxSide); } catch (e) { m.delete(maxSide); throw e; }
}

/** 16진 색이 밝은 색인지 */
export function isLight(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex || '');
  if (!m) return true;
  return parseInt(m[1], 16) * 0.299 + parseInt(m[2], 16) * 0.587 + parseInt(m[3], 16) * 0.114 > 150;
}
