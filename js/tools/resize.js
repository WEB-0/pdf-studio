import { uiText } from '../lang.js';
// 용지 크기 바꾸기 — 쪽을 A4·B5 등으로 맞추거나 여백을 줍니다(글자·책갈피는 그대로)
import { baseName, UserError } from '../core/files.js';
import { loadPdf, savePdf, viewInfo, PAPER_CHOICES, mm } from '../core/pdf.js';
import { previewRun } from '../core/ui.js';
import { paperSize, selPages, userToView, num } from './_ly-common.js';

const isPaper = o => o.paper !== 'keep' && o.paper !== 'grow';

/** 쪽의 내용을 행렬 M 으로 옮기고(clip 밖은 가림), 쪽 크기를 pw×ph 로 바꿉니다. */
function place(page, v, M, clip, pw, ph) {
  const L = window.PDFLib;
  const ctx = page.doc.context;
  const start = L.PDFContentStream.of(ctx.obj({}), [
    L.pushGraphicsState(), L.rectangle(clip.x, clip.y, clip.width, clip.height), L.clip(), L.endPath(),
    L.concatTransformationMatrix(...M),
  ]);
  const end = L.PDFContentStream.of(ctx.obj({}), [L.popGraphicsState()]);
  page.node.wrapContentStreams(ctx.register(start), ctx.register(end));
  moveAnnots(page, M, v.rot);
  for (const k of ['CropBox', 'TrimBox', 'BleedBox', 'ArtBox']) page.node.delete(L.PDFName.of(k));
  page.setMediaBox(0, 0, pw, ph);
  page.setRotation(L.degrees(0));
}

/** 링크·입력 칸의 자리도 함께 옮깁니다. 돌려져 있던 쪽은 모양이 틀어지므로 링크만 남깁니다. */
function moveAnnots(page, M, rot) {
  const { PDFName, PDFDict, PDFArray } = window.PDFLib;
  const annots = page.node.Annots();
  if (!annots || !annots.size()) return;
  const ctx = page.doc.context;
  const pt = (x, y) => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]];
  const nums = arr => { try { return arr.asArray().map((_, j) => arr.lookup(j).asNumber()); } catch { return null; } };
  const keep = [];
  for (let i = 0; i < annots.size(); i++) {
    const a = annots.lookup(i);
    if (!(a instanceof PDFDict)) continue;
    const link = a.get(PDFName.of('Subtype')) === PDFName.of('Link');
    if (rot !== 0 && !link) continue;
    const rect = a.lookup(PDFName.of('Rect'));
    const n = rect instanceof PDFArray && rect.size() >= 4 ? nums(rect) : null;
    if (!n) continue;
    const c = [pt(n[0], n[1]), pt(n[2], n[1]), pt(n[0], n[3]), pt(n[2], n[3])];
    const xs = c.map(p => p[0]), ys = c.map(p => p[1]);
    a.set(PDFName.of('Rect'), ctx.obj([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]));
    const quad = a.lookup(PDFName.of('QuadPoints'));
    if (quad instanceof PDFArray) {
      const q = rot === 0 ? nums(quad) : null;
      if (q && q.length % 2 === 0) {
        const o = [];
        for (let j = 0; j < q.length; j += 2) o.push(...pt(q[j], q[j + 1]));
        a.set(PDFName.of('QuadPoints'), ctx.obj(o));
      } else a.delete(PDFName.of('QuadPoints'));
    }
    keep.push(annots.get(i));
  }
  page.node.set(PDFName.of('Annots'), ctx.obj(keep));
}

