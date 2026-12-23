import { uiText } from '../lang.js';
// The imported XML stays detached. Hit-test a passive SVG copy in an isolated viewport
// and render the actual document as an image, including artwork the picker cannot edit.
import { h } from '../core/dom.js';

const NS = 'http://www.w3.org/2000/svg';
const geometryTags = new Set(('svg g a switch rect circle ellipse path polygon polyline line text tspan textPath ' +
  'image use defs symbol clipPath mask marker pattern style linearGradient radialGradient stop').split(' '));
const corners = ['nw', 'ne', 'sw', 'se'];
const matrix = m => 'matrix(' + [m.a, m.b, m.c, m.d, m.e, m.f].map(v => +v.toPrecision(12)).join(',') + ')';
const coordinates = (m, x, y) => new DOMPoint(x, y).matrixTransform(m);

function geometryCopy(doc, original, copies) {
  if (original.namespaceURI !== NS || !geometryTags.has(original.localName)) return null;
  const copy = doc.createElementNS(NS, original.localName);
  copies.set(original, copy);
  for (const a of original.attributes) {
    if (/^on/i.test(a.localName) || a.localName === 'base') continue;
    if (a.localName === 'href' && !a.value.startsWith('#')) continue;
    copy.setAttributeNS(a.namespaceURI, a.name, a.value);
  }
  for (const child of original.childNodes) {
    if (child.nodeType === Node.ELEMENT_NODE) {
      const shape = geometryCopy(doc, child, copies);
      if (shape) copy.append(shape);
    } else if (child.nodeType === Node.TEXT_NODE || child.nodeType === Node.CDATA_SECTION_NODE) {
      copy.append(doc.createTextNode(child.nodeValue));
    }
  }
  return copy;
}

