import { uiText } from '../lang.js';
// 편집기·가리기 공통: 쪽 썸네일 줄
import { h } from '../core/dom.js';
import { renderPage } from '../core/pdf.js';
import { queue } from '../core/ui.js';

/**
 * thumbStrip(doc, { onPick(n) }) → { el, setCurrent(n), setBadge(n, 글자|''), destroy() }
 * 보이는 썸네일만 차례로 그립니다.
 */
export function thumbStrip(doc, { onPick }) {
  let alive = true;
  const el = h('div', { class: 'ed-thumbs' });
  const items = [];
  const io = new IntersectionObserver(entries => {
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      io.unobserve(en.target);
      const n = +en.target.dataset.n;
      queue(async () => {
        if (!alive) return;
        try {
          const c = await renderPage(doc, n, { width: 150 });
          if (alive) items[n - 1].querySelector('.ed-th-img').replaceChildren(c);
        } catch { /* 썸네일은 없어도 됩니다 */ }
      });
    }
  }, { root: null, rootMargin: '200px' });
  for (let n = 1; n <= doc.numPages; n++) {
    const b = h('button', { class: 'ed-th', type: 'button', dataset: { n }, 'aria-label': uiText`${n}쪽`, onclick: () => onPick(n) },
      h('span', { class: 'ed-th-img' }), h('span', { class: 'ed-th-no' }, n), h('span', { class: 'ed-th-badge', hidden: true }));
    items.push(b);
    io.observe(b);
  }
  el.append(...items);
  return {
    el,
    setCurrent(n) {
      items.forEach((b, i) => b.classList.toggle('on', i === n - 1));
      const b = items[n - 1];
      if (!b) return;
      // 줄 안에서만 움직이게(화면 전체가 튀지 않도록)
      const r = b.getBoundingClientRect(), R = el.getBoundingClientRect();
      if (r.top < R.top || r.bottom > R.bottom) el.scrollTop += r.top - R.top - 20;
      if (r.left < R.left || r.right > R.right) el.scrollLeft += r.left - R.left - 20;
    },
    setBadge(n, text) {
      const s = items[n - 1] && items[n - 1].querySelector('.ed-th-badge');
      if (!s) return;
      s.hidden = !text && text !== 0;
      s.textContent = text === true ? '' : text;
      s.classList.toggle('dot', text === true);
    },
    destroy() { alive = false; io.disconnect(); },
  };
}
