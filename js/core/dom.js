import { uiText } from '../lang.js';
// 화면 요소 만들기, 아이콘, 알림(토스트), 대화상자

/**
 * 요소를 만듭니다. h('button', { class: 'btn', onclick: fn }, '저장')
 * attrs: class, style(객체 가능), dataset, html, on이벤트, 그 밖의 속성
 */
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'html') el.innerHTML = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'for') el.htmlFor = v;
      else if (k in el && !k.includes('-')) { try { el[k] = v; } catch { el.setAttribute(k, v); } }
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  add(el, kids);
  return el;
}

function add(el, kids) {
  for (const k of kids) {
    if (k == null || k === false) continue;
    if (Array.isArray(k)) add(el, k);
    else el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}

/** 요소 내용을 비우고 새로 채웁니다. */
export function fill(el, ...kids) {
  el.replaceChildren();
  add(el, kids);
  return el;
}

export const typing = t => t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);

/** 문서를 연 동안만 Ctrl+S / ⌘S를 편집기의 저장 동작에 연결합니다. */
export function bindSaveShortcut(ctx, host, isOpen, save) {
  function onSaveKey(e) {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.defaultPrevented) return;
    if (e.key.toLowerCase() !== 's' && e.code !== 'KeyS') return;
    if (!isOpen() || document.querySelector('.modal-back')) return;
    if (typing(e.target) && !host.contains(e.target)) return;
    e.preventDefault();
    if (!e.repeat && !e.isComposing) save();
  }
  // PDF 글자 입력란이 키 이벤트 전파를 막기 전에 저장 단축키를 처리합니다.
  document.addEventListener('keydown', onSaveKey, true);
  ctx.onCleanup(() => document.removeEventListener('keydown', onSaveKey, true));
}

