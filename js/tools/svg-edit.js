import { uiText } from '../lang.js';
// 편집 모델은 분리된 XML 문서에 보관하고, 미리보기에는 이미지 URL만 전달합니다.
import { h, fill, icon, confirmBox, bindSaveShortcut } from '../core/dom.js';
import { baseName, download } from '../core/files.js';
import { dropzone } from '../core/ui.js';
import { svgCanvas } from './_svg-canvas.js';

const NS = 'http://www.w3.org/2000/svg';
const BLANK = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400"></svg>';
const shapes = {
  rect: [uiText('사각형'), 'x', 'y', 'width', 'height', 'rx'],
  circle: [uiText('원'), 'cx', 'cy', 'r'],
  ellipse: [uiText('타원'), 'cx', 'cy', 'rx', 'ry'],
  line: [uiText('선'), 'x1', 'y1', 'x2', 'y2'],
  path: [uiText('경로'), 'd'], polygon: [uiText('다각형'), 'points'], polyline: [uiText('꺾은선'), 'points'],
  text: [uiText('글자'), 'x', 'y', 'font-size'], tspan: [uiText('글자 조각'), 'x', 'y', 'font-size'],
  g: [uiText('그룹'), 'transform'], use: [uiText('복제 도형'), 'x', 'y'], image: [uiText('삽입 이미지'), 'x', 'y', 'width', 'height'],
};
const labels = {
  x: uiText('가로 위치'), y: uiText('세로 위치'), cx: uiText('중심 X'), cy: uiText('중심 Y'), r: uiText('반지름'), rx: uiText('가로 반지름'), ry: uiText('세로 반지름'),
  width: uiText('너비'), height: uiText('높이'), x1: uiText('시작 X'), y1: uiText('시작 Y'), x2: uiText('끝 X'), y2: uiText('끝 Y'), d: uiText('경로 데이터'),
  points: uiText('꼭짓점 좌표'), 'font-size': uiText('글자 크기'), transform: uiText('변환'), fill: uiText('채우기'), stroke: uiText('선 색'), 'stroke-width': uiText('선 두께'),
};
const serialize = node => new XMLSerializer().serializeToString(node);

function parse(source) {
  const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
  const el = doc.documentElement;
  if (doc.getElementsByTagName('parsererror').length || el.localName !== 'svg' || el.namespaceURI !== NS) {
    throw new Error(uiText('SVG 그림을 읽지 못했습니다. 파일 형식과 XML 문법을 확인해 주세요.'));
  }
  return el;
}

function drawingElements(svg) {
  return Array.from(svg.querySelectorAll(Object.keys(shapes).join(','))).filter(el =>
    el.namespaceURI === NS && !el.closest('defs,clipPath,mask,marker,pattern,symbol,foreignObject,metadata'));
}

function newShape(svg, type) {
  const box = svg.viewBox.baseVal;
  const w = box.width || svg.width.baseVal.value || 300;
  const h = box.height || svg.height.baseVal.value || 150;
  const x = box.x + w / 2, y = box.y + h / 2;
  const el = svg.ownerDocument.createElementNS(NS, type);
  const attrs = {
    rect: { x: x - w / 5, y: y - h / 6, width: w * .4, height: h / 3, fill: '#557568' },
    circle: { cx: x, cy: y, r: Math.min(w, h) / 6, fill: '#ae593e' },
    text: { x, y, 'text-anchor': 'middle', 'font-size': h / 9, fill: '#293c35' },
  }[type];
  for (const [key, val] of Object.entries(attrs)) el.setAttribute(key, typeof val === 'number' ? String(+val.toFixed(3)) : val);
  if (type === 'text') el.textContent = uiText('글자');
  return el;
}

