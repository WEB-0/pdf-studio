import { uiText } from './lang.js';
import { h, icon, fill } from './core/dom.js';
import { CATEGORIES, TOOLS } from './registry.js';

export function mountRail() {
  const panel = document.getElementById('rail');
  const toggle = document.getElementById('toggle-rail');
  const nav = panel.querySelector('nav');
  const compact = matchMedia('(max-width: 1020px)');
  const links = new Map();
  let collapsed = false;

  function add(id, glyph, title, count) {
    const link = h('a', { href: id === 'home' ? '#/' : '#/' + id },
      icon(glyph), title, count ? h('small', null, count) : null);
    links.set(id, { link, title });
    nav.append(link);
  }
  add('home', 'tray', uiText('작업 공간'));
  add('tools', 'grid', uiText('전체 도구'), TOOLS.length);
  add('favorites', 'star', uiText('즐겨찾기'));
  add('recent', 'history', uiText('최근 사용'));
  add('school', 'book', uiText('학교 업무'));
  nav.append(h('h2', null, uiText('도구 분류')));
  const glyphs = { organize: 'layers', edit: 'edit', security: 'lock', optimize: 'compress',
    hangul: 'hwp', 'to-pdf': 'download', 'from-pdf': 'upload', image: 'image', make: 'pen' };
  for (const id of ['hangul', 'organize', 'edit', 'to-pdf', 'from-pdf', 'image', 'security', 'optimize', 'make']) {
    const group = CATEGORIES.find(c => c.id === id);
    const title = id === 'organize' ? uiText('PDF 정리') : id === 'edit' ? uiText('PDF 편집') : group.title;
    add('tools/' + id, glyphs[id], title);
  }
  document.getElementById('language').prepend(icon('globe'));
  document.getElementById('about').prepend(icon('info'));
  toggle.append(icon('sidebar'));
  toggle.setAttribute('aria-label', uiText('사이드바 열기/닫기'));
  function sync() {
    document.body.classList.toggle('with-rail', !compact.matches && panel.open);
    toggle.setAttribute('aria-expanded', String(panel.open));
  }
  function layout() {
    if (panel.open) panel.close();
    // Opening a non-modal sidebar must not steal focus from the workspace.
    if (!compact.matches && !collapsed) panel.open = true;
    sync();
  }
  toggle.onclick = () => {
    if (compact.matches) { panel.showModal(); sync(); }
    else { collapsed = !collapsed; layout(); toggle.focus(); }
  };
  compact.addEventListener('change', layout);
  panel.addEventListener('close', sync);
  panel.addEventListener('click', event => {
    if (compact.matches && (event.target.closest('a') || event.clientX >= panel.getBoundingClientRect().right)) panel.close();
  });
  layout();

  return {
    select(id, tool) {
      if (compact.matches) panel.close();
      for (const [key, { link }] of links) {
        if (key === id) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      }
      const title = links.get(id).title;
      const heading = document.getElementById('view-name');
      if (tool) {
        fill(heading, h('a', { href: '#/tools' }, uiText('전체 도구')), h('span', { 'aria-hidden': 'true' }, '/'),
          h('a', { href: '#/' + id }, title));
      } else heading.textContent = title;
      return title;
    },
  };
}
