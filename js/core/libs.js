import { uiText } from '../lang.js';
// 외부 라이브러리 주소를 한곳에 모아 둡니다.
// 버전을 고정해 두었으므로 주소를 바꾸지 않는 한 항상 같은 파일이 내려옵니다.
// 학교망에서 CDN이 막혀 있다면 파일을 저장소의 vendor/ 폴더에 내려받아 두고 아래 주소만 바꾸면 됩니다.
const NPM = 'https://cdn.jsdelivr.net/npm/';

export const URLS = {
  pdfjs: NPM + 'pdfjs-dist@3.11.174/build/pdf.min.js',
  pdfjsWorker: NPM + 'pdfjs-dist@3.11.174/build/pdf.worker.min.js',
  pdfjsCMaps: NPM + 'pdfjs-dist@3.11.174/cmaps/',
  pdfjsFonts: NPM + 'pdfjs-dist@3.11.174/standard_fonts/',
  pdflib: NPM + 'pdf-lib@1.17.1/dist/pdf-lib.min.js',
  fontkit: NPM + '@pdf-lib/fontkit@1.1.1/dist/fontkit.umd.min.js',
  jszip: NPM + 'jszip@3.10.1/dist/jszip.min.js',
  qpdf: NPM + '@neslinesli93/qpdf-wasm@0.3.1/dist/qpdf.js',
  qpdfWasm: NPM + '@neslinesli93/qpdf-wasm@0.3.1/dist/qpdf.wasm',
  tesseract: NPM + 'tesseract.js@5.1.1/dist/tesseract.min.js',
  heic: NPM + 'heic-to@1.6.7/dist/iife/heic-to.js',
  pptx: NPM + 'pptxgenjs@4.0.1/dist/pptxgen.bundle.js',
  docx: NPM + 'docx@9.16.2/dist/index.iife.js',
  xlsx: 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js',
  mammoth: NPM + 'mammoth@1.13.1/mammoth.browser.min.js',
  marked: NPM + 'marked@18.4.0/lib/marked.umd.js',
  purify: NPM + 'dompurify@3.5.1/dist/purify.min.js',
  qrcode: NPM + 'qrcode-generator@1.4.4/qrcode.js',
  jsqr: NPM + 'jsqr@1.4.0/dist/jsQR.js',
  rhwp: NPM + '@rhwp/core@0.9.1/rhwp.js',
  rhwpWasm: NPM + '@rhwp/core@0.9.1/rhwp_bg.wasm',
  hbSubset: NPM + 'harfbuzzjs@0.4.0/hb-subset.wasm',
  fontRegular: NPM + 'pretendard@1.3.9/dist/public/static/alternative/Pretendard-Regular.ttf',
  fontBold: NPM + 'pretendard@1.3.9/dist/public/static/alternative/Pretendard-Bold.ttf',
};

/** 라이브러리를 내려받지 못했을 때 던지는 오류 */
export class LibError extends Error {
  constructor(url) {
    super(uiText('필요한 구성 요소를 내려받지 못했습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.'));
    this.name = 'LibError';
    this.url = url;
  }
}

const scripts = new Map();
/** <script> 로 한 번만 불러옵니다. */
export function loadScript(url) {
  if (!scripts.has(url)) {
    scripts.set(url, new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = url;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => { scripts.delete(url); s.remove(); reject(new LibError(url)); };
      document.head.append(s);
    }));
  }
  return scripts.get(url);
}

const memo = new Map();
function once(key, fn) {
  if (!memo.has(key)) memo.set(key, fn().catch(e => { memo.delete(key); throw e; }));
  return memo.get(key);
}

/** 주소의 파일을 바이트로 받아 옵니다(같은 주소는 한 번만). */
export function fetchBytes(url) {
  return once('bytes:' + url, async () => {
    let r;
    try { r = await fetch(url); } catch { throw new LibError(url); }
    if (!r.ok) throw new LibError(url);
    return new Uint8Array(await r.arrayBuffer());
  });
}

const global = (key, url, name) => () => once(key, async () => {
  await loadScript(url);
  const v = window[name];
  if (!v) throw new LibError(url);
  return v;
});

/**
 * 필요할 때만 내려받는 라이브러리들.
 * 사용: const PDFLib = await lib.pdflib();
 */
export const lib = {
  /** pdf.js — PDF를 화면에 그리거나 글자를 읽을 때 */
  pdfjs: () => once('pdfjs', async () => {
    await loadScript(URLS.pdfjs);
    const p = window.pdfjsLib;
    if (!p) throw new LibError(URLS.pdfjs);
    p.GlobalWorkerOptions.workerSrc = URLS.pdfjsWorker;
    return p;
  }),
  /** pdf-lib — PDF를 만들고 고칠 때 (전역 PDFLib) */
  pdflib: global('pdflib', URLS.pdflib, 'PDFLib'),
  /** fontkit — pdf-lib에 한글 글꼴을 넣을 때 */
  fontkit: global('fontkit', URLS.fontkit, 'fontkit'),
  jszip: global('jszip', URLS.jszip, 'JSZip'),
  /** qpdf(WASM) 팩토리. 보통은 core/pdf.js 의 qpdf() 를 쓰세요. */
  qpdf: global('qpdf', URLS.qpdf, 'Module'),
  /** Tesseract.js — 글자 인식(OCR) */
  tesseract: global('tesseract', URLS.tesseract, 'Tesseract'),
  /** heic-to — 아이폰 HEIC 사진 읽기 (HeicTo.heicTo / HeicTo.isHeic) */
  heic: global('heic', URLS.heic, 'HeicTo'),
  pptx: global('pptx', URLS.pptx, 'PptxGenJS'),
  docx: global('docx', URLS.docx, 'docx'),
  xlsx: global('xlsx', URLS.xlsx, 'XLSX'),
  mammoth: global('mammoth', URLS.mammoth, 'mammoth'),
  marked: global('marked', URLS.marked, 'marked'),
  purify: global('purify', URLS.purify, 'DOMPurify'),
  qrcode: global('qrcode', URLS.qrcode, 'qrcode'),
  /** QR 코드 읽기 → jsQR(data, w, h) */
  jsqr: global('jsqr', URLS.jsqr, 'jsQR'),
  /** rhwp — 한글(HWP·HWPX) 읽기. { init, HwpDocument } 모듈을 돌려줍니다(초기화 완료 상태). */
  rhwp: () => once('rhwp', async () => {
    let mod;
    try { mod = await import(/* @vite-ignore */ URLS.rhwp); } catch { throw new LibError(URLS.rhwp); }
    if (!globalThis.measureTextWidth) {
      let ctx = null, last = '';
      globalThis.measureTextWidth = (font, text) => {
        if (!ctx) ctx = document.createElement('canvas').getContext('2d');
        if (font !== last) { ctx.font = font; last = font; }
        return ctx.measureText(text).width;
      };
    }
    await mod.default({ module_or_path: URLS.rhwpWasm });
    return mod;
  }),
  /** HarfBuzz 글꼴 추리기(WASM)의 exports. 보통은 core/pdf.js 의 koreanFont() 를 쓰세요. */
  hbSubset: () => once('hbSubset', async () => {
    const bytes = await fetchBytes(URLS.hbSubset);
    try { return (await WebAssembly.instantiate(bytes)).instance.exports; } catch { throw new LibError(URLS.hbSubset); }
  }),
  /** 한글 글꼴(Pretendard) 바이트. weight: 'regular' | 'bold' */
  fontBytes: (weight = 'regular') => fetchBytes(weight === 'bold' ? URLS.fontBold : URLS.fontRegular),
};
