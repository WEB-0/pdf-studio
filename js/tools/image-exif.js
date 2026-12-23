import { uiText } from '../lang.js';
// 사진 위치정보 지우기 — 사진을 다시 저장해 촬영 장소·기기·시각 정보(EXIF)를 모두 없앱니다
import { ACCEPT, baseName, extOf, tick } from '../core/files.js';
import { fileToCanvas, encode } from '../core/image.js';
import { keepFormat, free } from './_im-util.js';

// ── 작은 EXIF 읽개 ─────────────────────────────────────────────────────
/** TIFF 구조(EXIF의 본체)를 읽어 기기·시각·위치를 꺼냅니다. */
function readTiff(view, start, end) {
  const info = { exif: true };
  if (start + 8 > end) return info;
  const le = view.getUint16(start) === 0x4949;
  const u16 = p => view.getUint16(p, le), u32 = p => view.getUint32(p, le);
  if (u16(start + 2) !== 42) return info;
  const ascii = (p, n) => { let s = ''; for (let i = 0; i < n && p + i < end; i++) { const c = view.getUint8(p + i); if (!c) break; s += String.fromCharCode(c); } return s.trim(); };
  const SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];
  // 한 IFD(항목 묶음)를 { 태그: {type, count, at} } 로
  const ifd = off => {
    const map = {}, p0 = start + off;
    if (off < 8 || p0 + 2 > end) return map;
    const n = u16(p0);
    for (let i = 0; i < n; i++) {
      const p = p0 + 2 + i * 12;
      if (p + 12 > end) break;
      const type = u16(p + 2), count = u32(p + 4);
      const bytes = (SIZE[type] || 1) * count;
      map[u16(p)] = { type, count, at: bytes <= 4 ? p + 8 : start + u32(p + 8) };
    }
    return map;
  };
  const str = e => (e && e.type === 2 && e.at < end ? ascii(e.at, e.count) : '');
  const rationals = e => {
    if (!e || e.type !== 5 || e.at + e.count * 8 > end) return null;
    return Array.from({ length: e.count }, (_, i) => { const d = u32(e.at + i * 8 + 4); return d ? u32(e.at + i * 8) / d : 0; });
  };
  try {
    const main = ifd(u32(start + 4));
    info.make = str(main[0x010f]); info.model = str(main[0x0110]); info.date = str(main[0x0132]);
    if (main[0x8769]) {
      const sub = ifd(u32(main[0x8769].at));
      info.date = str(sub[0x9003]) || info.date;
    }
    if (main[0x8825]) {
      const gps = ifd(u32(main[0x8825].at));
      const lat = rationals(gps[2]), lon = rationals(gps[4]);
      if (Object.keys(gps).some(t => +t > 0)) info.gps = true;
      if (lat && lon && lat.length >= 3 && lon.length >= 3) {
        const deg = (v, ref) => (v[0] + v[1] / 60 + v[2] / 3600) * (/[SW]/i.test(ref) ? -1 : 1);
        const la = deg(lat, str(gps[1])), lo = deg(lon, str(gps[3]));
        if (isFinite(la) && isFinite(lo) && (la || lo)) info.gps = { lat: la, lon: lo };
      }
    }
  } catch { /* 깨진 EXIF는 ‘있음’ 으로만 표시 */ }
  return info;
}

const tag4 = (v, p) => String.fromCharCode(v.getUint8(p), v.getUint8(p + 1), v.getUint8(p + 2), v.getUint8(p + 3));
const hasExifHead = (v, p) => v.getUint32(p) === 0x45786966 && v.getUint16(p + 4) === 0;   // "Exif\0\0"

/**
 * 파일에 들어 있는 촬영 정보를 살펴봅니다(JPG·PNG·WEBP).
 * → { exif, make, model, date, gps: true | {lat, lon}, xmp } 또는 null(읽을 수 없는 형식)
 */
