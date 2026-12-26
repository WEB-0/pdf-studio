import { catalogMatcher, searchWords } from './search.js';
import { uiText } from './lang.js';
// 홈과 도구 목록은 같은 검색·분류 상태를 사용합니다.
import { CATEGORIES, TOOLS, SCENARIOS, getTool } from './registry.js';
import { h, fill, icon } from './core/dom.js';
import { toolArt } from './core/tool-art.js';
import { startPanel } from './start.js';

const queries = new Map();
const categoryOf = id => CATEGORIES.find(category => category.id === id);
const normalize = value => searchWords(value).join('');
const toolUrl = tool => tool.href || '#/' + tool.id;
const keywords = new Map(TOOLS.map(tool => {
  const scenario = SCENARIOS.find(item => item.id === tool.id);
  return [tool.id, normalize([tool.id.replaceAll('-', ' '), tool.title, tool.desc, tool.kw, categoryOf(tool.cat).title, scenario?.text].join(' '))];
}));

export function resetHome() { queries.clear(); }

export function renderHome(app, mode, { isFav, toggleFav, go, category, title, finder, recent, store }) {
  const landing = mode === 'home';
  const favorites = mode === 'favorites';
  const history = mode === 'recent';
  const school = mode === 'school';
  const start = landing ? startPanel(go) : null;
  const list = h('div', { class: 'tool-grid' });
  const label = h(landing ? 'h2' : 'h1');
  const count = h('small', { role: 'status' });
  const clear = history ? h('button', { class: 'text-button', type: 'button', onclick() {
    recent = [];
    store.set('recent', recent);
    paint();
  } }, uiText('목록 지우기')) : null;
  const search = h('input', {
    class: 'search-inp', type: 'search', autocomplete: 'off', value: queries.get(mode) || '',
    placeholder: favorites ? uiText('즐겨찾기에서 검색') : landing || mode === 'tools' ? uiText('도구 검색') : uiText('이 화면에서 검색'),
    'aria-label': uiText('도구 검색'),
    oninput() { queries.set(mode, search.value); paint(); },
    onkeydown(event) {
      if (event.key === 'Enter' && !event.isComposing) list.querySelector('.tool-link')?.click();
    },
  });
  finder.append(h('label', { class: 'tool-search' }, icon('search'), search, h('kbd', { 'aria-hidden': 'true' }, '/')));
  const views = h('div', { class: 'layout-toggle' },
    [['grid', uiText('격자 보기')], ['list', uiText('목록 보기')]].map(([id, name]) =>
      h('button', { type: 'button', title: name, 'aria-label': name, dataset: { id },
        onclick() { store.set('layout', id); layout(id); } }, icon(id))));
  function layout(id) {
    list.classList.toggle('as-list', id === 'list');
    for (const b of views.children) b.setAttribute('aria-pressed', String(b.dataset.id === id));
  }
  layout(store.get('layout', 'grid') === 'list' ? 'list' : 'grid');

  function tile(tool) {
    const mark = h('button', {
      type: 'button', class: 'save-tool', dataset: { tool: tool.id }, 'aria-label': tool.title + uiText(' 즐겨찾기'),
      title: uiText('즐겨찾기'), 'aria-pressed': String(isFav(tool.id)),
      onclick() { toggleFav(tool.id); refresh(); },
    }, icon('star'));
    const scenario = school && SCENARIOS.find(item => item.id === tool.id);
    return h('article', { class: 'tool-tile' },
      h('a', { class: 'tool-link', href: toolUrl(tool) },
        h('span', { class: 'card-icon' }, toolArt(tool.icon)),
        h('span', { class: 'tile-text' }, h('strong', null, tool.title), h('small', null, scenario ? scenario.text : tool.desc))),
      mark);
  }

  function paint() {
    const query = search.value.trim();
    const matches = catalogMatcher(query);
    // Searching the workspace includes every tool without losing a pending selection.
    const pinned = favorites || (landing && !query);
    const options = history ? (Array.isArray(recent) ? recent : []).map(getTool).filter(Boolean)
      : school ? SCENARIOS.map(s => getTool(s.id)).filter(Boolean) : TOOLS;
    const hit = options.filter(tool => (!pinned || isFav(tool.id))
      && (!category || tool.cat === category.id || tool.also?.includes(category.id))
      && matches(keywords.get(tool.id)));
    label.textContent = query ? uiText('검색 결과') : pinned ? uiText('즐겨찾기') : title;
    count.textContent = hit.length;
    if (clear) clear.hidden = !options.length;
    if (start) start.hidden = !!query && !start.querySelector('.start-row');
    let empty;
    if (!hit.length) {
      const noSaved = pinned && !TOOLS.some(tool => isFav(tool.id));
      const noneRecent = history && !options.length;
      empty = h('div', { class: 'catalog-empty' }, icon(noSaved ? 'star' : noneRecent ? 'history' : 'search'),
        h('strong', null, noSaved ? uiText('아직 즐겨찾기가 비어 있어요') : noneRecent ? uiText('최근 사용한 도구가 없습니다.') : uiText('조건에 맞는 도구가 없어요')),
        noSaved || noneRecent ? h('a', { class: 'text-button', href: '#/tools' }, noSaved ? uiText('전체 도구에서 별을 눌러 추가하기') : uiText('전체 도구'), icon('arrowR'))
          : h('button', { class: 'text-button', type: 'button', onclick() {
            search.value = ''; queries.delete(mode); paint(); search.focus();
          } }, uiText('검색과 분류 초기화'), icon('arrowR')));
    }
    fill(list, hit.map(tile), empty);
  }
  function refresh() {
    const active = document.activeElement;
    const focused = list.contains(active);
    const tile = active.closest('.tool-tile');
    const id = tile?.querySelector('.save-tool')?.dataset.tool;
    const index = [...list.children].indexOf(tile);
    paint();
    if (focused) {
      const marks = [...list.querySelectorAll('.save-tool')];
      const mark = marks.find(b => b.dataset.tool === id) || marks[Math.min(index, marks.length - 1)];
      const next = active.matches('.tool-link') ? mark?.parentElement.querySelector('.tool-link') : mark;
      (next || search).focus({ preventScroll: true });
    }
  }
  paint();
  fill(app, start, h('section', { class: 'catalog' },
    h('div', { class: 'catalog-heading' }, label, count, clear, views), list));
  return refresh;
}
