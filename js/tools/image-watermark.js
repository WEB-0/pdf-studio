import { uiText } from '../lang.js';
// 이미지 워터마크 — 학교 이름·로고를 사진 여러 장에 한꺼번에
import { ACCEPT, baseName, tick, UserError } from '../core/files.js';
import { fileToCanvas, scaleCanvas, newCanvas, encode, cloneCanvas } from '../core/image.js';
import { keepFormat, free, previewFrame, smallCanvas, isLight } from './_im-util.js';

const FONT = '"Pretendard Variable", Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", "맑은 고딕", sans-serif';
const isText = o => o.kind === 'text';

/** 화면용 글꼴(Pretendard)이 이 글자를 그릴 준비가 될 때까지 잠깐 기다립니다. 안 되면 기본 글꼴로 그립니다. */
async function fontReady(text) {
  try {
    await Promise.race([
      document.fonts.load(`700 40px "Pretendard Variable"`, text),
      new Promise(r => setTimeout(r, 2500)),
    ]);
  } catch { /* 기본 글꼴 사용 */ }
}

/**
 * 워터마크 한 개를 그린 캔버스. width: 글자(또는 로고)가 차지할 너비(px).
 * → 캔버스(_pad: 테두리·그림자를 위한 둘레 여유, _w/_h: 실제 내용 크기)
 */
