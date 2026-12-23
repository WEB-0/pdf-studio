import { uiText } from '../lang.js';
// 카메라로 스캔 — 카메라(또는 사진 파일)로 찍어 PDF·JPG로
import { h, fill, icon, toast } from '../core/dom.js';
import { ACCEPT, describeError, filterAccept, padNum, tick } from '../core/files.js';
import { newPdf, savePdf, embedCanvas, PAPER, mm } from '../core/pdf.js';
import { newCanvas, fileToCanvas, fitCanvas, scaleCanvas, flatten, encode, mapPixels, PIXEL, cloneCanvas } from '../core/image.js';
import { dropzone, withProgress, showResult } from '../core/ui.js';

// ── 보정 ──
/** 가로·세로로 나눠 하는 거르기. op: 'max'(글자 지우기) | 'avg'(흐리게) */
function sep(src, w, hh, r, op) {
  const pass = (inp, horiz) => {
    const out = new Float32Array(inp.length);
    for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
      let acc = 0, n = 0;
      for (let k = -r; k <= r; k++) {
        const xx = horiz ? Math.min(w - 1, Math.max(0, x + k)) : x, yy = horiz ? y : Math.min(hh - 1, Math.max(0, y + k));
        const v = inp[(yy * w + xx) * 4 + c];
        if (op === 'max') { if (v > acc) acc = v; } else { acc += v; n++; }
      }
      out[(y * w + x) * 4 + c] = op === 'max' ? acc : acc / n;
    }
    return out;
  };
  return pass(pass(src, true), false);
}

/** 종이 밝기(조명 얼룩) 추정: 작게 줄여 글자를 지우고 흐리게 한 뒤 원래 크기로 늘립니다. */
function paperOf(src) {
  const k = 160 / Math.max(src.width, src.height);
  const sm = scaleCanvas(src, Math.max(8, src.width * k), Math.max(8, src.height * k));
  mapPixels(sm, (d, w, hh) => {
    const f = sep(sep(sep(d, w, hh, 3, 'max'), w, hh, 5, 'avg'), w, hh, 5, 'avg');
    for (let i = 0; i < d.length; i += 4) { d[i] = f[i]; d[i + 1] = f[i + 1]; d[i + 2] = f[i + 2]; d[i + 3] = 255; }
  });
  const big = newCanvas(src.width, src.height);
  const x = big.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high';
  x.drawImage(sm, 0, 0, big.width, big.height);
  return x.getImageData(0, 0, big.width, big.height).data;
}

/** src 를 건드리지 않고 보정한 새 캔버스를 돌려줍니다. mode: orig | doc | gray | bw */
function enhance(src, mode) {
  const c = cloneCanvas(src);
  if (mode === 'orig') return c;
  if (mode === 'gray') return mapPixels(c, d => PIXEL.gray(d));
  const bg = paperOf(src);
  return mapPixels(c, d => {
    for (let i = 0; i < d.length; i += 4) for (let ch = 0; ch < 3; ch++) {
      const v = (d[i + ch] / Math.max(bg[i + ch], 24) - 0.35) / 0.55;   // 종이는 흰색으로, 글자는 더 진하게
      d[i + ch] = v <= 0 ? 0 : v >= 1 ? 255 : v * 255;
    }
    if (mode === 'bw') PIXEL.threshold(d, 128);
  });
}

function rotate90(src) {
  const c = newCanvas(src.height, src.width), x = c.getContext('2d');
  x.translate(c.width, 0); x.rotate(Math.PI / 2); x.drawImage(src, 0, 0);
  return c;
}

