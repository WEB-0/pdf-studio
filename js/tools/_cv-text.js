// PDF 글자 조각을 “보이는 그대로의 좌표”(왼쪽 위가 0,0 · 단위 pt)로 읽는 공통 함수
// pdf-to-docx, pdf-to-xlsx 가 함께 씁니다.

/**
 * 한 쪽의 글자 조각들. 쪽이 돌아가 있어도(/Rotate) 화면에 보이는 방향으로 맞춥니다.
 * → { items: [{ str, x, x1, y, size, trail, vertical }], width, height }   (PDF에 적힌 순서 그대로)
 *    x~x1: 가로 범위, y: 글자 밑줄(baseline)의 세로 위치(아래로 갈수록 커짐), size: 글자 크기
 *    trail: 조각 뒤에 빈칸이 있었는지
 */
export async function pageItems(page) {
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const T = window.pdfjsLib.Util.transform;
  const items = [];
  for (const it of tc.items) {
    if (!('str' in it)) continue;
    if (!it.str || !it.str.trim()) {
      // 빈칸만 있는 조각: 바로 앞 조각 뒤에 빈칸이 있었다는 표시만 남깁니다.
      if (it.str && items.length) items[items.length - 1].trail = true;
      continue;
    }
    const m = T(vp.transform, it.transform);
    const size = Math.hypot(m[2], m[3]) || it.height || 10;
    const ang = Math.atan2(m[1], m[0]);
    const str = it.str;
    // 앞뒤 빈칸만큼 가로 범위를 줄입니다(빈칸 너비는 글자 크기의 0.3배쯤으로 어림).
    const lead = str.length - str.trimStart().length, trail = str.length - str.trimEnd().length;
    const w = Math.max(0, (it.width || 0) * Math.cos(ang));
    let x = m[4] + Math.min(w, lead * size * 0.3);
    let x1 = m[4] + w - Math.min(w, trail * size * 0.3);
    if (x1 < x) x1 = x;
    items.push({ str: str.trim(), x, x1, y: m[5], size, trail: trail > 0, vertical: Math.abs(Math.sin(ang)) > 0.7 });
  }
  return { items, width: vp.width, height: vp.height };
}

/** 같은 높이에 있는 조각을 한 행으로 묶습니다(위에서 아래로, 왼쪽에서 오른쪽으로 정렬). */
export function groupRows(items) {
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const rows = [];
  for (const it of sorted) {
    const r = rows[rows.length - 1];
    if (r && Math.abs(it.y - r.y) <= Math.max(2, Math.min(it.size, r.size) * 0.45)) {
      r.items.push(it);
      r.y += (it.y - r.y) / r.items.length;
      r.size = Math.max(r.size, it.size);
    } else rows.push({ y: it.y, size: it.size, items: [it] });
  }
  for (const r of rows) {
    r.items.sort((a, b) => a.x - b.x);
    r.x0 = r.items[0].x;
    r.x1 = Math.max(...r.items.map(i => i.x1));
  }
  return rows;
}

/** 나란한 조각들을 한 문자열로 잇습니다. 틈이 벌어져 있으면 빈칸을 넣습니다. */
export function joinItems(list, wideGap = null) {
  let s = '', last = null;
  for (const it of list) {
    if (last) {
      const gap = it.x - last.x1, em = Math.min(it.size, last.size);
      if (wideGap && gap > em * 2.5) s += wideGap;
      else if (gap > em * 0.18 && !/\s$/.test(s)) s += ' ';
    }
    s += it.str;
    last = it;
  }
  return s;
}

export const median = arr => {
  if (!arr.length) return 0;
  const a = [...arr].sort((x, y) => x - y);
  return a[a.length >> 1];
};
