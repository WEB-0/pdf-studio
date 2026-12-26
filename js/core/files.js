import { uiText } from '../lang.js';
// 파일 읽기·이름·내려받기·ZIP 같은 공통 기능
import { lib, LibError } from './libs.js';

/** 사용자에게 그대로 보여 줘도 되는 오류 */
export class UserError extends Error {
  constructor(message) { super(message); this.name = 'UserError'; }
}

/** 어떤 오류든 사용자용 문장으로 바꿉니다. */
export function describeError(e) {
  if (!e) return uiText('알 수 없는 문제가 생겼습니다.');
  if (e instanceof UserError || e instanceof LibError) return e.message;
  const m = String(e.message || e);
  if (e.name === 'PasswordException') return uiText('암호가 걸린 PDF입니다. 암호를 입력해야 열 수 있습니다.');
  if (e.name === 'InvalidPDFException' || /Invalid PDF|No PDF header|Failed to parse PDF/i.test(m)) {
    return uiText('PDF 파일이 손상되었거나 PDF 형식이 아닙니다. ‘PDF 복구’ 도구를 먼저 써 보세요.');
  }
  if (/encrypted/i.test(m)) return uiText('암호가 걸린 PDF입니다. ‘PDF 암호 풀기’ 도구로 먼저 풀어 주세요.');
  if (/out of memory|allocation|Maximum call stack|Array buffer allocation/i.test(m)) {
    return uiText('파일이 너무 커서 브라우저 메모리가 부족합니다. 쪽 수를 나누거나 해상도를 낮춰 보세요.');
  }
  return uiText('처리하는 중에 문제가 생겼습니다. (') + m.slice(0, 160) + ')';
}

export const ACCEPT = {
  pdf: '.pdf,application/pdf',
  image: 'image/*,.heic,.heif,.jpg,.jpeg,.png,.webp,.gif,.bmp,.svg,.avif',
};

export const MIME = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', txt: 'text/plain;charset=utf-8',
  html: 'text/html;charset=utf-8', md: 'text/markdown;charset=utf-8', csv: 'text/csv;charset=utf-8',
  json: 'application/json', zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  hwpx: 'application/hwp+zip',
};

export const extOf = name => (/\.([^.\/\\]+)$/.exec(name || '') || [, ''])[1].toLowerCase();
export const baseName = name => String(name || uiText('파일')).replace(/\.[^.\/\\]+$/, '');
// ZIP을 Windows에서 풀 때도 장치 이름과 끝의 공백·마침표로 인한 충돌을 피합니다.
const deviceName = /^(?:con|prn|aux|nul|(?:com|lpt)[1-9¹²³]) *(?:\.|$)/i;
export function safeName(name) {
  const cleaned = String(name).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .trim().replace(/[. ]+$/u, '') || uiText('파일');
  return deviceName.test(cleaned) ? '_' + cleaned : cleaned;
}

export function fmtBytes(n) {
  if (n == null || isNaN(n)) return '';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
  return (n / 1024 / 1024).toFixed(n < 10485760 ? 2 : 1) + ' MB';
}

export const isPdfFile = f => /pdf$/i.test(f.type || '') || extOf(f.name) === 'pdf';
export const isImageFile = f => /^image\//.test(f.type || '') || /^(jpe?g|png|webp|gif|bmp|svg|heic|heif|avif|tiff?)$/.test(extOf(f.name));

/** accept 문자열(".pdf,image/*")에 맞는 파일만 남깁니다. */
export function filterAccept(files, accept) {
  if (!accept) return files;
  const rules = accept.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  return files.filter(f => {
    const ext = '.' + extOf(f.name), type = (f.type || '').toLowerCase();
    return rules.some(r => r.startsWith('.') ? r === ext : r.endsWith('/*') ? type.startsWith(r.slice(0, -1)) : r === type);
  });
}

/** File/Blob → Uint8Array */
export async function readBytes(file) {
  if (file instanceof Uint8Array) return file;
  return new Uint8Array(await file.arrayBuffer());
}
export const readText = (file, enc = 'utf-8') => file.arrayBuffer().then(b => new TextDecoder(enc).decode(b));

