import { uiText } from '../lang.js';
// 이미지 자르기 — 끌어서 영역을 잡고, 비율(증명사진·A4 등)을 고정해 잘라내기
import { h, icon, toast, clamp } from '../core/dom.js';
import { baseName, describeError, tick } from '../core/files.js';
import { fileToCanvas, scaleCanvas, newCanvas, encode, hasAlpha } from '../core/image.js';
import { boxEditor } from '../core/boxes.js';
import { optionsForm } from '../core/ui.js';
import { imageShell, loadItem, autoFit, thumbStrip, rotateCanvas, pickFmt, FORMAT_FIELDS } from './_ix-common.js';

// [id, 이름, 가로÷세로]
const RATIOS = [
  ['free', uiText('자유'), null], ['1:1', '1:1', 1], ['4:3', '4:3', 4 / 3], ['3:4', '3:4', 3 / 4], ['16:9', '16:9', 16 / 9], ['9:16', '9:16', 9 / 16],
  ['id34', uiText('반명함 3×4'), 3 / 4], ['id3545', uiText('여권·증명 3.5×4.5'), 35 / 45], ['a4p', uiText('A4 세로'), 210 / 297], ['a4l', uiText('A4 가로'), 297 / 210],
];

/** 0~1 비율 상자 → 화소 사각형. aspect 가 있으면 그 비율이 되도록 가운데를 기준으로 조금 줄입니다. */
export function boxToPx(box, W, H, aspect = null) {
  let x = box.x * W, y = box.y * H, w = box.w * W, hh = box.h * H;
  if (aspect) {
    if (w / hh > aspect) { const nw = hh * aspect; x += (w - nw) / 2; w = nw; }
    else { const nh = w / aspect; y += (hh - nh) / 2; hh = nh; }
  }
  x = clamp(Math.round(x), 0, W - 1); y = clamp(Math.round(y), 0, H - 1);
  return { x, y, w: clamp(Math.round(w), 1, W - x), h: clamp(Math.round(hh), 1, H - y) };
}

/** 그림 한가운데에 frac 만큼 차지하는 상자(비율이 있으면 그 비율로) */
export function centerBox(W, H, aspect = null, frac = 0.8) {
  let w = frac, hh = frac;
  if (aspect) { const r = aspect / (W / H); if (r > 1) hh = frac / r; else w = frac * r; }
  return { x: (1 - w) / 2, y: (1 - hh) / 2, w, h: hh };
}

/** 상자의 가운데와 넓이를 되도록 지키면서 비율만 바꿉니다. */
export function refitBox(b, W, H, aspect) {
  if (!aspect) return b;
  const r = aspect / (W / H);                       // 비율(0~1) 좌표에서의 가로÷세로
  let w = Math.sqrt(b.w * b.h * r), hh = w / r;
  const k = Math.min(1, 1 / w, 1 / hh);
  w *= k; hh *= k;
  return { x: clamp(b.x + b.w / 2 - w / 2, 0, 1 - w), y: clamp(b.y + b.h / 2 - hh / 2, 0, 1 - hh), w, h: hh };
}

/** 캔버스를 (rot 만큼 돌린 뒤) 상자대로 잘라 새 캔버스로. outW 를 주면 그 너비로 맞춥니다. */
export function cropCanvas(src, box, { rot = 0, aspect = null, outW = 0 } = {}) {
  const r = rotateCanvas(src, rot);
  const p = boxToPx(box, r.width, r.height, aspect);
  let out = newCanvas(p.w, p.h);
  out.getContext('2d').drawImage(r, p.x, p.y, p.w, p.h, 0, 0, p.w, p.h);
  if (outW && Math.round(outW) !== p.w) out = scaleCanvas(out, outW, outW * p.h / p.w);
  return out;
}

