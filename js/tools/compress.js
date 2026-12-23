import { uiText } from '../lang.js';
// PDF 용량 줄이기 — 문서 속 사진만 다시 압축하거나(글자는 그대로), 쪽 전체를 이미지로 바꿉니다.
import { baseName, fmtBytes, tick } from '../core/files.js';
import { loadPdf, pdfBytes, qpdf, rasterizePdf, savePdf } from '../core/pdf.js';
import { newCanvas, canvasBlob } from '../core/image.js';
import { imageInfo, maskRefs, inflate, unpredict, rawToCanvas, bareJpeg } from './_op-pdfimg.js';

// side: 사진의 긴 변 최대 화소, q: 사진 화질 / dpi·rq: ‘쪽 전체를 이미지로’ 할 때의 해상도·화질
const LEVEL = {
  low: { side: 2400, q: 0.82, dpi: 200, rq: 0.8 },
  mid: { side: 1600, q: 0.72, dpi: 150, rq: 0.7 },
  high: { side: 1100, q: 0.55, dpi: 110, rq: 0.55 },
};

const N = name => window.PDFLib.PDFName.of(name);

/** JPEG 바이트 → (필요하면 줄인) 캔버스 */
async function jpegCanvas(bytes, side) {
  const bmp = await createImageBitmap(new Blob([bareJpeg(bytes)], { type: 'image/jpeg' }), { colorSpaceConversion: 'none' });
  return fitDraw(bmp, bmp.width, bmp.height, side, () => bmp.close());
}

function fitDraw(src, w, h, side, done) {
  const k = Math.min(1, side / Math.max(w, h));
  const c = newCanvas(w * k, h * k), x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(src, 0, 0, c.width, c.height);
  if (done) done();
  return c;
}

/** 이미지 스트림 하나를 더 작은 JPEG 로 바꿔 봅니다. 이득이 없거나 다룰 수 없는 형식이면 null */
async function shrinkOne(st, lv) {
  const { PDFNumber } = window.PDFLib;
  const info = imageInfo(st);
  const size = st.contents.length;
  if (info.imageMask || info.maskKey || info.decode || info.bpc !== 8) return null;
  if (info.width < 64 || info.height < 64 || size < 10240) return null;
  if (info.cs.kind !== 'rgb' && info.cs.kind !== 'gray') return null;     // CMYK·색인 색은 그대로 둡니다
  const f = info.filters.join('+');
  let canvas, need;                         // need: 이 비율보다 작아져야 바꿉니다
  if (f === 'DCTDecode') { canvas = await jpegCanvas(st.contents, lv.side); need = 0.9; }
  else if (f === 'FlateDecode+DCTDecode') { canvas = await jpegCanvas(await inflate(st.contents), lv.side); need = 0.9; }
  else if (f === 'FlateDecode') {
    const rawLen = info.width * info.height * info.cs.comps;
    if (size < rawLen * 0.06) return null;  // 단색 도형·글자 그림은 지금이 더 작고 또렷합니다
    const raw = unpredict(await inflate(st.contents), info.parms);
    if (raw.length < rawLen) return null;
    const full = rawToCanvas(raw, info.width, info.height, info.cs.comps);
    canvas = fitDraw(full, full.width, full.height, lv.side, () => { full.width = full.height = 0; });
    need = 0.5;                             // 사진이 아닌 그림은 JPG로 바꿔도 크게 줄지 않으므로 그대로 두게 됩니다
  } else return null;

  const blob = await canvasBlob(canvas, 'image/jpeg', lv.q);
  const w = canvas.width, h = canvas.height;
  canvas.width = canvas.height = 0;
  if (blob.size >= size * need) return null;
  const dict = st.dict.clone(st.dict.context);
  dict.set(N('Width'), PDFNumber.of(w));
  dict.set(N('Height'), PDFNumber.of(h));
  dict.set(N('BitsPerComponent'), PDFNumber.of(8));
  dict.set(N('Filter'), N('DCTDecode'));
  dict.delete(N('DecodeParms'));
  dict.delete(N('Decode'));
  if (info.cs.kind !== 'rgb') dict.set(N('ColorSpace'), N('DeviceRGB'));   // 캔버스가 만드는 JPG는 항상 3색
  return { dict, bytes: new Uint8Array(await blob.arrayBuffer()) };
}

/** 문서 안의 사진을 모두 다시 압축합니다. → { total, changed } */
async function shrinkImages(doc, lv, progress) {
  const { PDFRawStream } = window.PDFLib;
  const ctx = doc.context;
  const all = ctx.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFRawStream && o.dict.lookup(N('Subtype')) === N('Image'));
  const masks = maskRefs(all);
  const list = all.filter(([ref]) => !masks.has(ref.tag));
  let changed = 0;
  for (let i = 0; i < list.length; i++) {
    const [ref, st] = list[i];
    progress(i / list.length, uiText`사진 ${i + 1} / ${list.length}장 줄이는 중`);
    try {
      const r = await shrinkOne(st, lv);
      if (r) { ctx.assign(ref, PDFRawStream.of(r.dict, r.bytes)); changed++; }
    } catch { /* 풀 수 없는 이미지는 그대로 둡니다 */ }
    await tick();
  }
  return { total: list.length, changed };
}

