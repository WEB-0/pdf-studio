import { uiText } from '../lang.js';
// PDF 공통 기능: 열기(pdf.js) · 고치기(pdf-lib) · 암호 풀기(qpdf) · 쪽 범위 · 한글 글꼴 · 좌표
import { lib, URLS, LibError } from './libs.js';
import { readBytes, UserError, tick } from './files.js';
import { askPassword } from './dom.js';

/** 용지 크기(pt). 1pt = 1/72 inch */
export const PAPER = {
  A4: [595.28, 841.89], A3: [841.89, 1190.55], A5: [419.53, 595.28],
  B4: [728.5, 1031.81], B5: [515.91, 728.5], Letter: [612, 792], Legal: [612, 1008],
};
export const PAPER_CHOICES = [['A4', 'A4 (210×297mm)'], ['B5', 'B5 (182×257mm)'], ['A5', 'A5 (148×210mm)'], ['B4', 'B4 (257×364mm)'], ['A3', 'A3 (297×420mm)'], ['Letter', 'Letter']];
export const mm = v => v * 72 / 25.4;
export const toMm = pt => pt * 25.4 / 72;

// ── qpdf (암호·복구·최적화) ────────────────────────────────────────────
/**
 * qpdf 를 실행합니다. args 는 입력/출력 파일 사이에 들어갈 옵션입니다.
 *   await qpdf(bytes, ['--linearize'])
 *   await qpdf(bytes, ['--decrypt'], { password })
 *   await qpdf(bytes, ['--encrypt', user, owner, '256', '--'])
 * 실패하면 QpdfError(message 에 qpdf 출력)를 던집니다.
 */
// 동시에 여러 번 불려도 원래 console.error 로 정확히 돌아가도록 따로 관리합니다.
const realConsoleError = console.error;
const errSinks = new Set();
function grabConsoleError(log) {
  errSinks.add(log);
  console.error = (...a) => { const line = a.map(String).join(' '); errSinks.forEach(l => l.push(line)); };
  return () => { errSinks.delete(log); if (!errSinks.size) console.error = realConsoleError; };
}

export async function qpdf(bytes, args = [], { password } = {}) {
  const factory = await lib.qpdf();
  const log = [];
  let mod;
  // 이 qpdf 빌드는 오류 문구를 console.error 로만 내보냅니다(모듈을 만들 때 붙잡아 둠).
  // 그래서 모듈을 만들기 전부터 실행이 끝날 때까지 잠깐 가로챕니다.
  const restore = grabConsoleError(log);
  try {
    mod = await factory({ locateFile: () => URLS.qpdfWasm, noInitialRun: true, print: s => log.push(s), printErr: s => log.push(s) });
  } catch { restore(); throw new LibError(URLS.qpdfWasm); }
  const argv = [];
  if (password != null) argv.push('--password=' + password);
  // --encrypt … -- 는 입력 파일보다 뒤에 와도 되지만 관례대로 앞에 둡니다.
  argv.push(...args, '/in.pdf', '/out.pdf');
  let code = 0;
  try { mod.FS.writeFile('/in.pdf', bytes); code = mod.callMain(argv) ?? 0; } catch (e) { code = typeof e?.status === 'number' ? e.status : 2; if (code === 2 && e?.message) log.push(e.message); }
  finally { restore(); }
  let out = null;
  try { out = mod.FS.readFile('/out.pdf'); } catch { /* 출력 없음 */ }
  // 0: 정상, 3: 경고가 있었지만 결과는 만들어짐
  if (!out || !out.length || (code !== 0 && code !== 3)) {
    const err = new Error(log.join('\n') || uiText('qpdf 실행 실패'));
    err.name = 'QpdfError';
    err.code = code;
    throw err;
  }
  return out;
}

function looksEncrypted(bytes) {
  // "/Encrypt" 가 파일 어딘가에 있으면 암호화된 것으로 봅니다(틀려도 해가 없음).
  const pat = [47, 69, 110, 99, 114, 121, 112, 116];
  outer: for (let i = bytes.length - 8; i >= 0; i--) {
    if (bytes[i] !== 47) continue;
    for (let j = 1; j < 8; j++) if (bytes[i + j] !== pat[j]) continue outer;
    return true;
  }
  return false;
}