// 대소문자나 한글 자모 표현만 다른 파일도 압축 해제할 때 겹칠 수 있습니다.
const nameKey = name => name.normalize('NFC').toLowerCase();

/** 결과 화면에서 입력한 이름을 반영해 개별 저장, ZIP, 다음 도구에서 같이 씁니다. */
export function outputNames(outputs, edits = []) {
  const names = outputs.map((o, i) => {
    const original = safeName(o.name || uiText('결과'));
    const stem = edits[i]?.trim();
    if (!stem) return original;
    const initial = baseName(original);
    if (stem === initial) return original;
    const suffix = original.slice(initial.length);
    // 전체 파일 이름을 붙여 넣어도 확장자는 한 번만 붙입니다.
    const typed = suffix && extOf(stem) === extOf(original) ? baseName(stem) : stem;
    return safeName((typed.trim() || initial) + suffix);
  });
  // 이미 번호가 붙은 원래 이름도 먼저 확보합니다.
  const reserved = new Set(names.map(nameKey));
  const nextSuffix = new Map();
  return names.map(name => {
    const key = nameKey(name);
    if (!nextSuffix.has(key)) {
      nextSuffix.set(key, 2);
      return name;
    }
    const dot = name.lastIndexOf('.');
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const extension = name.slice(stem.length);
    let suffix = nextSuffix.get(key);
    let candidate;
    do {
      candidate = `${stem} (${suffix++})${extension}`;
    } while (reserved.has(nameKey(candidate)));
    nextSuffix.set(key, suffix);
    reserved.add(nameKey(candidate));
    return candidate;
  });
}

/**
 * 도구가 돌려준 결과를 { name, blob } 배열로 맞춥니다.
 * 결과 하나는 { name, blob } 또는 { name, bytes } 형태입니다.
 */
export function normOutputs(out) {
  const list = (Array.isArray(out) ? out : [out]).filter(Boolean);
  const names = outputNames(list);
  return list.map((o, i) => {
    const name = names[i];
    const type = MIME[extOf(name)] || (o.blob && o.blob.type) || 'application/octet-stream';
    const blob = o.blob ? (o.blob.type ? o.blob : new Blob([o.blob], { type })) : new Blob([o.bytes ?? o.text ?? ''], { type });
    return { ...o, name, blob };
  });
}

/** 결과를 File 로 바꿉니다(다른 도구로 넘길 때). */
export const toFile = o => new File([o.blob], o.name, { type: o.blob.type });

/** 브라우저의 ‘다운로드’ 로 저장합니다. */
export function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName(name);
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** 여러 결과를 ZIP 하나로 묶습니다. */
export async function zipOutputs(outputs, onProgress) {
  const JSZip = await lib.jszip();
  const zip = new JSZip();
  const names = outputNames(outputs);
  for (const [i, o] of outputs.entries()) {
    // 이미 압축된 형식은 다시 압축하지 않습니다.
    const stored = /^(jpe?g|png|webp|pdf|zip|docx|xlsx|pptx|hwpx)$/.test(extOf(o.name));
    zip.file(names[i], o.blob, { compression: stored ? 'STORE' : 'DEFLATE' });
  }
  return zip.generateAsync({ type: 'blob' }, m => onProgress && onProgress(m.percent / 100));
}

/** 1 → "01" 처럼 전체 개수에 맞춰 자릿수를 채웁니다. */
export const padNum = (n, total) => String(n).padStart(String(total).length, '0');

/**
 * 화면이 멈추지 않도록 잠깐 쉬어 갑니다.
 * setTimeout 은 다른 탭을 보고 있을 때 1초씩 늦어지므로 MessageChannel 을 씁니다.
 */
const waiters = [];
let channel;
export const tick = () => new Promise(resolve => {
  if (!channel) {
    channel = new MessageChannel();
    channel.port1.onmessage = () => waiters.shift()?.();
  }
  waiters.push(resolve);
  channel.port2.postMessage(0);
});