export async function readPhotoInfo(blob) {
  const buf = await blob.arrayBuffer();
  const v = new DataView(buf), n = v.byteLength;
  if (n < 12) return null;
  let info = {};
  if (v.getUint16(0) === 0xffd8) {                       // JPEG: 조각(segment)을 차례로
    let p = 2;
    while (p + 4 <= n && v.getUint8(p) === 0xff) {
      const m = v.getUint8(p + 1);
      if (m === 0xda || m === 0xd9) break;               // 그림 데이터 시작
      const len = v.getUint16(p + 2);
      if (len < 2) break;
      if (m === 0xe1 && p + 10 <= n) {
        if (hasExifHead(v, p + 4)) info = { ...info, ...readTiff(v, p + 10, Math.min(n, p + 2 + len)) };
        else if (tag4(v, p + 4) === 'http') info.xmp = true;
      }
      p += 2 + len;
    }
    return info;
  }
  if (v.getUint32(0) === 0x89504e47) {                   // PNG: eXIf · 글자 조각
    let p = 8;
    while (p + 12 <= n) {
      const len = v.getUint32(p), type = tag4(v, p + 4);
      if (type === 'eXIf') info = { ...info, ...readTiff(v, p + 8, Math.min(n, p + 8 + len)) };
      else if (type === 'tEXt' || type === 'iTXt' || type === 'zTXt' || type === 'tIME') info.xmp = true;
      else if (type === 'IEND') break;
      p += 12 + len;
    }
    return info;
  }
  if (tag4(v, 0) === 'RIFF' && tag4(v, 8) === 'WEBP') {  // WEBP: EXIF · XMP 조각
    let p = 12;
    while (p + 8 <= n) {
      const type = tag4(v, p), len = v.getUint32(p + 4, true);
      if (type === 'EXIF') {
        const s = p + 8 + (p + 14 <= n && hasExifHead(v, p + 8) ? 6 : 0);
        info = { ...info, ...readTiff(v, s, Math.min(n, p + 8 + len)) };
      } else if (type === 'XMP ') info.xmp = true;
      p += 8 + len + (len & 1);
    }
    return info;
  }
  return null;
}

/** 살펴본 결과를 한 줄 설명으로 */
function describe(info) {
  if (!info) return uiText('사진 정보를 모두 지움');
  const parts = [];
  if (info.gps) {
    const g = info.gps;
    parts.push(g === true ? uiText('위치정보 있었음 → 지움')
      : uiText`위치정보 있었음(${g.lat >= 0 ? uiText('북위') : uiText('남위')} ${Math.abs(g.lat).toFixed(4)}°, ${g.lon >= 0 ? uiText('동경') : uiText('서경')} ${Math.abs(g.lon).toFixed(4)}°) → 지움`);
  } else parts.push(uiText('위치정보 없음'));
  const device = [info.make, info.model && info.model.startsWith(info.make || '\0') ? info.model.slice(info.make.length).trim() : info.model].filter(Boolean).join(' ');
  if (device) parts.push(uiText`촬영 기기: ${device} → 지움`);
  if (info.date) parts.push(uiText`촬영 시각: ${info.date.replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1-$2-$3')} → 지움`);
  if (!info.gps && !device && !info.date) parts.push(info.exif || info.xmp ? uiText('그 밖의 사진 정보 지움') : uiText('지울 사진 정보가 없었지만 새로 저장함'));
  return parts.join(' · ');
}

export default {
  accept: ACCEPT.image,
  multiple: true,
  sortable: false,
  dropTitle: uiText('위치정보를 지울 사진을 골라 주세요'),
  dropHint: uiText('누리집·SNS에 올리기 전에, 사진에 숨어 있는 촬영 장소·기기 정보를 지웁니다.'),
  action: uiText('사진 정보 지우기'),
  help: [
    uiText('사진을 넣습니다(여러 장 가능).'),
    uiText('‘사진 정보 지우기’를 누르면 촬영 장소(GPS)·기기·시각 정보가 모두 지워진 새 사진이 만들어집니다.'),
    uiText('결과 목록에서 어떤 정보가 들어 있었는지 확인하고 내려받습니다.'),
  ],
  note: uiText('스마트폰으로 찍은 사진에는 촬영 위치(GPS), 기기 이름, 찍은 시각이 함께 저장됩니다. 학생 사진을 올리기 전에 지워 두면 안전합니다.'),
  resultNote: outs => {
    const n = outs.filter(o => o.hadGps).length;
    return (n ? uiText`${outs.length}장 가운데 ${n}장에 위치정보가 들어 있었습니다. ` : uiText('위치정보가 들어 있던 사진은 없었습니다. ')) + uiText('사진을 새로 저장하면서 숨은 정보를 모두 지웠습니다(화질은 거의 그대로입니다).');
  },
  options: [],
  async run({ files, progress }) {
    const out = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      progress(i / files.length, uiText`${i + 1} / ${files.length}장 지우는 중`);
      let info = null;
      try { info = await readPhotoInfo(f); } catch { /* 읽지 못해도 지우기는 계속 */ }
      const canvas = await fileToCanvas(f);              // 회전 정보는 여기서 그림에 반영됩니다.
      const fmt = /^hei[cf]$/.test(extOf(f.name)) ? 'jpg' : keepFormat(f, canvas);
      const blob = await encode(canvas, fmt, 0.95);
      out.push({ name: uiText`${baseName(f.name)}_정보삭제.${fmt}`, blob, note: describe(info), hadGps: !!(info && info.gps) });
      free(canvas);
      await tick();
    }
    return out;
  },
};