// ── 버튼과 편집기용 단색 아이콘 (24×24) ──────────────────────────────────
// Selected paths adapted from pqoqubbw/icons (MIT), see assets/licenses/pqoqubbw-icons.txt.
const P = {
  sidebar: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M10 4v16M6.5 8h.1m-.1 3h.1m-.1 3h.1"/>',
  history: '<path d="M3 11a9 9 0 1 1 1 6M3 5v6h5M12 7v5l3 2"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.5M3 12h.5M3 18h.5"/>',
  tray: '<path d="M3 14 6.5 5h11l3.5 9v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 14h5l2 3h4l2-3h5"/>',
  arrowUpRight: '<path d="M7 7H17v10M7 17 17 7"/>',
  cube: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  star: '<path d="m12 3.6 2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8L12 3.6Z"/>',
  arrowR: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  arrowL: '<path d="M19 12H5m5-5-5 5 5 5"/>',
  up: '<path d="m6 14 6-6 6 6"/>',
  down: '<path d="m6 10 6 6 6-6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  upload: '<path d="M4.2 15.1A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.2"/><g><path d="M12 13v8"/><path d="m8 17 4-4 4 4"/></g>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><g><polyline points="7 10 12 15 17 10"/><path d="M12 15V3"/></g>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
  unlock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 7.6-1.7M12 15v2"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z"/><path d="M14 3v5h5"/>',
  files: '<path d="M15 3H9a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7l-4-4Z"/><path d="M15 3v4h4M5 7v12a2 2 0 0 0 2 2h8"/>',
  merge: '<path d="M8 3H5a2 2 0 0 0-2 2v6m13-8h3a2 2 0 0 1 2 2v6M6 8v5l6 4 6-4V8M12 17v5m-3-3 3 3 3-3"/>',
  split: '<path d="M12 3v7m0 0-6 4v6m6-10 6 4v6"/><path d="m3.5 17.5 2.5 2.5 2.5-2.5m7 0 2.5 2.5 2.5-2.5"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  extract: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-5M14 3v5h5M14 3l5 5"/><path d="M10 12h11m-3-3 3 3-3 3"/>',
  trash: '<path d="M4 7h16M10 11v6m4-6v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
  rotate: '<path d="M20 11a8 8 0 1 0-2.4 6.4"/><path d="M20 4.5V11h-6.5"/>',
  sort: '<path d="M7 4v16m0 0-3-3m3 3 3-3M17 20V4m0 0-3 3m3-3 3 3"/>',
  nup: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M12 3v18M4 12h16"/>',
  book: '<path d="M12 6c-2-1.5-4.5-2-8-2v14c3.5 0 6 .5 8 2 2-1.5 4.5-2 8-2V4c-3.5 0-6 .5-8 2Zm0 0v14"/>',
  poster: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>',
  halve: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M12 3v2m0 3v2m0 3v2m0 3v3" stroke-dasharray="0"/>',
  bookmark: '<path d="M7 3h10a1 1 0 0 1 1 1v17l-6-4-6 4V4a1 1 0 0 1 1-1Z"/>',
  edit: '<path d="M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17l-1 3Z"/><path d="m14.5 7.5 3 3"/>',
  pen: '<path d="M3 20c3-1 4-3 5-5l8-8a2.1 2.1 0 0 1 3 3l-8 8c-2 1-4 2-8 2Z"/><path d="M14 9l3 3"/>',
  highlight: '<path d="m9 14 7.5-7.5a2 2 0 0 1 3 3L12 17l-4 1 1-4Z"/><path d="M4 21h16"/>',
  type: '<path d="M5 6V4h14v2M12 4v16m-3 0h6"/>',
  sign: '<path d="M3 17c2.5-6 4.5-9 6-9s.5 5 2 5 2-3 3.500-3 1 3 2.500 3H21"/><path d="M3 21h18"/>',
  droplet: '<path d="M12 3.500c3.500 4 5.500 6.800 5.500 9.700a5.500 5.500 0 0 1-11 0c0-2.900 2-5.700 5.500-9.700Z"/>',
  hash: '<path d="M9 4 7 20M17 4l-2 16M4.500 9h16M3.500 15h16"/>',
  header: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M7.500 7h9M7.500 17h9"/>',
  layers: '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
  crop: '<path d="M7 2v15h15M2 7h15v15"/>',
  resize: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 15l6-6m0 0h-4m4 0v4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-9.500v.500"/>',
  form: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h4"/>',
  flatten: '<path d="m12 4 9 5-9 5-9-5 9-5Z"/><path d="M4 19h16"/>',
  compress: '<path d="M12 3v6m0 0-3-3m3 3 3-3M12 21v-6m0 0-3 3m3-3 3 3M4 12h16"/>',
  palette: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18" /><path d="M12 3a9 9 0 0 1 0 18Z" fill="currentColor" stroke="none" opacity=".35"/>',
  ocr: '<path d="M4 8V6a2 2 0 0 1 2-2h2m8 0h2a2 2 0 0 1 2 2v2m0 8v2a2 2 0 0 1-2 2h-2m-8 0H6a2 2 0 0 1-2-2v-2"/><path d="M9 15.500 12 8l3 7.500M10 13.500h4"/>',
  wrench: '<path d="M14.500 6.500a4 4 0 0 0 5 5L11 20a2.500 2.500 0 0 1-3.500-3.500L16 8"/><path d="M14.500 6.500 17 4"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.500 2.500 3.500 5.500 3.500 9s-1 6.500-3.500 9c-2.500-2.500-3.500-5.500-3.500-9s1-6.500 3.500-9Z"/>',
  raster: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.500" cy="9.500" r="1.500"/><path d="m4 17 5-4.500 3.500 3L16 12l4 4"/>',
  redact: '<rect x="4" y="3" width="16" height="18" rx="2"/><rect x="7" y="7.500" width="10" height="3" rx=".5" fill="currentColor"/><path d="M7 15h6"/>',
  key: '<circle cx="8" cy="14" r="4"/><path d="m11 11 8-8m-3 3 2.500 2.500M14 8l2 2"/>',
  eye: '<path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12Z"/><circle cx="12" cy="12" r="3"/>',
  compare: '<rect x="3" y="4" width="7.500" height="16" rx="1.500"/><rect x="13.500" y="4" width="7.500" height="16" rx="1.500"/><path d="M6 9h1.500M6 12h1.500M16.500 9H18M16.500 15H18"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.500" cy="9.500" r="1.500"/><path d="m4 17 5-4.500 3.500 3L16 12l4 4"/>',
  camera: '<path d="M4 8h3l1.500-2.500h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="3.500"/>',
  doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z"/><path d="M14 3v5h5M8.500 13h7M8.500 16.500h5"/>',
  text: '<path d="M4 6h16M4 10h10M4 14h16M4 18h8"/>',
  slides: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M12 16v4m-4 0h8"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9.500h18M3 14.500h18M9 4v16"/>',
  swap: '<path d="M4 8h14m-4-4 4 4-4 4M20 16H6m4 4-4-4 4-4"/>',
  shrink: '<path d="M4 4l6 6m0 0V5.500M10 10H5.500M20 20l-6-6m0 0v4.500m0-4.500h4.500"/>',
  expand: '<path d="M4 9V4h5M4 4l6 6M20 15v5h-5m5 0-6-6"/>',
  flip: '<path d="M12 3v18" stroke-dasharray="2 2.500"/><path d="M9 7 4 17h5V7Zm6 0 5 10h-5V7Z"/>',
  sliders: '<path d="M4 7h10m4 0h2M4 17h4m4 0h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  mosaic: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 8h4v4H8zM12 12h4v4h-4z" fill="currentColor" stroke="none" opacity=".55"/>',
  eraser: '<path d="m7 20-4-4 10.500-10.500a2 2 0 0 1 3 0l3 3a2 2 0 0 1 0 3L11 20H7Zm0 0h13"/><path d="m9.500 9.500 5 5"/>',
  stitch: '<rect x="4" y="3" width="16" height="7" rx="1.500"/><rect x="4" y="14" width="16" height="7" rx="1.500"/><path d="M12 10v4"/>',
  scissors: '<circle cx="6" cy="6.500" r="2.500"/><circle cx="6" cy="17.500" r="2.500"/><path d="m8 8 12 9M8 16 20 7"/>',
  scan: '<path d="M4 8V6a2 2 0 0 1 2-2h2m8 0h2a2 2 0 0 1 2 2v2m0 8v2a2 2 0 0 1-2 2h-2m-8 0H6a2 2 0 0 1-2-2v-2M3 12h18"/>',
  idcard: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M5.500 16c.700-1.500 2-2.300 3.500-2.300s2.800.800 3.500 2.300M15 10h3.500M15 13.500h3.500"/>',
  qr: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2.500v2.500H14zM17.500 17.500H20V20h-2.500zM20 14v1M14 19.500v.500"/>',
  stamp: '<path d="M14 13V8.5C14 7 15 7 15 5a3 3 0 0 0-6 0c0 2 1 2 1 3.5V13"/><path d="M20 15.5a2.5 2.5 0 0 0-2.5-2.5h-11A2.5 2.5 0 0 0 4 15.5V17a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1z"/><path d="M5 22h14"/>',
  print: '<path d="M7 8V4h10v4M7 17H5a1 1 0 0 1-1-1v-6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v6a1 1 0 0 1-1 1h-2"/><rect x="7" y="14" width="10" height="6" rx="1"/>',
  hwp: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z"/><path d="M14 3v5h5M9 12.500h6M12 12.500V11m-2.500 6.500a2.500 2 0 1 0 5 0 2.500 2 0 0 0-5 0Z"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.700.400-1 1-1 1.700m0 3v.200"/>',
  undo: '<path d="M8 5 4 9l4 4"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  redo: '<path d="m16 5 4 4-4 4"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
  cursor: '<path d="m5 4 5.500 15 2.500-6 6-2.500L5 4Z"/>',
  square: '<rect x="4" y="5" width="16" height="14" rx="1.500"/>',
  circle: '<ellipse cx="12" cy="12" rx="8.500" ry="7"/>',
  line: '<path d="M5 19 19 5"/>',
  arrow: '<path d="M5 19 19 5m0 0h-7m7 0v7"/>',
  zoomIn: '<circle cx="11" cy="11" r="6.500"/><path d="m16 16 4.500 4.500M8.500 11h5M11 8.500v5"/>',
  zoomOut: '<circle cx="11" cy="11" r="6.500"/><path d="m16 16 4.500 4.500M8.500 11h5"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  drag: '<circle cx="9" cy="6" r="1.200" fill="currentColor"/><circle cx="15" cy="6" r="1.200" fill="currentColor"/><circle cx="9" cy="12" r="1.200" fill="currentColor"/><circle cx="15" cy="12" r="1.200" fill="currentColor"/><circle cx="9" cy="18" r="1.200" fill="currentColor"/><circle cx="15" cy="18" r="1.200" fill="currentColor"/>',
  warn: '<path d="M12 4 2.500 20h19L12 4Z"/><path d="M12 10v5m0 2.500v.300"/>',
  calendar: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4m8-4v4"/>',
  spark: '<path d="M12 3v4m0 10v4M3 12h4m10 0h4M6 6l2.500 2.500m7 7L18 18M6 18l2.500-2.500m7-7L18 6"/>',
};

