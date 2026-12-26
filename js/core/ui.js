import { uiText } from '../lang.js';
import { actionsFor } from './file-actions.js';
// 도구 화면의 공통 부품: 파일 놓는 곳 · 옵션 양식 · 진행 표시 · 결과 · 쪽 고르기
// 그리고 대부분의 도구가 쓰는 “파일 넣기 → 옵션 → 실행 → 내려받기” 기본 화면(mountSimpleTool)
import { h, fill, icon, toast, debounce } from './dom.js';
import {
  ACCEPT, fmtBytes, filterAccept, isPdfFile, isImageFile, describeError, normOutputs,
  download, zipOutputs, toFile, extOf, baseName, outputNames, UserError,
} from './files.js';
import { openDoc, renderPage, headPages } from './pdf.js';
import { fileToCanvas } from './image.js';

// ── 한 번에 하나씩 처리하는 줄(썸네일을 한꺼번에 그리면 느려지므로) ──────
let chain = Promise.resolve();
export const queue = fn => (chain = chain.then(fn, fn));

// ── 파일 놓는 곳 ───────────────────────────────────────────────────────
/** dropzone({ accept, multiple, title, hint, onFiles, compact }) → 요소 */
export function dropzone({ accept = '', multiple = false, title = uiText('파일 선택'), hint, onFiles, compact = false }) {
  const input = h('input', {
    type: 'file', accept, multiple, hidden: true,
    onchange: () => { const fs = [...input.files]; input.value = ''; if (fs.length) onFiles(fs); },
  });
  const el = h('div', {
    class: 'dropzone' + (compact ? ' compact' : ''), tabIndex: 0, role: 'button',
    onclick: () => input.click(),
    onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } },
    ondragover: e => { e.preventDefault(); el.classList.add('over'); },
    ondragleave: () => el.classList.remove('over'),
    ondrop: e => {
      e.preventDefault(); e.stopPropagation();
      el.classList.remove('over');
      const fs = filterAccept([...e.dataTransfer.files], accept);
      if (!fs.length) return toast(uiText('이 도구에서 쓸 수 없는 파일 형식입니다.'), 'warn');
      onFiles(multiple ? fs : fs.slice(0, 1));
    },
  }, input, icon(compact ? 'plus' : 'upload', 'dz-icon'),
    h('div', { class: 'dz-title' }, title),
    compact ? null : h('div', { class: 'dz-hint' }, hint || uiText('여기로 끌어다 놓거나 눌러서 고르세요')),
    compact ? null : h('span', { class: 'dz-pick' }, uiText('파일 선택'), icon('plus')));
  return el;
}

// ── 옵션 양식 ──────────────────────────────────────────────────────────
/**
 * fields 로 옵션 양식을 만듭니다. → { el, values, set(id, v), refresh() }
 * field: { id, label, type, default, hint, showIf(values) }
 *  type 'select'  choices: [[값, 이름], …]
 *       'seg'     choices: [[값, 이름], …]   (나란한 단추)
 *       'number'  min max step unit
 *       'range'   min max step unit fmt(v)
 *       'text' | 'textarea'  placeholder
 *       'check'   (켜고 끄기)
 *       'color'
 *       'pages'   쪽 범위 글상자(비우면 전체)
 *       'file'    보조 파일 하나(accept)
 *       'pos'     3×3 위치(tl tc tr ml mc mr bl bc br)  only: 허용할 값 배열
 *       'heading' | 'note'  (설명용, id 없음)
 */
export function optionsForm(fields, initial = {}, onChange = () => {}) {
  const values = {};
  const items = [];
  const el = h('div', { class: 'form' });
  const refresh = () => { for (const it of items) it.row.hidden = !!(it.f.showIf && !it.f.showIf(values)); };
  const changed = id => { refresh(); onChange(values, id); };
  for (const f of fields) {
    if (f.id) values[f.id] = initial[f.id] !== undefined ? initial[f.id] : f.default !== undefined ? f.default : fallback(f);
    const it = buildField(f, values, changed);
    items.push(it);
    el.append(it.row);
  }
  refresh();
  return {
    el, values, refresh,
    set(id, v) { values[id] = v; const it = items.find(i => i.f.id === id); if (it && it.sync) it.sync(v); changed(id); },
  };
}

