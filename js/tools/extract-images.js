import { uiText } from '../lang.js';
// PDF 속 이미지 꺼내기 — 문서에 들어 있는 사진·그림을 파일로 저장합니다.
// JPG 사진은 PDF에 들어 있는 원본 그대로 꺼내고, 나머지는 pdf.js 가 풀어 준 화소를 PNG/JPG 로 저장합니다.
import { baseName, UserError, tick } from '../core/files.js';
import { openDoc, loadPdf, exportPages } from '../core/pdf.js';
import { encode, newCanvas } from '../core/image.js';
import { lib } from '../core/libs.js';
import { imageInfo, pageImageStreams, hashBytes } from './_op-pdfimg.js';

/** pdf.js 가 풀어 둔 이미지 객체를 받아 옵니다(10초 안에 안 오면 포기). */
const getObj = (page, id) => new Promise(res => {
  const t = setTimeout(() => res(null), 10000);
  try { (id.startsWith('g_') ? page.commonObjs : page.objs).get(id, o => { clearTimeout(t); res(o); }); }
  catch { clearTimeout(t); res(null); }
});

function toCanvas(img) {
  const w = img.width, h = img.height;
  if (!w || !h) return null;
  const c = newCanvas(w, h), x = c.getContext('2d');
  if (img.bitmap) { x.drawImage(img.bitmap, 0, 0); return c; }
  if (!img.data) return null;
  const id = x.createImageData(w, h), d = id.data, s = img.data;
  if (img.kind === 3) d.set(s.subarray(0, d.length));
  else if (img.kind === 2) for (let i = 0, j = 0; j < d.length; i += 3, j += 4) { d[j] = s[i]; d[j + 1] = s[i + 1]; d[j + 2] = s[i + 2]; d[j + 3] = 255; }
  else if (img.kind === 1) {
    const row = (w + 7) >> 3;
    for (let y = 0, j = 0; y < h; y++) for (let k = 0; k < w; k++, j += 4) {
      d[j] = d[j + 1] = d[j + 2] = (s[y * row + (k >> 3)] >> (7 - (k & 7))) & 1 ? 255 : 0; d[j + 3] = 255;
    }
  } else return null;
  x.putImageData(id, 0, 0);
  return c;
}

/** 한 쪽에 그려진 이미지들(pdf.js) */
async function pageBitmaps(pdfjsLib, page) {
  const ops = await page.getOperatorList();
  const O = pdfjsLib.OPS, out = [], seen = new Set();
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i], a = ops.argsArray[i];
    if (fn === O.paintImageXObject || fn === O.paintImageXObjectRepeat) {
      if (seen.has(a[0])) continue;
      seen.add(a[0]);
      const img = await getObj(page, a[0]);
      if (img) out.push(img);
    } else if (fn === O.paintInlineImageXObject && a[0]) out.push(a[0]);
  }
  return out;
}

/** 그대로 꺼낼 수 있는 JPEG 스트림(일반 색, 투명·반전 없음) */
function rawJpegs(pdf, page) {
  const out = [];
  for (const { stream } of pageImageStreams(pdf, page)) {
    if (!stream.contents) continue;
    const info = imageInfo(stream);
    if (info.filters.join('+') !== 'DCTDecode' || info.hasSMask || info.maskKey || info.decode || info.imageMask) continue;
    if (info.cs.kind !== 'rgb' && info.cs.kind !== 'gray') continue;
    out.push({ w: info.width, h: info.height, bytes: stream.contents });
  }
  return out;
}

export default {
  action: uiText('이미지 꺼내기'),
  dropTitle: uiText('이미지를 꺼낼 PDF를 골라 주세요'),
  help: [
    uiText('PDF를 넣습니다.'),
    uiText('저장 형식을 고릅니다. ‘원본에 가깝게’는 사진을 다시 압축하지 않고 그대로 꺼냅니다.'),
    uiText('여러 장이면 ZIP 하나로 모두 받을 수 있습니다.'),
  ],
  options: [
    { id: 'format', type: 'select', label: uiText('저장 형식'), default: 'auto', choices: [['auto', uiText('원본에 가깝게 (사진은 JPG 그대로, 나머지는 PNG)')], ['png', uiText('모두 PNG')], ['jpg', uiText('모두 JPG (용량 작게)')]] },
    { id: 'skipSmall', type: 'check', label: uiText('너무 작은 이미지 빼기'), hint: uiText('한 변이 48px보다 작은 아이콘·점선 조각은 건너뜁니다.'), default: true },
    { id: 'pages', type: 'pages', label: uiText('꺼낼 쪽') },
  ],
  note: uiText('문서에 따로 들어 있는 사진·그림만 꺼냅니다. 쪽 전체를 그림으로 받으려면 ‘PDF를 이미지로’를 쓰세요.'),
  async run({ files, opts, progress }) {
    const file = files[0], base = baseName(file.name);
    const pdfjsLib = await lib.pdfjs();
    const doc = await openDoc(file);
    let pdf = null;
    if (opts.format === 'auto') { try { pdf = await loadPdf(file); } catch { /* 원본 꺼내기 없이 진행 */ } }
    const out = [], seen = new Set();
    try {
      const idx = [...new Set(exportPages(opts.pages, doc.numPages))].sort((a, b) => a - b);
      const pdfPages = pdf ? pdf.getPages() : [];
      for (let k = 0; k < idx.length; k++) {
        progress(k / idx.length, uiText`${k + 1} / ${idx.length}쪽 살피는 중`);
        const page = await doc.getPage(idx[k] + 1);
        const imgs = await pageBitmaps(pdfjsLib, page);
        const jpegs = pdf && pdfPages[idx[k]] ? rawJpegs(pdf, pdfPages[idx[k]]) : [];
        let n = 0;
        for (const img of imgs) {
          const w = img.width, h = img.height;
          if (!w || !h || (opts.skipSmall && (w < 48 || h < 48))) continue;
          let blob, ext;
          const ji = jpegs.findIndex(j => j.w === w && j.h === h);
          if (ji >= 0) {
            const [j] = jpegs.splice(ji, 1);
            const key = hashBytes(j.bytes);
            if (seen.has(key)) continue;
            seen.add(key);
            blob = new Blob([j.bytes], { type: 'image/jpeg' }); ext = 'jpg';
          } else {
            const c = toCanvas(img);
            if (!c) continue;
            ext = opts.format === 'jpg' ? 'jpg' : 'png';
            blob = await encode(c, ext, 0.92);
            c.width = c.height = 0;
            const key = hashBytes(new Uint8Array(await blob.arrayBuffer()));
            if (seen.has(key)) continue;
            seen.add(key);
          }
          out.push({ name: `${base}_p${idx[k] + 1}_${++n}.${ext}`, blob, note: `${w}×${h}` });
        }
        page.cleanup();
        await tick();
      }
    } finally { doc.destroy(); }
    if (!out.length) throw new UserError(uiText('문서 안에 따로 들어 있는 이미지가 없습니다. 쪽 전체를 그림으로 받으려면 ‘PDF를 이미지로’를 쓰세요.'));
    return out;
  },
};
