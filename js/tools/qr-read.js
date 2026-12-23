import { uiText } from '../lang.js';
// QR 코드 읽기: 이미지(또는 PDF 쪽) 속 QR 코드를 찾아 담긴 링크·글자를 보여 줍니다.
import { h, fill, icon, toast } from '../core/dom.js';
import { dropzone } from '../core/ui.js';
import { lib } from '../core/libs.js';
import { ACCEPT, isPdfFile, describeError, download, tick } from '../core/files.js';
import { fileToCanvas, newCanvas } from '../core/image.js';
import { openDoc, renderPage } from '../core/pdf.js';

const isUrl = s => /^(https?:\/\/|www\.)\S+$/i.test(s.trim());
const hrefOf = s => (/^www\./i.test(s.trim()) ? 'https://' : '') + s.trim();

/** 와이파이 QR(WIFI:T:WPA;S:이름;P:암호;;)을 풀어 줍니다. */
function wifiOf(text) {
  if (!/^WIFI:/i.test(text)) return null;
  const get = k => (new RegExp(`(?:^WIFI:|;)${k}:((?:\\\\.|[^;])*)`, 'i').exec(text)?.[1] || '').replace(/\\(.)/g, '$1');
  return { ssid: get('S'), pass: get('P'), type: get('T') || uiText('없음') };
}

/** 캔버스 한 장에서 QR 코드를 모두 찾습니다. → [글자, …] */
export async function scanCanvas(canvas) {
  const found = new Set();
  // 1) 브라우저에 내장된 인식기가 있으면 먼저(여러 개를 한 번에 찾음)
  if ('BarcodeDetector' in window) {
    try {
      const det = new window.BarcodeDetector({ formats: ['qr_code'] });
      (await det.detect(canvas)).forEach(r => r.rawValue && found.add(r.rawValue));
    } catch { /* 지원하지 않는 환경이면 아래 방법으로 */ }
  }
  if (found.size) return [...found];
  // 2) jsQR: 원래 크기 → 줄인 크기 → 네 조각 순으로 시도
  const jsQR = await lib.jsqr();
  const tryAt = (sx, sy, sw, sh, maxSide) => {
    const k = Math.min(1, maxSide / Math.max(sw, sh));
    const w = Math.max(1, Math.round(sw * k)), hh = Math.max(1, Math.round(sh * k));
    const c = newCanvas(w, hh), x = c.getContext('2d', { willReadFrequently: true });
    x.fillStyle = '#fff'; x.fillRect(0, 0, w, hh);
    x.drawImage(canvas, sx, sy, sw, sh, 0, 0, w, hh);
    const d = x.getImageData(0, 0, w, hh);
    c.width = 0;
    return jsQR(d.data, w, hh, { inversionAttempts: 'attemptBoth' })?.data || null;
  };
  const W = canvas.width, H = canvas.height;
  for (const side of [1600, 900, 500]) {
    const r = tryAt(0, 0, W, H, side);
    if (r) { found.add(r); break; }
    await tick();
  }
  // 한 장에 여러 개가 있거나 작게 찍힌 경우: 겹치게 나눈 조각에서도 찾아봅니다.
  if (!found.size || Math.max(W, H) > 1400) {
    const n = 3, sw = W / 2, sh = H / 2;
    for (let iy = 0; iy < n; iy++) for (let ix = 0; ix < n; ix++) {
      const r = tryAt(ix * (W - sw) / (n - 1), iy * (H - sh) / (n - 1), sw, sh, 1200);
      if (r) found.add(r);
      await tick();
    }
  }
  return [...found];
}

function resultRow(text) {
  const wifi = wifiOf(text);
  const copy = async (s, what = uiText('복사했습니다.')) => {
    try { await navigator.clipboard.writeText(s); toast(what, 'ok'); } catch { toast(uiText('복사하지 못했습니다. 직접 선택해 복사해 주세요.'), 'warn'); }
  };
  const body = wifi
    ? h('div', { class: 'stack', style: 'gap:4px' },
      h('div', null, h('b', null, uiText('와이파이 ')), wifi.ssid),
      h('div', { class: 'muted small' }, uiText`암호: ${wifi.pass || uiText('(없음)')} · 보안: ${wifi.type}`))
    : isUrl(text)
      ? h('a', { class: 'qrr-link', href: hrefOf(text), target: '_blank', rel: 'noopener noreferrer' }, text)
      : h('div', { class: 'qrr-text' }, text);
  return h('div', { class: 'result-item' },
    h('div', { class: 'result-main' }, body),
    h('div', { class: 'row', style: 'flex-wrap:nowrap;gap:6px' },
      wifi && wifi.pass ? h('button', { class: 'btn btn-sm', onclick: () => copy(wifi.pass, uiText('암호를 복사했습니다.')) }, icon('copy'), uiText('암호 복사')) : null,
      isUrl(text) ? h('a', { class: 'btn btn-sm', href: hrefOf(text), target: '_blank', rel: 'noopener noreferrer' }, icon('globe'), uiText('열기')) : null,
      h('button', { class: 'btn btn-sm btn-primary', onclick: () => copy(text) }, icon('copy'), uiText('복사'))));
}

