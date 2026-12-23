import { uiText } from '../lang.js';
// 이미지 크기 바꾸기 — 긴 변·너비·높이·비율·정확한 크기로 한꺼번에
import { ACCEPT, baseName, fmtBytes, tick, UserError } from '../core/files.js';
import { fileToCanvas, scaleCanvas, encode } from '../core/image.js';
import { mountSimpleTool } from '../core/ui.js';
import { outFormat, FORMAT_CHOICES, checkSize, free, blankCanvas } from './_im-util.js';

// 자주 쓰는 크기: 고르면 아래 숫자가 채워집니다.
const PRESETS = {
  web: { basis: 'long', long: 1280 },
  doc: { basis: 'long', long: 800 },
  thumb: { basis: 'long', long: 300 },
  profile: { basis: 'exact', width: 400, height: 400, fit: 'cover' },
};

const has = (...list) => o => list.includes(o.basis);

/** 원래 크기(w, h)와 옵션으로 결과 크기와 그리는 방법을 정합니다. */
export function plan(w, h, o) {
  const up = o.noUpscale && o.basis !== 'exact' ? 1 : Infinity;   // 키우지 않기
  const need = (v, name) => { if (!(v > 0)) throw new UserError(uiText`${name}에 0보다 큰 숫자를 적어 주세요.`); return v; };
  let k;
  switch (o.basis) {
    case 'width': k = need(o.width, uiText('너비')) / w; break;
    case 'height': k = need(o.height, uiText('높이')) / h; break;
    case 'percent': k = need(o.percent, uiText('비율')) / 100; break;
    case 'exact': {
      const W = Math.round(need(o.width, uiText('너비'))), H = Math.round(need(o.height, uiText('높이')));
      if (o.fit === 'stretch') return { W, H, dx: 0, dy: 0, dw: W, dh: H };
      const s = o.fit === 'cover' ? Math.max(W / w, H / h) : Math.min(W / w, H / h);
      const dw = w * s, dh = h * s;
      const [x, y] = { top: [0.5, 0], bottom: [0.5, 1], left: [0, 0.5], right: [1, 0.5] }[o.anchor] || [0.5, 0.5];
      return { W, H, dx: (W - dw) * x, dy: (H - dh) * y, dw, dh, pad: o.fit === 'pad' };
    }
    default: k = need(o.long, uiText('긴 변')) / Math.max(w, h);
  }
  k = Math.min(k, up);
  const W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k));
  return { W, H, dx: 0, dy: 0, dw: W, dh: H, same: W === w && H === h };
}

