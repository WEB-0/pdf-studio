import { uiText, english } from '../lang.js';
// 편집기: 서명·도장 만들기 대화상자(직접 그리기 / 이미지 올리기 / 글자로 만들기)
import { h, fill, icon, toast, modal } from '../core/dom.js';
import { ACCEPT, describeError } from '../core/files.js';
import { textCanvas } from '../core/pdf.js';
import { fileToCanvas, newCanvas } from '../core/image.js';
import { pathOf } from './_ed-geom.js';

// 손글씨 글꼴(글자로 만들기용). 못 받으면 컴퓨터에 있는 글꼴로 대신합니다.
const HAND_CSS = 'https://cdn.jsdelivr.net/npm/@fontsource/nanum-pen-script@5.3.0/400.css';
const HAND = '"Nanum Pen Script", "Nanum Brush Script", "Apple SD Gothic Neo", cursive';
const INKS = [['#111111', uiText('검정')], ['#1d3fbf', uiText('파랑')], ['#d21f26', uiText('빨강')]];

let last = null;          // 방금 쓴 서명(이 창이 열려 있는 동안만 기억, 저장하지 않음)
let handReady = null;

function loadHand() {
  if (!handReady) {
    handReady = new Promise(res => {
      const l = h('link', { rel: 'stylesheet', href: HAND_CSS, onload: () => res(true), onerror: () => res(false) });
      document.head.append(l);
      setTimeout(() => res(false), 8000);
    });
  }
  return handReady;
}

/** 투명한 가장자리를 잘라 냅니다. 아무것도 없으면 null */
export function trimCanvas(src, pad = 4) {
  const { width: w, height: hh } = src;
  const d = src.getContext('2d').getImageData(0, 0, w, hh).data;
  let x0 = w, y0 = hh, x1 = -1, y1 = -1;
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    if (d[(y * w + x) * 4 + 3] > 12) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return null;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(hh - 1, y1 + pad);
  const c = newCanvas(x1 - x0 + 1, y1 - y0 + 1);
  c.getContext('2d').drawImage(src, -x0, -y0);
  return c;
}

/** 흰 배경을 투명하게(가장자리는 부드럽게) */
function dropWhite(src) {
  const c = newCanvas(src.width, src.height), x = c.getContext('2d');
  x.drawImage(src, 0, 0);
  const im = x.getImageData(0, 0, c.width, c.height), d = im.data;
  for (let i = 0; i < d.length; i += 4) {
    const m = Math.min(d[i], d[i + 1], d[i + 2]);
    if (m >= 242) d[i + 3] = 0;
    else if (m > 190) d[i + 3] = d[i + 3] * (242 - m) / 52;
  }
  x.putImageData(im, 0, 0);
  return c;
}