export default {
  help: [
    uiText('QR 코드가 찍힌 이미지나 PDF를 넣습니다. 화면을 캡처했다면 Ctrl+V 로 바로 붙여 넣어도 됩니다.'),
    uiText('찾아낸 링크·글자가 아래에 나옵니다. 한 장에 QR이 여러 개 있어도 모두 찾습니다.'),
    uiText('‘복사’로 가져가거나 ‘열기’로 바로 들어갑니다. 낯선 링크는 주소를 먼저 확인하세요.'),
  ],

  async mount(root, ctx) {
    const list = h('div', { class: 'stack' });
    const all = [];   // { name, texts }
    let busy = 0;

    const summary = h('div', { class: 'row', hidden: true },
      h('span', { class: 'muted small grow' }),
      h('button', { class: 'btn btn-sm', onclick: () => {
        const lines = all.flatMap(a => a.texts);
        navigator.clipboard.writeText(lines.join('\n')).then(() => toast(uiText`${lines.length}개를 복사했습니다.`, 'ok'), () => toast(uiText('복사하지 못했습니다.'), 'warn'));
      } }, icon('copy'), uiText('모두 복사')),
      h('button', { class: 'btn btn-sm', onclick: () => {
        const rows = all.flatMap(a => a.texts.map(t => `"${a.name.replace(/"/g, '""')}","${t.replace(/"/g, '""')}"`));
        download(new Blob([uiText('﻿파일,내용\n') + rows.join('\n')], { type: 'text/csv' }), uiText('QR_읽은내용.csv'));
      } }, icon('download'), uiText('목록(CSV) 저장')),
      h('button', { class: 'btn btn-sm btn-ghost', onclick: () => { all.length = 0; fill(list); refresh(); } }, uiText('비우기')));
    const refresh = () => {
      const n = all.reduce((s, a) => s + a.texts.length, 0);
      summary.hidden = !all.length;
      summary.firstChild.textContent = busy ? uiText('찾는 중…') : uiText`파일 ${all.length}개에서 QR 코드 ${n}개를 읽었습니다.`;
    };

    async function scanFile(file) {
      const card = h('div', { class: 'panel qrr-card' },
        h('div', { class: 'qrr-head' }, h('div', { class: 'fi-thumb' }, icon('qr')), h('div', { class: 'grow' },
          h('div', { class: 'fi-name' }, file.name), h('div', { class: 'fi-meta' }, uiText('찾는 중…')))),
        h('div', { class: 'stack qrr-rows', style: 'gap:8px' }));
      list.prepend(card);
      const meta = card.querySelector('.fi-meta'), rows = card.querySelector('.qrr-rows'), thumb = card.querySelector('.fi-thumb');
      busy++; refresh();
      try {
        const texts = new Set();
        const showThumb = c => { const t = newCanvas(92, Math.round(92 * c.height / c.width)); t.getContext('2d').drawImage(c, 0, 0, t.width, t.height); fill(thumb, t); };
        if (isPdfFile(file)) {
          const doc = await openDoc(file);
          try {
            for (let p = 1; p <= doc.numPages; p++) {
              meta.textContent = uiText`${p} / ${doc.numPages}쪽 살펴보는 중…`;
              const c = await renderPage(doc, p, { dpi: 170, maxPixels: 9e6 });
              if (p === 1) showThumb(c);
              (await scanCanvas(c)).forEach(t => texts.add(t));
              c.width = 0;
            }
          } finally { doc.destroy(); }
        } else {
          const c = await fileToCanvas(file, { maxSide: 4000, svgScale: 4 });
          showThumb(c);
          (await scanCanvas(c)).forEach(t => texts.add(t));
          c.width = 0;
        }
        const arr = [...texts];
        if (arr.length) {
          all.push({ name: file.name, texts: arr });
          meta.textContent = uiText`QR 코드 ${arr.length}개`;
          fill(rows, arr.map(resultRow));
        } else {
          meta.textContent = uiText('QR 코드를 찾지 못했습니다');
          meta.classList.add('err');
          fill(rows, h('div', { class: 'note' }, uiText('QR 코드가 너무 작거나 흐리면 읽지 못합니다. QR 부분만 크게 잘라서(‘이미지 자르기’) 다시 넣어 보세요.')));
        }
      } catch (e) {
        meta.textContent = describeError(e); meta.classList.add('err');
      } finally { busy--; refresh(); }
    }
    const add = files => files.reduce((p, f) => p.then(() => scanFile(f)), Promise.resolve());

    // 캡처한 그림 붙여넣기
    const onPaste = e => {
      const fs = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/') || isPdfFile(f));
      if (fs.length) { e.preventDefault(); add(fs.map((f, i) => f.name && f.name !== 'image.png' ? f : new File([f], uiText`붙여넣은 그림 ${all.length + i + 1}.png`, { type: f.type }))); }
    };
    document.addEventListener('paste', onPaste);
    ctx.onCleanup(() => document.removeEventListener('paste', onPaste));

    fill(root,
      dropzone({ accept: ACCEPT.image + ',' + ACCEPT.pdf, multiple: true, title: uiText('QR 코드 이미지 넣기'), hint: uiText('끌어다 놓거나 눌러서 고르세요 · 캡처한 그림은 Ctrl+V 로 붙여넣기 · PDF도 됩니다'), onFiles: add }),
      h('div', { class: 'stack', style: 'margin-top:16px' }, summary, list));
    if (ctx.initialFiles?.length) add(ctx.initialFiles);
  },
};
