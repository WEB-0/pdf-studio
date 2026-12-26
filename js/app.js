import { english, uiText } from './lang.js';
// 홈 화면, 주소(#/도구) 이동, 도구 화면 틀
import { SITE, CATEGORIES, TOOLS, DEFAULT_FAVORITES, getTool, moduleOf } from './registry.js';
import { h, fill, icon, toast } from './core/dom.js';
import { toolArt } from './core/tool-art.js';
import { mountRail } from './rail.js';
import { renderHome, resetHome } from './home.js';
import { mountSimpleTool } from './core/ui.js';
import { describeError } from './core/files.js';
import { installMotion } from './core/motion.js';

const app = document.getElementById('app');
const catOf = id => CATEGORIES.find(c => c.id === id);

// ── 브라우저에 기억해 두는 것(즐겨찾기·최근 사용) ───────────────────────
const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem('ps:' + k)); return v ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('ps:' + k, JSON.stringify(v)); } catch { /* 저장 못 해도 동작에는 지장 없음 */ } },
};
function readFavorites() {
  const ids = store.get('fav', null);
  return Array.isArray(ids) ? ids : [...DEFAULT_FAVORITES];
}
let favs = readFavorites();
let refreshFavorites;
window.addEventListener('storage', event => {
  if (event.key !== 'ps:fav' && event.key !== null) return;
  if (event.storageArea !== localStorage) return;
  favs = readFavorites();
  refreshFavorites?.();
});
const isFav = id => favs.includes(id);
function toggleFav(id) {
  favs = isFav(id) ? favs.filter(x => x !== id) : [...favs, id];
  store.set('fav', favs);
}
function pushRecent(id) {
  const saved = store.get('recent', []);
  const r = [id, ...(Array.isArray(saved) ? saved : []).filter(x => x !== id)].slice(0, 8);
  store.set('recent', r);
}

// ── 이동 ───────────────────────────────────────────────────────────────
let cleanups = [];
let pendingFiles = null;   // 다른 도구에서 넘겨받은 파일
const scrollPositions = new Map();
let view = '';

function go(id, files) {
  pendingFiles = files && files.length ? files : null;
  if (location.hash === '#/' + id) route(); else location.hash = '#/' + id;
}