const plain = new WeakMap();
/**
 * File → 암호가 풀린 PDF 바이트. 암호가 필요하면 물어봅니다(같은 파일은 한 번만).
 * 이 사이트의 모든 PDF 도구는 파일을 이 함수로 읽습니다.
 */
export async function pdfBytes(src) {
  if (src instanceof Uint8Array) return src;
  if (plain.has(src)) return plain.get(src);
  let bytes = await readBytes(src);
  if (looksEncrypted(bytes)) bytes = await decrypt(bytes, src.name);
  plain.set(src, bytes);
  return bytes;
}

async function decrypt(bytes, name) {
  let pw = '';
  for (let i = 0; i < 5; i++) {
    try {
      return await qpdf(bytes, ['--decrypt'], { password: pw });
    } catch (e) {
      if (e instanceof LibError) return bytes;           // qpdf 를 못 받으면 원본 그대로(뒤에서 안내)
      if (!/password/i.test(e.message)) return bytes;    // 암호 문제가 아니면 원본 그대로
      pw = await askPassword(name, i > 0);
      if (pw == null) throw new UserError(uiText('암호를 입력하지 않아 파일을 열 수 없습니다.'));
    }
  }
  throw new UserError(uiText('암호가 맞지 않아 파일을 열 수 없습니다.'));
}

// ── pdf.js: 화면에 그리기·글자 읽기 ────────────────────────────────────
/** pdf.js 문서를 엽니다. 다 쓰면 doc.destroy() 를 불러 주세요. */
export async function openDoc(src) {
  const pdfjsLib = await lib.pdfjs();
  const bytes = await pdfBytes(src);
  const task = pdfjsLib.getDocument({
    data: bytes.slice(),             // pdf.js 가 버퍼를 가져가므로 사본을 넘깁니다.
    cMapUrl: URLS.pdfjsCMaps, cMapPacked: true,
    standardFontDataUrl: URLS.pdfjsFonts,
    isEvalSupported: false,
  });
  let tries = 0;
  task.onPassword = update => {
    askPassword(src.name, tries++ > 0).then(pw => { if (pw == null) task.destroy(); else update(pw); });
  };
  try { return await task.promise; }
  catch (e) {
    if (/destroy/i.test(e.message || '')) throw new UserError(uiText('암호를 입력하지 않아 파일을 열 수 없습니다.'));
    throw e;
  }
}

// 캔버스를 만들기 전에도 실제 렌더링과 같은 회전·픽셀 제한·반올림을 적용합니다.
export function renderSize(page, { scale, dpi, width, height, maxPixels = 2.4e7, rotation } = {}) {
  const rot = rotation == null ? page.rotate : rotation;
  const base = page.getViewport({ scale: 1, rotation: rot });
  let s = scale ?? (dpi ? dpi / 72 : width ? width / base.width : height ? height / base.height : 1.5);
  if (base.width * s * base.height * s > maxPixels) s = Math.sqrt(maxPixels / (base.width * base.height));
  const vp = page.getViewport({ scale: s, rotation: rot });
  return {
    width: Math.max(1, Math.round(vp.width)), height: Math.max(1, Math.round(vp.height)),
    viewport: vp, pt: { width: base.width, height: base.height, scale: s },
  };
}

/**
 * 한 쪽을 캔버스로 그립니다. n 은 1부터.
 * 크기는 scale | dpi | width | height 중 하나로 정합니다(없으면 scale 1.5).
 */
export async function renderPage(doc, n, options = {}) {
  const page = await doc.getPage(n);
  const { bg = '#ffffff' } = options;
  const size = renderSize(page, options);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d', { alpha: bg === 'transparent' });
  await page.render({ canvasContext: ctx, viewport: size.viewport, background: bg === 'transparent' ? 'rgba(0,0,0,0)' : bg }).promise;
  canvas._pt = size.pt;   // 쪽의 실제 크기(pt)
  page.cleanup();
  return canvas;
}