const def = {
  action: uiText('크기 바꾸기'),
  help: [
    uiText('PDF를 넣고 바꿀 용지 크기를 고릅니다(예: B4 시험지를 A4로).'),
    uiText('맞춤 방식과 여백을 정합니다. ‘내용 크기’로 조금 더 키우거나 줄일 수 있습니다.'),
    uiText('미리 보기로 확인한 뒤 ‘크기 바꾸기’를 누릅니다.'),
  ],
  options: [
    { id: 'paper', type: 'select', label: uiText('용지'), default: 'A4', choices: [...PAPER_CHOICES, ['keep', uiText('원래 크기 그대로 (내용을 줄여 여백 주기)')], ['grow', uiText('원래 크기 + 여백 (용지를 여백만큼 키우기)')]] },
    { id: 'orient', type: 'seg', label: uiText('방향'), default: 'auto', choices: [['auto', uiText('원본에 맞춤')], ['p', uiText('세로')], ['l', uiText('가로')]], showIf: isPaper },
    { id: 'fit', type: 'select', label: uiText('맞춤'), default: 'contain', choices: [['contain', uiText('비율 유지하며 안에 맞추기')], ['cover', uiText('꽉 채우기 (넘치면 잘림)')], ['stretch', uiText('늘여서 채우기')]], showIf: isPaper },
    { id: 'margin', type: 'number', label: uiText('여백'), default: 0, min: 0, max: 40, unit: 'mm' },
    { id: 'scale', type: 'range', label: uiText('내용 크기'), default: 100, min: 50, max: 150, step: 1, unit: '%' },
    { id: 'pages', type: 'pages', label: uiText('바꿀 쪽'), hint: uiText('비워 두면 모든 쪽. 여기에 없는 쪽은 그대로 둡니다.') },
  ],
  note: uiText('글자와 책갈피는 그대로 남습니다. 돌려져 있던 쪽은 바로 세워서 저장합니다.'),
  preview: previewRun(1, () => def),
  async run({ files, opts, progress }) {
    const doc = await loadPdf(files[0]);
    const pages = doc.getPages();
    const idx = selPages(opts, pages.length, files[0]);
    const m = mm(num(opts.margin, 0, 60, 0)), k = num(opts.scale, 20, 300, 100) / 100;
    for (let j = 0; j < idx.length; j++) {
      const page = pages[idx[j]], v = viewInfo(page);
      let pw, ph, fit = opts.fit;
      if (opts.paper === 'keep') { [pw, ph] = [v.W, v.H]; fit = 'contain'; }
      else if (opts.paper === 'grow') { [pw, ph] = [v.W + 2 * m, v.H + 2 * m]; fit = 'contain'; }
      else [pw, ph] = paperSize(opts.paper, opts.orient === 'auto' ? v.W > v.H : opts.orient === 'l');
      const box = { x: m, y: m, width: pw - 2 * m, height: ph - 2 * m };
      if (box.width < 20 || box.height < 20) throw new UserError(uiText('여백이 너무 커서 내용을 넣을 자리가 없습니다.'));
      let sx = Math.min(box.width / v.W, box.height / v.H), sy = sx;
      if (fit === 'cover') sx = sy = Math.max(box.width / v.W, box.height / v.H);
      if (fit === 'stretch') { sx = box.width / v.W; sy = box.height / v.H; }
      sx *= k; sy *= k;
      const dw = v.W * sx, dh = v.H * sy, px = box.x + (box.width - dw) / 2, py = box.y + (box.height - dh) / 2;
      // 가릴 범위: 원래 쪽이 보이던 범위 ∩ (꽉 채우기면 여백 안쪽, 아니면 용지 전체)
      const lim = fit === 'cover' ? box : { x: 0, y: 0, width: pw, height: ph };
      const cx = Math.max(px, lim.x), cy = Math.max(py, lim.y);
      const clip = { x: cx, y: cy, width: Math.min(px + dw, lim.x + lim.width) - cx, height: Math.min(py + dh, lim.y + lim.height) - cy };
      const u = userToView(v);
      place(page, v, [sx * u[0], sy * u[1], sx * u[2], sy * u[3], px + sx * u[4], py + sy * u[5]], clip, pw, ph);
      if (j % 30 === 0) progress(j / idx.length, uiText`${j + 1} / ${idx.length}쪽`);
    }
    progress(1, uiText('저장 중'));
    const tag = isPaper(opts) ? opts.paper : uiText('여백');
    return { name: `${baseName(files[0].name)}_${tag}.pdf`, bytes: await savePdf(doc) };
  },
};
export default def;
