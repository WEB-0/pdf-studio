import { uiText } from '../lang.js';
// 모자이크·가리기 — 얼굴·이름표·번호판을 끌어서 표시하면 그 자리만 가립니다
import { h, icon, toast, clamp } from '../core/dom.js';
import { baseName, describeError, tick } from '../core/files.js';
import { fileToCanvas, newCanvas, encode, hasAlpha } from '../core/image.js';
import { boxEditor } from '../core/boxes.js';
import { optionsForm } from '../core/ui.js';
import { imageShell, loadItem, autoFit, thumbStrip, pickFmt, boxBlur } from './_ix-common.js';

/** 강도(1~10) → 상자의 짧은 변에 대한 비율(%). 기본 5 = 12% (짧은 변에 8칸쯤) */
const pctOf = s => 2 + clamp(+s || 5, 1, 10) * 2;

// 영역을 bs×bs 칸으로 나눠 칸마다 평균색으로 채운 조각
function mosaicTile(ctx, x, y, w, hh, bs) {
  const img = ctx.getImageData(x, y, w, hh), d = img.data;
  for (let by = 0; by < hh; by += bs) {
    const y1 = Math.min(hh, by + bs);
    for (let bx = 0; bx < w; bx += bs) {
      const x1 = Math.min(w, bx + bs);
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let yy = by; yy < y1; yy++) for (let xx = bx, i = (yy * w + bx) * 4; xx < x1; xx++, i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; a += d[i + 3]; n++; }
      r = r / n; g = g / n; b = b / n; a = a / n;
      for (let yy = by; yy < y1; yy++) for (let xx = bx, i = (yy * w + bx) * 4; xx < x1; xx++, i += 4) { d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = a; }
    }
  }
  const t = newCanvas(w, hh);
  t.getContext('2d').putImageData(img, 0, 0);
  return t;
}

// 영역을 작게 줄여 화소 단위로 흐린 조각(다시 늘려 그리면 넓게 흐려집니다)
function blurTile(ctx, x, y, w, hh, radius) {
  const k = Math.min(1, 5 / radius);                  // 줄인 뒤 반지름이 5px쯤 되게
  const sw = Math.max(2, Math.round(w * k)), sh = Math.max(2, Math.round(hh * k));
  const t = newCanvas(sw, sh), tx = t.getContext('2d', { willReadFrequently: true });
  tx.imageSmoothingQuality = 'high';
  tx.drawImage(ctx.canvas, x, y, w, hh, 0, 0, sw, sh);
  const img = tx.getImageData(0, 0, sw, sh), d = img.data, n = sw * sh;
  const r = Math.max(1, Math.round(radius * k));
  const ch = new Float32Array(n);
  for (let c = 0; c < 4; c++) {
    for (let p = 0; p < n; p++) ch[p] = d[p * 4 + c];
    const out = boxBlur(ch, sw, sh, r, 3);
    for (let p = 0; p < n; p++) d[p * 4 + c] = out[p];
  }
  tx.putImageData(img, 0, 0);
  return t;
}

/**
 * 캔버스의 상자(0~1 비율) 안을 가립니다(캔버스를 직접 바꿉니다).
 * effect: 'mosaic' | 'blur' | 'fill',  strength: 1~10,  color: 덮는 색,  shape: 'rect' | 'ellipse'
 */
export function applyMosaic(canvas, boxes, { effect = 'mosaic', strength = 5, color = '#000000', shape = 'rect' } = {}) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const W = canvas.width, H = canvas.height, pct = pctOf(strength) / 100;
  for (const b of boxes) {
    const x = clamp(Math.round(b.x * W), 0, W - 1), y = clamp(Math.round(b.y * H), 0, H - 1);
    const w = clamp(Math.round(b.w * W), 1, W - x), hh = clamp(Math.round(b.h * H), 1, H - y);
    if (w < 2 || hh < 2) continue;
    const short = Math.min(w, hh);
    // 조각은 자르기(clip) 전에 만들어 둡니다.
    let tile = null;
    if (effect === 'mosaic') tile = mosaicTile(ctx, x, y, w, hh, Math.max(2, Math.round(short * pct)));
    else if (effect === 'blur') tile = blurTile(ctx, x, y, w, hh, Math.max(2, short * pct));
    ctx.save();
    ctx.beginPath();
    if (shape === 'ellipse') ctx.ellipse(x + w / 2, y + hh / 2, w / 2, hh / 2, 0, 0, Math.PI * 2); else ctx.rect(x, y, w, hh);
    ctx.clip();
    if (tile) {
      ctx.clearRect(x, y, w, hh);                    // 반투명 그림에서 원본이 비치지 않게
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(tile, 0, 0, tile.width, tile.height, x, y, w, hh);
    } else { ctx.fillStyle = color; ctx.fillRect(x, y, w, hh); }
    ctx.restore();
  }
  return canvas;
}

