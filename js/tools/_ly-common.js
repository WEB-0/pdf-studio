// 배치 도구(모아 찍기·소책자·포스터·반으로 자르기·크기 바꾸기 등)가 함께 쓰는 도우미
import { h } from '../core/dom.js';
import { normOutputs } from '../core/files.js';
import { exportPages, PAPER, viewInfo, openDoc, renderPage, headPages } from '../core/pdf.js';

/** 용지 크기 [너비, 높이](pt). land 가 참이면 가로로 눕힙니다. */
export function paperSize(key, land = false) {
  const [a, b] = PAPER[key] || PAPER.A4;
  return land ? [b, a] : [a, b];
}

/**
 * 옵션의 쪽 범위(opts.pages)를 0부터 시작하는 번호 배열로 바꿉니다.
 * 미리 보기에서는 앞쪽 몇 쪽만 잘라 온 파일을 쓰므로, 범위가 그 밖이어도 오류 없이 앞쪽으로 대신합니다.
 * keepOrder: 적은 순서와 중복을 그대로 둘지(기본은 중복 없이 차례대로)
 */
export function selPages(opts, count, file, { keepOrder = false } = {}) {
  const total = opts._preview ? Math.max(count, (file && file._totalPages) || 0) : count;
  let idx = exportPages(opts.pages, total);
  if (!keepOrder) idx = [...new Set(idx)].sort((a, b) => a - b);
  if (opts._preview) {
    const got = idx.filter(i => i < count);
    idx = got.length ? got : Array.from({ length: Math.min(count, idx.length) }, (_, i) => i);
  }
  return idx;
}

/**
 * 다른 문서의 쪽들을 “그림처럼” 넣을 준비를 합니다. core 의 embedPages 와 결과 모양이 같아서
 * drawPageIn 에 그대로 넘길 수 있습니다. → [{ emb, rot, w, h, W, H }]
 *  - 한 번에 묶어서 넣으므로 글꼴·그림 같은 공통 자원이 쪽마다 되풀이되지 않습니다.
 *  - 내용이 없는 빈 쪽은 emb 가 null 입니다(그대로 저장하면 오류가 나기 때문).
 *  - 링크·입력 칸 같은 주석은 미리 떼어 냅니다(딸려 오는 다른 쪽까지 복사되는 것을 막음).
 * src 는 이 작업을 위해 새로 연 문서여야 합니다(내용을 조금 고칩니다).
 */
export async function embedAll(out, src, indices) {
  const { PDFName } = window.PDFLib;
  const pages = src.getPages();
  const info = indices.map(i => {
    const p = pages[i];
    for (const k of ['Annots', 'B', 'Thumb', 'Metadata', 'PieceInfo', 'AA', 'StructParents']) p.node.delete(PDFName.of(k));
    return { p, v: viewInfo(p), blank: !p.node.Contents() };
  });
  const real = info.filter(x => !x.blank);
  const embs = real.length
    ? await out.embedPages(real.map(x => x.p), real.map(({ v }) => ({ left: v.x, bottom: v.y, right: v.x + v.w, top: v.y + v.h })))
    : [];
  let k = 0;
  return info.map(({ v, blank }) => ({ emb: blank ? null : embs[k++], rot: v.rot, w: v.w, h: v.h, W: v.W, H: v.H }));
}

/**
 * 새로 만든 문서에서 어디에도 쓰이지 않는 개체를 지웁니다.
 * 쪽을 그림처럼 넣으면 원래 쪽의 내용이 한 벌 더 딸려 오는데, 그것을 걷어 내 용량을 줄입니다.
 */
export async function prune(doc) {
  const { PDFRef, PDFDict, PDFArray, PDFStream } = window.PDFLib;
  await doc.flush();
  const ctx = doc.context;
  const seen = new Set();
  const t = ctx.trailerInfo;
  const stack = [t.Root, t.Info, t.Encrypt, t.ID].filter(Boolean);
  while (stack.length) {
    const o = stack.pop();
    if (!o || seen.has(o)) continue;
    if (o instanceof PDFRef) { seen.add(o); stack.push(ctx.lookup(o)); }
    else if (o instanceof PDFDict) { seen.add(o); for (const [, v] of o.entries()) stack.push(v); }
    else if (o instanceof PDFArray) { seen.add(o); for (const v of o.asArray()) stack.push(v); }
    else if (o instanceof PDFStream) { seen.add(o); stack.push(o.dict); }
  }
  let removed = 0;
  for (const [ref] of ctx.enumerateIndirectObjects()) if (!seen.has(ref)) { ctx.delete(ref); removed++; }
  return removed;
}

/**
 * def.preview 로 쓰는 도우미: 앞의 head 쪽만 실제로 처리한 뒤, 결과의 여러 쪽을 나란히 보여 줍니다.
 *   pick(opts, 결과 쪽수) → 보여 줄 쪽 번호(1부터) 배열
 *   caption(순서, opts, 쪽 번호) → 쪽 아래에 적을 글자
 *   cls(opts) → 'col' 이면 위아래로 쌓습니다.
 */
export const previewOut = (getDef, { head = 2, pick = () => [1], caption, cls } = {}) => async ({ files, opts, ctx }) => {
  const small = head ? await headPages(files[0], head) : files[0];
  const out = normOutputs(await getDef().run({ files: [small, ...files.slice(1)], opts: { ...opts, _preview: true }, progress() {}, ctx }));
  return renderOut(out[0].blob, { pick: n => pick(opts, n), caption: caption && ((k, no) => caption(k, opts, no)), cls: cls ? cls(opts) : '' });
};

/** PDF 결과의 몇 쪽을 그려서 한 줄(또는 한 열)로 늘어놓은 요소를 만듭니다. */
export async function renderOut(blob, { pick = () => [1], caption, cls = '' } = {}) {
  const doc = await openDoc(blob);
  try {
    const nos = pick(doc.numPages).filter(n => n >= 1 && n <= doc.numPages);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const col = /\bcol\b/.test(cls);
    const box = h('div', { class: 'ly-pv ' + cls });
    for (let k = 0; k < nos.length; k++) {
      const c = await renderPage(doc, nos[k], { width: Math.round(560 * dpr / (col ? 1 : Math.min(nos.length, 2))) });
      const cap = caption ? caption(k, nos[k]) : null;
      box.append(h('figure', { class: 'ly-pv-item' }, c, cap ? h('figcaption', null, cap) : null));
    }
    return box;
  } finally { doc.destroy(); }
}

/** 원래 좌표 → “보이는 대로” 좌표(왼쪽 아래가 원점)로 옮기는 행렬 [a b c d e f]. core 의 inView 와 반대 방향입니다. */
export function userToView(v) {
  return {
    0: [1, 0, 0, 1, -v.x, -v.y],
    90: [0, -1, 1, 0, -v.y, v.x + v.w],
    180: [-1, 0, 0, -1, v.x + v.w, v.y + v.h],
    270: [0, 1, -1, 0, v.y + v.h, -v.x],
  }[v.rot] || [1, 0, 0, 1, -v.x, -v.y];
}

/** 숫자 옵션이 비었거나 이상할 때를 대비해 범위 안의 수로 맞춥니다. */
export const num = (v, lo, hi, dflt = lo) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};