function fallback(f) {
  switch (f.type) {
    case 'check': return false;
    case 'number': case 'range': return f.min ?? 0;
    case 'select': case 'seg': return f.choices[0][0];
    case 'color': return '#000000';
    case 'file': return null;
    case 'pos': return 'bc';
    default: return '';
  }
}

const POS = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'];
const POS_NAME = { tl: uiText('왼쪽 위'), tc: uiText('위 가운데'), tr: uiText('오른쪽 위'), ml: uiText('왼쪽 가운데'), mc: uiText('정가운데'), mr: uiText('오른쪽 가운데'), bl: uiText('왼쪽 아래'), bc: uiText('아래 가운데'), br: uiText('오른쪽 아래') };

function buildField(f, values, changed) {
  const set = v => { values[f.id] = v; changed(f.id); };
  if (f.type === 'heading') return { f, row: h('div', { class: 'form-h' }, f.label) };
  if (f.type === 'note') return { f, row: h('p', { class: 'note' + (f.warn ? ' warn' : '') }, f.label) };

  let ctrl, sync = () => {}, valEl = null;
  const v0 = values[f.id];
  switch (f.type) {
    case 'select': {
      const pick = s => (f.choices.find(c => String(c[0]) === s) || f.choices[0])[0];
      ctrl = h('select', { class: 'inp', onchange: () => set(pick(ctrl.value)) }, f.choices.map(([v, l]) => h('option', { value: String(v) }, l)));
      ctrl.value = String(v0);
      sync = v => { ctrl.value = String(v); };
      break;
    }
    case 'seg': {
      const btns = f.choices.map(([v, l]) => h('button', { type: 'button', class: 'seg-b', onclick: () => { sync(v); set(v); } }, l));
      ctrl = h('div', { class: 'seg', role: 'group' }, btns);
      sync = v => btns.forEach((b, i) => b.classList.toggle('on', f.choices[i][0] === v));
      sync(v0);
      break;
    }
    case 'number': {
      const inp = h('input', {
        class: 'inp', type: 'number', min: f.min, max: f.max, step: f.step ?? 1, value: v0,
        oninput: () => { const n = parseFloat(inp.value); if (!isNaN(n)) set(n); },
      });
      ctrl = f.unit ? h('div', { class: 'inp-unit' }, inp, h('span', null, f.unit)) : inp;
      sync = v => { inp.value = v; };
      break;
    }
    case 'range': {
      const fmt = f.fmt || (v => v + (f.unit || ''));
      valEl = h('span', { class: 'val' }, fmt(v0));
      ctrl = h('input', { type: 'range', min: f.min ?? 0, max: f.max ?? 100, step: f.step ?? 1, value: v0, oninput: () => { const n = parseFloat(ctrl.value); valEl.textContent = fmt(n); set(n); } });
      sync = v => { ctrl.value = v; valEl.textContent = fmt(v); };
      break;
    }
    case 'textarea':
      ctrl = h('textarea', { class: 'inp', rows: f.rows || 3, placeholder: f.placeholder || '', oninput: () => set(ctrl.value) });
      ctrl.value = v0;
      sync = v => { ctrl.value = v; };
      break;
    case 'check': {
      const box = h('input', { type: 'checkbox', checked: !!v0, onchange: () => set(box.checked) });
      const row = h('label', { class: 'field field-check' }, box, h('span', { class: 'switch' }), h('span', { class: 'check-lab' }, f.label, f.hint ? h('small', null, f.hint) : null));
      return { f, row, sync: v => { box.checked = !!v; } };
    }
    case 'color': {
      const pick = h('input', { type: 'color', value: v0, oninput: () => { set(pick.value); mark(); } });
      const sw = (f.swatches || ['#000000', '#d92d20', '#2268e8', '#1e8e5a', '#8a94a6']).map(c =>
        h('button', { type: 'button', class: 'swatch', title: c, style: { background: c }, onclick: () => { pick.value = c; set(c); mark(); } }));
      const mark = () => sw.forEach(b => b.classList.toggle('on', b.title.toLowerCase() === String(values[f.id]).toLowerCase()));
      ctrl = h('div', { class: 'swatches' }, sw, pick);
      sync = v => { pick.value = v; mark(); };
      mark();
      break;
    }
    case 'pages':
      ctrl = h('input', { class: 'inp', type: 'text', value: v0, placeholder: f.placeholder || uiText('예: 1-3, 5, 8-'), autocomplete: 'off', spellcheck: false, oninput: () => set(ctrl.value) });
      if (f.hint === undefined) f = { ...f, hint: uiText('비워 두면 모든 쪽에 적용합니다. “홀수”, “짝수” 도 됩니다.') };
      sync = v => { ctrl.value = v; };
      break;
    case 'file': {
      const input = h('input', { type: 'file', accept: f.accept || '', hidden: true, onchange: () => { const file = input.files[0] || null; input.value = ''; if (file) { sync(file); set(file); } } });
      const name = h('span', { class: 'file-name' });
      const clear = h('button', { type: 'button', class: 'icon-btn sm', 'aria-label': uiText('지우기'), onclick: () => { sync(null); set(null); } }, icon('close'));
      ctrl = h('div', { class: 'file-pick' }, input, h('button', { type: 'button', class: 'btn btn-sm', onclick: () => input.click() }, f.button || uiText('파일 고르기')), name, clear);
      sync = v => { name.textContent = v ? v.name : uiText('선택한 파일 없음'); name.classList.toggle('muted', !v); clear.hidden = !v; };
      sync(v0);
      break;
    }
    case 'pos': {
      const btns = POS.map(p => h('button', { type: 'button', class: 'pos-b', title: POS_NAME[p], 'aria-label': POS_NAME[p], disabled: f.only && !f.only.includes(p), onclick: () => { sync(p); set(p); } }));
      ctrl = h('div', { class: 'posgrid' }, btns);
      sync = v => btns.forEach((b, i) => b.classList.toggle('on', POS[i] === v));
      sync(v0);
      break;
    }
    default:
      ctrl = h('input', { class: 'inp', type: 'text', value: v0, placeholder: f.placeholder || '', autocomplete: 'off', oninput: () => set(ctrl.value) });
      sync = v => { ctrl.value = v; };
  }
  const row = h('div', { class: 'field' },
    f.label ? h('div', { class: 'lab' }, h('span', null, f.label), valEl) : null,
    ctrl,
    f.hint ? h('p', { class: 'hint' }, f.hint) : null);
  return { f, row, sync };
}

