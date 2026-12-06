// 도구 옵션에서 선택된 항목의 배경을 이동합니다.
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
}
