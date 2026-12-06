// 홈 화면, 주소(#/도구) 이동, 도구 화면 틀
import { SITE, CATEGORIES, TOOLS, DEFAULT_FAVORITES, getTool, moduleOf } from './registry.js';
import { h, fill, icon, toast } from './core/dom.js';
import { toolArt } from './core/tool-art.js';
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
let favs = store.get('fav', null) || [...DEFAULT_FAVORITES];
const isFav = id => favs.includes(id);
function toggleFav(id) {
  favs = isFav(id) ? favs.filter(x => x !== id) : [...favs, id];
  store.set('fav', favs);
}
function pushRecent(id) {
  const r = [id, ...store.get('recent', []).filter(x => x !== id)].slice(0, 8);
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
  const nextView = isTool ? 'tool' : ['tools', 'favorites'].includes(id) ? id : 'home';
  if (view && view !== 'tool') scrollPositions.set(view, window.scrollY);
  view = nextView;
  document.body.classList.toggle('on-tool', isTool);
  document.querySelectorAll('.top-nav a').forEach(link => {
    if (link.hash === '#/' + id) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  if (isTool) renderTool(tool);
  else {
    document.title = view === 'favorites' ? '즐겨찾기 — ' + SITE.name : SITE.name + ' — ' + SITE.tagline;
    renderHome(app, view, { isFav, toggleFav });
    window.scrollTo({ top: scrollPositions.get(view) || 0, behavior: 'instant' });
  }
}

// ── 도구 화면 ──────────────────────────────────────────────────────────
async function renderTool(tool) {
  document.title = `${tool.title} — ${SITE.name}`;
  pushRecent(tool.id);
  const c = catOf(tool.cat);
  const root = h('div', { class: 'tool-body' }, h('div', { class: 'tool-loading' }, h('div', { class: 'spinner' }), '도구를 불러오는 중…'));
  const star = h('button', {
    class: 'btn btn-sm fav-btn' + (isFav(tool.id) ? ' on' : ''), 'aria-pressed': String(isFav(tool.id)),
    onclick: () => { toggleFav(tool.id); star.classList.toggle('on', isFav(tool.id)); star.setAttribute('aria-pressed', String(isFav(tool.id))); toast(isFav(tool.id) ? '즐겨찾기에 넣었습니다.' : '즐겨찾기에서 뺐습니다.', 'ok', 1600); },
  }, icon('star'), '즐겨찾기');
  const helpBox = h('div', { id: 'tool-help', class: 'help-box', hidden: true });
  const helpBtn = h('button', { class: 'btn btn-sm', hidden: true, 'aria-controls': 'tool-help', 'aria-expanded': 'false', onclick: () => {
    helpBox.hidden = !helpBox.hidden;
    helpBtn.setAttribute('aria-expanded', String(!helpBox.hidden));
  } }, icon('help'), '사용법');
  const related = TOOLS.filter(t => t.cat === tool.cat && t.id !== tool.id).slice(0, 8);

  fill(app,
    h('div', { class: 'tool-page hue-' + c.hue },
      h('nav', { class: 'crumbs' }, h('a', { href: '#/tools' }, icon('arrowL'), '전체 도구'), h('span', null, c.title)),
      h('header', { class: 'tool-head' },
        h('span', { class: 'card-icon lg' }, toolArt(tool.icon)),
        h('div', { class: 'tool-head-text' }, h('h1', null, tool.title), h('p', null, tool.desc)),
        h('div', { class: 'tool-head-actions' }, helpBtn, star)),
      helpBox,
      root,
      h('div', { class: 'privacy-note' }, icon('lock'), h('span', null, '파일은 서버로 전송되지 않습니다. 이 브라우저 안에서만 처리됩니다.')),
      related.length ? h('section', { class: 'related' }, h('h2', null, `‘${c.title}’의 다른 도구`),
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
    fill(root, h('div', { class: 'panel empty' }, h('h3', null, '이 도구를 불러오지 못했습니다'),
      h('p', null, '인터넷 연결을 확인한 뒤 새로 고침 해 주세요.'), h('p', { class: 'muted small' }, String(e.message || e))));
    return;
  }
  if (myCleanups !== cleanups) return;   // 불러오는 사이에 다른 화면으로 이동함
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
    fill(root, h('div', { class: 'panel empty' }, h('h3', null, '도구를 여는 중에 문제가 생겼습니다'), h('p', null, describeError(e))));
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
document.getElementById('brand-name').textContent = SITE.name;
window.addEventListener('hashchange', route);
// “/” 를 누르면 검색 칸으로
window.addEventListener('keydown', e => {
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