// ── 진행 표시 ──────────────────────────────────────────────────────────
/** progressBox() → { el, set(비율 0~1 | null, 문구) } */
export function progressBox(message = uiText('처리하고 있어요…')) {
  const bar = h('div', { class: 'bar-fill' });
  const msg = h('div', { class: 'progress-msg' }, message);
  const pct = h('div', { class: 'progress-pct' });
  const el = h('div', { class: 'progress', role: 'status' },
    h('div', { class: 'spinner' }), msg, h('div', { class: 'bar' }, bar), pct,
    h('div', { class: 'progress-sub' }, uiText('파일은 이 컴퓨터 안에서만 처리됩니다.')));
  return {
    el,
    set(frac, text) {
      if (text) msg.textContent = text;
      const known = typeof frac === 'number' && isFinite(frac);
      bar.parentElement.classList.toggle('indet', !known);
      if (known) { const p = Math.round(Math.min(1, Math.max(0, frac)) * 100); bar.style.width = p + '%'; pct.textContent = p + '%'; } else pct.textContent = '';
    },
  };
}

/** root 의 내용을 진행 표시로 덮고 fn(progress) 을 실행합니다. 끝나면 원래대로. */
export async function withProgress(root, fn, message) {
  const p = progressBox(message);
  const cover = h('div', { class: 'cover' }, p.el);
  root.classList.add('has-cover');
  root.append(cover);
  p.set(null);
  try { return await fn((f, m) => p.set(f, m)); }
  finally { cover.remove(); root.classList.remove('has-cover'); }
}