/**
 * 아이콘 SVG 요소. icon('merge') 또는 icon('badge:JPG')
 * 'badge:글자' 는 글자가 적힌 문서 모양 아이콘입니다.
 */
export function icon(name, cls = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'ui-icon ' + cls);
  if (name && name.startsWith('badge:')) {
    const t = name.slice(6);
    const size = t.length >= 4 ? 5.2 : t.length === 3 ? 6.2 : 7.5;
    svg.innerHTML = '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z"/><path d="M14 3v5h5"/>' +
      `<text x="12" y="17.3" text-anchor="middle" font-size="${size}" font-weight="700" stroke="none" fill="currentColor" font-family="system-ui,sans-serif" letter-spacing="-.2">${t}</text>`;
  } else {
    svg.innerHTML = P[name] || P.file;
  }
  return svg;
}

// ── 토스트 ─────────────────────────────────────────────────────────────
let toastBox;
/** 화면 아래에 잠깐 뜨는 알림. type: 'info' | 'ok' | 'warn' | 'error' */
export function toast(message, type = 'info', ms = 3200) {
  if (!toastBox) { toastBox = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }); document.body.append(toastBox); }
  const el = h('div', { class: 'toast ' + type }, message);
  toastBox.append(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 250); }, ms);
}

// ── 대화상자 ───────────────────────────────────────────────────────────
/**
 * 대화상자를 띄웁니다. 버튼의 value 가 결과로 돌아옵니다(닫으면 null).
 * modal({ title, body: 요소|글자, actions: [{ label, value, primary, danger }], wide })
 * body 안에서 직접 닫으려면 반환된 promise 의 .close(value) 를 쓰세요.
 */
