// 홈 화면, 주소(#/도구) 이동, 도구 화면 틀
import { SITE, CATEGORIES, TOOLS, SCENARIOS, DEFAULT_FAVORITES, getTool, moduleOf } from './registry.js';
import { h, fill, icon, toast } from './core/dom.js';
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
let homeScroll = 0;
let lastQuery = '';
let view = '';             // 지금 보고 있는 화면: 'home' | 'tool'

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
  if (view === 'home') homeScroll = window.scrollY;   // 홈으로 돌아올 때 보던 자리로
  view = isTool ? 'tool' : 'home';
  document.body.classList.toggle('on-tool', isTool);
  if (isTool) renderTool(tool);
  else renderHome();
}

// ── 홈 ─────────────────────────────────────────────────────────────────
const norm = s => String(s).toLowerCase().replace(/\s+/g, '');

function card(t, i = 0) {
  const c = catOf(t.cat);
  const star = h('button', {
    class: 'card-star' + (isFav(t.id) ? ' on' : ''), type: 'button',
    title: '즐겨찾기', 'aria-label': t.title + ' 즐겨찾기', 'aria-pressed': String(isFav(t.id)),
    onclick: e => { e.preventDefault(); e.stopPropagation(); toggleFav(t.id); renderHome(true, t.id); },
  }, icon('star'));
  return h('a', { class: 'card hue-' + c.hue, href: t.href || '#/' + t.id, dataset: { id: t.id }, style: `--i:${i}` },
    h('span', { class: 'card-icon' }, icon(t.icon)),
    h('span', { class: 'card-text' }, h('span', { class: 'card-title' }, t.title), h('span', { class: 'card-desc' }, t.desc)),
    star);
}