/** 만든 사람·프로그램 같은 숨은 정보와 미리 보기 그림을 지웁니다. */
function stripInfo(doc, all) {
  const { PDFRef } = window.PDFLib;
  const ctx = doc.context;
  for (const p of doc.getPages()) p.node.delete(N('Thumb'));
  if (!all) return;
  const info = ctx.trailerInfo.Info;
  if (info instanceof PDFRef) ctx.delete(info);
  ctx.trailerInfo.Info = undefined;
  doc.catalog.delete(N('Metadata'));
  doc.catalog.delete(N('PieceInfo'));
  for (const p of doc.getPages()) { p.node.delete(N('PieceInfo')); p.node.delete(N('Metadata')); }
}

/** qpdf 로 구조를 다시 압축합니다(쓰지 않는 객체도 빠집니다). 실패하면 그대로. */
async function repack(bytes) {
  try {
    const out = await qpdf(bytes, ['--object-streams=generate', '--recompress-flate', '--compression-level=9']);
    return out.length < bytes.length ? out : bytes;
  } catch { return bytes; }
}

async function compressOne(file, opts, progress) {
  const lv = LEVEL[opts.level] || LEVEL.mid;
  let bytes, tip;
  if (opts.method === 'raster') {
    bytes = await rasterizePdf(file, { dpi: lv.dpi, quality: lv.rq, progress: (f, m) => progress(f * 0.95, m) });
    tip = uiText('쪽 전체를 이미지로 바꿨습니다. 글자 검색이 필요하면 ‘글자 인식(OCR)’을 이어서 쓰세요.');
  } else {
    let doc = null;
    try { doc = await loadPdf(file); } catch { /* pdf-lib 이 못 여는 문서는 구조만 다시 압축 */ }
    if (doc) {
      const r = await shrinkImages(doc, lv, (f, m) => progress(f * 0.8, m));
      stripInfo(doc, opts.strip);
      progress(0.85, uiText('저장 중'));
      bytes = await savePdf(doc);
      tip = r.total ? uiText`사진 ${r.total}장 가운데 ${r.changed}장을 줄였습니다.` : uiText('줄일 사진이 없는 문서라 구조만 다시 압축했습니다.');
    } else bytes = await pdfBytes(file);
    progress(0.92, uiText('구조 정리 중'));
    bytes = await repack(bytes);
  }
  if (bytes.length >= file.size) {
    return {
      name: file.name, blob: file, note: uiText('더 줄일 수 없어 원본 그대로'),
      tip: opts.method === 'raster'
        ? uiText('이미지로 바꾸면 오히려 커지는 문서입니다. ‘사진만 줄이기’ 방식을 써 보세요.')
        : uiText('이미 충분히 작은 문서입니다. 스캔본이라면 ‘쪽 전체를 이미지로’ 방식을, 더 줄여야 하면 ‘강하게’를 골라 보세요.'),
    };
  }
  return { name: uiText`${baseName(file.name)}_줄임.pdf`, bytes, note: `${fmtBytes(file.size)} → ${fmtBytes(bytes.length)}`, tip };
}

export default {
  multiple: true,
  sortable: false,
  saving: true,
  dropTitle: uiText('용량을 줄일 PDF를 골라 주세요'),
  dropHint: uiText('여러 개를 한꺼번에 넣을 수 있어요.'),
  action: uiText('용량 줄이기'),
  help: [
    uiText('PDF를 넣습니다(여러 개 가능).'),
    uiText('보통은 ‘사진만 줄이기’로 충분합니다. 글자와 도형은 선명한 그대로 남습니다.'),
    uiText('스캔한 문서인데 잘 줄지 않으면 ‘쪽 전체를 이미지로’ 방식을 써 보세요.'),
  ],
  options: [
    { id: 'level', type: 'seg', label: uiText('줄이는 정도'), default: 'mid', choices: [['low', uiText('약하게')], ['mid', uiText('보통')], ['high', uiText('강하게')]], hint: uiText('약하게는 화질 우선, 강하게는 용량 우선입니다. 먼저 ‘보통’으로 해 보세요.') },
    { id: 'method', type: 'select', label: uiText('방식'), default: 'images', choices: [['images', uiText('글자는 그대로, 사진만 줄이기 (권장)')], ['raster', uiText('스캔본 전용: 쪽 전체를 이미지로')]] },
    { type: 'note', warn: true, label: uiText('쪽 전체가 이미지로 바뀌어 글자 검색·복사가 되지 않고, 글자가 조금 흐려집니다. 스캔한 문서에만 쓰세요.'), showIf: o => o.method === 'raster' },
    { id: 'strip', type: 'check', label: uiText('문서 정보 지우기'), hint: uiText('만든 사람·만든 프로그램 같은 숨은 정보를 함께 지웁니다.'), default: false, showIf: o => o.method !== 'raster' },
  ],
  resultNote: outs => (outs.length === 1 ? outs[0].tip : null),
  async run({ files, opts, progress }) {
    const out = [];
    for (let i = 0; i < files.length; i++) {
      const head = files.length > 1 ? `(${i + 1}/${files.length}) ` : '';
      out.push(await compressOne(files[i], opts, (f, m) => progress((i + f) / files.length, head + (m || ''))));
      await tick();
    }
    return out;
  },
};