export function modal({ title, body, actions = [{ label: uiText('확인'), value: true, primary: true }], wide = false, onOpen }) {
  let done;
  const p = new Promise(r => { done = r; });
  const close = v => { back.remove(); document.removeEventListener('keydown', onKey, true); done(v); };
  const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(null); } };
  const box = h('div', { class: 'modal-box' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true' },
    h('div', { class: 'modal-head' }, h('h3', null, title || ''), h('button', { class: 'icon-btn', 'aria-label': uiText('닫기'), onclick: () => close(null) }, icon('close'))),
    h('div', { class: 'modal-body' }, typeof body === 'string' ? h('p', null, body) : body),
    actions.length ? h('div', { class: 'modal-foot' }, actions.map(a =>
      h('button', { class: 'btn ' + (a.primary ? 'btn-primary' : a.danger ? 'btn-danger' : ''), onclick: () => close(typeof a.value === 'function' ? a.value() : a.value) }, a.label))) : null);
  const back = h('div', { class: 'modal-back', onmousedown: e => { if (e.target === back) close(null); } }, box);
  document.body.append(back);
  document.addEventListener('keydown', onKey, true);
  p.close = close;
  p.box = box;
  if (onOpen) onOpen(box, close);
  const first = box.querySelector('input,textarea,select,.btn-primary');
  if (first) setTimeout(() => first.focus(), 30);
  return p;
}

export const confirmBox = (title, message, okLabel = uiText('확인'), danger = false) =>
  modal({ title, body: message, actions: [{ label: uiText('취소'), value: false }, { label: okLabel, value: true, primary: !danger, danger }] }).then(v => !!v);

/** 글자를 입력받습니다. 취소하면 null */
export function promptBox({ title, label, value = '', type = 'text', placeholder = '', okLabel = uiText('확인'), hint }) {
  const input = h('input', { class: 'inp', type, value, placeholder, autocomplete: 'off' });
  const p = modal({
    title,
    body: h('div', { class: 'field' }, label ? h('div', { class: 'lab' }, label) : null, input, hint ? h('p', { class: 'hint' }, hint) : null),
    actions: [{ label: uiText('취소'), value: null }, { label: okLabel, value: () => input.value, primary: true }],
  });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') p.close(input.value); });
  return p;
}

/** PDF 암호를 묻습니다. 취소하면 null */
export const askPassword = (fileName, retry = false) => promptBox({
  title: uiText('암호가 걸린 PDF'),
  label: (fileName ? `“${fileName}” ` : '') + (retry ? uiText('암호가 맞지 않습니다. 다시 입력해 주세요.') : uiText('파일을 열려면 암호를 입력해 주세요.')),
  type: 'password',
  okLabel: uiText('열기'),
  hint: uiText('암호는 이 컴퓨터 밖으로 전송되지 않습니다.'),
});

/** 연속 호출을 모아 마지막 한 번만 실행합니다. */
export function debounce(fn, ms = 250) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
