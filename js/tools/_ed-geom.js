// 편집기: 화면(SVG)과 저장(PDF)이 똑같은 모양을 쓰도록 도형 계산을 한곳에 모았습니다.
// 좌표는 모두 “쪽이 보이는 모습” 기준의 pt, 왼쪽 위가 (0,0) 입니다.

export const LH = 1.35;                       // 글자 줄 높이(글자 크기의 배수)
export const r2 = v => Math.round(v * 100) / 100;

/** 점 목록 [x0,y0,x1,y1,…] → 부드러운 SVG 경로 문자열 */
export function pathOf(pts) {
  const n = pts.length >> 1;
  if (!n) return '';
  let d = `M ${r2(pts[0])} ${r2(pts[1])}`;
  if (n === 1) return d + ` L ${r2(pts[0] + 0.01)} ${r2(pts[1])}`;
  if (n === 2) return d + ` L ${r2(pts[2])} ${r2(pts[3])}`;
  for (let i = 1; i < n - 1; i++) {
    const mx = (pts[2 * i] + pts[2 * i + 2]) / 2, my = (pts[2 * i + 1] + pts[2 * i + 3]) / 2;
    d += ` Q ${r2(pts[2 * i])} ${r2(pts[2 * i + 1])} ${r2(mx)} ${r2(my)}`;
  }
  return d + ` L ${r2(pts[2 * n - 2])} ${r2(pts[2 * n - 1])}`;
}

/** 점을 솎아 냅니다(Ramer–Douglas–Peucker). */
export function simplify(pts, eps = 0.3) {
  const n = pts.length >> 1;
  if (n < 3) return pts.slice();
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const ax = pts[2 * a], ay = pts[2 * a + 1], dx = pts[2 * b] - ax, dy = pts[2 * b + 1] - ay;
    const len = Math.hypot(dx, dy) || 1e-9;
    let best = 0, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[2 * i] - ax) * dy - (pts[2 * i + 1] - ay) * dx) / len;
      if (d > best) { best = d; idx = i; }
    }
    if (idx > 0 && best > eps) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(r2(pts[2 * i]), r2(pts[2 * i + 1]));
  return out;
}

/** 점 목록을 감싸는 상자 */
export function boundsOf(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]);
    y0 = Math.min(y0, pts[i + 1]); y1 = Math.max(y1, pts[i + 1]);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** 화살표: 몸통 선의 끝점과 머리(세모) 경로 */
export function arrowParts(o) {
  const dx = o.x2 - o.x1, dy = o.y2 - o.y1, len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len;
  const hl = Math.min(len * 0.6, Math.max(7, o.width * 4.2)), hw = hl * 0.42;
  const bx = o.x2 - ux * hl, by = o.y2 - uy * hl;
  return {
    ex: bx + ux * 0.5, ey: by + uy * 0.5,
    head: `M ${r2(o.x2)} ${r2(o.y2)} L ${r2(bx - uy * hw)} ${r2(by + ux * hw)} L ${r2(bx + uy * hw)} ${r2(by - ux * hw)} Z`,
  };
}

/** ✓ ○ ✕ 표시의 선 굵기와 경로 */
export const markWidth = o => Math.max(0.9, Math.min(o.w, o.h) * 0.1);
export function markPath(o) {
  const X = f => r2(o.x + o.w * f), Y = f => r2(o.y + o.h * f);
  if (o.kind === 'check') return `M ${X(0.12)} ${Y(0.55)} L ${X(0.4)} ${Y(0.84)} L ${X(0.9)} ${Y(0.14)}`;
  if (o.kind === 'cross') return `M ${X(0.14)} ${Y(0.14)} L ${X(0.86)} ${Y(0.86)} M ${X(0.86)} ${Y(0.14)} L ${X(0.14)} ${Y(0.86)}`;
  return '';   // 동그라미는 타원으로 그립니다.
}