// ── 파일 정보(썸네일·쪽 수) ────────────────────────────────────────────
const metaCache = new WeakMap();
/** 파일의 썸네일 요소와 정보 글자 요소. 내용은 나중에 채워집니다. → { thumb, info, pages, ready } */
export function fileMeta(file) {
  if (metaCache.has(file)) return metaCache.get(file);
  const pdf = isPdfFile(file), img = isImageFile(file);
  const m = {
    thumb: h('div', { class: 'fi-thumb' }, icon(pdf ? 'file' : img ? 'image' : 'doc')),
    info: h('span', { class: 'fi-meta' }, fmtBytes(file.size)),
    pages: null, error: null,
  };
  m.ready = queue(async () => {
    try {
      if (pdf) {
        const doc = await openDoc(file);
        try {
          m.pages = doc.numPages;
          m.info.textContent = uiText`${doc.numPages}쪽 · ${fmtBytes(file.size)}`;
          fill(m.thumb, await renderPage(doc, 1, { width: 120 }));
        } finally { doc.destroy(); }
      } else if (img) {
        const c = await fileToCanvas(file, { maxSide: 160 });
        if (c._orig) m.info.textContent = `${c._orig.width}×${c._orig.height} · ${fmtBytes(file.size)}`;
        fill(m.thumb, c);
      }
    } catch (e) {
      m.error = describeError(e);
      m.info.textContent = uiText('열 수 없는 파일');
      m.info.classList.add('err');
      m.info.title = m.error;
    }
  });
  metaCache.set(file, m);
  return m;
}

// ── 결과 화면 ──────────────────────────────────────────────────────────
/**
 * 결과 목록과 내려받기 단추.
 * resultView({ outputs, inputs, ctx, onBack, onReset, saving, note }) → 요소
 *  outputs: normOutputs() 를 거친 [{ name, blob, note?, text? }]
 *  saving: true 면 원본 대비 줄어든 용량을 보여 줍니다.
 */