function textStamp(text, width, o) {
  const lines = text.split('\n');
  const probe = newCanvas(1, 1).getContext('2d');
  probe.font = `700 100px ${FONT}`;
  const w100 = Math.max(1, ...lines.map(l => probe.measureText(l).width));
  const size = Math.max(4, width / w100 * 100);
  const lh = size * 1.3;
  const pad = Math.ceil(o.outline ? size * 0.3 : size * 0.1);
  const cw = Math.ceil(w100 * size / 100), ch = Math.ceil(lh * lines.length);
  const c = newCanvas(cw + pad * 2, ch + pad * 2);
  const ctx = c.getContext('2d');
  ctx.font = `700 ${size}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const light = isLight(o.color);
  lines.forEach((l, i) => {
    const x = c.width / 2, y = pad + lh * (i + 0.5);
    if (o.outline) {
      // 밝은 글자엔 어두운 테두리, 어두운 글자엔 밝은 테두리 — 어떤 사진 위에서도 읽히게
      ctx.shadowColor = light ? '#0009' : '#fff9';
      ctx.shadowBlur = size * 0.12;
      ctx.strokeStyle = light ? '#000a' : '#fffc';
      ctx.lineWidth = Math.max(1, size * 0.09);
      ctx.strokeText(l, x, y);
      ctx.shadowColor = 'transparent';
    }
    ctx.fillStyle = o.color;
    ctx.fillText(l, x, y);
  });
  c._pad = pad; c._w = cw; c._h = ch;
  return c;
}

function logoStamp(logo, width) {
  const c = scaleCanvas(logo, width, width * logo.height / logo.width);
  c._pad = 0; c._w = c.width; c._h = c.height;
  return c;
}

/** canvas 위에 워터마크를 그립니다(캔버스를 직접 고칩니다). */
function draw(canvas, o, text, logo) {
  const W = canvas.width, H = canvas.height;
  const width = Math.max(8, W * o.size / 100);
  const stamp = logo ? logoStamp(logo, width) : textStamp(text, width, o);
  const ctx = canvas.getContext('2d');
  ctx.save();
  ctx.globalAlpha = o.opacity / 100;
  ctx.imageSmoothingQuality = 'high';
  const { _pad: pad, _w: sw, _h: sh } = stamp;
  if (o.layout === 'tile') {
    // 기울인 좌표계에서 줄을 엇갈리게 깔아 화면 전체를 덮습니다.
    ctx.translate(W / 2, H / 2);
    ctx.rotate(-o.angle * Math.PI / 180);
    const D = Math.hypot(W, H) / 2 + Math.max(sw, sh);
    const stepX = sw * 1.45 + W * 0.04, stepY = sh + Math.max(sh * 1.6, W * 0.07);
    let row = 0;
    for (let y = -Math.ceil(D / stepY) * stepY; y <= D; y += stepY, row++) {
      for (let x = -Math.ceil(D / stepX) * stepX + (row % 2 ? stepX / 2 : 0); x <= D; x += stepX) {
        ctx.drawImage(stamp, x - sw / 2 - pad, y - sh / 2 - pad);
      }
    }
  } else {
    const m = W * o.margin / 100, p = o.pos || 'br';
    const x = p[1] === 'l' ? m : p[1] === 'r' ? W - m - sw : (W - sw) / 2;
    const y = p[0] === 't' ? m : p[0] === 'b' ? H - m - sh : (H - sh) / 2;
    ctx.drawImage(stamp, Math.round(x - pad), Math.round(y - pad));
  }
  ctx.restore();
  free(stamp);
}

// 로고는 한 번만 읽어 둡니다.
const logoCache = new WeakMap();
function loadLogo(file) {
  if (!logoCache.has(file)) logoCache.set(file, fileToCanvas(file, { maxSide: 2400 }));
  return logoCache.get(file);
}

async function prepare(opts) {
  if (isText(opts)) {
    const text = String(opts.text || '').trim();
    if (!text) throw new UserError(uiText('워터마크로 넣을 글자를 적어 주세요.'));
    await fontReady(text);
    return { text };
  }
  if (!opts.image) throw new UserError(uiText('워터마크로 쓸 로고 이미지를 골라 주세요.'));
  return { logo: await loadLogo(opts.image) };
}

export default {
  accept: ACCEPT.image,
  multiple: true,
  sortable: false,
  dropTitle: uiText('워터마크를 넣을 이미지를 골라 주세요'),
  dropHint: uiText('여러 장을 넣으면 모두 같은 자리에 같은 워터마크가 들어갑니다.'),
  action: uiText('워터마크 넣기'),
  help: [
    uiText('사진을 넣습니다(여러 장 가능).'),
    uiText('글자(학교 이름·출처) 또는 로고 이미지를 고르고 위치·크기·진하기를 맞춥니다.'),
    uiText('미리 보기로 확인한 뒤 결과를 받습니다.'),
  ],
  options: [
    { id: 'kind', type: 'seg', label: uiText('종류'), default: 'text', choices: [['text', uiText('글자')], ['image', uiText('이미지(로고)')]] },
    { id: 'text', type: 'textarea', rows: 2, label: uiText('글자'), default: uiText('○○학교'), showIf: isText, hint: uiText('줄을 바꾸면 여러 줄로 들어갑니다.') },
    { id: 'image', type: 'file', label: uiText('로고 이미지'), accept: ACCEPT.image, showIf: o => !isText(o), hint: uiText('배경이 투명한 PNG가 가장 깔끔합니다.') },
    { id: 'layout', type: 'seg', label: uiText('배치'), default: 'pos', choices: [['pos', uiText('위치 지정')], ['tile', uiText('반복')]] },
    { id: 'pos', type: 'pos', label: uiText('위치'), default: 'br', showIf: o => o.layout === 'pos' },
    { id: 'size', type: 'range', label: uiText('크기 (이미지 너비 대비)'), min: 5, max: 100, step: 1, default: 25, unit: '%' },
    { id: 'opacity', type: 'range', label: uiText('진하기'), min: 5, max: 100, step: 5, default: 60, unit: '%' },
    { id: 'color', type: 'color', label: uiText('글자 색'), default: '#ffffff', swatches: ['#ffffff', '#000000', '#d92d20', '#2268e8', '#8a94a6'], showIf: isText },
    { id: 'outline', type: 'check', label: uiText('테두리·그림자 넣기'), hint: uiText('밝은 사진이든 어두운 사진이든 글자가 잘 보이게 합니다.'), default: true, showIf: isText },
    { id: 'angle', type: 'range', label: uiText('기울기'), min: -90, max: 90, step: 5, default: 30, unit: '°', showIf: o => o.layout === 'tile' },
    { id: 'margin', type: 'range', label: uiText('가장자리 여백'), min: 0, max: 20, step: 0.5, default: 3, unit: '%', showIf: o => o.layout === 'pos' },
  ],
  async preview({ files, opts }) {
    const { text, logo } = await prepare(opts);
    const c = cloneCanvas(await smallCanvas(files[0], 900, fileToCanvas));
    draw(c, opts, text, logo);
    return previewFrame(c);
  },
  async run({ files, opts, progress }) {
    const { text, logo } = await prepare(opts);
    const out = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      progress(i / files.length, uiText`${i + 1} / ${files.length}장에 넣는 중`);
      const canvas = await fileToCanvas(f);
      const fmt = keepFormat(f, canvas);
      draw(canvas, opts, text, logo);
      const blob = await encode(canvas, fmt, 0.92);
      out.push({ name: uiText`${baseName(f.name)}_워터마크.${fmt}`, blob, note: `${canvas.width}×${canvas.height}` });
      free(canvas);
      await tick();
    }
    return out;
  },
};