/** 서명·도장 대화상자. → 투명 배경 캔버스 | null */
export function askSignature() {
  let tab = 'draw', ink = INKS[0][0];
  // ── 직접 그리기 ──
  const PW = 640, PH = 240, K = 2;
  const pad = h('canvas', { class: 'ed-pad', width: PW * K, height: PH * K });
  const pctx = pad.getContext('2d');
  let strokes = [], cur = null;
  const paint = () => {
    pctx.setTransform(K, 0, 0, K, 0, 0);
    pctx.clearRect(0, 0, PW, PH);
    pctx.lineCap = pctx.lineJoin = 'round';
    pctx.lineWidth = 3.2;
    pctx.strokeStyle = ink;
    for (const s of strokes) pctx.stroke(new Path2D(pathOf(s)));
  };
  const pos = e => { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * PW / r.width, (e.clientY - r.top) * PH / r.height]; };
  pad.addEventListener('pointerdown', e => { if (e.button) return; pad.setPointerCapture(e.pointerId); cur = pos(e); strokes.push(cur); paint(); e.preventDefault(); });
  pad.addEventListener('pointermove', e => {
    if (!cur) return;
    for (const ev of (e.getCoalescedEvents ? e.getCoalescedEvents() : [e])) {
      const [x, y] = pos(ev), n = cur.length;
      if (Math.hypot(x - cur[n - 2], y - cur[n - 1]) > 1.2) cur.push(x, y);
    }
    paint();
  });
  const up = () => { cur = null; };
  pad.addEventListener('pointerup', up);
  pad.addEventListener('pointercancel', up);

  // ── 이미지 올리기 ──
  let upSrc = null, upWhite = true;
  const upView = h('div', { class: 'ed-sign-view checker' }, h('span', { class: 'muted' }, uiText('도장이나 서명을 찍은 사진·이미지를 골라 주세요.')));
  const upOut = () => (upSrc ? trimCanvas(upWhite ? dropWhite(upSrc) : upSrc) : null);
  const showUp = () => { const c = upOut(); fill(upView, c || h('span', { class: 'muted' }, uiText('이미지에서 남는 부분이 없습니다.'))); };
  const fileInp = h('input', {
    type: 'file', accept: ACCEPT.image, hidden: true,
    onchange: async () => {
      const f = fileInp.files[0]; fileInp.value = '';
      if (!f) return;
      try { upSrc = await fileToCanvas(f, { maxSide: 1200 }); showUp(); } catch (e) { toast(describeError(e), 'error'); }
    },
  });

  // ── 글자로 만들기 ──
  let typed = '', look = 'hand', typeSeq = 0;
  const typeView = h('div', { class: 'ed-sign-view' }, h('span', { class: 'muted' }, uiText('이름을 적으면 여기에 보입니다.')));
  let typeCanvas = null;
  const showType = async () => {
    const seq = ++typeSeq;
    typeCanvas = null;
    const t = typed.trim();
    if (!t) return fill(typeView, h('span', { class: 'muted' }, uiText('이름을 적으면 여기에 보입니다.')));
    let family = '"Pretendard Variable", sans-serif', weight = 600;
    if (look === 'hand') {
      await loadHand();
      try { await document.fonts.load('400 64px "Nanum Pen Script"', t); } catch { /* 없으면 대신할 글꼴로 */ }
      family = HAND; weight = 400;
    }
    if (seq !== typeSeq) return;
    typeCanvas = trimCanvas(textCanvas(t, { family, size: look === 'hand' ? 96 : 72, weight, hex: ink, scale: 2 }));
    fill(typeView, typeCanvas || '');
  };
  const nameInp = h('input', { class: 'inp', type: 'text', placeholder: uiText('예: 홍길동'), maxLength: 30, oninput: () => { typed = nameInp.value; showType(); } });

  // ── 틀 ──
  const seg = (choices, get, set) => {
    const el = h('div', { class: 'seg' });
    const draw = () => fill(el, choices.map(([v, lab]) => h('button', { class: 'seg-b' + (get() === v ? ' on' : ''), type: 'button', onclick: () => { set(v); draw(); } }, lab)));
    draw();
    return el;
  };
  const inkSeg = () => seg(INKS, () => ink, v => { ink = v; paint(); showType(); });
  const panes = {
    draw: h('div', { class: 'stack' },
      h('div', { class: 'ed-pad-wrap' }, pad, h('span', { class: 'ed-pad-line' })),
      h('div', { class: 'row' }, h('span', { class: 'lab' }, uiText('색')), inkSeg(), h('span', { class: 'grow' }),
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { strokes.pop(); paint(); } }, icon('undo'), uiText('한 획 되돌리기')),
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { strokes = []; paint(); } }, icon('trash'), uiText('지우기')))),
    upload: h('div', { class: 'stack' }, upView, fileInp,
      h('div', { class: 'row' },
        h('button', { class: 'btn', type: 'button', onclick: () => fileInp.click() }, icon('image'), uiText('이미지 고르기')),
        h('label', { class: 'field field-check' },
          h('input', { type: 'checkbox', checked: true, onchange: e => { upWhite = e.target.checked; if (upSrc) showUp(); } }),
          h('span', { class: 'switch' }), h('span', null, uiText('흰 배경 지우기'))))),
    type: h('div', { class: 'stack' }, nameInp, typeView,
      h('div', { class: 'row' }, h('span', { class: 'lab' }, uiText('모양')), seg([['hand', uiText('손글씨')], ['plain', uiText('반듯하게')]], () => look, v => { look = v; showType(); }),
        h('span', { class: 'lab' }, uiText('색')), inkSeg())),
  };
  const body = h('div', { class: 'ed-sign' });
  const paneBox = h('div');
  const p = modal({ title: uiText('서명·도장 넣기'), body, actions: [], wide: true });
  const done = c => {
    if (!c) return toast(tab === 'draw' ? uiText('서명을 먼저 그려 주세요.') : tab === 'upload' ? uiText('이미지를 먼저 골라 주세요.') : uiText('이름을 먼저 적어 주세요.'), 'warn');
    last = c;
    p.close(c);
  };
  const result = () => {
    if (tab === 'draw') {
      if (!strokes.length) return null;
      const c = newCanvas(PW * K, PH * K);
      c.getContext('2d').drawImage(pad, 0, 0);
      return trimCanvas(c, 6);
    }
    return tab === 'upload' ? upOut() : typeCanvas;
  };
  const lastBox = last ? h('button', { class: 'ed-sign-last', type: 'button', onclick: () => p.close(last) },
    h('span', { class: 'ed-sign-last-img checker' }, (() => { const c = newCanvas(last.width, last.height); c.getContext('2d').drawImage(last, 0, 0); return c; })()),
    h('span', null, uiText('방금 쓴 서명 다시 넣기')), icon('arrowR')) : null;
  fill(body,
    lastBox,
    seg([['draw', uiText('직접 그리기')], ['upload', uiText('이미지 올리기')], ['type', uiText('글자로 만들기')]], () => tab, v => { tab = v; fill(paneBox, panes[v]); if (v === 'type') setTimeout(() => nameInp.focus(), 30); }),
    paneBox,
    h('div', { class: 'ed-sign-foot' },
      h('a', { class: 'link small', href: english ? 'stamp/?lang=en' : 'stamp/', target: '_blank', rel: 'noopener' }, uiText('도장 이미지가 없다면 → 서명·도장 만들기')),
      h('span', { class: 'grow' }),
      h('button', { class: 'btn', type: 'button', onclick: () => p.close(null) }, uiText('취소')),
      h('button', { class: 'btn btn-primary', type: 'button', onclick: () => done(result()) }, uiText('쪽에 넣기'))));
  fill(paneBox, panes.draw);
  paint();
  return p;
}