function route() {
  cleanups.forEach(fn => { try { fn(); } catch (e) { console.warn(e); } });
  cleanups = [];
  const id = decodeURIComponent(location.hash.replace(/^#\/?/, '').split('?')[0]);
  const tool = id && getTool(id);
  const isTool = !!(tool && !tool.href);
  const category = id.startsWith('tools/') && catOf(id.slice(6));
  const directory = category || ['tools', 'favorites', 'recent', 'school'].includes(id);
  const nextView = isTool ? 'tool' : directory ? id : 'home';
  if (view && view !== 'tool') scrollPositions.set(view, window.scrollY);
  view = nextView;
  document.body.classList.toggle('on-tool', isTool);
  const title = rail.select(isTool ? 'tools/' + tool.cat : view, tool);
  const finder = document.getElementById('finder');
  fill(finder);
  if (isTool) renderTool(tool);
  else {
    document.title = view === 'home' ? SITE.name + ' — ' + SITE.tagline : title + ' — ' + SITE.name;
    refreshFavorites = renderHome(app, view, {
      isFav, toggleFav, go, category, title, finder, recent: store.get('recent', []), store,
    });
    window.scrollTo({ top: scrollPositions.get(view) || 0, behavior: 'instant' });
  }
}

// ── 도구 화면 ──────────────────────────────────────────────────────────
async function renderTool(tool) {
  document.title = `${tool.title} — ${SITE.name}`;
  pushRecent(tool.id);
  const c = catOf(tool.cat);
  const root = h('div', { class: 'tool-body' }, h('div', { class: 'tool-loading' }, h('div', { class: 'spinner' }), uiText('도구를 불러오는 중…')));
  refreshFavorites = () => {
    star.classList.toggle('on', isFav(tool.id));
    star.setAttribute('aria-pressed', String(isFav(tool.id)));
  };
  const star = h('button', {
    class: 'btn btn-sm fav-btn' + (isFav(tool.id) ? ' on' : ''), 'aria-pressed': String(isFav(tool.id)),
    onclick: () => { toggleFav(tool.id); refreshFavorites(); toast(isFav(tool.id) ? uiText('즐겨찾기에 넣었습니다.') : uiText('즐겨찾기에서 뺐습니다.'), 'ok', 1600); },
  }, icon('star'), uiText('즐겨찾기'));
  const helpBox = h('div', { id: 'tool-help', class: 'help-box', hidden: true });
  const helpBtn = h('button', { class: 'btn btn-sm', hidden: true, 'aria-controls': 'tool-help', 'aria-expanded': 'false', onclick: () => {
    helpBox.hidden = !helpBox.hidden;
    helpBtn.setAttribute('aria-expanded', String(!helpBox.hidden));
  } }, icon('help'), uiText('사용법'));
  const related = TOOLS.filter(t => (t.cat === tool.cat || t.also?.includes(tool.cat)) && t.id !== tool.id).slice(0, 8);

  fill(app,
    h('div', { class: 'tool-page hue-' + c.hue },
      h('nav', { class: 'crumbs' }, h('a', { href: '#/tools' }, icon('arrowL'), uiText('전체 도구')), h('span', null, c.title)),
      h('header', { class: 'tool-head' },
        h('span', { class: 'card-icon lg' }, toolArt(tool.icon)),
        h('div', { class: 'tool-head-text' }, h('h1', null, tool.title), h('p', null, tool.desc)),
        h('div', { class: 'tool-head-actions' }, helpBtn, star)),
      helpBox,
      root,
      h('div', { class: 'privacy-note' }, icon('lock'), h('span', null, uiText('파일은 서버로 전송되지 않습니다. 이 브라우저 안에서만 처리됩니다.'))),
      related.length ? h('section', { class: 'related' }, h('h2', null, uiText`‘${c.title}’의 다른 도구`),
        h('div', { class: 'related-list' }, related.map(t => h('a', { class: 'chip', href: t.href || '#/' + t.id }, t.title)))) : null));
  window.scrollTo({ top: 0, behavior: 'instant' });

  const myCleanups = cleanups;
  const ctx = {
    id: tool.id,
    info: tool,
    preset: tool.preset || {},
    initialFiles: pendingFiles,
    tool: getTool,
    go,
    toast,
    onCleanup: fn => myCleanups.push(fn),
    done() {},
  };
  pendingFiles = null;

  let def;
  try {
    def = (await import(moduleOf(tool))).default;
  } catch (e) {
    console.error(e);
    if (myCleanups !== cleanups) return;
    fill(root, h('div', { class: 'panel empty' }, h('h3', null, uiText('이 도구를 불러오지 못했습니다')),
      h('p', null, uiText('인터넷 연결을 확인한 뒤 새로 고침 해 주세요.')), h('p', { class: 'muted small' }, String(e.message || e))));
    return;
  }
  if (myCleanups !== cleanups) return;   // 불러오는 사이에 다른 화면으로 이동함
  const url = new URL(location.href);
  if (tool.id === 'merge' && url.searchParams.get('demo') === 'orbit' && !ctx.initialFiles) {
    url.searchParams.delete('demo');
    history.replaceState(history.state, '', url);
    try {
      ctx.initialFiles = await (await import('./sample.js')).sampleFiles();
    } catch {
      if (myCleanups === cleanups) toast(english ? 'Sample unavailable. Choose your own files below.' : '예시를 열 수 없습니다. 파일을 직접 선택하세요.', 'warn');
    }
    if (myCleanups !== cleanups) return;
  }
  if (def.help && def.help.length) {
    helpBtn.hidden = false;
    fill(helpBox, h('ol', null, def.help.map(s => h('li', null, s))));
  }
  fill(root);
  try {
    if (typeof def.mount === 'function') await def.mount(root, ctx);
    else mountSimpleTool(root, def, ctx);
  } catch (e) {
    console.error(e);
    fill(root, h('div', { class: 'panel empty' }, h('h3', null, uiText('도구를 여는 중에 문제가 생겼습니다')), h('p', null, describeError(e))));
  }
}

// ── 시작 ───────────────────────────────────────────────────────────────
document.querySelector('.skip-link').addEventListener('click', event => {
  event.preventDefault();
  app.focus();
});
document.getElementById('brand').addEventListener('click', () => {
  resetHome();
  scrollPositions.set('home', 0);
  if (view === 'home') {
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (location.hash === '#/') route();
  }
});
const language = document.getElementById('language');
if (english) {
  document.documentElement.lang = 'en';
  document.querySelector('meta[name=description]').content = 'Work with Hangul documents, PDFs and images in your browser. No file uploads or sign-up.';
  document.querySelector('.skip-link').textContent = 'Skip to content';
  document.querySelector('#brand').setAttribute('aria-label', 'PDF Studio home');
  document.querySelector('.top-nav').setAttribute('aria-label', 'Main navigation');
  document.querySelector('.foot-brand').lastChild.nodeValue = ' PDF Studio';
  document.querySelector('#credit').textContent = 'Yeouido Middle School · 김가현';
  language.textContent = '한국어';
  language.lang = 'ko';
} else {
  document.querySelector('#about').textContent = '소개';
  document.querySelector('#about').lang = 'ko';
}
const rail = mountRail();
language.onclick = () => {
  if ((view === 'tool' || document.querySelector('.start-row')) && !confirm(english
    ? 'Switching languages clears your selection and unsaved work. Continue?'
    : '언어를 바꾸면 선택한 파일과 저장하지 않은 작업이 사라집니다. 계속할까요?')) return;
  const next = english ? 'ko' : 'en';
  try { localStorage.setItem('ps:language', next); } catch { /* explicit link still works */ }
  const url = new URL(location.href);
  url.searchParams.set('lang', next);
  location.assign(url);
};
window.addEventListener('hashchange', route);
// “/” 를 누르면 검색 칸으로
window.addEventListener('keydown', e => {
  if (document.querySelector('dialog:modal')) return;
  if (view === 'home' && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'o') {
    e.preventDefault();
    const search = document.querySelector('.search-inp');
    if (search?.value) { search.value = ''; search.dispatchEvent(new Event('input')); }
    document.querySelector('.studio-hero input')?.click();
    return;
  }
  if (e.key !== '/' || e.ctrlKey || e.metaKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) return;
  const inp = document.querySelector('.search-inp');
  if (inp) { e.preventDefault(); inp.focus(); }
});
installMotion();
// 창에 파일을 떨어뜨렸을 때 브라우저가 그 파일을 열어 버리지 않게
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => e.preventDefault());
route();

// 개발·점검용 도우미 (주소 끝에 ?dev 를 붙이거나 내 컴퓨터에서 열었을 때만)
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) || /[?&]dev\b/.test(location.search)) {
  import('./dev.js').then(m => m.install({ go }));
}