export function resultView({ outputs, inputs = [], ctx, onBack, onReset, saving = false, note }) {
  const total = outputs.reduce((s, o) => s + o.blob.size, 0);
  const inTotal = inputs.reduce((s, f) => s + f.size, 0);
  let summary = outputs.length > 1 ? uiText`파일 ${outputs.length}개 · ${fmtBytes(total)}` : fmtBytes(total);
  if (saving && inTotal > 0) {
    const pct = Math.round((1 - total / inTotal) * 100);
    summary = `${fmtBytes(inTotal)} → ${fmtBytes(total)}` + (pct > 0 ? uiText` (${pct}% 줄었어요)` : pct < 0 ? uiText(' (더 줄일 수 없었어요)') : '');
  }
  const edits = outputs.map(o => baseName(o.name));
  const extLabels = outputs.map((o, i) => {
    const suffix = o.name.slice(edits[i].length);
    return suffix ? h('span', { class: 'ext' }, suffix) : null;
  });
  let names = outputNames(outputs);
  let picker;
  const hints = outputs.map(() => h('div', { class: 'name-hint', role: 'status' }));
  function rename(index, value) {
    edits[index] = value;
    const original = outputs[index].name;
    const extLabel = extLabels[index];
    if (extLabel) extLabel.hidden = value.trim() !== baseName(original) && extOf(value.trim()) === extOf(original);
    names = outputNames(outputs, edits);
    // 이름 하나를 바꾸면 다른 행의 중복 번호도 바뀔 수 있습니다.
    hints.forEach((hint, i) => {
      if (picker) picker.options[i + 1].textContent = names[i];
      const label = extLabels[i];
      const expected = edits[i] + (label && !label.hidden ? label.textContent : '');
      const message = names[i] === expected ? '' : uiText('저장할 이름 · ') + names[i];
      if (hint.textContent !== message) hint.textContent = message;
    });
  }
  const namedOutputs = () => outputs.map((o, i) => ({ ...o, name: names[i] }));
  const items = outputs.map((o, i) => {
    const file = toFile(o);
    const ext = extOf(o.name);
    const meta = (ext === 'pdf' || /^(jpe?g|png|webp|gif)$/.test(ext)) && outputs.length <= 40 ? fileMeta(file) : null;
    const nameInput = h('input', {
      class: 'inp name-inp', type: 'text', value: edits[i], spellcheck: false,
      'aria-label': outputs.length === 1 ? uiText('파일 이름') : uiText`${i + 1}번째 파일 이름`,
      oninput: () => rename(i, nameInput.value),
    });
    return h('div', { class: 'result-item' },
      meta ? meta.thumb : h('div', { class: 'fi-thumb' }, icon(ext === 'zip' ? 'files' : 'doc')),
      h('div', { class: 'result-main' },
        h('div', { class: 'name-row' }, nameInput, extLabels[i]),
        hints[i],
        h('div', { class: 'fi-meta' }, meta ? meta.info : fmtBytes(o.blob.size), o.note ? h('span', { class: 'o-note' }, ' · ' + o.note) : null),
        typeof o.text === 'string' ? textPreview(o.text) : null),
      h('button', { class: 'btn ' + (outputs.length === 1 ? 'btn-primary' : ''), onclick: () => download(o.blob, names[i]) }, icon('download'), outputs.length === 1 ? uiText('내려받기') : uiText('받기')));
  });

  const zipBtn = outputs.length > 1 ? h('button', {
    class: 'btn btn-primary btn-lg',
    onclick: async () => {
      zipBtn.disabled = true;
      try {
        const blob = await zipOutputs(namedOutputs());
        download(blob, baseName(inputs[0]?.name || uiText('결과')) + uiText('_결과.zip'));
      } catch (e) { toast(describeError(e), 'error'); }
      zipBtn.disabled = false;
    },
  }, icon('download'), uiText`모두 받기 (ZIP, ${outputs.length}개)`) : null;

  // 이 결과로 다른 도구 이어 하기
  let next = null;
  if (ctx && ctx.go) {
    const available = files => actionsFor(files).filter(id => id !== ctx.id && ctx.tool(id));
    const all = available(outputs);
    if (all.length || (outputs.length > 1 && outputs.some(o => available([o]).length))) {
      const buttons = h('div', { class: 'next-buttons' });
      function suggest() {
        const i = (picker?.selectedIndex || 0) - 1;
        const ids = i < 0 ? all : available([outputs[i]]);
        fill(buttons, ids.length ? ids.map(id => h('button', {
          class: 'chip', onclick() {
            const files = namedOutputs();
            ctx.go(id, (i < 0 ? files : [files[i]]).map(toFile));
          },
        }, ctx.tool(id).title)) : h('span', { role: 'status' },
          i < 0 ? uiText('이어서 작업할 파일 하나를 고르세요.') : uiText('이 형식에 맞는 다음 도구가 없습니다.')));
      }
      if (outputs.length > 1) {
        picker = h('select', { class: 'inp', 'aria-label': uiText('이어서 작업할 파일'), onchange: suggest },
          h('option', null, uiText('결과 전체')), names.map(name => h('option', null, name)));
      }
      suggest();
      next = h('div', { class: 'next' }, h('span', { class: 'next-lab' }, uiText('이 결과로 이어서')), picker, buttons);
    }
  }

  return h('div', { class: 'result' },
    h('div', { class: 'result-head' }, h('div', { class: 'ok-mark' }, icon('check')), h('div', null, h('h3', null, uiText('완료했습니다')), h('p', null, summary))),
    note ? h('p', { class: 'note' }, note) : null,
    zipBtn ? h('div', { class: 'result-all' }, zipBtn) : null,
    h('div', { class: 'result-list' }, items),
    h('div', { class: 'result-foot' },
      onBack ? h('button', { class: 'btn', onclick: onBack }, icon('arrowL'), uiText('옵션 바꿔 다시 하기')) : null,
      onReset ? h('button', { class: 'btn', onclick: onReset }, icon('plus'), uiText('새 파일로 시작')) : null),
    next);
}

/**
 * 직접 화면을 만드는 도구(mount)에서 결과를 보여 줄 때 씁니다. root 를 결과 화면으로 바꿉니다.
 *   showResult(root, { outputs: 결과|배열, inputs, ctx, onBack, onReset, saving, note })
 */
export function showResult(root, { outputs, ...rest }) {
  const out = normOutputs(outputs);
  fill(root, h('div', { class: 'panel' }, resultView({ outputs: out, ...rest })));
  return out;
}

function textPreview(text) {
  const ta = h('textarea', { class: 'inp text-preview', readOnly: true, rows: 8 });
  ta.value = text;
  return h('div', { class: 'text-out' }, ta,
    h('button', { class: 'btn btn-sm', onclick: async () => { try { await navigator.clipboard.writeText(text); toast(uiText('복사했습니다.'), 'ok'); } catch { ta.select(); document.execCommand('copy'); } } }, icon('copy'), uiText('전체 복사')));
}