async function open(files, api) {
  const items = [];
  for (const f of files) items.push(await loadItem(f));
  let cur = 0, rot = 0, aspect = null, ratioId = 'free';

  const canvas = newCanvas(1, 1);
  const stageEl = h('div', { class: 'box-stage ix-stage' }, canvas);
  const wrap = h('div', { class: 'ix-wrap' }, stageEl);
  const ed = boxEditor(stageEl, { multiple: false, cls: 'dim', onChange: syncNums });
  const fit = autoFit(wrap, canvas);

  // 지금 보이는(돌린) 그림의 원본 크기
  const dims = () => { const it = items[cur]; return rot % 180 ? { W: it.H, H: it.W } : { W: it.W, H: it.H }; };
  const box = () => ed.get()[0] || null;

  function draw() {
    const r = rotateCanvas(items[cur].prev, rot);
    canvas.width = r.width; canvas.height = r.height;
    canvas.getContext('2d').drawImage(r, 0, 0);
    fit();
  }

  // ── 비율 ──
  const chips = RATIOS.map(([id, label, a]) => h('button', {
    type: 'button', class: 'chip' + (id === ratioId ? ' on' : ''),
    onclick: () => {
      ratioId = id; aspect = a;
      chips.forEach((c, i) => c.classList.toggle('on', RATIOS[i][0] === id));
      const { W, H } = dims();
      const b = box() || centerBox(W, H, aspect);
      ed.setAspect(aspect);
      ed.set([refitBox(b, W, H, aspect)]);
      syncNums();
    },
  }, label));

  // ── 숫자(원본 화소 기준) ──
  const num = (key, label) => {
    const inp = h('input', { class: 'inp', type: 'number', min: 0, step: 1, 'aria-label': label, onchange: () => applyNums(key) });
    return { inp, el: h('label', null, h('span', null, label), inp) };
  };
  const nW = num('w', uiText('너비')), nH = num('h', uiText('높이')), nX = num('x', uiText('왼쪽')), nY = num('y', uiText('위'));
  const sizeInfo = h('div', { class: 'hint' });

  function syncNums() {
    const b = box(), { W, H } = dims();
    if (!b) { for (const n of [nW, nH, nX, nY]) n.inp.value = ''; sizeInfo.textContent = uiText('자를 영역을 끌어서 그려 주세요.'); return; }
    const p = boxToPx(b, W, H, aspect);
    nW.inp.value = p.w; nH.inp.value = p.h; nX.inp.value = p.x; nY.inp.value = p.y;
    sizeInfo.textContent = uiText`원본 ${W}×${H}px 가운데 ${p.w}×${p.h}px` + (items.length > 1 ? uiText(' (지금 보이는 사진 기준)') : '');
  }
  function applyNums(key) {
    const { W, H } = dims();
    const p = box() ? boxToPx(box(), W, H, aspect) : boxToPx(centerBox(W, H, aspect), W, H, aspect);
    const val = (n, d) => { const v = parseFloat(n.inp.value); return isFinite(v) ? v : d; };
    let w = clamp(val(nW, p.w), 1, W), hh = clamp(val(nH, p.h), 1, H);
    if (aspect) {
      if (key === 'h') w = hh * aspect; else hh = w / aspect;
      if (w > W) { w = W; hh = w / aspect; }
      if (hh > H) { hh = H; w = hh * aspect; }
    }
    const x = clamp(val(nX, p.x), 0, W - w), y = clamp(val(nY, p.y), 0, H - hh);
    ed.set([{ x: x / W, y: y / H, w: w / W, h: hh / H }]);
    syncNums();
  }

  function turn(d) {
    rot = (rot + d + 360) % 360;
    draw();
    const { W, H } = dims();
    ed.set([centerBox(W, H, aspect)]);
    syncNums();
  }

  // ── 여러 장 ──
  const strip = thumbStrip({
    items, current: () => cur,
    onPick: i => { cur = i; show(true); },
    onRemove: i => { items.splice(i, 1); cur = Math.min(cur, items.length - 1); show(true); },
    onAdd: add,
  });
  const multiNote = h('p', { class: 'note' }, uiText('여러 장을 넣으면 지금 잡은 영역(위치·크기의 비율)으로 모두 자릅니다. 아래 작은 그림을 눌러 다른 사진에서도 확인해 보세요.'));

  function show(keepBox) {
    const b = keepBox ? box() : null;
    draw();
    const { W, H } = dims();
    ed.set([b ? refitBox(b, W, H, aspect) : centerBox(W, H, aspect)]);
    syncNums();
    strip.render();
    strip.el.hidden = multiNote.hidden = items.length < 2;
    runBtn.lastChild.textContent = items.length > 1 ? uiText`자르기 (${items.length}장)` : uiText('자르기');
  }
  async function add(fs) {
    try { for (const f of fs) items.push(await loadItem(f)); }
    catch (e) { toast(describeError(e), 'error', 6000); }
    show(true);
  }

  // ── 저장 옵션 ──
  const form = optionsForm([
    { id: 'size', type: 'seg', label: uiText('저장 크기'), default: 'keep', choices: [['keep', uiText('자른 그대로')], ['width', uiText('너비 지정')]] },
    { id: 'outW', type: 'number', label: uiText('저장할 너비'), default: 600, min: 16, max: 12000, unit: 'px', showIf: o => o.size === 'width', hint: uiText('높이는 비율에 맞춰 정해집니다.') },
    ...FORMAT_FIELDS,
  ]);

  async function run() {
    const b = box();
    if (!b) return toast(uiText('자를 영역을 끌어서 그려 주세요.'), 'warn');
    const o = { ...form.values };
    const outW = o.size === 'width' ? clamp(Math.round(o.outW) || 0, 16, 12000) : 0;
    try {
      const outputs = await api.busy(async progress => {
        const outs = [];
        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          progress(i / items.length, items.length > 1 ? uiText`${i + 1} / ${items.length}장 자르는 중` : uiText('자르는 중'));
          await tick();
          const full = await fileToCanvas(it.file);
          const out = cropCanvas(full, b, { rot, aspect, outW });
          const fmt = pickFmt(o.format, it.file, o.format === 'orig' && hasAlpha(out));
          outs.push({ name: uiText`${baseName(it.file.name)}_자름.${fmt}`, blob: await encode(out, fmt, o.quality / 100), note: `${out.width}×${out.height}px` });
          full.width = full.height = 0;
        }
        return outs;
      }, uiText('자르고 있어요…'));
      api.result(outputs, { inputs: items.map(i => i.file) });
    } catch (e) { console.error(e); toast(describeError(e), 'error', 6000); }
  }

  const runBtn = h('button', { class: 'btn btn-primary btn-lg btn-block', onclick: run }, icon('crop'), uiText('자르기'));
  const main = h('div', { class: 'work-main' },
    h('div', { class: 'panel ix-pane' },
      h('div', { class: 'ix-chips', role: 'group', 'aria-label': uiText('비율') }, chips),
      wrap, strip.el));
  const side = h('aside', { class: 'work-side ix-side' },
    h('div', { class: 'panel' },
      h('div', { class: 'panel-h' }, uiText('자를 영역')),
      h('div', { class: 'ix-nums' }, nW.el, nH.el, nX.el, nY.el),
      sizeInfo,
      h('div', { class: 'ix-rot' },
        h('button', { class: 'btn btn-sm', onclick: () => turn(-90) }, icon('undo'), uiText('왼쪽으로 90°')),
        h('button', { class: 'btn btn-sm', onclick: () => turn(90) }, icon('redo'), uiText('오른쪽으로 90°'))),
      form.el, multiNote, runBtn,
      h('button', { class: 'btn btn-block ix-again', onclick: api.reset }, uiText('다른 이미지'))));
  const el = h('div', { class: 'work' }, main, side);

  show(false);
  return { el, add, shown: () => { fit(); syncNums(); }, destroy: () => { fit.stop(); ed.destroy(); } };
}

export default {
  help: [
    uiText('이미지를 넣고, 필요하면 위에서 비율(증명사진·A4 등)을 고릅니다.'),
    uiText('사진 위의 상자를 끌어 옮기거나 모서리를 당겨 자를 영역을 맞춥니다.'),
    uiText('‘자르기’를 누릅니다. 여러 장을 넣으면 같은 영역으로 한꺼번에 자릅니다.'),
  ],
  mount(root, ctx) {
    imageShell(root, ctx, {
      multiple: true, open,
      title: uiText('자를 이미지를 골라 주세요'),
      hint: uiText('여러 장을 넣으면 같은 영역으로 한꺼번에 자를 수 있어요. Ctrl+V 로 붙여 넣어도 됩니다.'),
    });
  },
};
