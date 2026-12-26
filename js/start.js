import { english, uiText } from './lang.js';
import { h, icon, fill } from './core/dom.js';
import { extOf, fmtBytes } from './core/files.js';
import { actionsFor, kindOf, pickAccept } from './core/file-actions.js';
import { getTool } from './registry.js';
import { toolArt } from './core/tool-art.js';

// File objects stay in this view until the user selects a tool or leaves home.
export function startPanel(go) {
  let files = [];
  const input = h('input', {
    type: 'file', multiple: true, hidden: true, accept: pickAccept,
    onchange() { add(input.files); input.value = ''; },
  });
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const pick = h('button', { class: 'hero-cta', type: 'button', onclick: () => input.click() },
    icon('plus'), uiText('파일 선택'), h('kbd', null, mac ? '⌘ O' : 'Ctrl O'));
  const intro = h('div', { class: 'hero-intro' },
    h('div', { class: 'sheets', 'aria-hidden': 'true' },
      h('span', null, icon('hwp')), h('span', null, icon('badge:PDF')), h('span', null, icon('image'))),
    h('h1', null, uiText('파일을 여기에 놓으세요')),
    h('p', null, uiText('한글(HWP·HWPX), PDF, 이미지, Word, Excel')),
    pick, h('small', { class: 'local-note' }, icon('lock'), uiText('내 기기에서 파일 처리')));
  const workspace = h('div', { class: 'start-work', hidden: true });
  const panel = h('section', {
    class: 'studio-hero',
    ondragover(e) {
      if (!e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      panel.classList.add('drag-in');
    },
    ondragleave(e) { if (!panel.contains(e.relatedTarget)) panel.classList.remove('drag-in'); },
    ondrop(e) {
      e.preventDefault();
      panel.classList.remove('drag-in');
      add(e.dataTransfer.files);
    },
  }, input, intro, workspace);

  function add(list) {
    if (!list?.length) return;
    files.push(...list);
    paint();
  }

  function paint(removed) {
    intro.hidden = !!files.length;
    workspace.hidden = !files.length;
    if (!files.length) {
      fill(workspace);
      pick.focus();
      return;
    }
    const count = english ? (files.length === 1 ? '1 file' : files.length + ' files') : '파일 ' + files.length + '개';
    const heading = h('h1', { tabIndex: -1 }, count, h('small', null, fmtBytes(files.reduce((n, f) => n + f.size, 0))));
    const rows = files.map((file, i) => {
      const kind = kindOf(file);
      const remove = h('button', { type: 'button', 'aria-label': file.name + uiText(' 빼기'),
        onclick() { files.splice(i, 1); paint(i); } }, icon('close'));
      return h('li', { class: 'start-row', dataset: { kind } },
        h('b', null, kind ? extOf(file.name).slice(0, 5).toUpperCase() || kind : '?'),
        h('span', { title: file.name }, file.name), h('small', null, kind ? fmtBytes(file.size) : uiText('지원 안 됨')), remove);
    });
    const choices = actionsFor(files).map(getTool);
    const advice = files.some(file => !kindOf(file))
      ? uiText('지원하지 않는 파일을 빼면 가능한 작업이 표시됩니다.')
      : uiText('Word, Excel, 텍스트 문서는 한 번에 하나씩 열어 주세요.');
    fill(workspace,
      h('div', { class: 'start-selection' },
        h('div', { class: 'start-top' }, heading,
          h('button', { class: 'text-button', type: 'button', onclick: () => { files = []; paint(); } }, uiText('모두 비우기'))),
        h('ul', null, rows),
        h('button', { class: 'start-add', type: 'button', onclick: () => input.click() }, icon('plus'), uiText('파일 더 넣기'))),
      h('div', { class: 'start-choices' }, h('h2', null, uiText('어떤 작업을 할까요?')),
        choices.length ? h('div', { class: 'start-grid' }, choices.map(tool =>
          h('button', { type: 'button', dataset: { tool: tool.id }, title: tool.desc, onclick: () => go(tool.id, files.slice()) },
            toolArt(tool.icon), tool.title, icon('arrowR', 'start-arrow'))))
          : h('p', { role: 'status' }, icon('info'), advice)));
    if (removed != null) rows[Math.min(removed, rows.length - 1)].querySelector('button').focus();
    else heading.focus({ preventScroll: true });
  }
  return panel;
}
