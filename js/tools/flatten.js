import { uiText } from '../lang.js';
// PDF 평면화 — 입력 칸·주석을 더 고칠 수 없게 쪽 내용으로 굳히기
import { baseName, UserError } from '../core/files.js';
import { loadPdf, savePdf, koreanFont, rasterizePdf } from '../core/pdf.js';

const isImage = o => o.mode === 'image';

/** 입력 칸에 적힌 글자를 모두 모읍니다(한글 글꼴에 넣을 글자). */
function fieldTexts(form) {
  let s = '';
  for (const f of form.getFields()) {
    for (const fn of ['getText', 'getSelected', 'getOptions']) {
      try { if (typeof f[fn] === 'function') s += [].concat(f[fn]() || []).join(''); } catch { /* 읽지 못하는 칸은 건너뜀 */ }
    }
  }
  return s;
}

/** 메모·형광펜·도장 같은 주석을 쪽 내용으로 굳힙니다(링크와 입력 칸은 그대로). → 굳힌 개수 */
function flattenAnnots(doc) {
  const L = window.PDFLib;
  const { PDFName, PDFDict, PDFArray, PDFStream, PDFRef } = L;
  const N = s => PDFName.of(s);
  const skip = new Set([N('Link'), N('Popup'), N('Widget')]);
  let count = 0;
  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    if (!annots || !annots.size()) continue;
    const keep = [], gone = new Set();
    for (let i = 0; i < annots.size(); i++) {
      const ref = annots.get(i), a = annots.lookup(i);
      if (!(a instanceof PDFDict) || skip.has(a.get(N('Subtype')))) { keep.push(ref); continue; }
      try {
        const flags = a.lookupMaybe(N('F'), L.PDFNumber);
        if (flags && (flags.asNumber() & 34)) { keep.push(ref); continue; }        // 숨김·화면에 안 보임
        const ap = a.lookup(N('AP'));
        let nRef = ap instanceof PDFDict ? ap.get(N('N')) : null, n = nRef ? doc.context.lookup(nRef) : null;
        if (n instanceof PDFDict && !(n instanceof PDFStream)) {                    // 상태별 겉모습
          const as = a.get(N('AS'));
          nRef = as ? n.get(as) : null; n = nRef ? doc.context.lookup(nRef) : null;
        }
        if (!(n instanceof PDFStream) || !(nRef instanceof PDFRef)) { keep.push(ref); continue; }
        const nums = arr => arr.asArray().map((_, j) => arr.lookup(j).asNumber());
        const r = nums(a.lookup(N('Rect'), PDFArray));
        const rx = Math.min(r[0], r[2]), ry = Math.min(r[1], r[3]), rw = Math.abs(r[2] - r[0]), rh = Math.abs(r[3] - r[1]);
        const bb = n.dict.lookup(N('BBox')) instanceof PDFArray ? nums(n.dict.lookup(N('BBox'))) : [0, 0, rw, rh];
        const mt = n.dict.lookup(N('Matrix')) instanceof PDFArray ? nums(n.dict.lookup(N('Matrix'))) : [1, 0, 0, 1, 0, 0];
        // 겉모습 상자를 행렬로 옮긴 뒤, 그 테두리가 Rect 에 꼭 맞도록 놓습니다(PDF 규격 12.5.5).
        const cs = [[bb[0], bb[1]], [bb[2], bb[1]], [bb[0], bb[3]], [bb[2], bb[3]]].map(([x, y]) => [mt[0] * x + mt[2] * y + mt[4], mt[1] * x + mt[3] * y + mt[5]]);
        const minx = Math.min(...cs.map(c => c[0])), miny = Math.min(...cs.map(c => c[1]));
        const tw = Math.max(...cs.map(c => c[0])) - minx, th = Math.max(...cs.map(c => c[1])) - miny;
        if (!(tw > 0) || !(th > 0) || !(rw > 0) || !(rh > 0)) { gone.add(ref); continue; }   // 크기가 없는 주석은 그냥 뺌
        const sx = rw / tw, sy = rh / th;
        const ops = [L.pushGraphicsState()];
        const ca = a.lookupMaybe(N('CA'), L.PDFNumber);
        if (ca && ca.asNumber() < 1) ops.push(L.setGraphicsState(page.node.newExtGState('FlatGS', doc.context.obj({ Type: 'ExtGState', ca: ca.asNumber(), CA: ca.asNumber() }))));
        ops.push(L.concatTransformationMatrix(sx, 0, 0, sy, rx - minx * sx, ry - miny * sy), L.drawObject(page.node.newXObject('FlatAnnot', nRef)), L.popGraphicsState());
        page.pushOperators(...ops);
        gone.add(ref);
        count++;
      } catch (e) { console.warn(uiText('굳히지 못한 주석'), e); keep.push(ref); }
    }
    // 굳힌 주석에 딸린 메모 창(Popup)도 함께 뺍니다.
    const rest = keep.filter((ref, i) => {
      const a = doc.context.lookup(ref);
      return !(a instanceof PDFDict && a.get(N('Subtype')) === N('Popup') && gone.has(a.get(N('Parent'))));
    });
    page.node.set(N('Annots'), doc.context.obj(rest));
  }
  return count;
}

