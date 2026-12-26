import { uiText } from '../lang.js';
// 쪽 반으로 자르기 — 펼침면(두 쪽이 한 장에 스캔된 것)을 한 쪽씩으로
import { baseName, UserError } from '../core/files.js';
import { loadPdf, savePdf, viewInfo, viewRectToUser, mm } from '../core/pdf.js';
import { selPages, previewOut, num } from './_ly-common.js';

/** 같은 내용을 가리키는 쪽을 하나 더 만들어 at 자리에 끼웁니다(내용은 복사하지 않고 함께 씀). */
function dupPage(doc, page, at) {
  const L = window.PDFLib;
  const node = page.node.clone(doc.context);
  node.normalized = true;                       // 이미 정리된 쪽의 사본이므로 다시 감싸지 않게
  const ref = doc.context.register(node);
  return doc.insertPage(at, L.PDFPage.of(node, ref, doc));
}

function setBox(page, v, rect) {
  const L = window.PDFLib;
  const r = viewRectToUser(v, rect);
  for (const k of ['TrimBox', 'BleedBox', 'ArtBox']) page.node.delete(L.PDFName.of(k));
  page.setMediaBox(r.x, r.y, r.width, r.height);
  page.setCropBox(r.x, r.y, r.width, r.height);
  page.setRotation(L.degrees(v.rot));           // 물려받던 회전값도 쪽에 직접 적어 둠
  return r;
}

/** 링크·입력 칸을 가운데 점이 들어 있는 쪽으로 나눠 줍니다. */
function splitAnnots(doc, pa, pb, ra, rb) {
  const { PDFName, PDFDict, PDFArray } = window.PDFLib;
  const annots = pa.node.Annots();
  const A = [], B = [];
  const inside = (r, x, y) => x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height;
  if (annots) for (let i = 0; i < annots.size(); i++) {
    const a = annots.lookup(i);
    if (!(a instanceof PDFDict)) continue;
    const rect = a.lookup(PDFName.of('Rect'));
    if (!(rect instanceof PDFArray) || rect.size() < 4) continue;
    let n;
    try { n = [0, 1, 2, 3].map(j => rect.lookup(j).asNumber()); } catch { continue; }
    const cx = (n[0] + n[2]) / 2, cy = (n[1] + n[3]) / 2;
    if (inside(ra, cx, cy)) A.push(annots.get(i));
    else if (inside(rb, cx, cy)) { B.push(annots.get(i)); if (a.has(PDFName.of('P'))) a.set(PDFName.of('P'), pb.ref); }
  }
  pa.node.set(PDFName.of('Annots'), doc.context.obj(A));
  pb.node.set(PDFName.of('Annots'), doc.context.obj(B));
}

const def = {
  action: uiText('반으로 자르기'),
  help: [
    uiText('두 쪽이 한 장에 들어 있는 PDF(책 스캔본 등)를 넣습니다.'),
    uiText('자르는 방향과 순서를 고릅니다. 표지처럼 자르면 안 되는 쪽은 ‘자를 쪽’이나 ‘첫 쪽은 자르지 않기’로 뺍니다.'),
    uiText('미리 보기로 확인한 뒤 ‘반으로 자르기’를 누릅니다.'),
  ],
  options: [
    { id: 'dir', type: 'seg', label: uiText('자르는 방향'), default: 'lr', choices: [['lr', uiText('좌우로')], ['tb', uiText('위아래로')]] },
    { id: 'order', type: 'seg', label: uiText('순서'), default: 'first', choices: [['first', uiText('왼쪽·위 먼저')], ['second', uiText('오른쪽·아래 먼저')]], hint: uiText('오른쪽에서 왼쪽으로 넘기는 책은 ‘오른쪽 먼저’를 고르세요.') },
    { id: 'pages', type: 'pages', label: uiText('자를 쪽'), hint: uiText('비워 두면 모든 쪽. 여기에 없는 쪽은 자르지 않고 그대로 둡니다.') },
    { id: 'skipFirst', type: 'check', label: uiText('첫 쪽은 자르지 않기'), hint: uiText('표지가 한 쪽짜리일 때 켭니다.'), default: false },
    { id: 'seam', type: 'range', label: uiText('자르는 위치'), default: 50, min: 10, max: 90, unit: '%',
      hint: uiText('화면의 왼쪽 또는 위쪽부터 잽니다. 50%는 정중앙입니다.') },
    { id: 'gutter', type: 'number', label: uiText('가운데 여유 (잘라 버릴 폭)'), default: 0, min: 0, max: 30, unit: 'mm', hint: uiText('접힌 자국이나 그림자가 있으면 가운데를 조금 잘라 냅니다.') },
  ],
  preview: previewOut(() => def, {
    head: 2,
    pick: (o, n) => (o.skipFirst && n >= 3 ? [2, 3] : [1, 2]),
    caption: (k, o, no) => uiText`결과 ${no}쪽`,
    cls: o => (o.dir === 'tb' ? 'col' : ''),
  }),
  async run({ files, opts, progress }) {
    const doc = await loadPdf(files[0]);
    const pages = doc.getPages();
    const set = new Set(selPages(opts, pages.length, files[0]));
    if (opts.skipFirst) set.delete(0);
    if (!set.size) throw new UserError(uiText('자를 쪽이 없습니다. ‘자를 쪽’과 ‘첫 쪽은 자르지 않기’를 확인해 주세요.'));
    const g = mm(num(opts.gutter, 0, 40, 0)) / 2;
    const ratio = num(opts.seam, 10, 90, 50) / 100;
    // 뒤에서부터 하면 쪽을 끼워 넣어도 앞쪽 번호가 밀리지 않습니다.
    for (let i = pages.length - 1; i >= 0; i--) {
      if (!set.has(i)) continue;
      const page = pages[i], v = viewInfo(page);
      const lr = opts.dir !== 'tb';
      const span = lr ? v.W : v.H;
      const cut = span * ratio;
      const first = cut - g, secondSize = span - cut - g;
      if (Math.min(first, secondSize) < 10) throw new UserError(uiText('가운데 여유가 너무 커서 남는 부분이 없습니다.'));
      // “보이는 대로” 기준: 왼쪽(또는 위)이 첫째
      let a = lr ? { x: 0, y: 0, width: first, height: v.H } : { x: 0, y: v.H - first, width: v.W, height: first };
      let b = lr ? { x: v.W - secondSize, y: 0, width: secondSize, height: v.H } : { x: 0, y: 0, width: v.W, height: secondSize };
      if (opts.order === 'second') [a, b] = [b, a];
      const second = dupPage(doc, page, i + 1);
      const ra = setBox(page, v, a), rb = setBox(second, v, b);
      splitAnnots(doc, page, second, ra, rb);
      if (i % 20 === 0) progress(1 - i / pages.length);
    }
    progress(1, uiText('저장 중'));
    return { name: baseName(files[0].name) + uiText('_반으로.pdf'), bytes: await savePdf(doc) };
  },
};
export default def;
