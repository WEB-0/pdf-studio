import { uiText } from '../lang.js';
// QR 코드 만들기 — 링크·글자·와이파이, 여러 개 한꺼번에
import { h, fill, icon, toast, debounce, clamp } from '../core/dom.js';
import { ACCEPT, describeError, download, safeName, padNum, UserError, tick } from '../core/files.js';
import { lib } from '../core/libs.js';
import { newPdf, savePdf, embedCanvas, koreanFont, drawTextAt, PAPER, mm } from '../core/pdf.js';
import { newCanvas, fileToCanvas, canvasBlob } from '../core/image.js';
import { optionsForm, withProgress, showResult } from '../core/ui.js';

const FONT = '"Pretendard Variable",Pretendard,"Apple SD Gothic Neo","Malgun Gothic",sans-serif';
const xml = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const num = v => +v.toFixed(2);

/** 둥근 사각형 경로(SVG path 문자열) */
function rrPath(x, y, w, hh, r) {
  r = Math.min(r, w / 2, hh / 2);
  return `M${num(x + r)} ${num(y)}h${num(w - 2 * r)}a${num(r)} ${num(r)} 0 0 1 ${num(r)} ${num(r)}v${num(hh - 2 * r)}a${num(r)} ${num(r)} 0 0 1 ${num(-r)} ${num(r)}h${num(-(w - 2 * r))}a${num(r)} ${num(r)} 0 0 1 ${num(-r)} ${num(-r)}v${num(-(hh - 2 * r))}a${num(r)} ${num(r)} 0 0 1 ${num(r)} ${num(-r)}z`;
}

/** 와이파이 접속용 문자열 */
function wifiText(o) {
  const esc = s => String(s).replace(/([\\;,:"])/g, '\\$1');
  const ssid = (o.ssid || '').trim();
  if (!ssid) return '';
  return `WIFI:T:${o.sec};S:${esc(ssid)};` + (o.sec !== 'nopass' ? `P:${esc(o.pass || '')};` : '') + (o.hidden ? 'H:true;' : '') + ';';
}

/** “이름, 링크” 여러 줄 → [{ name, data }] */
function parseBatch(text) {
  return String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(line => {
    const m = /^([^,\t]*?)\s*[,\t]\s*(.+)$/.exec(line);
    if (m && m[1] && !/^[a-z][a-z0-9+.-]*:/i.test(m[1])) return { name: m[1].trim(), data: m[2].trim() };
    return { name: '', data: line };
  });
}

/** 글자를 너비에 맞춰 줄로 나눕니다. measure(문자열) → 너비 */
function wrap(text, maxW, measure, maxLines = 3) {
  const lines = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const ch of para) {
      if (measure(line + ch) <= maxW || !line) { line += ch; continue; }
      const sp = line.lastIndexOf(' ');            // 될 수 있으면 띄어쓰기에서 끊습니다
      if (sp > line.length * 0.5 && ch !== ' ') { lines.push(line.slice(0, sp)); line = line.slice(sp + 1) + ch; }
      else { lines.push(line.trimEnd()); line = ch === ' ' ? '' : ch; }
    }
    if (line.trim()) lines.push(line.trim());
  }
  if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = lines[maxLines - 1].replace(/.$/, '…'); }
  return lines;
}

