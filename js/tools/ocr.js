import { uiText } from '../lang.js';
// 글자 인식(OCR) — 스캔한 PDF의 글자를 읽어, 원래 쪽 위에 보이지 않는 글자 층을 얹습니다(검색·복사 가능).
import { baseName, UserError, tick } from '../core/files.js';
import { openDoc, renderPage, pageText, loadPdf, savePdf, exportPages, inView, koreanFont } from '../core/pdf.js';
import { lib } from '../core/libs.js';

const LANGS = { 'kor+eng': ['kor', 'eng'], kor: ['kor'], eng: ['eng'] };
const STATUS = {
  'loading tesseract core': uiText('글자 인식 엔진을 불러오는 중'),
  'initializing tesseract': uiText('글자 인식 엔진을 준비하는 중'),
  'loading language traineddata': uiText('글자 인식 자료를 내려받는 중 (처음 한 번만)'),
  'initializing api': uiText('글자 인식 엔진을 준비하는 중'),
};

/** 인식한 줄들을 쪽 위에 보이지 않는 글자로 얹습니다. scale: 캔버스 화소 ÷ pt */
async function addTextLayer(page, font, ok, lines, scale) {
  const L = window.PDFLib;
  await inView(page, v => {
    const key = page.node.newFontDictionary(font.name, font.ref);
    const ops = [L.beginText(), L.setTextRenderingMode(L.TextRenderingMode.Invisible)];
    for (const line of lines) {
      const lh = (line.bbox.y1 - line.bbox.y0) / scale;
      const size = Math.min(144, Math.max(3, lh * 0.82));
      const base = v.H - line.bbox.y1 / scale + lh * 0.2;      // 글자 밑선(대략)
      ops.push(L.setFontAndSize(key, size));
      line.words.forEach((w, i) => {
        const text = [...w.text].filter(ch => ok.has(ch.codePointAt(0))).join('');
        if (!text) return;
        const want = (w.bbox.x1 - w.bbox.x0) / scale, nat = font.widthOfTextAtSize(text, size);
        if (!(want > 0) || !(nat > 0)) return;
        // 글자 너비를 인식된 낱말 너비에 맞춥니다(Tz). 낱말 뒤에는 빈칸을 붙여 복사할 때 띄어쓰기가 살게 합니다.
        ops.push(L.setCharacterSqueeze(Math.min(1000, Math.max(10, want / nat * 100))),
          L.setTextMatrix(1, 0, 0, 1, w.bbox.x0 / scale, base),
          L.showText(font.encodeText(i < line.words.length - 1 ? text + ' ' : text)));
      });
    }
    ops.push(L.endText());
    page.pushOperators(...ops);
  });
}

