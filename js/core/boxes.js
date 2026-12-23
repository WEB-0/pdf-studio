import { uiText } from '../lang.js';
// 그림 위에 사각형을 끌어서 그리고, 옮기고, 크기를 바꾸는 부품(자르기·가리기·모자이크 등에서 공통으로 씀)
import { h, clamp } from './dom.js';

/**
 * stage: 캔버스(또는 img) 하나가 들어 있는 요소. class 'box-stage' 를 주세요(캔버스가 꽉 차도록).
 * boxEditor(stage, { multiple, aspect, onChange, min, cls }) →
 *   { get(): [{x,y,w,h}] (0~1 비율, 왼쪽 위 기준), set(list), clear(), setAspect(가로÷세로 | null), destroy() }
 *  multiple: false 면 상자는 하나만(새로 그리면 바뀜)
 *  aspect: 화소 기준 가로÷세로 비율로 고정(null 이면 자유)
 *  cls: 'dark'(검은 가리개처럼 보임) | 'dim'(상자 밖을 어둡게 — 자르기용)
 */
export function boxEditor(stage, { multiple = true, aspect = null, onChange = () => {}, min = 0.008, cls = '' } = {}) {
  const layer = h('div', { class: 'box-layer ' + cls, tabIndex: 0 });
  stage.append(layer);
  let boxes = [], active = -1, drag = null;

  const get = () => boxes.map(b => ({ ...b }));
  const pt = e => {
    const r = layer.getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1), rw: r.width, rh: r.height };
  };

  function render() {
    layer.replaceChildren(...boxes.map((b, i) => {
      const el = h('div', {
        class: 'box' + (i === active ? ' on' : ''), dataset: { i },
        style: { left: b.x * 100 + '%', top: b.y * 100 + '%', width: b.w * 100 + '%', height: b.h * 100 + '%' },
      });
      if (i === active) for (const k of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) el.append(h('span', { class: 'box-h ' + k, dataset: { k } }));
      if (multiple) el.append(h('button', { class: 'box-x', type: 'button', 'aria-label': uiText('이 상자 지우기'), dataset: { del: '1' } }, '×'));
      return el;
    }));
  }

  // 비율 고정: 너비를 기준으로 높이를 맞추고, 밖으로 나가면 줄입니다.
  function fitAspect(b, anchorBottom, rw, rh) {
    if (!aspect) return b;
    let w = b.w, hh = w * rw / (aspect * rh);
    const maxH = anchorBottom ? b.y + b.h : 1 - b.y;
    if (hh > maxH) { hh = maxH; w = hh * aspect * rh / rw; }
    return { x: b.x, y: anchorBottom ? b.y + b.h - hh : b.y, w, h: hh };
  }

  function apply(p) {
    const b0 = drag.b0;
    let l = b0.x, t = b0.y, r = b0.x + b0.w, bt = b0.y + b0.h;
    if (drag.mode === 'move') {
      boxes[drag.i] = { ...b0, x: clamp(b0.x + p.x - drag.p.x, 0, 1 - b0.w), y: clamp(b0.y + p.y - drag.p.y, 0, 1 - b0.h) };
      return;
    }
    let k = drag.mode;
    if (k === 'new') { l = Math.min(drag.p.x, p.x); r = Math.max(drag.p.x, p.x); t = Math.min(drag.p.y, p.y); bt = Math.max(drag.p.y, p.y); k = p.y < drag.p.y ? 'n' : 's'; }
    else {
      if (k.includes('n')) t = Math.min(p.y, bt - min);
      if (k.includes('s')) bt = Math.max(p.y, t + min);
      if (k.includes('w')) l = Math.min(p.x, r - min);
      if (k.includes('e')) r = Math.max(p.x, l + min);
    }
    let nb = { x: l, y: t, w: r - l, h: bt - t };
    if (aspect) {
      if (k === 'n' || k === 's') {
        if (drag.mode !== 'new') {   // 위·아래 손잡이: 높이에 맞춰 너비를 가운데 기준으로
          let w = nb.h * aspect * p.rh / p.rw;
          const cx = b0.x + b0.w / 2;
          w = Math.min(w, cx * 2, (1 - cx) * 2);
          nb = { x: cx - w / 2, y: nb.y, w, h: w * p.rw / (aspect * p.rh) };
          if (k === 'n') nb.y = bt - nb.h;
        } else nb = fitAspect(nb, k === 'n', p.rw, p.rh);
      } else nb = fitAspect(nb, k.includes('n'), p.rw, p.rh);
    }
    boxes[drag.i] = nb;
  }

  layer.addEventListener('pointerdown', e => {
    if (e.button) return;
    const t = e.target, p = pt(e);
    if (t.dataset.del) { boxes.splice(+t.parentElement.dataset.i, 1); active = -1; render(); onChange(get()); e.preventDefault(); return; }
    layer.setPointerCapture(e.pointerId);
    layer.focus({ preventScroll: true });
    if (t.dataset.k) { const i = +t.parentElement.dataset.i; drag = { mode: t.dataset.k, i, p, b0: { ...boxes[i] } }; }
    else if (t.classList.contains('box')) { active = +t.dataset.i; drag = { mode: 'move', i: active, p, b0: { ...boxes[active] } }; }
    else {
      if (!multiple) boxes = [];
      boxes.push({ x: p.x, y: p.y, w: 0, h: 0 });
      active = boxes.length - 1;
      drag = { mode: 'new', i: active, p, b0: { x: p.x, y: p.y, w: 0, h: 0 } };
    }
    render();
    e.preventDefault();
  });
  layer.addEventListener('pointermove', e => { if (!drag) return; apply(pt(e)); render(); });
  const end = () => {
    if (!drag) return;
    const b = boxes[drag.i];
    if (b && (b.w < min || b.h < min)) { boxes.splice(drag.i, 1); active = -1; }
    drag = null;
    render();
    onChange(get());
  };
  layer.addEventListener('pointerup', end);
  layer.addEventListener('pointercancel', end);
  layer.addEventListener('keydown', e => {
    if ((e.key === 'Delete' || e.key === 'Backspace') && active >= 0) { boxes.splice(active, 1); active = -1; render(); onChange(get()); e.preventDefault(); }
  });

  return {
    el: layer,
    get,
    set(list) { boxes = list.map(b => ({ ...b })); active = multiple ? -1 : boxes.length - 1; render(); },
    clear() { boxes = []; active = -1; render(); onChange(get()); },
    setAspect(a) {
      aspect = a || null;
      if (aspect && boxes.length) {
        const r = layer.getBoundingClientRect();
        boxes = boxes.map(b => fitAspect(b, false, r.width, r.height));
        render(); onChange(get());
      }
    },
    destroy() { layer.remove(); },
  };
}