const lum = hex => { const m = /^#?(..)(..)(..)/.exec(hex) || [0, '00', '00', '00']; const f = v => { v = parseInt(v, 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(m[1]) + 0.7152 * f(m[2]) + 0.0722 * f(m[3]); };

async function mount(root, ctx) {
  const qrcode = await lib.qrcode();
  qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];      // 한글이 깨지지 않게
  let cur = null, seq = 0, dead = false;
  const logos = new WeakMap();
  ctx.onCleanup(() => { dead = true; });

  function matrix(text, level) {
    const qr = qrcode(0, level);
    try { qr.addData(text, 'Byte'); qr.make(); }
    catch { throw new UserError(uiText('내용이 너무 길어 QR 코드 하나에 담을 수 없습니다. 내용을 줄이거나 오류 복원 수준을 낮춰 주세요.')); }
    const n = qr.getModuleCount();
    return { n, version: (n - 17) / 4, dark: (r, c) => qr.isDark(r, c) };
  }

  const measurer = newCanvas(4, 4).getContext('2d');
  /** 그릴 자리 계산: 칸 크기는 정수 px 로(가장자리가 또렷하게) */
  function plan(text, caption, o) {
    const m = matrix(text, o.level);
    const total = m.n + o.margin * 2;
    const cell = Math.max(1, Math.floor(o.size / total));
    const W = Math.max(o.size, cell * total);
    const ox = Math.floor((W - cell * m.n) / 2);
    const fs = clamp(Math.round(W * 0.06), 11, 110);
    measurer.font = `600 ${fs}px ${FONT}`;
    const lines = caption ? wrap(caption, W * 0.9, s => measurer.measureText(s).width) : [];
    const capTop = W + (ox < cell * 2 ? fs * 0.4 : 0);
    const H = Math.round(lines.length ? capTop + lines.length * fs * 1.35 + fs * 0.55 : W);
    const patch = Math.round(m.n * cell * 0.22);
    return { m, cell, W, H, ox, oy: ox, fs, lines, capTop, patch, px: Math.round((W - patch) / 2) };
  }
  const isEye = (n, r, c) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
  const eyes = n => [[0, 0], [0, n - 7], [n - 7, 0]];

  function paint(p, o, logo) {
    const c = newCanvas(p.W, p.H), x = c.getContext('2d');
    const { n, dark } = p.m, s = p.cell;
    if (!o.clear) { x.fillStyle = o.bg; x.fillRect(0, 0, p.W, p.H); }
    x.fillStyle = o.fg;
    if (o.dots === 'round') {
      for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) {
        if (!dark(r, k) || isEye(n, r, k)) continue;
        x.beginPath(); x.arc(p.ox + (k + 0.5) * s, p.oy + (r + 0.5) * s, s * 0.46, 0, Math.PI * 2); x.fill();
      }
      for (const [er, ec] of eyes(n)) {
        const ex = p.ox + ec * s, ey = p.oy + er * s;
        x.fill(new Path2D(rrPath(ex, ey, 7 * s, 7 * s, 2 * s) + rrPath(ex + s, ey + s, 5 * s, 5 * s, 1.3 * s)), 'evenodd');
        x.fill(new Path2D(rrPath(ex + 2 * s, ey + 2 * s, 3 * s, 3 * s, 0.9 * s)));
      }
    } else {
      for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (dark(r, k)) x.fillRect(p.ox + k * s, p.oy + r * s, s, s);
    }
    if (logo) {
      x.fillStyle = '#ffffff';
      x.fill(new Path2D(rrPath(p.px, p.px, p.patch, p.patch, p.patch * 0.18)));
      const pad = p.patch * 0.1, k = Math.min((p.patch - 2 * pad) / logo.width, (p.patch - 2 * pad) / logo.height);
      x.imageSmoothingQuality = 'high';
      x.drawImage(logo, p.px + (p.patch - logo.width * k) / 2, p.px + (p.patch - logo.height * k) / 2, logo.width * k, logo.height * k);
    }
    if (p.lines.length) {
      x.fillStyle = o.fg; x.font = `600 ${p.fs}px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'top';
      p.lines.forEach((l, i) => x.fillText(l, p.W / 2, p.capTop + i * p.fs * 1.35));
    }
    return c;
  }

  function toSvg(p, o, logo) {
    const { n, dark } = p.m, s = p.cell;
    let body = o.clear ? '' : `<rect width="${p.W}" height="${p.H}" fill="${o.bg}"/>`, d = '';
    if (o.dots === 'round') {
      const rad = num(s * 0.46);
      for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) {
        if (!dark(r, k) || isEye(n, r, k)) continue;
        d += `M${num(p.ox + (k + 0.5) * s - rad)} ${num(p.oy + (r + 0.5) * s)}a${rad} ${rad} 0 1 0 ${num(rad * 2)} 0a${rad} ${rad} 0 1 0 ${num(-rad * 2)} 0z`;
      }
      for (const [er, ec] of eyes(n)) {
        const ex = p.ox + ec * s, ey = p.oy + er * s;
        d += rrPath(ex, ey, 7 * s, 7 * s, 2 * s) + rrPath(ex + s, ey + s, 5 * s, 5 * s, 1.3 * s) + rrPath(ex + 2 * s, ey + 2 * s, 3 * s, 3 * s, 0.9 * s);
      }
      body += `<path fill="${o.fg}" fill-rule="evenodd" d="${d}"/>`;
    } else {
      for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) {
        if (!dark(r, k)) continue;
        let e = k;
        while (e + 1 < n && dark(r, e + 1)) e++;        // 가로로 이어진 칸은 한 번에
        d += `M${p.ox + k * s} ${p.oy + r * s}h${(e - k + 1) * s}v${s}h${-(e - k + 1) * s}z`;
        k = e;
      }
      body += `<path fill="${o.fg}" shape-rendering="crispEdges" d="${d}"/>`;
    }
    if (logo) {
      const pad = p.patch * 0.1, w = p.patch - 2 * pad;
      body += `<path fill="#fff" d="${rrPath(p.px, p.px, p.patch, p.patch, p.patch * 0.18)}"/>` +
        `<image href="${logo.toDataURL('image/png')}" x="${num(p.px + pad)}" y="${num(p.px + pad)}" width="${num(w)}" height="${num(w)}" preserveAspectRatio="xMidYMid meet"/>`;
    }
    p.lines.forEach((l, i) => {
      body += `<text x="${p.W / 2}" y="${num(p.capTop + i * p.fs * 1.35 + p.fs * 0.86)}" text-anchor="middle" font-family="Pretendard,'Malgun Gothic','Apple SD Gothic Neo',sans-serif" font-size="${p.fs}" font-weight="600" fill="${o.fg}">${xml(l)}</text>`;
    });
    return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${p.W}" height="${p.H}" viewBox="0 0 ${p.W} ${p.H}">${body}</svg>\n`;
  }

  // ── 화면 ──
  const isKind = k => o => o.kind === k;
  const form = optionsForm([
    { id: 'kind', type: 'seg', label: uiText('무엇을 담을까요'), choices: [['text', uiText('링크·글자')], ['wifi', uiText('와이파이')], ['batch', uiText('여러 개 한꺼번에')]], default: 'text' },
    { id: 'text', type: 'textarea', rows: 3, label: uiText('링크 또는 글자'), placeholder: 'https://', showIf: isKind('text'), hint: uiText('설문·자료 링크를 붙여 넣으세요. 짧을수록 QR이 단순해져 잘 읽힙니다.') },
    { id: 'ssid', type: 'text', label: uiText('네트워크 이름(SSID)'), showIf: isKind('wifi') },
    { id: 'pass', type: 'text', label: uiText('암호'), showIf: o => o.kind === 'wifi' && o.sec !== 'nopass' },
    { id: 'sec', type: 'select', label: uiText('보안'), choices: [['WPA', uiText('WPA/WPA2/WPA3 (대부분)')], ['WEP', 'WEP'], ['nopass', uiText('암호 없음')]], default: 'WPA', showIf: isKind('wifi') },
    { id: 'hidden', type: 'check', label: uiText('숨겨진 네트워크'), default: false, showIf: isKind('wifi') },
    { id: 'batch', type: 'textarea', rows: 7, label: uiText('한 줄에 하나씩'), placeholder: uiText('1반 설문, https://example.com/1\n2반 설문, https://example.com/2'), showIf: isKind('batch'), hint: uiText('“이름, 링크” 로 적으면 이름이 QR 아래에 들어갑니다. 링크만 적어도 됩니다.') },
    { id: 'caption', type: 'text', label: uiText('아래 안내 문구'), placeholder: uiText('예: 설문 참여하기'), showIf: o => o.kind !== 'batch' },
    { type: 'heading', label: uiText('모양') },
    { id: 'size', type: 'number', label: uiText('크기'), default: 768, min: 256, max: 2048, step: 32, unit: 'px' },
    { id: 'margin', type: 'range', label: uiText('여백'), min: 0, max: 8, step: 1, default: 4, unit: uiText('칸'), hint: uiText('4칸 이상이면 가장 잘 읽힙니다.') },
    { id: 'dots', type: 'seg', label: uiText('점 모양'), choices: [['square', uiText('네모')], ['round', uiText('둥근 점')]], default: 'square' },
    { id: 'fg', type: 'color', label: uiText('색'), default: '#000000', swatches: ['#000000', '#202a3b', '#1856cc', '#1e6e48', '#8a1f33'] },
    { id: 'bg', type: 'color', label: uiText('배경색'), default: '#ffffff', swatches: ['#ffffff', '#fff7e6', '#edf4ff', '#eaf7f0'], showIf: o => !o.clear },
    { id: 'clear', type: 'check', label: uiText('투명 배경'), default: false, hint: uiText('PNG·SVG에서 배경을 비웁니다.') },
    { id: 'level', type: 'select', label: uiText('오류 복원 수준'), default: 'M', choices: [['L', uiText('낮음 (7%) — 가장 단순')], ['M', uiText('보통 (15%)')], ['Q', uiText('높음 (25%)')], ['H', uiText('가장 높음 (30%) — 구겨져도 읽힘')]], hint: uiText('로고를 넣으면 자동으로 ‘가장 높음’으로 맞춥니다.') },
    { id: 'logo', type: 'file', label: uiText('가운데 로고 (선택)'), accept: ACCEPT.image },
  ], ctx.preset || {}, () => update());

  const qrStage = h('div', { class: 'vw-qr-stage checker' });
  const info = h('div', { class: 'muted small vw-qr-info' });
  const warn = h('p', { class: 'note warn', hidden: true, style: { marginTop: '10px' } });
  const B = (label, ic, fn, cls = '') => h('button', { type: 'button', class: 'btn ' + cls, onclick: fn }, icon(ic), label);
  const oneBtns = h('div', { class: 'vw-qr-btns' },
    B(uiText('PNG 저장'), 'download', savePng, 'btn-primary'), B(uiText('SVG 저장'), 'download', saveSvg),
    B(uiText('복사'), 'copy', copyPng), B(uiText('인쇄용 PDF (A4)'), 'print', savePdfSheet));
  const batchBtn = B(uiText('QR 만들기'), 'download', makeBatch, 'btn-primary btn-lg wide');
  const batchBtns = h('div', { class: 'vw-qr-btns', hidden: true }, batchBtn);
  const view = h('div', { class: 'work' },
    h('div', { class: 'work-main' }, h('div', { class: 'panel' }, form.el)),
    h('aside', { class: 'work-side' }, h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, uiText('미리 보기')), qrStage, info, warn, oneBtns, batchBtns)));
  const stage = h('div', { class: 'vw-stage' }, view);
  root.append(stage);

  function readOpts() {
    const v = form.values;
    return {
      size: clamp(Math.round(v.size) || 768, 128, 4096), margin: clamp(v.margin | 0, 0, 8), dots: v.dots,
      fg: v.fg, bg: v.bg, clear: !!v.clear, level: v.logo ? 'H' : v.level,
    };
  }
  function itemsOf() {
    const v = form.values;
    if (v.kind === 'batch') return parseBatch(v.batch).map(it => ({ ...it, caption: it.name }));
    const data = v.kind === 'wifi' ? wifiText(v) : String(v.text || '').trim();
    return data ? [{ name: (v.caption || '').trim(), data, caption: (v.caption || '').trim() }] : [];
  }
  async function logoOf() {
    const f = form.values.logo;
    if (!f) return null;
    if (!logos.has(f)) logos.set(f, fileToCanvas(f, { maxSide: 512 }));
    return logos.get(f);
  }
  const fontReady = text => !text || !document.fonts ? null : Promise.race([document.fonts.load(`600 20px ${FONT}`, text).catch(() => {}), new Promise(r => setTimeout(r, 1500))]);

  const update = debounce(async () => {
    const my = ++seq;
    const batch = form.values.kind === 'batch';
    oneBtns.hidden = batch; batchBtns.hidden = !batch;
    try {
      const o = readOpts(), items = itemsOf();
      fill(batchBtn, icon('download'), items.length ? uiText`QR ${items.length}개 만들기` : uiText('QR 만들기'));
      if (!items.length) throw new UserError(batch ? uiText('한 줄에 하나씩 적으면 QR 코드가 만들어집니다.') : form.values.kind === 'wifi' ? uiText('네트워크 이름을 적으면 QR 코드가 나타납니다.') : uiText('링크나 글자를 적으면 QR 코드가 나타납니다.'));
      const logo = await logoOf();
      await fontReady(items[0].caption);
      if (my !== seq || dead) return;
      const p = plan(items[0].data, items[0].caption, o);
      const canvas = paint(p, o, logo);
      cur = { o, p, logo, canvas, items };
      fill(qrStage, canvas);
      info.textContent = uiText`${p.m.n}×${p.m.n}칸 · ${canvas.width}×${canvas.height}px` + (batch ? uiText` · 모두 ${items.length}개 중 첫 번째` : '');
      const lf = lum(o.fg), lb = o.clear ? 1 : lum(o.bg), ratio = (Math.max(lf, lb) + 0.05) / (Math.min(lf, lb) + 0.05);
      const msg = lf > lb ? uiText('밝은 색 QR은 일부 앱에서 읽히지 않습니다. 어두운 색을 골라 주세요.')
        : ratio < 3.5 ? uiText('색과 배경색이 비슷해서 잘 읽히지 않을 수 있습니다.')
        : p.cell < 3 ? uiText('내용이 길어 칸이 아주 작습니다. 크기를 키우거나 내용을 줄여 주세요.')
        : o.margin < 2 ? uiText('여백이 좁으면 잘 읽히지 않을 수 있습니다.') : '';
      warn.hidden = !msg; warn.textContent = msg;
    } catch (e) {
      if (my !== seq || dead) return;
      cur = null;
      fill(qrStage, h('div', { class: 'vw-qr-empty' }, describeError(e)));
      info.textContent = ''; warn.hidden = true;
    }
    [...oneBtns.children, batchBtn].forEach(b => { b.disabled = !cur; });
  }, 120);

  const fileBase = it => 'QR_' + safeName((it.name || it.data.replace(/^[a-z]+:\/*/i, '').replace(/^WIFI:.*?S:([^;]*).*/, uiText('와이파이_$1'))).slice(0, 40)).replace(/[\s.]+$/, '');
  const need = () => { if (!cur) toast(uiText('먼저 내용을 적어 주세요.'), 'warn'); return cur; };

  async function savePng() {
    if (!need()) return;
    try { download(await canvasBlob(cur.canvas), fileBase(cur.items[0]) + '.png'); } catch (e) { toast(describeError(e), 'error'); }
  }
  function saveSvg() {
    if (!need()) return;
    download(new Blob([toSvg(cur.p, cur.o, cur.logo)], { type: 'image/svg+xml' }), fileBase(cur.items[0]) + '.svg');
  }
  async function copyPng() {
    if (!need()) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': canvasBlob(cur.canvas) })]);
      toast(uiText('QR 코드를 복사했습니다. 문서에 붙여 넣으세요.'), 'ok');
    } catch { toast(uiText('이 브라우저에서는 복사할 수 없습니다. ‘PNG 저장’을 써 주세요.'), 'warn'); }
  }

  /** PDF에 넣을 QR 그림(안내 문구 없이, 인쇄에 넉넉한 해상도로) */
  const forPrint = (data, o, logo) => paint(plan(data, '', { ...o, size: 900 }), o, logo);
  const fitText = (font, text, size, maxW) => { let t = text; while (t.length > 1 && font.widthOfTextAtSize(t, size) > maxW) t = t.slice(0, -2) + '…'; return t; };

  async function savePdfSheet() {
    if (!need()) return;
    const { o, logo, items } = cur, it = items[0], v = form.values;
    try {
      const bytes = await withProgress(stage, async () => {
        const doc = await newPdf();
        const [pw, ph] = PAPER.A4;
        const page = doc.addPage([pw, ph]);
        const detail = v.kind === 'wifi' ? uiText`와이파이: ${(v.ssid || '').trim()}` : it.data;
        const bold = it.caption ? await koreanFont(doc, it.caption, 'bold') : null;
        const reg = await koreanFont(doc, detail);
        const side = mm(120), top = ph - mm(55);
        page.drawImage(await embedCanvas(doc, forPrint(it.data, o, logo), { format: 'png' }), { x: (pw - side) / 2, y: top - side, width: side, height: side });
        let y = top - side - mm(12);
        if (bold) {
          const lines = wrap(it.caption, pw - mm(40), s => bold.widthOfTextAtSize(s, 26));
          drawTextAt(page, lines.join('\n'), { x: pw / 2, y, font: bold, size: 26, anchor: 'ct', hex: '#202a3b' });
          y -= lines.length * 26 * 1.35 + mm(4);
        }
        const dl = wrap(detail, pw - mm(50), s => reg.widthOfTextAtSize(s, 10.5), 2);
        drawTextAt(page, dl.join('\n'), { x: pw / 2, y, font: reg, size: 10.5, anchor: 'ct', hex: '#6b778a' });
        return savePdf(doc);
      }, uiText('인쇄용 PDF를 만드는 중'));
      download(new Blob([bytes], { type: 'application/pdf' }), fileBase(it) + uiText('_인쇄용.pdf'));
    } catch (e) { console.error(e); toast(describeError(e), 'error', 6000); }
  }

  async function makeBatch() {
    if (!need()) return;
    const { o, logo, items } = cur;
    if (items.length > 300) return toast(uiText('한 번에 300개까지 만들 수 있습니다.'), 'warn');
    try {
      const outs = await withProgress(stage, async progress => {
        const res = [], doc = await newPdf();
        const names = items.map((it, i) => it.name || it.data.replace(/^https?:\/\//i, ''));
        const font = await koreanFont(doc, names.join('') + '…', 'bold');
        await fontReady(names.join(''));
        const [pw, ph] = PAPER.A4, mg = mm(12), cols = 3, rws = 4, cw = (pw - 2 * mg) / cols, chh = (ph - 2 * mg) / rws, side = mm(46);
        let page;
        for (let i = 0; i < items.length; i++) {
          progress(i / items.length, uiText`${i + 1} / ${items.length}개 만드는 중`);
          const it = items[i];
          let p;
          try { p = plan(it.data, it.caption, o); }
          catch { throw new UserError(uiText`${i + 1}번째 줄은 내용이 너무 길어 QR로 만들 수 없습니다.`); }
          res.push({ name: `${padNum(i + 1, items.length)}_${fileBase(it).slice(3) || 'QR'}.png`, blob: await canvasBlob(paint(p, o, logo)) });
          if (i % (cols * rws) === 0) page = doc.addPage([pw, ph]);
          const k = i % (cols * rws), x = mg + (k % cols) * cw, y = ph - mg - (Math.floor(k / cols) + 1) * chh;
          page.drawRectangle({ x, y, width: cw, height: chh, borderColor: window.PDFLib.rgb(0.8, 0.83, 0.88), borderWidth: 0.5, borderDashArray: [3, 3] });
          page.drawImage(await embedCanvas(doc, forPrint(it.data, o, logo), { format: 'png' }), { x: x + (cw - side) / 2, y: y + chh - mm(6) - side, width: side, height: side });
          drawTextAt(page, fitText(font, names[i], 10, cw - mm(8)), { x: x + cw / 2, y: y + chh - mm(9) - side, font, size: 10, anchor: 'ct', hex: '#202a3b' });
          await tick();
        }
        progress(1, uiText('저장 중'));
        return [{ name: uiText('QR_모음_인쇄용.pdf'), bytes: await savePdf(doc), note: uiText('A4 한 장에 12개씩') }, ...res];
      }, uiText('QR 코드를 만드는 중'));
      showResult(stage, { outputs: outs, inputs: [{ name: uiText('QR코드'), size: 0 }], ctx, onBack: () => fill(stage, view), note: uiText('맨 위 PDF는 오려 쓰기 좋게 A4에 모아 놓은 것입니다.') });
    } catch (e) { console.error(e); toast(describeError(e), 'error', 6000); }
  }

  update();
}

export default {
  help: [
    uiText('링크(또는 글자)를 붙여 넣으면 바로 QR 코드가 나타납니다. 와이파이 접속용 QR도 만들 수 있습니다.'),
    uiText('아래 안내 문구, 색, 가운데 로고를 넣어 꾸밉니다.'),
    uiText('PNG·SVG로 저장하거나, ‘인쇄용 PDF’로 A4에 크게 뽑습니다. 반별 링크는 ‘여러 개 한꺼번에’로 한 번에 만듭니다.'),
  ],
  mount,
};