export function svgCanvas({ choose, commit }) {
  let model, nodes = [], active = -1, copies = new Map(), indices = new Map(), gesture;
  let url, redraw = 0, dirty = false;
  const img = h('img', { class: 'svg-preview', alt: uiText('편집 중인 SVG'), draggable: false, onload() {
    layout();
    if (dirty) queueImage();
  } });
  const frame = h('iframe', { class: 'svg-hit-map', sandbox: 'allow-same-origin', tabIndex: -1,
    title: uiText('도형 위치 측정'), 'aria-hidden': 'true', onload: rebuild });
  // The fixed shell denies scripts, navigable interaction and external resources.
  frame.srcdoc = '<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; style-src &apos;unsafe-inline&apos;; base-uri &apos;none&apos;; form-action &apos;none&apos;"><style>html,body{margin:0;width:100%;height:100%;overflow:hidden}</style></head><body></body></html>';
  const outline = h('div', { class: 'svg-selection', hidden: true, 'aria-hidden': 'true' },
    corners.map(k => h('span', { class: 'svg-grip ' + k, dataset: { corner: k } })));
  const pad = h('div', { class: 'svg-gesture-pad', 'aria-hidden': 'true' });
  const stage = h('div', { class: 'svg-surface' }, img, frame, pad, outline);
  const resize = new ResizeObserver(layout);
  resize.observe(stage);

  function drawImage() {
    cancelAnimationFrame(redraw); redraw = 0; dirty = false;
    if (!model) return;
    const old = url;
    url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(model)], { type: 'image/svg+xml' }));
    img.src = url;
    if (old) URL.revokeObjectURL(old);
  }
  function queueImage() {
    dirty = true;
    if (!redraw && img.complete) redraw = requestAnimationFrame(drawImage);
  }
  function rebuild() {
    const doc = frame.contentDocument;
    // Initial insertion can expose about:blank before the restricted shell has loaded.
    if (!model || !doc?.body || doc.URL !== 'about:srcdoc' || !doc.querySelector('meta[http-equiv="Content-Security-Policy"]')) return;
    copies = new Map(); indices = new Map();
    const root = geometryCopy(doc, model, copies);
    nodes.forEach((n, i) => { if (copies.has(n)) indices.set(copies.get(n), i); });
    root.style.setProperty('width', '100%', 'important');
    root.style.setProperty('height', '100%', 'important');
    root.style.setProperty('display', 'block', 'important');
    doc.body.replaceChildren(root);
    layout();
  }
  function layout() {
    if (!model || !img.naturalWidth || !img.naturalHeight || !stage.clientWidth) return;
    const scale = Math.min(stage.clientWidth / img.naturalWidth, stage.clientHeight / img.naturalHeight);
    const w = img.naturalWidth * scale, height = img.naturalHeight * scale;
    Object.assign(frame.style, {width: w+'px', height: height+'px', left: (stage.clientWidth-w)/2+'px', top: (stage.clientHeight-height)/2+'px'});
    const root = copies.get(model);
    if (root && !model.hasAttribute('viewBox')) root.setAttribute('viewBox', '0 0 ' + img.naturalWidth + ' ' + img.naturalHeight);
    mark();
  }
  function movable(index) {
    const node = nodes[index];
    // SVG text runs share their parent text layout. Move the whole inscription.
    return node?.localName === 'tspan' ? nodes.indexOf(node.closest('text')) : index;
  }
  function mark() {
    const item = copies.get(nodes[movable(active)]);
    if (!item?.isConnected) { outline.hidden = true; return; }
    const r = item.getBoundingClientRect();
    outline.hidden = !(r.width || r.height);
    // Keep a small object touchable between its four handles.
    outline.classList.toggle('narrow', r.width < 36);
    outline.classList.toggle('short', r.height < 36);
    const stageRect = stage.getBoundingClientRect(), f = frame.getBoundingClientRect();
    Object.assign(outline.style, { left: f.left-stageRect.left+r.x+'px', top: f.top-stageRect.top+r.y+'px',
      width: r.width+'px', height: r.height+'px' });
  }
  function hit(x, y) {
    let item = frame.contentDocument?.elementFromPoint(x,y);
    while (item && !indices.has(item)) item = item.parentElement;
    return item ? movable(indices.get(item)) : -1;
  }
  function down(e) {
    if (gesture || !e.isPrimary || e.button !== 0) return;
    const f = frame.getBoundingClientRect(), x = e.clientX - f.left, y = e.clientY - f.top;
    const corner = e.target.closest('[data-corner]')?.dataset.corner;
    const index = corner ? movable(active) : hit(x, y);
    if (index < 0) { outline.hidden = true; return; }
    choose(index);
    const target = nodes[index], item = copies.get(target);
    if (!item?.isConnected) return;
    const parentCTM = item.parentElement.getScreenCTM(), itemCTM = item.getScreenCTM();
    if (!parentCTM || !itemCTM) return;
    const p = DOMMatrix.fromMatrix(parentCTM), initial = DOMMatrix.fromMatrix(itemCTM);
    if (!Number.isFinite(p.inverse().a)) return;
    const box = item.getBoundingClientRect();
    const style = frame.contentWindow.getComputedStyle(item).transform;
    const base = style === 'none' ? new DOMMatrix() : new DOMMatrix(style);
    const anchor = { x: corner?.endsWith('e') ? box.left : box.right, y: corner?.startsWith('s') ? box.top : box.bottom };
    gesture = { id:e.pointerId, corner, x, y, anchor, base, initial, p, target, item, changed:false,
      transform: target.getAttribute('transform'), style: target.getAttribute('style') };
    stage.setPointerCapture(e.pointerId);
    e.preventDefault();
    mark();
  }
  function move(e) {
    const g = gesture;
    if (!g || g.id !== e.pointerId) return;
    const f = frame.getBoundingClientRect(), dx = e.clientX - f.left - g.x, dy = e.clientY - f.top - g.y;
    if (!g.changed && Math.hypot(dx,dy) < 2) return;
    let delta = new DOMMatrix().translate(dx, dy);
    if (g.corner) {
      const ax = g.anchor.x, ay = g.anchor.y, vx = g.x-ax, vy = g.y-ay;
      const scale = Math.max(.02, 1 + (vx*dx + vy*dy) / Math.max(1, vx*vx + vy*vy));
      delta = new DOMMatrix().translate(ax,ay).scale(scale).translate(-ax,-ay);
    }
    const inverse = g.p.inverse();
    const next = inverse.multiply(delta).multiply(g.p).multiply(g.base);
    const wanted = delta.multiply(g.initial);
    // Presentation attributes suffice for most artwork. A CSS transform can override
    // the attribute or use a custom origin. Measure that origin in the rendered copy.
    const write = (m, css) => {
      const value = matrix(m);
      for (const node of [g.item,g.target]) {
        if (css) node.style.setProperty('transform', value, 'important');
        else node.setAttribute('transform', value);
      }
    };
    let css = g.target.style.getPropertyValue('transform') !== '';
    write(next, css);
    let actual = g.item.getScreenCTM();
    if (!css && ['a','b','c','d','e','f'].some(k=>Math.abs(actual[k]-wanted[k])>.025)) {
      css = true;
      if (g.transform === null) { g.item.removeAttribute('transform'); g.target.removeAttribute('transform'); }
      else { g.item.setAttribute('transform',g.transform); g.target.setAttribute('transform',g.transform); }
      write(next,true);
      actual = g.item.getScreenCTM();
    }
    if (css) {
      const a = coordinates(inverse,actual.e,actual.f), b = coordinates(inverse,wanted.e,wanted.f);
      next.e += b.x-a.x; next.f += b.y-a.y;
      write(next,true);
    }
    g.changed = true;
    mark();
    queueImage();
  }
  function end(e, cancel) {
    const g = gesture;
    if (!g || g.id !== e.pointerId) return;
    if (!cancel) move(e);
    gesture = null;
    if (stage.hasPointerCapture(g.id)) stage.releasePointerCapture(g.id);
    if (!g.changed) return;
    if (cancel) {
      for (const node of [g.target,g.item]) {
        for (const key of ['transform','style']) {
          if (g[key] === null) node.removeAttribute(key); else node.setAttribute(key,g[key]);
        }
      }
      drawImage(); mark();
    } else { commit(); }
  }
  stage.addEventListener('pointerdown', down);
  stage.addEventListener('pointermove', move);
  stage.addEventListener('pointerup', e => end(e,false));
  stage.addEventListener('pointercancel', e => end(e,true));
  stage.addEventListener('lostpointercapture', e => end(e,true));

  function cancelGesture() {
    if (gesture) end({ pointerId: gesture.id }, true);
  }
  function clear() {
    cancelGesture();
    cancelAnimationFrame(redraw); redraw = 0; dirty = false;
    if (url) URL.revokeObjectURL(url);
    url = null; model = null; nodes = []; active = -1; copies.clear(); indices.clear();
    frame.contentDocument?.body?.replaceChildren();
    img.removeAttribute('src'); outline.hidden = true;
  }
  return {
    stage, clear,
    get dragging() { return !!gesture; },
    destroy() { clear(); resize.disconnect(); },
    show(svg, elements, index) {
      cancelGesture();
      model = svg;
      nodes = elements;
      active = index;
      drawImage();
      rebuild();
    },
    select(index) {
      cancelGesture();
      active = index;
      mark();
    },
  };
}
