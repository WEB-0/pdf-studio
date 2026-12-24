import { catalogMatcher, searchWords } from './search.js';
import { english, uiText } from './lang.js';
// 홈과 도구 목록은 같은 검색·분류 상태를 사용합니다.
import { CATEGORIES, TOOLS, SCENARIOS, getTool } from './registry.js';
import { h, fill, icon } from './core/dom.js';
import { toolArt } from './core/tool-art.js';
import { inkScene } from './ink-scene.js';

const library = { category: '', query: '' };
const saved = { category: '', query: '' };
let expanded = false;
const categoryOf = id => CATEGORIES.find(category => category.id === id);
const normalize = value => searchWords(value).join('');
const toolUrl = tool => tool.href || '#/' + tool.id;
const keywords = new Map(TOOLS.map(tool => {
  const scenario = SCENARIOS.find(item => item.id === tool.id);
  return [tool.id, normalize([tool.id.replaceAll('-', ' '), tool.title, tool.desc, tool.kw, categoryOf(tool.cat).title, scenario?.text].join(' '))];
}));

function hero() {
  return h('section', { class: 'studio-hero' },
    h('div', { class: 'hero-copy' },
      h('h1', null, uiText('교실을 위한'), h('br'), h('span', null, uiText('PDF·이미지')), uiText(' 작업실')),
      h('p', null, uiText('학습지를 한 권으로 묶고, 사진 속 이름표를 가리세요.'), h('br'), uiText('수업 준비에 필요한 ') + TOOLS.length + uiText('가지 도구를 한곳에 모았습니다.')),
      h('div', { class: 'hero-actions' },
        h('a', { class: 'hero-cta', href: '#/tools' }, uiText('도구 둘러보기'), icon('arrowR')),
        h('span', { class: 'local-note' }, icon('shield'), uiText('내 기기에서 파일 처리')))),
    inkScene());
}

function shortcuts() {
  const scenarios = SCENARIOS.filter(item => getTool(item.id));
  const tiles = scenarios.slice(0, 4).map(({ id, text }, i) => {
    const tool = getTool(id);
    return h('a', { class: 'shortcut tone-' + i, href: toolUrl(tool) },
      h('div', { class: 'shortcut-top' }, h('span', { class: 'shortcut-icon' }, toolArt(tool.icon)), icon('arrowUpRight', 'open-arrow')),
      h('strong', null, tool.title), h('span', { class: 'shortcut-desc' }, text));
  });
  const more = h('div', { class: 'more-shortcuts', id: 'more-shortcuts', hidden: !expanded },
    scenarios.slice(4).map(({ id, text }) => h('a', { href: toolUrl(getTool(id)) }, text, icon('arrowUpRight'))));
  const toggle = h('button', { class: 'text-button', type: 'button', 'aria-controls': more.id,
    onclick() { expanded = !expanded; more.hidden = !expanded; updateLabel(); } });
  function updateLabel() {
    toggle.setAttribute('aria-expanded', String(expanded));
    fill(toggle, expanded ? uiText('접기') : uiText('모두 보기'), icon(expanded ? 'up' : 'down'));
  }
  updateLabel();
  return h('section', { class: 'shortcuts' },
    h('div', { class: 'section-heading' }, h('h2', null, uiText('학교에서 자주 하는 일')), scenarios.length > 4 ? toggle : null),
    h('div', { class: 'shortcut-grid' }, tiles), more);
}

export function resetHome() {
  library.category = library.query = '';
  expanded = false;
}