// ── 기본 도구 화면 ─────────────────────────────────────────────────────
/**
 * “파일 넣기 → 옵션 → 실행 → 내려받기” 화면을 만듭니다.
 * def (도구 모듈의 export default):
 *   accept        받을 파일(기본 PDF)            multiple   여러 개 받기
 *   min           최소 파일 수(기본 1)           sortable   순서 바꾸기(기본: multiple 이면 켬)
 *   dropTitle, dropHint                         action     실행 단추 글자
 *   options       필드 배열 또는 (ctx) => 배열
 *   preview       async ({ files, opts, ctx }) => 캔버스|요소   (옵션을 바꿀 때마다 다시 그림)
 *   run           async ({ files, opts, progress, ctx }) => 결과 | 결과 배열   결과 = { name, blob | bytes | text }
 *   saving        true 면 결과에 줄어든 용량 표시  note       옵션 아래 안내문
 *   resultNote    결과 화면 안내문(문자열 또는 (outputs) => 문자열)
 */
export function mountSimpleTool(root, def, ctx) {
  const st = { files: [], running: false, seq: 0 };
  const accept = def.accept ?? ACCEPT.pdf;
  const multi = !!def.multiple;
  const sortable = def.sortable ?? multi;
  const fields = (typeof def.options === 'function' ? def.options(ctx) : def.options) || [];
  const form = optionsForm(fields, ctx.preset || {}, () => { updatePreview(); });

  const big = dropzone({ accept, multiple: multi, title: def.dropTitle || (multi ? uiText('파일을 여러 개 골라 주세요') : uiText('파일을 골라 주세요')), hint: def.dropHint, onFiles: addFiles });
  const listEl = h('div', { class: 'filelist' });
  const more = multi
    ? dropzone({ accept, multiple: true, title: uiText('파일 더 넣기'), onFiles: addFiles, compact: true })
    : dropzone({ accept, multiple: false, title: uiText('다른 파일로 바꾸기'), onFiles: addFiles, compact: true });
  const previewBox = def.preview ? h('div', { class: 'preview' }, h('div', { class: 'preview-cap' }, uiText('미리 보기')), h('div', { class: 'preview-stage' })) : null;
  const runBtn = h('button', { class: 'btn btn-primary btn-lg btn-block', onclick: run }, def.action || uiText('실행하기'));
  const side = h('aside', { class: 'work-side' },
    h('div', { class: 'panel' },
      fields.length ? h('div', { class: 'panel-h' }, uiText('옵션')) : null,
      form.el,
      def.note ? h('p', { class: 'note' }, def.note) : null,
      runBtn));
  const main = h('div', { class: 'work-main' }, h('div', { class: 'panel' }, listEl, more), previewBox);
  const work = h('div', { class: 'work' }, main, side);
  const stage = h('div', { class: 'simple' });
  root.append(stage);

  // 화면 어디에 놓아도 파일이 들어가게
  const onDragOver = e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); };
  const onDrop = e => {
    if (!e.dataTransfer || !e.dataTransfer.files.length || st.running) return;
    e.preventDefault();
    const fs = filterAccept([...e.dataTransfer.files], accept);
    if (fs.length) addFiles(fs); else toast(uiText('이 도구에서 쓸 수 없는 파일 형식입니다.'), 'warn');
  };
  const onPaste = e => {
    const fs = filterAccept([...(e.clipboardData?.files || [])], accept);
    if (fs.length && !st.running) { e.preventDefault(); addFiles(fs); }
  };
  root.addEventListener('dragover', onDragOver);
  root.addEventListener('drop', onDrop);
  document.addEventListener('paste', onPaste);
  ctx.onCleanup(() => document.removeEventListener('paste', onPaste));

  function addFiles(fs) {
    st.files = multi ? [...st.files, ...fs] : fs.slice(0, 1);
    showWork();
  }

  function renderList() {
    fill(listEl, st.files.map((file, i) => {
      const m = fileMeta(file);
      const move = d => { const j = i + d; if (j < 0 || j >= st.files.length) return; [st.files[i], st.files[j]] = [st.files[j], st.files[i]]; renderList(); updatePreview(); };
      const row = h('div', { class: 'fileitem', draggable: sortable && st.files.length > 1, dataset: { i } },
        sortable && st.files.length > 1 ? h('span', { class: 'fi-grip', title: uiText('끌어서 순서 바꾸기') }, icon('drag')) : null,
        sortable && st.files.length > 1 ? h('span', { class: 'fi-no' }, String(i + 1)) : null,
        m.thumb,
        h('div', { class: 'fi-main' }, h('div', { class: 'fi-name', title: file.name }, file.name), m.info),
        sortable && st.files.length > 1 ? h('div', { class: 'fi-move' },
          h('button', { class: 'icon-btn sm', 'aria-label': uiText('위로'), disabled: i === 0, onclick: () => move(-1) }, icon('up')),
          h('button', { class: 'icon-btn sm', 'aria-label': uiText('아래로'), disabled: i === st.files.length - 1, onclick: () => move(1) }, icon('down'))) : null,
        h('button', { class: 'icon-btn sm', 'aria-label': uiText('목록에서 빼기'), onclick: () => { st.files.splice(i, 1); st.files.length ? (renderList(), updatePreview()) : showEmpty(); } }, icon('close')));
      if (sortable) {
        row.addEventListener('dragstart', e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-idx', String(i)); row.classList.add('dragging'); });
        row.addEventListener('dragend', () => row.classList.remove('dragging'));
        row.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('text/x-idx')) { e.preventDefault(); row.classList.add('drop-to'); } });
        row.addEventListener('dragleave', () => row.classList.remove('drop-to'));
        row.addEventListener('drop', e => {
          const from = e.dataTransfer.getData('text/x-idx');
          row.classList.remove('drop-to');
          if (from === '') return;
          e.preventDefault(); e.stopPropagation();
          const [f] = st.files.splice(+from, 1);
          st.files.splice(i, 0, f);
          renderList(); updatePreview();
        });
      }
      return row;
    }));
    if (multi) {
      const pages = st.files.reduce((s, f) => s + (fileMeta(f).pages || 0), 0);
      listEl.prepend(h('div', { class: 'filelist-head' }, uiText`파일 ${st.files.length}개`,
        st.files.length > 1 && sortable ? h('span', { class: 'muted' }, uiText(' · 끌어서 순서를 바꿀 수 있어요')) : null,
        st.files.length > 1 ? h('button', { class: 'link', onclick: () => { st.files.sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true })); renderList(); updatePreview(); } }, uiText('이름순 정렬')) : null,
        h('button', { class: 'link', onclick: showEmpty }, uiText('모두 비우기'))));
      void pages;
    }
  }

  const updatePreview = debounce(async () => {
    if (!previewBox || !st.files.length) return;
    const my = ++st.seq;
    const stageEl = previewBox.querySelector('.preview-stage');
    previewBox.classList.add('loading');
    try {
      const out = await def.preview({ files: st.files, opts: { ...form.values }, ctx });
      if (my !== st.seq) return;
      fill(stageEl, out || h('div', { class: 'muted' }, uiText('미리 볼 내용이 없습니다.')));
    } catch (e) {
      if (my !== st.seq) return;
      fill(stageEl, h('div', { class: 'muted' }, describeError(e)));
    } finally { if (my === st.seq) previewBox.classList.remove('loading'); }
  }, 300);

  function showEmpty() { st.files = []; fill(stage, big); }
  function showWork() { fill(stage, work); renderList(); updatePreview(); }

  async function run() {
    if (st.running) return;
    const min = def.min ?? 1;
    if (st.files.length < min) return toast(uiText`파일을 ${min}개 이상 넣어 주세요.`, 'warn');
    const bad = st.files.find(f => fileMeta(f).error);
    if (bad) return toast(uiText`“${bad.name}” 파일을 열 수 없습니다. 목록에서 빼고 다시 해 주세요.`, 'warn');
    st.running = true;
    const p = progressBox();
    fill(stage, h('div', { class: 'panel' }, p.el));
    p.set(null);
    const inputs = [...st.files];
    try {
      const out = normOutputs(await def.run({ files: inputs, opts: { ...form.values }, progress: (f, m) => p.set(f, m), ctx }));
      if (!out.length) throw new UserError(uiText('만들어진 결과가 없습니다.'));
      fill(stage, h('div', { class: 'panel' }, resultView({
        outputs: out, inputs, ctx, saving: def.saving,
        note: typeof def.resultNote === 'function' ? def.resultNote(out) : def.resultNote,
        onBack: showWork, onReset: showEmpty,
      })));
      ctx.done && ctx.done();
    } catch (e) {
      console.error(e);
      showWork();
      toast(describeError(e), 'error', 6000);
    } finally { st.running = false; }
  }

  if (ctx.initialFiles && ctx.initialFiles.length) {
    const fs = filterAccept(ctx.initialFiles, accept);
    if (fs.length) addFiles(fs); else showEmpty();
  } else showEmpty();

  return { addFiles, run, form, state: st };
}