async function open(files, api) {
  const items = [];
  const load = async f => ({ ...(await loadItem(f)), boxes: [] });
  for (const f of files) items.push(await load(f));
  let cur = 0;

  const view = newCanvas(1, 1);
  const stageEl = h('div', { class: 'box-stage ix-stage' }, view);
  const wrap = h('div', { class: 'ix-wrap' }, stageEl);
  const fit = autoFit(wrap, view);
  const count = h('span', { class: 'ix-tip' });

  const form = optionsForm([
    { id: 'effect', type: 'seg', label: uiText('효과'), default: 'mosaic', choices: [['mosaic', uiText('모자이크')], ['blur', uiText('흐림')], ['fill', uiText('색으로 덮기')]] },
    { id: 'strength', type: 'range', label: uiText('강도'), min: 1, max: 10, step: 1, default: 5, showIf: o => o.effect !== 'fill', hint: uiText('상자 크기에 맞춰 세기가 정해집니다. 얼굴·글자를 알아볼 수 없을 만큼 올려 주세요.') },
    { id: 'color', type: 'color', label: uiText('덮는 색'), default: '#000000', swatches: ['#000000', '#ffffff'], showIf: o => o.effect === 'fill' },
    { id: 'shape', type: 'seg', label: uiText('모양'), default: 'rect', choices: [['rect', uiText('사각형')], ['ellipse', uiText('타원 (얼굴)')]] },
    { type: 'note', label: uiText('주민등록번호처럼 중요한 정보는 ‘색으로 덮기’가 가장 안전합니다.') },
  ], {}, () => render());

  function render() {
    const it = items[cur];
    const ctx = view.getContext('2d', { willReadFrequently: true });
    ctx.clearRect(0, 0, view.width, view.height);
    ctx.drawImage(it.prev, 0, 0);
    applyMosaic(view, it.boxes, form.values);
    const total = items.reduce((s, i) => s + i.boxes.length, 0);
    count.textContent = it.boxes.length ? uiText`가린 곳 ${it.boxes.length}곳` + (items.length > 1 ? uiText` · 전체 ${total}곳` : '') : uiText('가릴 곳을 끌어서 표시하세요. 여러 곳을 표시할 수 있어요.');
  }

  const ed = boxEditor(stageEl, {
    multiple: true, cls: 'ix-clear',
    onChange: list => { items[cur].boxes = list; render(); strip.render(); },
  });

  const strip = thumbStrip({
    items, current: () => cur,
    badge: it => (it.boxes.length ? String(it.boxes.length) : ''),
    onPick: i => { cur = i; show(); },
    onRemove: i => { items.splice(i, 1); cur = Math.min(cur, items.length - 1); show(); },
    onAdd: add,
  });

  function show() {
    const it = items[cur];
    view.width = it.prev.width; view.height = it.prev.height;
    fit();
    ed.set(it.boxes);
    render();
    strip.render();
    runBtn.lastChild.textContent = items.length > 1 ? uiText('모두 저장') : uiText('저장');
  }
  async function add(fs) {
    try { for (const f of fs) items.push(await load(f)); }
    catch (e) { toast(describeError(e), 'error', 6000); }
    show();
  }

  // 얼굴 자동 찾기(브라우저가 지원할 때만 단추가 보입니다)
  const faceBtn = 'FaceDetector' in window ? h('button', {
    class: 'btn btn-sm',
    onclick: async () => {
      faceBtn.disabled = true;
      try {
        const it = items[cur];
        const faces = await new window.FaceDetector({ fastMode: false, maxDetectedFaces: 50 }).detect(it.prev);
        if (!faces.length) toast(uiText('얼굴을 찾지 못했습니다. 직접 끌어서 표시해 주세요.'), 'warn');
        else {
          const W = it.prev.width, H = it.prev.height;
          for (const f of faces) {
            const r = f.boundingBox, px = r.width * 0.15, py = r.height * 0.2;
            const x = clamp((r.x - px) / W, 0, 1), y = clamp((r.y - py) / H, 0, 1);
            it.boxes.push({ x, y, w: Math.min(1 - x, (r.width + px * 2) / W), h: Math.min(1 - y, (r.height + py * 2) / H) });
          }
          if (form.values.shape !== 'ellipse') form.set('shape', 'ellipse');
          ed.set(it.boxes); render(); strip.render();
          toast(uiText`얼굴 ${faces.length}곳을 찾았습니다. 빠진 곳은 직접 표시해 주세요.`, 'ok');
        }
      } catch { toast(uiText('이 브라우저에서는 얼굴 자동 찾기를 쓸 수 없습니다.'), 'warn'); }
      faceBtn.disabled = false;
    },
  }, icon('search'), uiText('얼굴 자동 찾기')) : null;

  async function run() {
    const todo = items.filter(i => i.boxes.length);
    if (!todo.length) return toast(uiText('가릴 곳을 먼저 끌어서 표시해 주세요.'), 'warn');
    const o = { ...form.values };
    try {
      const outputs = await api.busy(async progress => {
        const outs = [];
        for (let i = 0; i < todo.length; i++) {
          const it = todo[i];
          progress(i / todo.length, todo.length > 1 ? uiText`${i + 1} / ${todo.length}장 가리는 중` : uiText('가리는 중'));
          await tick();
          const full = await fileToCanvas(it.file);
          applyMosaic(full, it.boxes, o);
          const fmt = pickFmt('orig', it.file, hasAlpha(full));
          outs.push({ name: uiText`${baseName(it.file.name)}_가림.${fmt}`, blob: await encode(full, fmt, 0.92), note: uiText`${it.boxes.length}곳 가림` });
          full.width = full.height = 0;
        }
        return outs;
      }, uiText('가리고 있어요…'));
      const skipped = items.length - todo.length;
      api.result(outputs, {
        inputs: todo.map(i => i.file),
        note: uiText('가린 부분은 되살릴 수 없습니다. 원본 사진은 따로 보관하세요.') + (skipped ? uiText` 가릴 곳을 표시하지 않은 ${skipped}장은 빼고 저장했습니다.` : ''),
      });
    } catch (e) { console.error(e); toast(describeError(e), 'error', 6000); }
  }

  const runBtn = h('button', { class: 'btn btn-primary btn-lg btn-block', onclick: run }, icon('download'), uiText('저장'));
  const main = h('div', { class: 'work-main' },
    h('div', { class: 'panel ix-pane' },
      h('div', { class: 'ix-bar' }, count, h('span', { class: 'spacer' }), faceBtn,
        h('button', { class: 'btn btn-sm', onclick: () => ed.clear() }, icon('trash'), uiText('전체 지우기'))),
      wrap, strip.el));
  const side = h('aside', { class: 'work-side ix-side' },
    h('div', { class: 'panel' },
      h('div', { class: 'panel-h' }, uiText('가리는 방법')),
      form.el,
      h('p', { class: 'note warn' }, uiText('저장한 뒤에는 가린 부분을 되살릴 수 없습니다. 원본은 따로 보관하세요.')),
      runBtn,
      h('button', { class: 'btn btn-block ix-again', onclick: api.reset }, uiText('다른 이미지'))));
  const el = h('div', { class: 'work' }, main, side);

  show();
  return { el, add, shown: fit, destroy: () => { fit.stop(); ed.destroy(); } };
}

export default {
  help: [
    uiText('사진을 넣습니다(여러 장 가능).'),
    uiText('가릴 곳(얼굴·이름표·번호판)을 끌어서 상자로 표시합니다. 상자는 옮기거나 크기를 바꿀 수 있어요.'),
    uiText('모자이크·흐림·색 덮기 가운데 고르고 ‘저장’을 누릅니다.'),
  ],
  mount(root, ctx) {
    imageShell(root, ctx, {
      multiple: true, open,
      title: uiText('가릴 사진을 골라 주세요'),
      hint: uiText('여러 장을 한꺼번에 넣을 수 있어요. 사진은 이 컴퓨터 밖으로 나가지 않습니다.'),
    });
  },
};
