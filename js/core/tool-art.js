// 큰 그림과 작은 도구 목록에서 같은 작업을 같은 사물로 표시합니다.
import { h } from './dom.js';

const paintings = new Set(['merge', 'nup', 'hwp', 'redact']);
const atlas = new URL('../../assets/icons/tools.svg', import.meta.url);

export function toolArt(name) {
  if (paintings.has(name)) {
    const src = new URL(name + '.webp', atlas);
    return h('img', { class: 'tool-art', src: src.href, alt: '', draggable: false });
  }
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 40 40');
  svg.setAttribute('class', 'tool-art');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const shape = document.createElementNS(ns, 'use');
  shape.setAttribute('href', atlas.href + '#' + name);
  svg.append(shape);
  return svg;
}