/**
 * def.preview 로 쓰는 도우미: 선택한 첫 n쪽만 실제로 처리해서 결과의 첫 쪽을 보여 줍니다.
 *   preview: previewRun(1)
 */
export const previewRun = (n = 1, def, { keepOrder = false } = {}) => async ({ files, opts, ctx }) => {
  const small = await headPages(files[0], n, opts.pages, keepOrder);
  // 원본에서 이미 범위를 적용했으므로 복사본에는 전체 쪽을 사용합니다.
  const out = normOutputs(await def().run({ files: [small, ...files.slice(1)], opts: { ...opts, pages: '', _preview: true }, progress() {}, ctx }));
  const doc = await openDoc(out[0].blob);
  try { return await renderPage(doc, 1, { width: 560 * Math.min(2, window.devicePixelRatio || 1) }); }
  finally { doc.destroy(); }
};

// ── 쪽 고르기 격자 ─────────────────────────────────────────────────────
/**
 * 쪽 썸네일을 늘어놓고 눌러서 고르게 합니다(Shift+누르기로 범위 선택).
 * pageGrid(doc, { selected: [0부터], onChange(배열), thumbWidth }) → { el, get(), set(배열), all(), none(), destroy() }
 */
export function pageGrid(doc, { selected = [], onChange = () => {}, thumbWidth = 132 } = {}) {
  const sel = new Set(selected);
  let last = null, dead = false;
  const el = h('div', { class: 'thumbs', style: { '--tw': thumbWidth + 'px' } });
  el.style.setProperty('--tw', thumbWidth + 'px');
  const cells = [];
  const paint = () => cells.forEach((c, i) => c.classList.toggle('sel', sel.has(i)));
  const emit = () => { paint(); onChange([...sel].sort((a, b) => a - b)); };
  const io = new IntersectionObserver(es => {
    for (const e of es) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      const i = +e.target.dataset.i;
      queue(async () => {
        if (dead) return;
        try { fill(e.target.querySelector('.thumb-img'), await renderPage(doc, i + 1, { width: thumbWidth * 2 })); } catch { /* 그리지 못한 쪽은 빈칸 */ }
      });
    }
  }, { rootMargin: '400px' });
  for (let i = 0; i < doc.numPages; i++) {
    const cell = h('button', {
      type: 'button', class: 'thumb', dataset: { i },
      onclick: e => {
        if (e.shiftKey && last != null) { const [a, b] = [Math.min(last, i), Math.max(last, i)]; const on = !sel.has(i); for (let k = a; k <= b; k++) on ? sel.add(k) : sel.delete(k); }
        else sel.has(i) ? sel.delete(i) : sel.add(i);
        last = i;
        emit();
      },
    }, h('div', { class: 'thumb-img' }), h('span', { class: 'thumb-no' }, String(i + 1)), h('span', { class: 'thumb-check' }, icon('check')));
    cells.push(cell);
    el.append(cell);
    io.observe(cell);
  }
  paint();
  return {
    el,
    get: () => [...sel].sort((a, b) => a - b),
    set(arr) { sel.clear(); arr.forEach(i => sel.add(i)); emit(); },
    all() { for (let i = 0; i < doc.numPages; i++) sel.add(i); emit(); },
    none() { sel.clear(); emit(); },
    destroy() { dead = true; io.disconnect(); },
  };
}