export function renderHome(app, mode, { isFav, toggleFav }) {
  const landing = mode === 'home';
  const favorites = mode === 'favorites';
  const state = favorites ? saved : library;
  const list = h('div', { class: 'tool-grid' });
  const summary = h('p', { class: 'catalog-count', role: 'status' });
  const filters = h('div', { class: 'filter-list', role: 'group', 'aria-label': uiText('도구 분류') });
  const options = [{ id: '', title: uiText('전체') }, ...CATEGORIES];
  const selector = h('select', { class: 'mobile-filter inp', 'aria-label': uiText('도구 분류'),
    onchange() { chooseCategory(selector.value); } },
    options.map(({ id, title }) => h('option', { value: id }, title)));
  const search = h('input', {
    class: 'search-inp', type: 'search', placeholder: favorites ? uiText('즐겨찾기에서 검색') : uiText('도구 검색  ·  합치기, 도장, HEIC'),
    'aria-label': uiText('도구 검색'), value: state.query, autocomplete: 'off',
    oninput() { state.query = search.value; paint(); },
    onkeydown(event) {
      if (event.key === 'Enter' && !event.isComposing) list.querySelector('.tool-link')?.click();
    },
  });

  function chooseCategory(id) {
    state.category = id;
    selector.value = id;
    for (const button of filters.children) button.setAttribute('aria-pressed', String(button.dataset.id === id));
    paint();
  }

  function tile(tool) {
    const mark = h('button', {
      type: 'button', class: 'save-tool', dataset: { tool: tool.id }, 'aria-label': tool.title + uiText(' 즐겨찾기'),
      title: uiText('즐겨찾기'), 'aria-pressed': String(isFav(tool.id)),
      onclick() {
        toggleFav(tool.id);
        if (favorites) {
          const index = [...list.children].indexOf(mark.parentElement);
          paint();
          const next = list.children[Math.min(index, list.children.length - 1)]?.querySelector('.save-tool');
          (next || search).focus({ preventScroll: true });
        } else {
          mark.setAttribute('aria-pressed', String(isFav(tool.id)));
        }
      },
    }, icon('star'));
    return h('article', { class: 'tool-tile hue-' + categoryOf(tool.cat).hue },
      h('a', { class: 'tool-link', href: toolUrl(tool) },
        h('span', { class: 'card-icon' }, toolArt(tool.icon)),
        h('span', { class: 'tile-text' }, h('strong', null, tool.title), h('small', null, tool.desc))),
      mark);
  }

  function paint() {
    const query = state.query.trim();
    const matches = catalogMatcher(query);
    const hit = TOOLS.filter(tool => (!favorites || isFav(tool.id)) && (!state.category || tool.cat === state.category) && matches(keywords.get(tool.id)));
    const label = state.category ? categoryOf(state.category).title : favorites ? uiText('즐겨찾기') : uiText('전체');
    summary.textContent = (query ? uiText('검색 결과') : label) + ' · ' + hit.length + (english && hit.length === 1 ? ' tool' : uiText('개'));
    let empty;
    if (!hit.length) {
      const noSaved = favorites && !TOOLS.some(tool => isFav(tool.id));
      empty = h('div', { class: 'catalog-empty' }, icon(noSaved ? 'star' : 'search'),
        h('strong', null, noSaved ? uiText('아직 즐겨찾기가 비어 있어요') : uiText('조건에 맞는 도구가 없어요')),
        noSaved ? h('a', { class: 'text-button', href: '#/tools' }, uiText('전체 도구에서 별을 눌러 추가하기'), icon('arrowR'))
          : h('button', { class: 'text-button', type: 'button', onclick() {
            state.query = search.value = ''; chooseCategory(''); search.focus();
          } }, uiText('검색과 분류 초기화'), icon('arrowR')));
    }
    fill(list, hit.map(tile), empty);
  }

  for (const { id, title } of options) {
    filters.append(h('button', { class: 'filter', type: 'button', dataset: { id }, onclick: () => chooseCategory(id) }, title));
  }
  chooseCategory(state.category);
  const title = favorites ? uiText('즐겨찾기') : uiText('전체 도구');
  const heading = h(landing ? 'h2' : 'h1', null, title);
  const directory = h('section', { class: 'catalog', 'aria-label': title },
    h('div', { class: 'section-heading catalog-heading' }, heading,
      h('label', { class: 'tool-search' }, icon('search'), search, h('kbd', { 'aria-hidden': 'true' }, '/'))),
    h('div', { class: 'catalog-controls' }, filters, selector, summary), list);
  fill(app, landing ? hero() : null, landing ? shortcuts() : null, directory);
  return () => {
    if (!favorites) {
      for (const mark of list.querySelectorAll('.save-tool')) {
        mark.setAttribute('aria-pressed', String(isFav(mark.dataset.tool)));
      }
      return;
    }
    const active = document.activeElement;
    const focused = list.contains(active);
    const id = active.closest('.tool-tile')?.querySelector('.save-tool')?.dataset.tool;
    paint();
    if (focused) {
      const tile = [...list.querySelectorAll('.save-tool')].find(mark => mark.dataset.tool === id);
      const target = active.matches('.tool-link') ? tile?.parentElement.querySelector('.tool-link') : tile;
      (target || search).focus({ preventScroll: true });
    }
  };
}