function brick(tone) {
  const c = tone === 'blue'
    ? ['#36b8ff', '#0795fa', '#2495fc', '#1976ec', '#2468e8', '#1b4fcc', '#38b9ff', '#0c9df8', '#1589ee', '#1168d8']
    : ['#ffffff', '#e9f0fc', '#e8effa', '#d5dfef', '#ced9ed', '#b9c8e0', '#ffffff', '#f0f5fe', '#e2eaf6', '#cfdbed'];
  const id = 'b' + Math.random().toString(36).slice(2, 7);
  const g = (n, a, b) => `<linearGradient id="${id}${n}" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
  const stud = (x, y) => `<ellipse cx="${x + 1}" cy="${y + 12}" rx="24" ry="13" fill="#164bb5" opacity=".08"/><path d="M${x - 21} ${y}v8a21 11 0 0 0 42 0v-8Z" fill="url(#${id}s)"/><ellipse cx="${x}" cy="${y}" rx="21" ry="11" fill="url(#${id}c)"/>`;
  return `<svg viewBox="0 0 260 235" fill="none" aria-hidden="true"><defs>${g('t', c[0], c[1])}${g('l', c[2], c[3])}${g('r', c[4], c[5])}${g('c', c[6], c[7])}${g('s', c[8], c[9])}</defs>` +
    `<path d="M16 84 130 145v80a20 20 0 0 1-10-3l-96-55a16 16 0 0 1-8-14Z" fill="url(#${id}l)"/>` +
    `<path d="m244 84-114 61v80a20 20 0 0 0 10-3l96-55a16 16 0 0 0 8-14Z" fill="url(#${id}r)"/>` +
    `<path d="m140 22 96 55q16 9 0 18l-96 55q-10 6-20 0L24 95q-16-9 0-18l96-55q10-6 20 0Z" fill="url(#${id}t)"/>` +
    stud(130, 52) + stud(79, 81) + stud(181, 81) + stud(130, 110) + '</svg>';
}

function renderHome(keepScroll = false, popId = null) {
  document.title = `${SITE.name} — ${SITE.tagline}`;
  const y = keepScroll ? window.scrollY : homeScroll;

  const results = h('div', { class: 'sections' });
  const search = h('input', {
    class: 'search-inp', type: 'search', placeholder: '어떤 작업을 할까요?  예) 합치기, 용량, 워터마크, HEIC',
    'aria-label': '도구 검색', autocomplete: 'off', value: lastQuery,
    oninput: () => { lastQuery = search.value; paint(); },
    onkeydown: e => { if (e.key === 'Enter') { const first = results.querySelector('a.card'); if (first) first.click(); } },
  });

  function paint() {
    const q = norm(search.value);
    if (q) {
      const hit = TOOLS.filter(t => norm(t.title + t.desc + (t.kw || '') + catOf(t.cat).title).includes(q));
      fill(results, h('section', { class: 'sec' },
        h('div', { class: 'sec-head' }, h('h3', null, `“${search.value.trim()}” 검색 결과`), h('span', { class: 'sec-desc' }, `${hit.length}개`)),
        hit.length ? h('div', { class: 'cards' }, hit.map(card))
          : h('div', { class: 'empty' }, '맞는 도구를 찾지 못했습니다. 다른 낱말로 찾아보세요.')));
      return;
    }
    const favTools = favs.map(getTool).filter(Boolean);
    fill(results,
      h('section', { class: 'sec' },
        h('div', { class: 'sec-head' }, h('h3', null, '학교에서 자주 하는 일')),
        h('div', { class: 'scenarios' }, SCENARIOS.filter(s => getTool(s.id)).map((s, i) =>
          h('a', { class: 'scenario', href: '#/' + s.id, style: `--i:${i}` }, h('span', null, s.text), icon('arrowR'))))),
      favTools.length ? h('section', { class: 'sec' },
        h('div', { class: 'sec-head' }, h('h3', null, '즐겨찾기'), h('span', { class: 'sec-desc' }, '카드의 ☆ 를 눌러 넣고 뺄 수 있어요')),
        h('div', { class: 'cards' }, favTools.map(card))) : null,
      CATEGORIES.map((c, n) => h('section', { class: 'sec', id: 'cat-' + c.id, style: `--s:${Math.min(n + 2, 5)}` },
        h('div', { class: 'sec-head' }, h('h3', null, c.title), h('span', { class: 'sec-desc' }, c.desc)),
        h('div', { class: 'cards' }, TOOLS.filter(t => t.cat === c.id).map(card)))));
  }

  fill(app,
    h('section', { class: 'hero' },
      h('div', { class: 'hero-text' },
        h('div', { class: 'hero-badge' }, h('i'), '파일이 서버로 전송되지 않아요'),
        h('h2', { 'aria-label': 'PDF·이미지, 내 마음대로' }, ['PDF·이미지,', '내', '마음대로'].map((w, i) =>
          [h('span', { class: 'w' + (i ? '' : ' dim'), style: `--i:${i}`, 'aria-hidden': 'true' }, w), ' '])),
        h('p', null, `합치기·나누기·변환·가리기까지 ${TOOLS.length}가지 도구. 설치도 가입도 없이, 파일은 내 컴퓨터 밖으로 나가지 않습니다.`),
        h('div', { class: 'search' }, icon('search'), search, h('kbd', { title: '/ 를 누르면 바로 찾기' }, '/')),
        h('nav', { class: 'cat-nav', 'aria-label': '분류' }, CATEGORIES.map(c =>
          h('button', { class: 'chip', onclick: () => { search.value = lastQuery = ''; paint(); document.getElementById('cat-' + c.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, c.title)))),
      h('div', { class: 'hero-art', 'aria-hidden': 'true', html: `<span class="halo"></span><span class="blk b3">${brick('blue')}</span><span class="blk b2">${brick('white')}</span><span class="blk b1">${brick('blue')}</span>` })),
    results,
    h('div', { class: 'privacy-note' }, icon('lock'), h('span', null, '모든 작업은 이 브라우저 안에서 처리됩니다. 파일은 서버로 전송되지 않습니다.')));
  paint();
  if (keepScroll) app.querySelectorAll('.card,.scenario,.sec,.hero *').forEach(n => { n.style.animation = 'none'; });
  if (popId) app.querySelectorAll(`.card[data-id="${popId}"] .card-star`).forEach(n => n.classList.add('pop'));
  requestAnimationFrame(() => window.scrollTo(0, y));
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
  const helpBox = h('div', { class: 'help-box', hidden: true });
  const helpBtn = h('button', { class: 'btn btn-sm', hidden: true, onclick: () => { helpBox.hidden = !helpBox.hidden; } }, icon('help'), '사용법');
  const related = TOOLS.filter(t => t.cat === tool.cat && t.id !== tool.id).slice(0, 8);

  fill(app,
    h('div', { class: 'tool-page hue-' + c.hue },
      h('nav', { class: 'crumbs' }, h('a', { href: '#/' }, icon('arrowL'), '모든 도구'), h('span', null, c.title)),
      h('header', { class: 'tool-head' },
        h('span', { class: 'card-icon lg' }, icon(tool.icon)),
        h('div', { class: 'tool-head-text' }, h('h2', null, tool.title), h('p', null, tool.desc)),
        h('div', { class: 'tool-head-actions' }, helpBtn, star)),
      helpBox,
      root,
      h('div', { class: 'privacy-note' }, icon('lock'), h('span', null, '파일은 서버로 전송되지 않습니다. 이 브라우저 안에서만 처리됩니다.')),
      related.length ? h('section', { class: 'related' }, h('h4', null, `‘${c.title}’의 다른 도구`),
        h('div', { class: 'related-list' }, related.map(t => h('a', { class: 'chip', href: t.href || '#/' + t.id }, t.title)))) : null));
  window.scrollTo(0, 0);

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
document.getElementById('brand').addEventListener('click', e => {
  e.preventDefault();
  lastQuery = '';
  homeScroll = 0;
  if (location.hash && location.hash !== '#/') location.hash = '#/'; else { route(); window.scrollTo(0, 0); }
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
