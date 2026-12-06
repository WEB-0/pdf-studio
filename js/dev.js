// 개발·점검용 도우미. 내 컴퓨터(localhost)에서 열거나 주소에 ?dev 를 붙였을 때만 불러옵니다.
// 콘솔에서:  const f = await PS.sample.pdf(5);  const out = await PS.run('split', [f], { mode: 'each' });  await PS.inspect(out)
import { TOOLS, getTool, moduleOf } from './registry.js';
import { lib, URLS } from './core/libs.js';
import * as files from './core/files.js';
import * as pdf from './core/pdf.js';
import * as image from './core/image.js';
import * as ui from './core/ui.js';
import * as dom from './core/dom.js';

export function install({ go }) {
  const sample = {
    /** 시험용 PDF. n쪽, 쪽마다 "Page N" 과 도형이 들어 있습니다. */
    async pdf(n = 3, { size = [595.28, 841.89], rotate = 0, name = 'sample.pdf', korean = false } = {}) {
      const L = await lib.pdflib();
      const doc = await L.PDFDocument.create();
      const font = korean ? await pdf.koreanFont(doc, '가정통신문쪽홍길동—') : await doc.embedFont(L.StandardFonts.Helvetica);
      for (let i = 0; i < n; i++) {
        const p = doc.addPage(size);
        const { width, height } = p.getSize();
        p.drawRectangle({ x: 20, y: 20, width: width - 40, height: height - 40, borderColor: L.rgb(0.13, 0.41, 0.91), borderWidth: 2 });
        p.drawText(`Page ${i + 1}`, { x: 60, y: height - 120, size: 48, font });
        p.drawText(korean ? `가정통신문 ${i + 1}쪽 — 홍길동 010-1234-5678` : 'The quick brown fox jumps over the lazy dog. 1234567890', { x: 60, y: height - 170, size: 14, font });
        p.drawRectangle({ x: 60, y: 200, width: 200, height: 120, color: L.rgb(1, 0.8, 0.2) });
        p.drawEllipse({ x: width - 150, y: 260, xScale: 70, yScale: 50, color: L.rgb(0.9, 0.3, 0.35) });
        if (rotate) p.setRotation(L.degrees(rotate));
      }
      return new File([await doc.save()], name, { type: 'application/pdf' });
    },
    /** 시험용 이미지 */
    async image(w = 800, h = 600, { type = 'image/jpeg', name, label = 'IMG', alpha = false } = {}) {
      const c = image.newCanvas(w, h), x = c.getContext('2d');
      if (!alpha) { const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#36b8ff'); g.addColorStop(1, '#f6c453'); x.fillStyle = g; x.fillRect(0, 0, w, h); }
      x.fillStyle = '#c8102e'; x.beginPath(); x.arc(w / 2, h / 2, Math.min(w, h) / 4, 0, 7); x.fill();
      x.fillStyle = '#fff'; x.font = `bold ${Math.round(Math.min(w, h) / 8)}px sans-serif`; x.textAlign = 'center'; x.fillText(label, w / 2, h / 2 + 10);
      for (let i = 0; i < 400; i++) { x.fillStyle = `hsl(${i * 7},70%,50%)`; x.fillRect((i * 37) % w, (i * 91) % h, 3, 3); }
      const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[type] || 'png';
      const blob = await image.canvasBlob(c, type, 0.92);
      return new File([blob], name || `sample.${ext}`, { type });
    },
  };

  /** 도구의 run 을 화면 없이 실행합니다. → 결과 배열 */
  async function run(id, inputs, opts = {}) {
    const t = getTool(id);
    const def = (await import(moduleOf(t))).default;
    const ctx = { id, info: t, preset: t.preset || {}, tool: getTool, go, toast: dom.toast, onCleanup() {}, done() {} };
    const fields = (typeof def.options === 'function' ? def.options(ctx) : def.options) || [];
    const values = ui.optionsForm(fields, ctx.preset).values;
    return files.normOutputs(await def.run({ files: inputs, opts: { ...values, ...opts }, progress() {}, ctx }));
  }

  /** 결과가 어떻게 생겼는지 요약합니다. */
  async function inspect(outputs) {
    const res = [];
    for (const o of outputs) {
      const r = { name: o.name, size: o.blob.size, type: o.blob.type };
      const ext = files.extOf(o.name);
      try {
        if (ext === 'pdf') {
          const d = await pdf.openDoc(new File([o.blob], o.name));
          r.pages = d.numPages;
          const sizes = [];
          for (let i = 1; i <= Math.min(d.numPages, 4); i++) { const p = await d.getPage(i); const v = p.getViewport({ scale: 1 }); sizes.push(`${Math.round(v.width)}x${Math.round(v.height)}`); }
          r.sizes = sizes.join(' ');
          r.text1 = (await pdf.pageText(d, 1)).slice(0, 80);
          d.destroy();
        } else if (/^(jpe?g|png|webp|gif)$/.test(ext)) {
          const b = await createImageBitmap(o.blob);
          r.dims = `${b.width}x${b.height}`;
        } else if (typeof o.text === 'string') r.text = o.text.slice(0, 120);
      } catch (e) { r.error = String(e.message || e); }
      res.push(r);
    }
    return res;
  }

  /** 결과(PDF의 한 쪽 또는 이미지)를 화면 위에 띄워 눈으로 확인합니다. PS.hide() 로 닫기 */
  async function show(o, pageNo = 1, width = 700) {
    hide();
    let node;
    const blob = o.blob || o;
    if (o instanceof HTMLCanvasElement) node = o;
    else if (files.extOf(o.name || '') === 'pdf' || blob.type === 'application/pdf') {
      const d = await pdf.openDoc(new File([blob], 'x.pdf'));
      node = await pdf.renderPage(d, pageNo, { width });
      d.destroy();
    } else { node = new Image(); node.src = URL.createObjectURL(blob); await node.decode(); }
    node.style.cssText = 'max-width:96vw;max-height:94vh;box-shadow:0 4px 30px #0006;background:#fff';
    const box = dom.h('div', { id: 'ps-show', style: 'position:fixed;inset:0;z-index:9999;background:#223a;display:grid;place-items:center', onclick: hide }, node);
    document.body.append(box);
    return `${node.width || node.naturalWidth}x${node.height || node.naturalHeight}`;
  }
  function hide() { document.getElementById('ps-show')?.remove(); }

  /** 화면의 파일 넣는 곳에 파일을 넣습니다(끌어다 놓기 흉내). */
  function drop(inputs, target = document.querySelector('.dropzone')) {
    const dt = new DataTransfer();
    inputs.forEach(f => dt.items.add(f));
    target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  }

  /** 등록된 모든 도구의 모듈을 불러 보고, 빠졌거나 모양이 잘못된 것을 알려 줍니다. */
  async function checkAll() {
    const bad = [];
    let ok = 0;
    for (const t of TOOLS) {
      if (t.href) continue;
      try {
        const def = (await import(moduleOf(t))).default;
        const kind = typeof def?.mount === 'function' ? 'custom' : typeof def?.run === 'function' ? 'simple' : null;
        if (!kind) bad.push(`${t.id}: mount 도 run 도 없음`);
        else if (!Array.isArray(def.help) || !def.help.length) bad.push(`${t.id}: help 없음`);
        else ok++;
      } catch (e) { bad.push(`${t.id}: ${String(e.message || e).slice(0, 120)}`); }
    }
    return { ok, bad };
  }

  /** 도구 화면을 차례로 열어 보며 화면을 그리다 나는 오류를 모읍니다. */
  async function mountAll(ids = TOOLS.filter(t => !t.href).map(t => t.id), wait = 350) {
    const errs = [];
    const onErr = e => errs.push(`${location.hash} · ${e.message || e.reason?.message || e.reason}`);
    addEventListener('error', onErr); addEventListener('unhandledrejection', onErr);
    for (const id of ids) {
      location.hash = '#/' + id;
      await new Promise(r => setTimeout(r, wait));
      const app = document.getElementById('app');
      const fail = [...app.querySelectorAll('.panel.empty h3')].find(n => /불러오지 못했|문제가 생겼/.test(n.textContent));
      if (fail) errs.push(`#/${id} · ${fail.parentNode.textContent.slice(0, 160)}`);
      else if (!app.querySelector('.dropzone, .panel, .btn')) errs.push(`#/${id} · 화면이 비어 있음`);
    }
    removeEventListener('error', onErr); removeEventListener('unhandledrejection', onErr);
    location.hash = '#/';
    return errs;
  }

  window.PS = { TOOLS, getTool, sample, run, inspect, show, hide, drop, go, checkAll, mountAll, lib, URLS, files, pdf, image, ui, dom };
}