export default {
  action: uiText('글자 인식하기'),
  dropTitle: uiText('스캔한 PDF를 골라 주세요'),
  help: [
    uiText('스캔하거나 사진으로 만든 PDF를 넣습니다.'),
    uiText('언어와 결과 형식을 고르고 ‘글자 인식하기’를 누릅니다. 한 쪽에 몇 초~십여 초 걸립니다.'),
    uiText('결과 PDF는 겉모습은 그대로이고, Ctrl+F 검색과 글자 복사가 됩니다. 인식이 틀린 글자가 있을 수 있으니 중요한 내용은 확인하세요.'),
  ],
  options: [
    { id: 'lang', type: 'select', label: uiText('언어'), default: 'kor+eng', choices: [['kor+eng', uiText('한국어 + 영어')], ['kor', uiText('한국어')], ['eng', uiText('영어')]] },
    { id: 'dpi', type: 'select', label: uiText('인식 해상도'), default: 200, choices: [[200, uiText('200 — 보통 (빠름)')], [300, uiText('300 — 작은 글씨까지 (느림)')]] },
    { id: 'out', type: 'seg', label: uiText('결과'), default: 'pdf', choices: [['pdf', uiText('검색되는 PDF')], ['txt', uiText('글자만 (TXT)')], ['both', uiText('둘 다')]] },
    { id: 'skipText', type: 'check', label: uiText('이미 글자가 있는 쪽은 건너뛰기'), hint: uiText('글자를 긁을 수 있는 쪽은 다시 인식하지 않습니다.'), default: true },
    { id: 'pages', type: 'pages', label: uiText('인식할 쪽') },
  ],
  note: uiText('처음 한 번은 글자 인식 자료(약 10MB)를 내려받습니다. 손글씨·흐린 복사본·기울어진 스캔은 잘 읽히지 않습니다.'),
  resultNote: outs => outs[0].tip,
  async run({ files, opts, progress }) {
    const file = files[0], base = baseName(file.name);
    const doc = await openDoc(file);
    const T = await lib.tesseract();
    const workers = [];
    try {
      const idx = [...new Set(exportPages(opts.pages, doc.numPages))].sort((a, b) => a - b);
      const res = new Array(idx.length);       // { lines, text, scale } | { skipped, text }
      const part = new Array(idx.length).fill(0);
      let stage = '';
      const report = () => progress(part.reduce((s, v) => s + v, 0) / idx.length * 0.92,
        stage || uiText`${Math.min(idx.length, res.filter(Boolean).length + 1)} / ${idx.length}쪽 글자 읽는 중`);
      // 쪽이 많으면 일꾼을 둘 써서 빠르게
      const count = idx.length >= 4 && (navigator.hardwareConcurrency || 2) >= 4 ? 2 : 1;
      let cur = new Array(count).fill(-1);
      progress(null, uiText('글자 인식 엔진을 불러오는 중 (처음 한 번은 글자 인식 자료를 내려받습니다)'));
      for (let wi = 0; wi < count; wi++) {
        try {
          workers.push(await T.createWorker(LANGS[opts.lang] || LANGS['kor+eng'], 1, {
            logger: m => {
              if (m.status === 'recognizing text') { stage = ''; if (cur[wi] >= 0) { part[cur[wi]] = Math.max(part[cur[wi]], m.progress * 0.98); report(); } }
              else if (STATUS[m.status]) { stage = STATUS[m.status]; progress(null, stage); }
            },
          }));
        } catch (e) {
          if (!workers.length) throw new UserError(uiText('글자 인식 엔진을 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.'));
        }
      }
      let next = 0;
      await Promise.all(workers.map(async (worker, wi) => {
        while (next < idx.length) {
          const k = next++;
          const n = idx[k] + 1;
          if (opts.skipText) {
            const t = await pageText(doc, n);
            if (t.replace(/\s/g, '').length > 20) { res[k] = { skipped: true, text: t }; part[k] = 1; report(); continue; }
          }
          const canvas = await renderPage(doc, n, { dpi: +opts.dpi || 200 });
          cur[wi] = k;
          const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true, hocr: false, tsv: false });
          cur[wi] = -1;
          const lines = (data.lines || []).map(l => ({
            bbox: l.bbox,
            words: (l.words || []).filter(w => w.text && w.text.trim() && w.confidence >= 15).map(w => ({ text: w.text.trim(), bbox: w.bbox })),
          })).filter(l => l.words.length);
          res[k] = { lines, text: (data.text || '').trim(), scale: canvas._pt.scale };
          canvas.width = canvas.height = 0;
          part[k] = 1;
          report();
          await tick();
        }
      }));

      const read = res.filter(r => !r.skipped), skipped = res.length - read.length;
      const chars = read.reduce((s, r) => s + r.text.replace(/\s/g, '').length, 0);
      if (!read.length && opts.out !== 'txt') throw new UserError(uiText('모든 쪽에 이미 글자가 들어 있어 인식할 것이 없습니다. 그래도 하려면 ‘이미 글자가 있는 쪽은 건너뛰기’를 꺼 주세요.'));
      if (read.length && !chars) throw new UserError(uiText('글자를 찾지 못했습니다. 해상도를 300으로 올리거나 언어 설정을 확인해 보세요.'));
      const tip = uiText`${read.length}쪽에서 글자 ${chars.toLocaleString()}자를 읽었습니다.` + (skipped ? uiText` 이미 글자가 있는 ${skipped}쪽은 건너뛰었습니다.` : '') + uiText(' 인식이 틀린 글자가 있을 수 있습니다.');
      const out = [];
      if (opts.out !== 'txt') {
        progress(0.94, uiText('글자 층을 넣는 중'));
        const pdf = await loadPdf(file);
        const pages = pdf.getPages();
        const all = read.map(r => r.lines.map(l => l.words.map(w => w.text).join('')).join('')).join('');
        const font = await koreanFont(pdf, all);
        const ok = new Set(font.getCharacterSet());
        for (let k = 0; k < idx.length; k++) {
          if (res[k].skipped || !res[k].lines.length || !pages[idx[k]]) continue;
          await addTextLayer(pages[idx[k]], font, ok, res[k].lines, res[k].scale);
        }
        progress(0.98, uiText('저장 중'));
        out.push({ name: uiText`${base}_글자인식.pdf`, bytes: await savePdf(pdf), tip });
      }
      if (opts.out !== 'pdf') {
        const text = res.map((r, k) => (idx.length > 1 ? uiText`[${idx[k] + 1}쪽]\n` : '') + r.text).join('\n\n');
        out.push({ name: uiText`${base}_글자.txt`, text, tip });
      }
      return out;
    } finally {
      doc.destroy();
      for (const w of workers) { try { await w.terminate(); } catch { /* 이미 끝남 */ } }
    }
  },
};