const def = {
  accept: ACCEPT.image,
  multiple: true,
  sortable: false,
  dropTitle: uiText('크기를 바꿀 이미지를 골라 주세요'),
  dropHint: uiText('여러 장을 한꺼번에 같은 기준으로 줄일 수 있어요.'),
  action: uiText('크기 바꾸기'),
  help: [
    uiText('이미지를 넣습니다(여러 장 가능).'),
    uiText('‘자주 쓰는 크기’를 고르거나, 기준(긴 변·너비·높이·비율·정확한 크기)과 숫자를 직접 정합니다.'),
    uiText('결과를 하나씩 또는 ZIP으로 받습니다.'),
  ],
  options: [
    { id: 'preset', type: 'select', label: uiText('자주 쓰는 크기'), default: '', choices: [['', uiText('직접 정하기')], ['web', uiText('누리집용 — 긴 변 1280px')], ['doc', uiText('문서 삽입용 — 긴 변 800px')], ['thumb', uiText('썸네일 — 긴 변 300px')], ['profile', uiText('프로필 — 400×400px')]], hint: uiText('고르면 아래 숫자가 채워집니다. 채워진 뒤에 고쳐도 됩니다.') },
    { id: 'basis', type: 'select', label: uiText('기준'), default: 'long', choices: [['long', uiText('긴 변 (px)')], ['width', uiText('너비 (px)')], ['height', uiText('높이 (px)')], ['percent', uiText('비율 (%)')], ['exact', uiText('정확한 크기 (너비×높이)')]] },
    { id: 'long', type: 'number', label: uiText('긴 변'), default: 1280, min: 1, max: 20000, unit: 'px', showIf: has('long') },
    { id: 'width', type: 'number', label: uiText('너비'), default: 800, min: 1, max: 20000, unit: 'px', showIf: has('width', 'exact') },
    { id: 'height', type: 'number', label: uiText('높이'), default: 600, min: 1, max: 20000, unit: 'px', showIf: has('height', 'exact') },
    { id: 'percent', type: 'number', label: uiText('비율'), default: 50, min: 1, max: 400, unit: '%', showIf: has('percent') },
    { id: 'fit', type: 'seg', label: uiText('비율이 다를 때'), default: 'pad', choices: [['stretch', uiText('늘이기')], ['pad', uiText('여백 채우기')], ['cover', uiText('꽉 채워 자르기')]], showIf: has('exact'), hint: uiText('여백 채우기: 그림 전체를 넣고 남는 곳을 색으로 채웁니다. 꽉 채워 자르기: 넘치는 가장자리를 잘라 냅니다.') },
    { id: 'anchor', type: 'select', label: uiText('그림 맞춤 위치'), default: 'center', choices: [['center', uiText('가운데')], ['top', uiText('위')], ['bottom', uiText('아래')], ['left', uiText('왼쪽')], ['right', uiText('오른쪽')]], showIf: o => o.basis === 'exact' && o.fit !== 'stretch' },
    { id: 'clear', type: 'check', label: uiText('여백을 투명하게'), hint: uiText('PNG·WEBP로 저장할 때만 투명해집니다.'), default: false, showIf: o => o.basis === 'exact' && o.fit === 'pad' },
    { id: 'bg', type: 'color', label: uiText('여백 색'), default: '#ffffff', swatches: ['#ffffff', '#000000', '#f3f6fa', '#8a94a6'], showIf: o => o.basis === 'exact' && o.fit === 'pad' },
    { id: 'noUpscale', type: 'check', label: uiText('작은 이미지는 키우지 않기'), hint: uiText('이미 기준보다 작은 이미지는 그대로 둡니다.'), default: true, showIf: o => o.basis !== 'exact' },
    { id: 'format', type: 'select', label: uiText('저장 형식'), default: 'keep', choices: FORMAT_CHOICES },
    { id: 'quality', type: 'range', label: uiText('화질'), min: 10, max: 100, step: 5, default: 90, unit: '%', showIf: o => o.format !== 'png', hint: uiText('PNG로 저장되는 이미지에는 쓰이지 않습니다.') },
  ],
  async run({ files, opts, progress }) {
    const out = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      progress(i / files.length, uiText`${i + 1} / ${files.length}장 크기 바꾸는 중`);
      const src = await fileToCanvas(f);
      const w0 = src.width, h0 = src.height;
      const p = plan(w0, h0, opts);
      checkSize(p.W, p.H);
      const fmt = outFormat(f, opts.format, src);
      const clear = p.pad && opts.clear && fmt !== 'jpg';
      // 먼저 그릴 크기로 부드럽게 줄인 뒤, 결과 캔버스에 올립니다.
      const scaled = p.same ? src : scaleCanvas(src, p.dw, p.dh);
      let canvas = scaled;
      if (p.dx || p.dy || scaled.width !== p.W || scaled.height !== p.H) {
        canvas = blankCanvas(p.W, p.H, p.pad && !clear ? opts.bg : null);
        canvas.getContext('2d').drawImage(scaled, Math.round(p.dx), Math.round(p.dy));
      }
      const blob = await encode(canvas, fmt, opts.quality / 100, p.pad ? opts.bg : '#ffffff');
      out.push({
        name: `${baseName(f.name)}_${p.W}x${p.H}.${fmt}`,
        blob,
        note: (p.same ? uiText('이미 기준보다 작아 크기는 그대로') : `${w0}×${h0} → ${p.W}×${p.H}`) + ` · ${fmtBytes(f.size)} → ${fmtBytes(blob.size)}`,
      });
      free(src, scaled, canvas);
      await tick();
    }
    return out;
  },
};

export default {
  ...def,
  // 기본 화면을 그대로 쓰되, ‘자주 쓰는 크기’를 고르면 숫자를 채워 줍니다.
  mount(root, ctx) {
    const api = mountSimpleTool(root, def, ctx);
    let applied = api.form.values.preset;
    api.form.el.addEventListener('change', () => {
      const now = api.form.values.preset;
      if (now === applied) return;
      applied = now;
      for (const [k, v] of Object.entries(PRESETS[now] || {})) api.form.set(k, v);
    });
    return api;
  },
};