export default {
  action: uiText('평면화하기'),
  help: [
    uiText('입력 칸이 채워져 있거나 메모·형광펜이 달린 PDF를 넣습니다.'),
    uiText('‘글자는 그대로 두고 굳히기’는 화질과 글자 검색이 유지됩니다. 어떤 뷰어에서도 똑같이 보여야 하면 ‘전부 이미지로 굳히기’를 고릅니다.'),
    uiText('‘평면화하기’를 누르면 더 고칠 수 없는 PDF가 만들어집니다.'),
  ],
  options: [
    { id: 'mode', type: 'seg', label: uiText('방식'), default: 'form', choices: [['form', uiText('글자는 그대로 두고 굳히기')], ['image', uiText('전부 이미지로 굳히기')]] },
    { id: 'annots', type: 'check', label: uiText('메모·형광펜·도장 같은 주석도 굳히기'), default: true, showIf: o => !isImage(o) },
    { id: 'dpi', type: 'select', label: uiText('해상도'), default: 200, choices: [[150, uiText('150 dpi (화면용, 가벼움)')], [200, uiText('200 dpi (권장)')], [300, uiText('300 dpi (인쇄용, 용량 큼)')]], showIf: isImage },
    { id: 'quality', type: 'range', label: uiText('화질'), default: 85, min: 50, max: 95, step: 5, unit: '%', showIf: isImage },
    { type: 'note', label: uiText('‘글자는 그대로’는 입력 칸과 주석을 쪽 내용으로 바꿉니다(링크는 남습니다). ‘전부 이미지로’는 쪽 전체를 그림으로 바꿔 가장 확실하지만, 글자를 검색하거나 복사할 수 없게 됩니다.') },
  ],
  async run({ files, opts, progress }) {
    const name = baseName(files[0].name) + uiText('_평면화.pdf');
    if (isImage(opts)) return { name, bytes: await rasterizePdf(files[0], { dpi: +opts.dpi || 200, quality: (+opts.quality || 85) / 100, progress }) };

    const doc = await loadPdf(files[0]);
    let form = null, fields = 0;
    try { form = doc.getForm(); fields = form.getFields().length; } catch { /* 입력 양식이 깨져 있으면 없는 것으로 봄 */ }
    if (fields) {
      progress(0.2, uiText('입력 칸을 굳히는 중'));
      try {
        const texts = fieldTexts(form);
        // 겉모습이 없는 칸만 새로 그립니다. 한글이 있으면 한글 글꼴로.
        form.updateFieldAppearances(/[^\x00-\x7e]/.test(texts) ? await koreanFont(doc, texts) : undefined);
      } catch (e) { console.warn(uiText('입력 칸 겉모습을 새로 만들지 못했습니다.'), e); }
      try { form.flatten({ updateFieldAppearances: false }); }
      catch (e) { console.error(e); throw new UserError(uiText('입력 칸을 굳히지 못했습니다. ‘전부 이미지로 굳히기’를 써 보세요.')); }
    }
    progress(0.6, uiText('주석을 굳히는 중'));
    const annots = opts.annots ? flattenAnnots(doc) : 0;
    if (!fields && !annots) {
      throw new UserError(opts.annots
        ? uiText('이 PDF에는 굳힐 입력 칸이나 주석이 없습니다. 그래도 고칠 수 없게 하려면 ‘전부 이미지로 굳히기’를 고르세요.')
        : uiText('이 PDF에는 입력 칸이 없습니다. 주석까지 굳히려면 옵션을 켜거나 ‘전부 이미지로 굳히기’를 고르세요.'));
    }
    progress(1, uiText('저장 중'));
    return { name, bytes: await savePdf(doc, { updateFieldAppearances: false }), note: [fields ? uiText`입력 칸 ${fields}개` : '', annots ? uiText`주석 ${annots}개` : ''].filter(Boolean).join(' · ') + uiText(' 굳힘') };
  },
};
