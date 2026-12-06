// 화면 움직임: 미끄러지는 선택 표시, 마우스를 따라오는 빛, 따라다니는 강조 배경.
// 도구 코드는 이 파일을 몰라도 됩니다. 문서 전체를 지켜보다가 알아서 붙습니다.

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

/** .seg 안에서 선택된 단추 뒤로 흰 판이 미끄러져 갑니다. */
function syncSeg(seg, instant) {
  const on = seg.querySelector(':scope > .seg-b.on');
  let pill = seg.querySelector(':scope > .seg-pill');
  if (!on || !on.offsetWidth) { pill?.remove(); seg.classList.remove('has-pill'); return; }
  if (!pill) { pill = document.createElement('span'); pill.className = 'seg-pill'; seg.prepend(pill); instant = true; }
  if (instant) pill.style.transition = 'none';
  pill.style.width = on.offsetWidth + 'px';
  pill.style.height = on.offsetHeight + 'px';
  pill.style.transform = `translate(${on.offsetLeft}px,${on.offsetTop}px)`;
  seg.classList.add('has-pill');
  if (instant) requestAnimationFrame(() => { pill.style.transition = ''; });
}

function scanSegs(root, instant) {
  if (root.nodeType !== 1) return;
  if (root.matches?.('.seg')) syncSeg(root, instant);
  root.querySelectorAll?.('.seg').forEach(s => syncSeg(s, instant));
}

/** 마우스가 올라간 항목 뒤로 배경이 따라다닙니다(분류 단추 줄). */
function hoverHighlight(e) {
  const nav = e.target.closest?.('.cat-nav');
  if (!nav) return;
  const item = e.target.closest('.chip');
  let pill = nav.querySelector(':scope > .hl-pill');
  if (!pill) { pill = document.createElement('span'); pill.className = 'hl-pill'; nav.prepend(pill); }
  if (!item) return;
  const first = pill.style.opacity !== '1';
  if (first) pill.style.transition = 'opacity .2s';
  pill.style.width = item.offsetWidth + 'px';
  pill.style.height = item.offsetHeight + 'px';
  pill.style.transform = `translate(${item.offsetLeft}px,${item.offsetTop}px)`;
  pill.style.opacity = '1';
  if (first) requestAnimationFrame(() => { pill.style.transition = ''; });
}

export function installMotion() {
  if (reduce) return;

  // 선택 표시: 새로 생긴 .seg, 바뀐 .on 을 따라갑니다.
  let queued = new Set(), raf = 0;
  const flush = () => { raf = 0; const list = [...queued]; queued = new Set(); list.forEach(s => s.isConnected && syncSeg(s)); };
  new MutationObserver(muts => {
    for (const m of muts) {
      if (m.type === 'childList') m.addedNodes.forEach(n => requestAnimationFrame(() => scanSegs(n, true)));
      else if (m.target.classList?.contains('seg-b')) { const s = m.target.closest('.seg'); if (s) queued.add(s); }
    }
    if (queued.size && !raf) raf = requestAnimationFrame(flush);
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden'] });
  addEventListener('resize', () => scanSegs(document.body, true));
  document.fonts?.ready.then(() => scanSegs(document.body, true));

  // 카드 위의 빛
  document.addEventListener('pointermove', e => {
    const card = e.target.closest?.('.card');
    if (!card) return;
    const r = card.getBoundingClientRect();
    card.style.setProperty('--mx', e.clientX - r.left + 'px');
    card.style.setProperty('--my', e.clientY - r.top + 'px');
  }, { passive: true });

  // 따라다니는 강조 배경
  document.addEventListener('pointerover', hoverHighlight, { passive: true });
  document.addEventListener('pointerout', e => {
    const nav = e.target.closest?.('.cat-nav');
    if (nav && !nav.contains(e.relatedTarget)) { const p = nav.querySelector(':scope > .hl-pill'); if (p) p.style.opacity = '0'; }
  }, { passive: true });

  // 내려가면 위쪽 막대에 선이 생깁니다.
  const top = document.querySelector('.top');
  const onScroll = () => top?.classList.toggle('scrolled', scrollY > 8);
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();
}
