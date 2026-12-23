import { uiText } from '../lang.js';
// PDF 안에 들어 있는 이미지(XObject)를 다루는 공통 도우미 — ‘용량 줄이기’와 ‘이미지 꺼내기’에서 씁니다.
// pdf-lib 의 낮은 단계 객체(PDFDict·PDFRawStream)를 직접 읽습니다.
import { newCanvas } from '../core/image.js';

const N = name => window.PDFLib.PDFName.of(name);
const nameOf = o => (o instanceof window.PDFLib.PDFName ? o.asString().replace(/^\//, '') : '');
const numOf = o => (o instanceof window.PDFLib.PDFNumber ? o.asNumber() : undefined);

/** 색 공간 → { kind: 'gray' | 'rgb' | 'cmyk' | 'indexed' | 'other', comps } */
export function colorInfo(dict) {
  const { PDFName, PDFArray } = window.PDFLib;
  const cs = dict.lookup(N('ColorSpace'));
  const byName = n => ({
    DeviceGray: ['gray', 1], CalGray: ['gray', 1], G: ['gray', 1],
    DeviceRGB: ['rgb', 3], CalRGB: ['rgb', 3], RGB: ['rgb', 3],
    DeviceCMYK: ['cmyk', 4], CMYK: ['cmyk', 4],
  }[n]);
  let r = null;
  if (cs instanceof PDFName) r = byName(nameOf(cs));
  else if (cs instanceof PDFArray && cs.size()) {
    const head = nameOf(cs.lookup(0));
    if (head === 'ICCBased') {
      const st = cs.lookup(1);
      const n = st && st.dict ? numOf(st.dict.lookup(N('N'))) : 0;
      r = n === 1 ? ['gray', 1] : n === 3 ? ['rgb', 3] : n === 4 ? ['cmyk', 4] : null;
    } else if (head === 'Indexed' || head === 'I') r = ['indexed', 1];
    else r = byName(head);
  }
  return r ? { kind: r[0], comps: r[1] } : { kind: 'other', comps: 0 };
}

/**
 * 이미지 스트림의 정보.
 * → { width, height, bpc, filters[], cs, imageMask, maskKey(색으로 투명 처리), hasSMask, decode, parms }
 *   parms: Flate 의 { predictor, colors, bpc, columns }
 */
export function imageInfo(stream) {
  const { PDFName, PDFArray, PDFDict, PDFBool } = window.PDFLib;
  const d = stream.dict;
  const f = d.lookup(N('Filter'));
  const filters = f instanceof PDFName ? [nameOf(f)]
    : f instanceof PDFArray ? Array.from({ length: f.size() }, (_, i) => nameOf(f.lookup(i)) || '?') : [];
  const cs = colorInfo(d);
  const width = numOf(d.lookup(N('Width'))) || 0, height = numOf(d.lookup(N('Height'))) || 0;
  const bpc = numOf(d.lookup(N('BitsPerComponent'))) || 8;
  const im = d.lookup(N('ImageMask'));
  const mask = d.lookup(N('Mask'));
  // /Decode 가 기본값([0 1 0 1 …])과 다르면 색이 뒤집힌 이미지입니다.
  const dec = d.lookup(N('Decode'));
  let decode = false;
  if (dec instanceof PDFArray) for (let i = 0; i < dec.size(); i++) if (numOf(dec.lookup(i)) !== (i % 2)) decode = true;
  // DecodeParms: 필터가 하나면 사전, 여러 개면 배열
  let pd = d.lookup(N('DecodeParms'));
  if (pd instanceof PDFArray) { const i = filters.indexOf('FlateDecode'); pd = i >= 0 && i < pd.size() ? pd.lookup(i) : null; }
  const p = k => (pd instanceof PDFDict ? numOf(pd.lookup(N(k))) : undefined);
  return {
    width, height, bpc, filters, cs,
    imageMask: im instanceof PDFBool && im.asBoolean(),
    maskKey: mask instanceof PDFArray,
    hasSMask: !!d.get(N('SMask')),
    decode,
    parms: { predictor: p('Predictor') || 1, colors: p('Colors') || 1, bpc: p('BitsPerComponent') || 8, columns: p('Columns') || 1 },
  };
}

/** 다른 이미지의 투명 정보(SMask·Mask)로 쓰이는 스트림의 번호 모음. 이런 스트림은 형식을 바꾸면 안 됩니다. */
export function maskRefs(streams) {
  const { PDFRef } = window.PDFLib;
  const set = new Set();
  for (const [, st] of streams) {
    for (const k of ['SMask', 'Mask']) {
      const v = st.dict.get(N(k));
      if (v instanceof PDFRef) set.add(v.tag);
    }
  }
  return set;
}

/** zlib(Flate) 압축 풀기 — 브라우저 기본 기능 */
export async function inflate(bytes) {
  const s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

/** Flate 의 예측기(PNG 10~15, TIFF 2)를 되돌립니다. 8비트만. */
export function unpredict(data, { predictor = 1, colors = 1, bpc = 8, columns = 1 }) {
  if (predictor === 1) return data;
  if (bpc !== 8) throw new Error(uiText('지원하지 않는 예측기'));
  const bpp = colors, rowLen = columns * colors;
  if (predictor === 2) {
    const out = data.slice();
    for (let o = 0; o + rowLen <= out.length; o += rowLen) for (let i = bpp; i < rowLen; i++) out[o + i] = (out[o + i] + out[o + i - bpp]) & 255;
    return out;
  }
  const rows = Math.floor(data.length / (rowLen + 1));
  const out = new Uint8Array(rows * rowLen);
  for (let r = 0; r < rows; r++) {
    const ft = data[r * (rowLen + 1)];
    const s = r * (rowLen + 1) + 1, o = r * rowLen, up = o - rowLen;
    switch (ft) {
      case 1:
        for (let i = 0; i < rowLen; i++) out[o + i] = (data[s + i] + (i >= bpp ? out[o + i - bpp] : 0)) & 255;
        break;
      case 2:
        for (let i = 0; i < rowLen; i++) out[o + i] = (data[s + i] + (r ? out[up + i] : 0)) & 255;
        break;
      case 3:
        for (let i = 0; i < rowLen; i++) out[o + i] = (data[s + i] + (((i >= bpp ? out[o + i - bpp] : 0) + (r ? out[up + i] : 0)) >> 1)) & 255;
        break;
      case 4:
        for (let i = 0; i < rowLen; i++) {
          const a = i >= bpp ? out[o + i - bpp] : 0, b = r ? out[up + i] : 0, c = i >= bpp && r ? out[up + i - bpp] : 0;
          const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          out[o + i] = (data[s + i] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
        }
        break;
      default:
        out.set(data.subarray(s, s + rowLen), o);
    }
  }
  return out;
}

/** 압축이 풀린 화소(회색 1바이트 또는 RGB 3바이트)를 캔버스로 */
export function rawToCanvas(raw, width, height, comps) {
  const c = newCanvas(width, height), x = c.getContext('2d');
  const img = x.createImageData(width, height), d = img.data;
  const n = width * height;
  if (comps === 3) for (let i = 0, j = 0, k = 0; k < n; k++, i += 3, j += 4) { d[j] = raw[i]; d[j + 1] = raw[i + 1]; d[j + 2] = raw[i + 2]; d[j + 3] = 255; }
  else for (let k = 0, j = 0; k < n; k++, j += 4) { d[j] = d[j + 1] = d[j + 2] = raw[k]; d[j + 3] = 255; }
  x.putImageData(img, 0, 0);
  return c;
}

/**
 * JPEG 에서 회전 정보(EXIF)와 색 프로파일(ICC)을 떼어 냅니다.
 * PDF 보기 프로그램은 이 정보를 쓰지 않으므로, 브라우저도 쓰지 않게 해야 같은 모습으로 다시 저장됩니다.
 */
export function bareJpeg(bytes) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return bytes;
  const parts = [bytes.subarray(0, 2)];
  let i = 2, cut = false;
  while (i + 4 <= bytes.length && bytes[i] === 0xff) {
    const m = bytes[i + 1];
    if (m === 0xda || m === 0xd9) break;                       // 화소 자료 시작
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    if (len < 2) break;
    if (m === 0xe1 || m === 0xe2) cut = true; else parts.push(bytes.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  if (!cut) return bytes;
  parts.push(bytes.subarray(i));
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** 쪽이 쓰는 이미지 스트림을 모읍니다(양식 XObject 안까지). → [{ ref, stream }] */
export function pageImageStreams(doc, page) {
  const { PDFDict, PDFRef } = window.PDFLib;
  const out = [], seen = new Set();
  const walk = (res, depth) => {
    if (!(res instanceof PDFDict) || depth > 6) return;
    const xo = res.lookup(N('XObject'));
    if (!(xo instanceof PDFDict)) return;
    for (const [, val] of xo.entries()) {
      if (val instanceof PDFRef) { if (seen.has(val.tag)) continue; seen.add(val.tag); }
      const obj = doc.context.lookup(val);
      if (!obj || !obj.dict) continue;
      const sub = nameOf(obj.dict.lookup(N('Subtype')));
      if (sub === 'Image') out.push({ ref: val, stream: obj });
      else if (sub === 'Form') walk(obj.dict.lookup(N('Resources')), depth + 1);
    }
  };
  let res = null;
  try { res = page.node.Resources(); } catch { /* 자원 없음 */ }
  walk(res, 0);
  return out;
}

/** 내용이 같은지 가리는 간단한 지문(FNV-1a) */
export function hashBytes(u8) {
  let h = 0x811c9dc5;
  // 큰 파일은 띄엄띄엄 읽어도 충분합니다.
  const step = u8.length > 4e6 ? 7 : 1;
  for (let i = 0; i < u8.length; i += step) { h ^= u8[i]; h = Math.imul(h, 0x01000193); }
  return u8.length + ':' + (h >>> 0).toString(16);
}

/** 파일 어딘가에 "/Encrypt" 가 있으면 암호가 걸린 PDF로 봅니다. */
export function looksEncrypted(bytes) {
  const pat = [47, 69, 110, 99, 114, 121, 112, 116];
  outer: for (let i = bytes.length - 8; i >= 0; i--) {
    if (bytes[i] !== 47) continue;
    for (let j = 1; j < 8; j++) if (bytes[i + j] !== pat[j]) continue outer;
    return true;
  }
  return false;
}

// ── qpdf 보조 ──────────────────────────────────────────────────────────
// 이 qpdf 빌드는 오류 문구를 console.error 로만 내보내서 core 의 qpdf() 가 이유를 알 수 없습니다.
// 실행하는 동안만 console.error 를 가로채 오류 문구를 e.message 에 붙여 줍니다.
import { qpdf, pdfBytes } from '../core/pdf.js';
import { readBytes, UserError } from '../core/files.js';
import { askPassword } from '../core/dom.js';

export async function qpdfSay(bytes, args = [], opts = {}) {
  const said = [], orig = console.error;
  console.error = (...a) => { said.push(a.join(' ')); };
  try { return await qpdf(bytes, args, opts); }
  catch (e) {
    if (e && e.name === 'QpdfError' && said.length) e.message = said.join('\n');
    throw e;
  } finally { console.error = orig; }
}

/** File → 암호가 풀린 PDF 바이트. 열기 암호가 있으면 물어봅니다. */
export async function plainBytes(file) {
  let bytes = await pdfBytes(file);
  if (!looksEncrypted(bytes)) return bytes;
  bytes = await readBytes(file);
  let pw = '';
  for (let i = 0; i < 5; i++) {
    try { return await qpdfSay(bytes, ['--decrypt'], { password: pw }); }
    catch (e) {
      if (e.name === 'LibError') throw e;
      if (!/password/i.test(e.message || '')) throw new UserError(uiText('암호를 풀지 못했습니다. 파일이 손상되었다면 ‘PDF 복구’를 먼저 써 보세요.'));
      pw = await askPassword(file.name, i > 0);
      if (pw == null) throw new UserError(uiText('암호를 입력하지 않아 파일을 열 수 없습니다.'));
    }
  }
  throw new UserError(uiText('암호가 맞지 않아 파일을 열 수 없습니다.'));
}