function camMessage(e) {
  const n = e && e.name;
  if (n === 'NotAllowedError' || n === 'SecurityError') return uiText('카메라 사용이 허용되지 않았습니다. 주소창의 카메라 표시를 눌러 허용하거나, ‘사진 파일로 넣기’를 써 주세요.');
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return uiText('쓸 수 있는 카메라를 찾지 못했습니다. ‘사진 파일로 넣기’를 써 주세요.');
  if (n === 'NotReadableError' || n === 'AbortError') return uiText('다른 프로그램이 카메라를 쓰고 있어 켤 수 없습니다. 그 프로그램을 닫고 다시 눌러 주세요.');
  return uiText('카메라를 켜지 못했습니다. ‘사진 파일로 넣기’를 써 주세요.');
}

const today = () => { const d = new Date(); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; };

function mount(root, ctx) {
  const pages = [];                    // [{ canvas, thumbs: {} }]
  const cam = { stream: null, state: 'off', devices: [], deviceId: null, token: 0, error: '' };
  let sel = -1, mode = 'doc', paper = 'A4', retake = -1, dead = false, pseq = 0;

  const stage = h('div', { class: 'vw-stage' });
  root.append(stage);

  const video = h('video', { playsInline: true, muted: true, autoplay: true });
  video.setAttribute('playsinline', '');
  const videoWrap = h('div', { class: 'vw-cam-video' }, video);
  const fileInp = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: () => { const fs = [...fileInp.files]; fileInp.value = ''; addFiles(fs); } });
  fileInp.setAttribute('capture', 'environment');
  const camBox = h('div', { class: 'panel' });
  const prevStage = h('div', { class: 'preview-stage' });
  const prevBox = h('div', { class: 'preview', hidden: true }, h('div', { class: 'preview-cap' }, uiText('미리 보기')), prevStage);
  const listEl = h('div', { class: 'vw-cam-list' });
  const listHead = h('div', { class: 'panel-h' });
  const seg = (choices, get, set) => {
    const btns = choices.map(([v, l]) => h('button', { type: 'button', class: 'seg-b', onclick: () => { set(v); paintSeg(); } }, l));
    const paintSeg = () => btns.forEach((b, i) => b.classList.toggle('on', choices[i][0] === get()));
    paintSeg();
    return h('div', { class: 'seg', role: 'group' }, btns);
  };
  const pdfBtn = h('button', { class: 'btn btn-primary btn-lg btn-block', onclick: () => make('pdf') }, icon('download'), uiText('PDF 만들기'));
  const imgBtn = h('button', { class: 'btn btn-block', onclick: () => make('jpg') }, icon('image'), uiText('이미지로 저장 (JPG)'));

  const view = h('div', { class: 'work' },
    h('div', { class: 'work-main' }, camBox, prevBox),
    h('aside', { class: 'work-side' }, h('div', { class: 'panel' },
      listHead, listEl,
      h('div', { class: 'form', style: { marginTop: '14px' } },
        h('div', { class: 'field' }, h('div', { class: 'lab' }, uiText('보정')),
          seg([['orig', uiText('원본')], ['doc', uiText('문서용')], ['gray', uiText('회색')], ['bw', uiText('흑백')]], () => mode, v => { mode = v; renderList(); renderPreview(); }),
          h('p', { class: 'hint' }, uiText('‘문서용’은 그림자와 누런 배경을 걷어 내고 종이를 하얗게 만듭니다.'))),
        h('div', { class: 'field' }, h('div', { class: 'lab' }, uiText('PDF 용지')),
          seg([['A4', uiText('A4에 맞춤')], ['photo', uiText('사진 크기 그대로')]], () => paper, v => { paper = v; }))),
      h('div', { class: 'vw-cam-out' }, pdfBtn, imgBtn))));
  root.append(fileInp);
  fill(stage, view);

  // ── 카메라 ──
  function stopCamera() {
    cam.token++;
    if (cam.stream) { cam.stream.getTracks().forEach(t => t.stop()); cam.stream = null; }
    video.srcObject = null;
    cam.state = 'off';
  }
  async function startCamera(deviceId) {
    stopCamera();
    cam.error = '';
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      cam.error = uiText('이 브라우저(또는 주소)에서는 카메라를 바로 쓸 수 없습니다. ‘사진 파일로 넣기’를 써 주세요.');
      return renderCam();
    }
    const my = ++cam.token;
    cam.state = 'starting';
    renderCam();
    try {
      const which = deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } };
      const stream = await navigator.mediaDevices.getUserMedia({ video: { ...which, width: { ideal: 2560 }, height: { ideal: 1440 } }, audio: false });
      if (dead || my !== cam.token) { stream.getTracks().forEach(t => t.stop()); return; }
      cam.stream = stream;
      video.srcObject = stream;
      video.play().catch(() => {});
      cam.deviceId = (stream.getVideoTracks()[0]?.getSettings() || {}).deviceId || deviceId || null;
      try { cam.devices = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput'); } catch { cam.devices = []; }
      if (dead || my !== cam.token) return;
      cam.state = 'on';
    } catch (e) {
      if (dead || my !== cam.token) return;
      console.warn(e);
      cam.state = 'off';
      cam.error = camMessage(e);
      toast(cam.error, 'warn', 6000);
    }
    renderCam();
  }
  function switchCamera() {
    if (cam.devices.length < 2) return;
    const k = cam.devices.findIndex(d => d.deviceId === cam.deviceId);
    startCamera(cam.devices[(k + 1) % cam.devices.length].deviceId);
  }
  function grab() {
    if (cam.state !== 'on' || !video.videoWidth) return toast(uiText('카메라 화면이 아직 준비되지 않았습니다.'), 'warn');
    const c = newCanvas(video.videoWidth, video.videoHeight);
    c.getContext('2d').drawImage(video, 0, 0);
    videoWrap.classList.remove('flash'); void videoWrap.offsetWidth; videoWrap.classList.add('flash');
    addPage(c);
  }

  function renderCam() {
    const fileBtn = big => h('button', { class: 'btn' + (big ? ' btn-lg' : ''), onclick: () => fileInp.click() }, icon('image'), uiText('사진 파일로 넣기'));
    const drop = dropzone({ accept: ACCEPT.image, multiple: true, compact: true, title: uiText('사진 파일을 여기로 끌어다 놓아도 됩니다'), onFiles: addFiles });
    const retakeNote = retake >= 0 ? h('p', { class: 'note warn' }, uiText`${retake + 1}쪽을 다시 찍습니다. 촬영하거나 사진을 넣으면 그 쪽이 바뀝니다. `,
      h('button', { class: 'link', onclick: () => { retake = -1; renderCam(); } }, uiText('그만두기'))) : null;
    if (cam.state === 'on') {
      fill(camBox, h('div', { class: 'vw-cam-live' }, retakeNote, videoWrap,
        h('div', { class: 'row' },
          h('button', { class: 'btn btn-primary btn-lg', onclick: grab }, icon('camera'), uiText('촬영 (Space)')),
          cam.devices.length > 1 ? h('button', { class: 'btn', onclick: switchCamera }, icon('swap'), uiText('카메라 바꾸기')) : null,
          fileBtn(false),
          h('span', { class: 'grow' }),
          h('button', { class: 'btn', onclick: () => { stopCamera(); renderCam(); } }, icon('close'), uiText('카메라 끄기')))), drop);
      return;
    }
    fill(camBox, h('div', { class: 'vw-cam-start' },
      icon('camera'),
      h('h3', null, cam.state === 'starting' ? uiText('카메라를 켜는 중…') : uiText('문서를 카메라로 찍어 보세요')),
      h('p', { class: 'muted' }, cam.state === 'starting' ? uiText('권한을 묻는 창이 뜨면 ‘허용’을 눌러 주세요.') : uiText('휴대폰·태블릿에서는 ‘사진 파일로 넣기’를 누르면 카메라 앱이 바로 열립니다.')),
      h('div', { class: 'row', style: { justifyContent: 'center' } },
        cam.state === 'starting'
          ? h('button', { class: 'btn btn-lg', onclick: () => { stopCamera(); renderCam(); } }, uiText('그만두기'))
          : h('button', { class: 'btn btn-primary btn-lg', onclick: () => startCamera() }, icon('camera'), uiText('카메라 켜기')),
        fileBtn(true)),
      cam.error ? h('p', { class: 'note warn' }, cam.error) : null,
      retakeNote), drop);
  }

  // ── 쪽 목록 ──
  async function addFiles(fs) {
    fs = filterAccept(fs, ACCEPT.image);
    if (!fs.length) return toast(uiText('사진(이미지) 파일만 넣을 수 있습니다.'), 'warn');
    for (const f of fs) {
      try { addPage(flatten(await fileToCanvas(f, { maxSide: 3200 }))); }
      catch (e) { toast(`“${f.name}” — ${describeError(e)}`, 'error', 5000); }
    }
  }
  function addPage(canvas) {
    const p = { canvas, thumbs: {} };
    if (retake >= 0 && retake < pages.length) { pages[retake] = p; sel = retake; retake = -1; renderCam(); }
    else { pages.push(p); sel = pages.length - 1; }
    renderList();
    renderPreview();
  }
  const thumbOf = p => p.thumbs[mode] || (p.thumbs[mode] = enhance(fitCanvas(p.canvas, 180), mode));
  function renderList() {
    listHead.textContent = pages.length ? uiText`찍은 쪽 (${pages.length})` : uiText('찍은 쪽');
    pdfBtn.disabled = imgBtn.disabled = !pages.length;
    const act = (name, label, fn, off) => h('button', { type: 'button', class: 'icon-btn sm', title: label, 'aria-label': label, disabled: off, onclick: e => { e.stopPropagation(); fn(); } }, icon(name));
    fill(listEl, pages.length ? pages.map((p, i) => {
      const move = d => { const j = i + d; [pages[i], pages[j]] = [pages[j], pages[i]]; if (sel === i) sel = j; else if (sel === j) sel = i; renderList(); };
      return h('div', { class: 'vw-cam-row' + (i === sel ? ' on' : ''), onclick: () => { sel = i; renderList(); renderPreview(); } },
        h('div', { class: 'vw-cam-th' }, thumbOf(p)),
        h('div', { class: 'grow' }, uiText`${i + 1}쪽`, h('small', null, `${p.canvas.width}×${p.canvas.height}`)),
        h('div', { class: 'vw-cam-acts' },
          act('up', uiText('위로'), () => move(-1), i === 0), act('down', uiText('아래로'), () => move(1), i === pages.length - 1),
          act('rotate', uiText('오른쪽으로 90° 돌리기'), () => { p.canvas = rotate90(p.canvas); p.thumbs = {}; renderList(); if (sel === i) renderPreview(); }),
          act('camera', uiText('다시 찍기'), () => { retake = i; renderCam(); if (cam.state !== 'on') toast(uiText('‘카메라 켜기’ 또는 ‘사진 파일로 넣기’로 다시 찍어 주세요.'), 'info'); }),
          act('trash', uiText('지우기'), () => { pages.splice(i, 1); if (retake === i) retake = -1; sel = Math.min(sel > i ? sel - 1 : sel, pages.length - 1); renderList(); renderPreview(); renderCam(); })));
    }) : h('p', { class: 'muted small' }, uiText('아직 찍은 쪽이 없습니다. 찍는 대로 여기에 쌓입니다.')));
    const on = listEl.querySelector('.on');
    if (on) listEl.scrollTop = Math.max(listEl.scrollTop, on.offsetTop - listEl.offsetTop + on.offsetHeight - listEl.clientHeight);
  }
  async function renderPreview() {
    const my = ++pseq, p = pages[sel];
    prevBox.hidden = !p;
    if (!p) return;
    await tick();
    if (my !== pseq || dead) return;
    try { fill(prevStage, enhance(fitCanvas(p.canvas, 1400), mode)); }
    catch (e) { fill(prevStage, h('div', { class: 'muted' }, describeError(e))); }
  }

  // ── 내보내기 ──
  async function make(kind) {
    if (!pages.length) return toast(uiText('먼저 한 쪽 이상 찍어 주세요.'), 'warn');
    stopCamera();
    renderCam();
    try {
      const out = await withProgress(stage, async progress => {
        const doc = kind === 'pdf' ? await newPdf() : null, imgs = [];
        for (let k = 0; k < pages.length; k++) {
          progress(k / pages.length, uiText`${k + 1} / ${pages.length}쪽 만드는 중`);
          await tick();
          const c = enhance(fitCanvas(pages[k].canvas, 2600), mode);
          if (!doc) { imgs.push({ name: uiText`스캔_${today()}_${padNum(k + 1, pages.length)}.jpg`, blob: await encode(c, 'jpg', 0.9) }); continue; }
          const img = await embedCanvas(doc, c, { format: 'jpeg', quality: 0.85 });
          let pw, ph, box;
          if (paper === 'A4') {
            [pw, ph] = c.width > c.height ? [PAPER.A4[1], PAPER.A4[0]] : PAPER.A4;
            const m = mm(8), s = Math.min((pw - 2 * m) / c.width, (ph - 2 * m) / c.height);
            box = { x: (pw - c.width * s) / 2, y: (ph - c.height * s) / 2, width: c.width * s, height: c.height * s };
          } else {
            const s = PAPER.A4[1] / Math.max(c.width, c.height);
            pw = c.width * s; ph = c.height * s;
            box = { x: 0, y: 0, width: pw, height: ph };
          }
          doc.addPage([pw, ph]).drawImage(img, box);
          c.width = c.height = 0;
        }
        if (!doc) return imgs;
        progress(1, uiText('저장 중'));
        return { name: uiText`스캔_${today()}.pdf`, bytes: await savePdf(doc) };
      }, kind === 'pdf' ? uiText('PDF를 만드는 중') : uiText('이미지를 만드는 중'));
      showResult(stage, {
        outputs: out, inputs: [{ name: uiText('스캔'), size: 0 }], ctx,
        onBack: () => fill(stage, view),
        onReset: () => { pages.length = 0; sel = -1; retake = -1; fill(stage, view); renderList(); renderPreview(); renderCam(); },
      });
    } catch (e) { console.error(e); toast(describeError(e), 'error', 6000); }
  }

  // Space·Enter 로 촬영(단추나 입력 칸에 있을 때는 제외)
  const onKey = e => {
    if (cam.state !== 'on' || !videoWrap.isConnected || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key !== ' ' && e.key !== 'Enter') return;
    const t = e.target;
    if (t && (/^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(t.tagName) || t.isContentEditable) || document.querySelector('.modal-back')) return;
    e.preventDefault();
    grab();
  };
  document.addEventListener('keydown', onKey);
  root.addEventListener('drop', e => {
    const fs = filterAccept([...(e.dataTransfer?.files || [])], ACCEPT.image);
    if (fs.length && view.isConnected) { e.preventDefault(); addFiles(fs); }
  });
  ctx.onCleanup(() => { dead = true; stopCamera(); document.removeEventListener('keydown', onKey); });

  renderCam();
  renderList();
  if (ctx.initialFiles && ctx.initialFiles.length) addFiles(ctx.initialFiles);
}

export default {
  help: [
    uiText('‘카메라 켜기’를 누르고 문서를 화면에 가득 차게 맞춘 뒤 ‘촬영’을 누릅니다. 휴대폰에서는 ‘사진 파일로 넣기’가 편합니다.'),
    uiText('찍은 쪽은 오른쪽에 쌓입니다. 순서를 바꾸거나 돌리고, ‘보정’으로 종이를 하얗게 만듭니다.'),
    uiText('‘PDF 만들기’를 누르면 찍은 쪽이 한 파일로 묶입니다.'),
  ],
  mount,
};