function mount(root, ctx) {
  let svg, name, opened = 0, saved, nodes = [], selected = 0, history = [], step = 0;
  let applyFields = () => {};
  let hasDraft = () => false;
  const canvas = svgCanvas({ choose, commit: record });
  ctx.onCleanup(() => { opened++; canvas.destroy(); });

  const pick = h('select', { class: 'inp', onchange: () => choose(pick.selectedIndex) });
  function choose(index) {
    applyFields();
    selected = index;
    history[step].selected = index;
    pick.selectedIndex = index;
    canvas.select(index);
    showProperties();
  }
  const props = h('div', { class: 'svg-properties' });
  const fileTitle = h('strong', { class: 'svg-filename' });
  const button = (label, glyph, action, cls = '') => h('button', { type: 'button', class: 'btn ' + cls, onclick: action }, icon(glyph), label);
  const undo = button(uiText('실행 취소'), 'undo', undoChange, 'btn-sm');
  const redo = button(uiText('다시 실행'), 'redo', () => restore(step + 1), 'btn-sm');
  const remove = button(uiText('선택 요소 삭제'), 'trash', () => {
    if (!nodes[selected]) return;
    applyFields();
    nodes[selected].remove();
    record();
  }, 'btn-sm');
  const addButtons = [['rect', uiText('사각형'), 'square'], ['circle', uiText('원'), 'circle'], ['text', uiText('글자'), 'text']].map(([type, label, glyph]) =>
    button(label, glyph, () => {
      applyFields();
      svg.append(newShape(svg, type));
      selected = drawingElements(svg).length - 1;
      record();
    }, 'btn-sm'));
  function saveSvg() {
    if (!editor.isConnected || canvas.dragging) return;
    const field = document.activeElement;
    const key = props.contains(field) && field.name;
    applyFields();
    // 변경 적용으로 입력란이 새로 만들어져도 저장 직전의 커서와 선택 범위를 유지합니다.
    if (key && !field.isConnected) {
      const next = props.querySelector('form')?.elements.namedItem(key);
      next?.focus({ preventScroll: true });
      if (next && field.selectionStart != null) {
        next.setSelectionRange(field.selectionStart, field.selectionEnd, field.selectionDirection);
      }
    }
    const xml = history[step].xml;
    download(new Blob([xml], { type: 'image/svg+xml' }), baseName(name) + uiText('_편집.svg'));
    saved = xml;
  }
  const save = button(uiText('SVG 저장'), 'download', saveSvg, 'btn-primary');
  save.title = uiText('SVG 저장 (Ctrl+S / ⌘S)');
  save.setAttribute('aria-keyshortcuts', 'Control+S Meta+S');

  function paint() {
    nodes = drawingElements(svg);
    selected = Math.max(0, Math.min(selected, nodes.length - 1));
    fill(pick, nodes.length ? nodes.map((el, i) => {
      const text = el.id || (['text', 'tspan'].includes(el.localName) ? el.textContent.trim().slice(0, 24) : '');
      return h('option', { value: String(i) }, (i + 1) + '. ' + shapes[el.localName][0] + (text ? ' · ' + text : ''));
    }) : h('option', null, uiText('도형이나 글자를 추가하세요')));
    pick.selectedIndex = selected;
    pick.disabled = remove.disabled = !nodes.length;
    canvas.show(svg, nodes, selected);
    showProperties();
  }

  function updateHistoryButtons() {
    const pending = hasDraft();
    undo.disabled = !pending && step === 0;
    redo.disabled = pending || step === history.length - 1;
  }

  function undoChange() {
    if (!hasDraft()) return restore(step - 1);
    // 입력 중인 속성을 하나의 단계로 남기고, 직전 상태로 돌아갑니다.
    // 값이 바뀌지 않거나 이력 상한으로 앞부분이 잘려도 같은 항목을 찾습니다.
    const current = history[step];
    applyFields();
    const previous = history.indexOf(current);
    if (previous < 0) history = [current];
    restore(Math.max(0, previous));
  }

  function record() {
    const xml = serialize(svg);
    if (history[step]?.xml === xml) return;
    history.splice(step + 1);
    history.push({ xml, selected });
    // 큰 그림도 이력을 무제한 보관하지 않습니다.
    let size = history.reduce((n, entry) => n + entry.xml.length, 0);
    while (history.length > 1 && (history.length > 25 || size > 8_000_000)) size -= history.shift().xml.length;
    step = history.length - 1;
    paint();
  }
  function restore(index) {
    if (!history[index]) return;
    step = index;
    svg = parse(history[step].xml);
    selected = history[step].selected;
    paint();
  }

  function showProperties() {
    const el = nodes[selected];
    applyFields = () => {};
    hasDraft = () => false;
    updateHistoryButtons();
    if (!el) { fill(props); return; }
    const fields = [];
    const controls = [];
    const changes = [];
    const labelFor = (text, control, wide = false) =>
      h('label', { class: 'svg-field' + (wide ? ' wide' : '') }, h('span', null, text), control);
    function field(key) {
      const isText = key === 'content';
      const isPaint = key === 'fill' || key === 'stroke';
      const useStyle = !isText && (isPaint || key === 'stroke-width' || key === 'font-size' || el.style.getPropertyValue(key));
      const old = isText ? el.textContent : el.style.getPropertyValue(key) || el.getAttribute(key) || '';
      const title = isText ? uiText('글자 내용') : labels[key];
      const input = h(key === 'd' || key === 'points' ? 'textarea' : 'input',
        { class: 'inp', name: key, value: old, 'aria-label': title, placeholder: isPaint ? uiText('상속') : '', autocomplete: 'off' });
      let widget = input;
      if (isPaint) {
        const color = h('input', { class: 'svg-swatch', type: 'color', value: /^#[\da-f]{6}$/i.test(old) ? old : '#293c35',
          'aria-label': title + uiText(' 색상표'), oninput: e => { input.value = e.target.value; } });
        widget = h('div', { class: 'svg-paint' }, input, color);
      }
      fields.push(labelFor(title, widget, isText || ['d', 'points', 'transform'].includes(key)));
      const read = () => isText ? input.value : input.value.trim();
      changes.push(() => read() !== old);
      controls.push(() => {
        const value = read();
        if (value === old) return false;
        if (isText) el.textContent = value;
        else if (!value) { el.style.removeProperty(key); el.removeAttribute(key); }
        else if (useStyle) el.style.setProperty(key, value, el.style.getPropertyPriority(key));
        else el.setAttribute(key, value);
        return true;
      });
    }
    if (['text', 'tspan'].includes(el.localName) && !el.childElementCount) field('content');
    for (const key of shapes[el.localName].slice(1)) field(key);
    if (el.localName !== 'image') {
      if (el.localName !== 'line') field('fill');
      field('stroke'); field('stroke-width');
    }
    const apply = h('button', { type: 'submit', class: 'btn' }, uiText('변경 적용'));
    hasDraft = () => changes.some(changed => changed());
    applyFields = () => {
      let changed = false;
      for (const applyField of controls) {
        if (applyField()) changed = true;
      }
      if (changed) record();
    };
    fill(props, h('form', { class: 'svg-fields', oninput: updateHistoryButtons, onsubmit: event => {
      event.preventDefault();
      applyFields();
    } }, fields, apply));
  }

  const editor = h('div', { class: 'svg-editor' },
    h('div', { class: 'svg-editor-bar' }, fileTitle, h('div', { class: 'row' }, undo, redo, save)),
    h('div', { class: 'svg-workspace' },
      h('div', { class: 'svg-artboard' }, h('div', { class: 'svg-board' }, canvas.stage),
        h('p', { class: 'hint' }, uiText('도형이나 글자를 눌러 끌면 이동합니다. 모서리 손잡이를 끌면 크기가 바뀝니다.'))),
      h('section', { class: 'panel svg-inspector' },
        h('h2', null, uiText('요소 편집')),
        h('label', { class: 'svg-field' }, h('span', null, uiText('편집할 요소')), pick), props,
        h('div', { class: 'svg-add' }, h('h3', null, uiText('요소 추가')), h('div', { class: 'row' }, addButtons)),
        remove)),
    button(uiText('다른 파일 열기'), 'upload', async () => {
      applyFields();
      if (saved !== history[step].xml && !await confirmBox(uiText('다른 파일을 열까요?'), uiText('저장하려면 편집 화면에서 SVG 저장을 눌러 주세요.'), uiText('다른 파일 열기'))) return;
      start();
    }));
  function open(source, filename) {
    svg = parse(source);
    name = filename; fileTitle.textContent = name;
    selected = 0; step = 0;
    saved = serialize(svg); history = [{ xml: saved, selected }];
    fill(root, editor); paint();
  }
  async function read(files) {
    const ticket = ++opened;
    const file = files[0];
    try {
      const source = await file.text();
      if (ticket === opened) open(source, file.name);
    } catch (error) {
      if (ticket === opened) ctx.toast(error.message, 'error');
    }
  }
  function start() {
    opened++; canvas.clear(); history = []; nodes = []; svg = null; saved = null; applyFields = () => {};
    hasDraft = () => false;
    fill(root, dropzone({ accept: '.svg,image/svg+xml', title: uiText('편집할 SVG 열기'),
      hint: uiText('SVG 파일 한 개를 여기에 놓거나 선택하세요.'), onFiles: read }),
      h('div', { class: 'svg-start' }, button(uiText('빈 SVG로 시작'), 'plus', () => { opened++; open(BLANK, uiText('그림.svg')); })));
  }

  bindSaveShortcut(ctx, editor, () => editor.isConnected, saveSvg);
  start();
  if (ctx.initialFiles?.length) read(ctx.initialFiles);
}

export default { mount, help: [
  uiText('SVG 파일을 열거나 빈 그림에서 시작하세요.'),
  uiText('그림에서 도형이나 글자를 누르고 원하는 위치로 끌어 보세요. 모서리 손잡이를 끌면 비율을 유지하며 크기가 바뀝니다.'),
  uiText('편집할 요소를 고른 뒤 색, 좌표, 글자 등을 바꾸고 변경 적용을 누르세요. 사각형, 원, 글자도 추가할 수 있습니다.'),
  uiText('SVG 저장 또는 Ctrl+S(Mac은 ⌘S)를 누르면 입력 중인 변경 사항까지 반영한 SVG 파일을 내려받습니다.'),
] };
