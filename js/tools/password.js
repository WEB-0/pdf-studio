import { uiText } from '../lang.js';
// 암호 만들기 — 무작위 암호와 외우기 쉬운 단어 암호. 모두 이 브라우저 안에서만 만들어집니다.
import { h, fill, icon, toast } from '../core/dom.js';
import { optionsForm } from '../core/ui.js';

const SETS = {
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', lower: 'abcdefghijklmnopqrstuvwxyz',
  digit: '0123456789', symbol: '!@#$%^&*-_=+?',
};
const CONFUSING = /[0Oo1lI]/g;
const WORDS = ('apple river stone cloud green happy music paper light water bread chair table house mouse horse tiger eagle ocean field ' +
  'forest garden window bridge candle pencil school teacher friend summer winter spring autumn monday sunday morning evening night ' +
  'star moon sun rain snow wind storm beach island hill valley lake pond road path gate door wall roof floor room desk book page word ' +
  'story song dance game sport ball team goal race jump walk swim climb read write draw paint build cook bake plant grow seed leaf tree ' +
  'flower rose lily daisy grass fruit lemon melon grape peach berry mango banana orange carrot potato tomato onion pepper salt sugar honey ' +
  'milk tea juice soup rice bean corn egg fish bird duck goose swan robin whale shark crab frog bear wolf fox deer rabbit sheep goat ' +
  'puppy kitten panda koala zebra camel lion monkey snail spider bee ant train plane boat ship car bike bus truck wheel engine rocket ' +
  'planet earth mars comet space robot camera phone radio clock watch ring coin key lock box bag cup bowl plate spoon fork knife lamp ' +
  'mirror pillow blanket shirt jacket shoe sock hat scarf glove button pocket ribbon silver gold copper iron glass wood cotton silk ' +
  'blue red yellow purple pink white black brown gray bright quiet gentle brave clever kind proud calm quick small large round square ' +
  'north south east west city town village market park museum library castle tower temple harbor farm cabin tent circle arrow line dot').split(' ');

/** 0 이상 n 미만의 고른 무작위 정수(나머지 편향 없이) */
function randInt(n) {
  const buf = new Uint32Array(1), max = Math.floor(0x100000000 / n) * n;
  do crypto.getRandomValues(buf); while (buf[0] >= max);
  return buf[0] % n;
}
const pick = s => s[randInt(s.length)];

function makeRandom(o) {
  const sets = Object.keys(SETS).filter(k => o[k]).map(k => (o.clear ? SETS[k].replace(CONFUSING, '') : SETS[k]));
  if (!sets.length) return { text: '', bits: 0 };
  const all = sets.join('');
  const chars = sets.map(pick);                              // 고른 종류마다 한 글자씩은 꼭 넣습니다
  while (chars.length < o.len) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) { const j = randInt(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  return { text: chars.slice(0, o.len).join(''), bits: o.len * Math.log2(all.length) };
}

function makeWords(o) {
  const ws = Array.from({ length: o.count }, () => pick(WORDS));
  if (o.cap) ws[0] = ws[0][0].toUpperCase() + ws[0].slice(1);
  const num = o.num ? String(10 + randInt(90)) : '';
  return { text: ws.join('-') + (num ? '-' + num : ''), bits: o.count * Math.log2(WORDS.length) + (num ? Math.log2(90) : 0) };
}

const grade = bits => (bits < 40 ? [uiText('약함'), 1] : bits < 60 ? [uiText('보통'), 2] : bits < 80 ? [uiText('강함'), 3] : [uiText('매우 강함'), 4]);

/** 암호 한 칸: 큰 글씨 + 강도 + 복사·다시 만들기 */
function card(title, make, fields) {
  const out = h('output', { class: 'op-pw-out', 'aria-live': 'polite' });
  const meter = h('div', { class: 'op-meter' }, h('i'), h('i'), h('i'), h('i'));
  const label = h('span', { class: 'op-meter-lab' });
  let cur = '';
  const form = optionsForm(fields, {}, () => renew());
  function renew() {
    const r = make(form.values);
    cur = r.text;
    out.textContent = cur || uiText('글자 종류를 하나 이상 켜 주세요');
    out.classList.toggle('empty', !cur);
    const [name, lv] = cur ? grade(r.bits) : ['', 0];
    meter.dataset.lv = lv;
    label.textContent = name;
  }
  const copy = async () => {
    if (!cur) return;
    try { await navigator.clipboard.writeText(cur); toast(uiText('암호를 복사했습니다.'), 'ok', 1600); }
    catch { const s = getSelection(); s.selectAllChildren(out); document.execCommand('copy'); toast(uiText('암호를 복사했습니다.'), 'ok', 1600); }
  };
  renew();
  return h('div', { class: 'panel op-pw' },
    h('div', { class: 'panel-h' }, title),
    out,
    h('div', { class: 'row op-pw-bar' }, meter, label, h('span', { class: 'grow' }),
      h('button', { class: 'btn', onclick: renew }, icon('rotate'), uiText('다시 만들기')),
      h('button', { class: 'btn btn-primary', onclick: copy }, icon('copy'), uiText('복사'))),
    form.el);
}

export default {
  help: [
    uiText('길이와 글자 종류를 고르면 암호가 바로 만들어집니다.'),
    uiText('‘복사’를 눌러 필요한 곳에 붙여 넣습니다. 마음에 들지 않으면 ‘다시 만들기’를 누르세요.'),
    uiText('암호는 파일과 다른 경로(전화·문자)로 알려 주는 것이 안전합니다.'),
  ],
  mount(root, ctx) {
    const next = ctx.tool && ctx.tool('protect');
    fill(root, h('div', { class: 'op-pw-grid' },
      card(uiText('무작위 암호'), makeRandom, [
        { id: 'len', type: 'range', label: uiText('길이'), min: 8, max: 32, step: 1, default: 14, unit: uiText('자') },
        { id: 'upper', type: 'check', label: uiText('대문자 (A–Z)'), default: true },
        { id: 'lower', type: 'check', label: uiText('소문자 (a–z)'), default: true },
        { id: 'digit', type: 'check', label: uiText('숫자 (0–9)'), default: true },
        { id: 'symbol', type: 'check', label: uiText('기호 (!@#$…)'), default: true },
        { id: 'clear', type: 'check', label: uiText('헷갈리는 글자 빼기'), hint: uiText('0·O·o·1·l·I 처럼 손으로 옮겨 적을 때 틀리기 쉬운 글자를 뺍니다.'), default: true },
      ]),
      card(uiText('외우기 쉬운 암호'), makeWords, [
        { id: 'count', type: 'seg', label: uiText('단어 수'), default: 4, choices: [[3, uiText('3개')], [4, uiText('4개')], [5, uiText('5개')]] },
        { id: 'num', type: 'check', label: uiText('끝에 숫자 붙이기'), default: true },
        { id: 'cap', type: 'check', label: uiText('첫 글자를 대문자로'), default: false },
        { type: 'note', label: uiText('쉬운 영어 단어를 무작위로 이은 암호입니다. 말로 불러 주거나 칠판에 적어 줄 때 편합니다. 중요한 계정에는 위의 무작위 암호를 쓰세요.') },
      ])),
    h('p', { class: 'note op-pw-foot' }, uiText('암호는 이 브라우저 안에서만 만들어지며 어디에도 저장되거나 전송되지 않습니다. 창을 닫으면 사라지니 필요한 곳에 바로 옮겨 적으세요. '),
      next ? h('button', { class: 'link', onclick: () => ctx.go('protect') }, uiText('PDF에 암호 걸러 가기')) : null));
  },
};