/** 한 쪽의 글자를 줄 단위 문자열로 읽습니다. */
export async function pageText(doc, n) {
  const page = await doc.getPage(n);
  const tc = await page.getTextContent();
  const lines = [];
  let line = '', lastY = null, lastX = null;
  for (const it of tc.items) {
    if (!('str' in it)) continue;
    const y = it.transform[5], x = it.transform[4];
    if (lastY != null && Math.abs(y - lastY) > Math.max(2, (it.height || 10) * 0.5)) { if (line) lines.push(line); line = ''; lastX = null; }
    if (lastX != null && x - lastX > (it.height || 10) * 0.25 && !line.endsWith(' ') && it.str && !it.str.startsWith(' ')) line += ' ';
    line += it.str;
    lastY = y; lastX = x + (it.width || 0);
    if (it.hasEOL) { lines.push(line); line = ''; lastY = null; lastX = null; }
  }
  if (line) lines.push(line);
  page.cleanup();
  return lines.map(l => l.replace(/\s+$/g, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// ── pdf-lib: 만들고 고치기 ─────────────────────────────────────────────
/** pdf-lib 문서로 불러옵니다(암호는 자동으로 풀어서). */
export async function loadPdf(src) {
  const { PDFDocument } = await lib.pdflib();
  const bytes = await pdfBytes(src);
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (e) {
    if (/encrypted/i.test(e.message || '')) throw new UserError(uiText('암호가 걸린 PDF라서 열 수 없습니다. ‘PDF 암호 풀기’ 도구로 먼저 풀어 주세요.'));
    throw new UserError(uiText('PDF를 읽지 못했습니다. 파일이 손상되었다면 ‘PDF 복구’ 도구를 먼저 써 보세요.'));
  }
}

export async function newPdf() {
  const { PDFDocument } = await lib.pdflib();
  return PDFDocument.create();
}

/** 저장해서 바이트로 돌려줍니다. */
export async function savePdf(doc, opts = {}) {
  await tick();
  return doc.save({ useObjectStreams: true, ...opts });
}

/** 복사해 온 범위 표기를 정리합니다. PDF 나누기에서 쓰는 줄바꿈은 보존합니다. */
export function normalizePageRange(value) {
  return String(value ?? '').trim()
    .replace(/[０-９，；－～]/g, c => c.normalize('NFKC'))
    .replace(/、/g, ',').replace(/〜/g, '~')
    .replace(/[‐‑‒—―−]/g, '-')
    .replace(/[^\S\r\n]*([-~–])[^\S\r\n]*/g, '$1');
}

/**
 * 쪽 범위 문자열을 0부터 시작하는 번호 배열로 바꿉니다. 적은 순서를 그대로 지킵니다.
 * "1-3, 5, 8-" → [0,1,2,4,7,…]   "홀수" / "짝수" / "odd" / "even" 도 됩니다.
 * 기본은 빈 문자열이면 전체, 범위 한쪽이 넘으면 마지막 쪽까지로 제한합니다.
 * strict는 쪽 선택을 교체하기 전에 빈 입력과 범위를 넘는 번호도 오류로 알립니다.
 */
export function parsePages(str, total, { strict = false } = {}) {
  const s = normalizePageRange(str);
  if (strict && !s) throw new UserError(uiText('선택할 쪽 번호를 입력하세요.'));
  const all = () => Array.from({ length: total }, (_, i) => i);
  if (!s || /^(전체|모두|all)$/i.test(s)) return all();
  const out = [];
  for (const part of s.split(/[,\s;]+/).filter(Boolean)) {
    if (/^(홀수|홀|odd)$/i.test(part)) { out.push(...all().filter(i => i % 2 === 0)); continue; }
    if (/^(짝수|짝|even)$/i.test(part)) { out.push(...all().filter(i => i % 2 === 1)); continue; }
    const m = /^(\d*)\s*(?:[-~–]\s*(\d*|끝|end))?$/i.exec(part);
    if (!m || (strict && !m[1] && !m[2])) throw new UserError(uiText`쪽 범위 “${part}” 를 이해하지 못했습니다. 예: 1-3, 5, 8-`);
    let a = m[1] === '' ? 1 : +m[1];
    let b = m[2] === undefined ? a : (m[2] === '' || /끝|end/i.test(m[2])) ? total : +m[2];
    if (a < 1 || b < 1) throw new UserError(uiText('쪽 번호는 1부터 시작합니다.'));
    if (strict ? Math.max(a, b) > total : Math.min(a, b) > total) throw new UserError(uiText`이 문서는 ${total}쪽까지 있습니다. (“${part}”)`);
    a = Math.min(a, total); b = Math.min(b, total);
    if (a <= b) for (let i = a; i <= b; i++) out.push(i - 1);
    else for (let i = a; i >= b; i--) out.push(i - 1);
  }
  if (!out.length) throw new UserError(uiText('선택된 쪽이 없습니다.'));
  return out;
}

// 변환할 쪽을 비우면 전체를 선택하되, 입력한 번호는 모두 실제 쪽이어야 한다.
export function exportPages(value, total) {
  return parsePages(String(value ?? '').trim() || uiText('전체'), total, { strict: true });
}

/** 번호 배열을 "1-3, 5" 같은 문자열로 */
export function formatPages(indices) {
  const a = [...new Set(indices)].sort((x, y) => x - y);
  const parts = [];
  for (let i = 0; i < a.length; i++) {
    let j = i;
    while (j + 1 < a.length && a[j + 1] === a[j] + 1) j++;
    parts.push(i === j ? `${a[i] + 1}` : `${a[i] + 1}-${a[j] + 1}`);
    i = j;
  }
  return parts.join(', ');
}

// ── 보이는 방향 기준 좌표 ──────────────────────────────────────────────
/**
 * 쪽이 화면에 보이는 모습 기준의 크기를 알려 줍니다(회전·자르기 상자 반영).
 * W,H: 보이는 너비·높이(pt)   rot: 0|90|180|270
 */
export function viewInfo(page) {
  const cb = page.getCropBox();
  const rot = ((page.getRotation().angle % 360) + 360) % 360;
  const swap = rot === 90 || rot === 270;
  return { x: cb.x, y: cb.y, w: cb.width, h: cb.height, rot, W: swap ? cb.height : cb.width, H: swap ? cb.width : cb.height };
}

/**
 * 쪽이 돌려져 있어도 “보이는 대로” 그릴 수 있게 좌표계를 맞춘 뒤 fn 을 실행합니다.
 * fn 안에서는 왼쪽 아래가 (0,0), 오른쪽 위가 (W,H) 인 보통의 pdf-lib 좌표로 그리면 됩니다.
 *   await inView(page, v => page.drawText('안녕', { x: 20, y: v.H - 30, font, size: 12 }));
 */
export async function inView(page, fn) {
  const L = window.PDFLib;
  const v = viewInfo(page);
  const m = {
    0: [1, 0, 0, 1, v.x, v.y],
    90: [0, 1, -1, 0, v.x + v.w, v.y],
    180: [-1, 0, 0, -1, v.x + v.w, v.y + v.h],
    270: [0, -1, 1, 0, v.x, v.y + v.h],
  }[v.rot] || [1, 0, 0, 1, v.x, v.y];
  page.pushOperators(L.pushGraphicsState(), L.concatTransformationMatrix(...m));
  try { return await fn(v); }
  finally { page.pushOperators(L.popGraphicsState()); }
}

/**
 * “보이는 대로”의 사각형(왼쪽 아래 기준 x,y,width,height)을 쪽의 원래 좌표계 사각형으로 바꿉니다.
 * CropBox/MediaBox 를 정할 때 씁니다.  v = viewInfo(page)
 */
export function viewRectToUser(v, r) {
  const { x, y, width: w, height: h } = r;
  switch (v.rot) {
    case 90: return { x: v.x + v.w - (y + h), y: v.y + x, width: h, height: w };
    case 180: return { x: v.x + v.w - (x + w), y: v.y + v.h - (y + h), width: w, height: h };
    case 270: return { x: v.x + y, y: v.y + v.h - (x + w), width: h, height: w };
    default: return { x: v.x + x, y: v.y + y, width: w, height: h };
  }
}

/**
 * 다른 문서의 쪽을 “그림처럼” 넣을 수 있게 준비합니다(모아 찍기·소책자·크기 바꾸기 등).
 * → [{ emb, rot, w, h, W, H }]  W,H 는 보이는 크기(pt). 내용이 없는 빈 쪽은 emb 가 null.
 * 주의: 이렇게 넣은 쪽에서는 링크·입력 칸 같은 주석이 빠집니다.
 */
export async function embedPages(out, src, indices) {
  const pages = src.getPages();
  const res = [];
  for (const i of indices) {
    const p = pages[i];
    const v = viewInfo(p);
    let emb = null;
    try { emb = await out.embedPage(p, { left: v.x, bottom: v.y, right: v.x + v.w, top: v.y + v.h }); } catch { /* 빈 쪽 */ }
    res.push({ emb, rot: v.rot, w: v.w, h: v.h, W: v.W, H: v.H });
  }
  return res;
}

/**
 * embedPages 로 준비한 쪽 e 를 target 쪽의 box(x,y,width,height) 안에 바로 선 모습으로 그립니다.
 * fit: 'contain'(다 보이게) | 'cover'(꽉 채우고 넘치면 자름) | 'stretch'   align: 0~1 (0.5 = 가운데)
 * clip: true 면 box 밖으로 나가는 부분을 잘라 냅니다(cover 는 자동).
 * → 실제로 그려진 사각형 { x, y, width, height, scale }
 */
export function drawPageIn(target, e, box, { fit = 'contain', alignX = 0.5, alignY = 0.5, clip = false, opacity } = {}) {
  const L = window.PDFLib;
  let sx = Math.min(box.width / e.W, box.height / e.H), sy = sx;
  if (fit === 'cover') sx = sy = Math.max(box.width / e.W, box.height / e.H);
  if (fit === 'stretch') { sx = box.width / e.W; sy = box.height / e.H; }
  const dw = e.W * sx, dh = e.H * sy;
  const px = box.x + (box.width - dw) * alignX, py = box.y + (box.height - dh) * alignY;
  const placed = { x: px, y: py, width: dw, height: dh, scale: sx };
  if (!e.emb) return placed;
  // 원본이 돌려져 있으면(rot) 가로·세로 배율이 서로 바뀝니다.
  const swap = e.rot === 90 || e.rot === 270;
  const xs = swap ? sy : sx, ys = swap ? sx : sy;
  const o = {
    0: [px, py, 0],
    90: [px, py + e.w * xs, -90],
    180: [px + e.w * xs, py + e.h * ys, 180],
    270: [px + e.h * ys, py, 90],
  }[e.rot] || [px, py, 0];
  const doClip = clip || fit === 'cover';
  if (doClip) target.pushOperators(L.pushGraphicsState(), L.rectangle(box.x, box.y, box.width, box.height), L.clip(), L.endPath());
  target.drawPage(e.emb, { x: o[0], y: o[1], xScale: xs, yScale: ys, rotate: L.degrees(o[2]), opacity });
  if (doClip) target.pushOperators(L.popGraphicsState());
  return placed;
}

// ── 글꼴·글자 ──────────────────────────────────────────────────────────
const fontCache = new WeakMap();
const ASCII = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');

/** 글꼴 파일에서 text 에 쓰인 글자만 남긴 작은 글꼴을 만듭니다(HarfBuzz). */
export async function subsetFont(bytes, text) {
  const ex = await lib.hbSubset();
  const ptr = ex.malloc(bytes.byteLength);
  new Uint8Array(ex.memory.buffer).set(bytes, ptr);
  const blob = ex.hb_blob_create(ptr, bytes.byteLength, 2, 0, 0);
  const face = ex.hb_face_create(blob, 0);
  ex.hb_blob_destroy(blob);
  const input = ex.hb_subset_input_create_or_fail();
  const set = ex.hb_subset_input_unicode_set(input);
  for (const ch of new Set(text)) ex.hb_set_add(set, ch.codePointAt(0));
  // 글리프 바꿔치기 표(GSUB)는 뺍니다. 숫자 사이 ‘-’ 같은 글자가 다른 모양 글리프로 바뀌면
  // PDF에서 복사·검색할 때 엉뚱한 글자로 읽히기 때문입니다.
  ex.hb_set_add(ex.hb_subset_input_set(input, 3 /* DROP_TABLE_TAG */), 0x47535542 /* 'GSUB' */);
  const sub = ex.hb_subset_or_fail(face, input);
  ex.hb_subset_input_destroy(input);
  try {
    if (!sub) throw new Error(uiText('글꼴을 추리지 못했습니다.'));
    const rb = ex.hb_face_reference_blob(sub);
    const off = ex.hb_blob_get_data(rb, 0), len = ex.hb_blob_get_length(rb);
    const out = new Uint8Array(ex.memory.buffer).slice(off, off + len);
    ex.hb_blob_destroy(rb);
    ex.hb_face_destroy(sub);
    return out;
  } finally { ex.hb_face_destroy(face); ex.free(ptr); }
}

/**
 * 한글이 되는 글꼴(Pretendard)을 문서에 넣습니다.
 * text: 이 글꼴로 그릴 글자를 “모두” 넘겨 주세요(여러 문장이면 이어 붙여서). 그 글자와 영문·숫자·기호만 들어가므로
 *       용량이 20KB 안팎으로 작습니다. 넘기지 않은 글자는 빈칸으로 나옵니다.
 * weight: 'regular' | 'bold'
 */
export async function koreanFont(doc, text = '', weight = 'regular') {
  let m = fontCache.get(doc);
  if (!m) { m = new Map(); fontCache.set(doc, m); }
  const chars = [...new Set(ASCII + String(text).replace(/\s/g, ''))].sort().join('');
  const key = weight + '|' + chars;
  if (!m.has(key)) {
    m.set(key, (async () => {
      const [fontkit, bytes] = await Promise.all([lib.fontkit(), lib.fontBytes(weight)]);
      doc.registerFontkit(fontkit);
      let small = bytes;
      try { small = await subsetFont(bytes, chars); } catch (e) { console.warn(uiText('글꼴 추리기 실패, 전체 글꼴을 넣습니다.'), e); }
      return doc.embedFont(small, { subset: false });
    })());
  }
  return m.get(key);
}

/** '#rrggbb' → pdf-lib 색 */
export function color(hex) {
  const L = window.PDFLib;
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex || '') || [, '00', '00', '00'];
  return L.rgb(parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255);
}

/**
 * 글자를 그립니다. (x, y) 는 anchor 가 가리키는 점입니다.
 * anchor: 가로 'l'|'c'|'r' + 세로 't'|'m'|'b'  예) 'cm' = 정가운데, 'lt' = 왼쪽 위
 * angle: 시계 반대 방향 각도(도). anchor 점을 중심으로 돕니다. 여러 줄은 \n 으로.
 */
export function drawTextAt(page, text, { x, y, font, size = 12, anchor = 'lb', angle = 0, hex = '#000000', opacity = 1, lineGap = 1.35 }) {
  const L = window.PDFLib;
  const lines = String(text).split('\n');
  const asc = font.heightAtSize(size, { descender: false });
  const lh = size * lineGap;
  const widths = lines.map(t => font.widthOfTextAtSize(t, size));
  const bw = Math.max(...widths, 0), bh = asc + lh * (lines.length - 1);
  const ax = anchor[0] === 'c' ? bw / 2 : anchor[0] === 'r' ? bw : 0;
  const ay = anchor[1] === 't' ? bh : anchor[1] === 'm' ? bh / 2 : 0;
  const rad = angle * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
  lines.forEach((t, i) => {
    if (!t) return;
    // 글상자 안에서의 위치(왼쪽 아래 기준) → anchor 를 원점으로 옮긴 뒤 회전
    const lx = (anchor[0] === 'c' ? (bw - widths[i]) / 2 : anchor[0] === 'r' ? bw - widths[i] : 0) - ax;
    const ly = (bh - asc - lh * i) - ay;
    page.drawText(t, {
      x: x + lx * cos - ly * sin, y: y + lx * sin + ly * cos,
      font, size, color: color(hex), opacity, rotate: L.degrees(angle),
    });
  });
  return { width: bw, height: bh };
}

/** 글자를 그림(캔버스)으로 만듭니다. 손글씨체 등 PDF에 넣을 수 없는 글꼴용. */
export function textCanvas(text, { family = 'sans-serif', size = 32, weight = 400, hex = '#000000', scale = 3, lineGap = 1.35, align = 'left' } = {}) {
  const lines = String(text).split('\n');
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  const font = `${weight} ${size * scale}px ${family}`;
  ctx.font = font;
  const w = Math.max(1, ...lines.map(l => ctx.measureText(l).width));
  const lh = size * scale * lineGap;
  const pad = size * scale * 0.2;
  c.width = Math.ceil(w + pad * 2);
  c.height = Math.ceil(lh * lines.length + pad * 2);
  ctx.font = font;
  ctx.fillStyle = hex;
  ctx.textBaseline = 'top';
  ctx.textAlign = align;
  const x = align === 'center' ? c.width / 2 : align === 'right' ? c.width - pad : pad;
  lines.forEach((l, i) => ctx.fillText(l, x, pad + lh * i + (lh - size * scale) / 2));
  c._pt = { width: c.width / scale, height: c.height / scale };
  return c;
}

// ── 그림 넣기 ──────────────────────────────────────────────────────────
export const canvasBlob = (canvas, type = 'image/png', quality) =>
  new Promise((res, rej) => canvas.toBlob(b => b ? res(b) : rej(new UserError(uiText('이미지를 만들지 못했습니다. 크기가 너무 클 수 있습니다.'))), type, quality));

/** 캔버스를 PDF 그림으로 넣습니다. format: 'jpeg' | 'png' */
export async function embedCanvas(doc, canvas, { format = 'jpeg', quality = 0.85 } = {}) {
  const blob = await canvasBlob(canvas, format === 'png' ? 'image/png' : 'image/jpeg', quality);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return format === 'png' ? doc.embedPng(bytes) : doc.embedJpg(bytes);
}

/**
 * PDF의 각 쪽을 그림으로 바꿔 새 PDF를 만듭니다(글자는 그림이 됩니다).
 * pixels(ctx, canvas) 로 색을 바꿀 수 있습니다(흑백·반전 등).
 */
export async function rasterizePdf(src, { dpi = 150, quality = 0.8, format = 'jpeg', pixels, pages, progress = () => {} } = {}) {
  const doc = await openDoc(src);
  try {
    const out = await newPdf();
    const list = pages || Array.from({ length: doc.numPages }, (_, i) => i);
    for (let k = 0; k < list.length; k++) {
      progress(k / list.length, uiText`${k + 1} / ${list.length}쪽 처리 중`);
      const canvas = await renderPage(doc, list[k] + 1, { dpi });
      if (pixels) await pixels(canvas.getContext('2d'), canvas);
      const img = await embedCanvas(out, canvas, { format, quality });
      const { width, height } = canvas._pt;
      out.addPage([width, height]).drawImage(img, { x: 0, y: 0, width, height });
      canvas.width = canvas.height = 0;
      await tick();
    }
    progress(1, uiText('저장 중'));
    return await savePdf(out);
  } finally { doc.destroy(); }
}

// 입력을 바꿀 때마다 작은 PDF가 쌓이지 않도록 파일별로 마지막 요청만 보관합니다.
const headCache = new WeakMap();
export async function headPages(file, n = 1, range = '', keepOrder = false) {
  const cached = headCache.get(file);
  if (cached && cached.n === n && cached.range === range && cached.keepOrder === keepOrder) return cached.result;
  const result = (async () => {
    const src = await loadPdf(file);
    const total = src.getPageCount();
    if (!range && total <= n) return file;
    // 먼저 원본에서 대상을 고르고, 그중 미리 보기에 필요한 쪽만 복사합니다.
    let indices = range ? exportPages(range, total) : null;
    if (indices && !keepOrder) indices = [...new Set(indices)].sort((a, b) => a - b);
    const first = indices ? indices.slice(0, n) : Array.from({ length: n }, (_, i) => i);
    const d = await newPdf();
    (await d.copyPages(src, first)).forEach(p => d.addPage(p));
    const f = new File([await d.save()], file.name, { type: 'application/pdf' });
    f._sourcePages = total;
    f._sourceFirst = first[0] + 1;
    f._totalPages = indices ? indices.length : total;
    return f;
  })();
  headCache.set(file, { n, range, keepOrder, result });
  try { return await result; }
  catch (e) {
    if (headCache.get(file)?.result === result) headCache.delete(file);
    throw e;
  }
}

// ── 책갈피(목차) ───────────────────────────────────────────────────────
/**
 * 문서의 책갈피를 통째로 바꿉니다. items: [{ title, page(0부터), children? }]
 * 빈 배열이면 책갈피를 지웁니다.
 */
export function setOutline(doc, items) {
  const { PDFName, PDFHexString } = window.PDFLib;
  const ctx = doc.context;
  const pages = doc.getPages();
  if (!items || !items.length) { doc.catalog.delete(PDFName.of('Outlines')); return; }
  const rootRef = ctx.nextRef();
  const build = (list, parentRef) => {
    const refs = list.map(() => ctx.nextRef());
    let count = 0;
    list.forEach((it, i) => {
      const page = pages[Math.min(pages.length - 1, Math.max(0, it.page | 0))];
      const d = ctx.obj({ Title: PDFHexString.fromText(String(it.title || '')), Parent: parentRef, Dest: [page.ref, 'Fit'] });
      if (i > 0) d.set(PDFName.of('Prev'), refs[i - 1]);
      if (i < list.length - 1) d.set(PDFName.of('Next'), refs[i + 1]);
      if (it.children && it.children.length) {
        const sub = build(it.children, refs[i]);
        d.set(PDFName.of('First'), sub.first);
        d.set(PDFName.of('Last'), sub.last);
        d.set(PDFName.of('Count'), ctx.obj(sub.count));
        count += sub.count;
      }
      ctx.assign(refs[i], d);
      count++;
    });
    return { first: refs[0], last: refs[refs.length - 1], count };
  };
  const top = build(items, rootRef);
  ctx.assign(rootRef, ctx.obj({ Type: 'Outlines', First: top.first, Last: top.last, Count: top.count }));
  doc.catalog.set(PDFName.of('Outlines'), rootRef);
  doc.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
}

/** pdf.js 문서에서 책갈피를 읽습니다. → [{ title, page(0부터), children }] */
export async function readOutline(doc) {
  const raw = await doc.getOutline();
  if (!raw) return [];
  const walk = async list => {
    const out = [];
    for (const it of list) {
      let page = 0;
      try {
        let dest = it.dest;
        if (typeof dest === 'string') dest = await doc.getDestination(dest);
        if (Array.isArray(dest) && dest[0]) page = typeof dest[0] === 'object' ? await doc.getPageIndex(dest[0]) : dest[0] | 0;
      } catch { /* 대상 쪽을 못 찾으면 첫 쪽 */ }
      out.push({ title: it.title || '', page, children: it.items && it.items.length ? await walk(it.items) : [] });
    }
    return out;
  };
  return walk(raw);
}
