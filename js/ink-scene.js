import { uiText } from './lang.js';
// 원화의 한지 질감과 나무 도장을 같은 좌표계에서 움직입니다.
import { h, icon } from './core/dom.js';

const painting = 'assets/paper-tray.webp';
const artwork = `
<svg viewBox="0 0 600 400" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <pattern id="paper-grain" patternUnits="userSpaceOnUse" width="64" height="40">
      <image href="${painting}" x="-266" y="-116" width="600" height="400"/>
    </pattern>
    <clipPath id="wood-seal"><path d="M46 247 68 235 94 242 95 325 73 333 46 326Z"/></clipPath>
    <filter id="soft-edge"><feGaussianBlur stdDeviation="1.7"/></filter>
    <mask id="desk-patch" maskUnits="userSpaceOnUse" x="28" y="223" width="80" height="126">
      <path d="m40 241 28-12 32 9 1 91-29 11-32-10Z" fill="white" filter="url(#soft-edge)"/>
    </mask>
    <g id="flying-sheet">
      <path d="M110 166 Q193 117 262 70 Q348 88 453 102 Q423 152 382 202 Q336 202 309 207 Q253 209 207 196 Q155 181 110 166Z" fill="url(#paper-grain)" stroke="#c6ac86" stroke-width="1.2"/>
      <path d="M111 166q13-6 24-12-7 10-6 18Z" fill="#e0cdb2" opacity=".9"/>
      <path d="m264 93 99 16m-118-2 81 13" stroke="#7c7669" stroke-width="1.5" opacity=".48" fill="none"/>
    </g>
  </defs>
  <g class="paper-flight"><use href="#flying-sheet"/></g>
  <g class="paper-flight second-sheet"><use href="#flying-sheet"/></g>
  <g transform="matrix(.99 .17 -.69 .68 208 136)">
    <g class="seal-mark" fill="#aa402d">
      <path fill-rule="evenodd" d="m1 1 54-.8 1 31.2-55 .6Zm3 3 .2 25 48-.5L52 3.8Z"/>
      <text x="28" y="23.5" text-anchor="middle" font-family="Georgia,serif" font-weight="bold" font-size="21">PDF</text>
    </g>
    <g class="ink-splash" fill="#aa402d">
      <circle cx="-10" cy="13" r="1.6"/><circle cx="-4" cy="-5" r="2"/>
      <circle cx="63" cy="25" r="1.7"/><circle cx="67" cy="6" r="1.1"/>
      <circle cx="45" cy="39" r="1"/><circle cx="12" cy="40" r="1.4"/>
    </g>
  </g>
  <g class="seal-rest-mask" mask="url(#desk-patch)">
    <image href="${painting}" y="190" width="600" height="400"/>
  </g>
  <g class="seal-impact"><g clip-path="url(#wood-seal)">
    <image href="${painting}" width="600" height="400"/>
  </g></g>
</svg>`;

export function inkScene() {
  const scene = h('div', { class: 'ink-scene', 'aria-hidden': 'true' });
  const image = h('img', {
    src: painting, alt: '', width: 1100, height: 733, fetchPriority: 'high',
    onload: () => scene.classList.add('painted'),
  });
  scene.append(image);
  scene.insertAdjacentHTML('beforeend', artwork);
  const replay = h('button', {
    class: 'motion-replay', type: 'button', title: uiText('종이와 도장 애니메이션 다시 보기'),
    'aria-label': uiText('종이와 도장 애니메이션 다시 보기'),
    onclick() {
      for (const animation of scene.getAnimations({ subtree: true })) {
        animation.currentTime = 0;
        animation.play();
      }
    },
  }, icon('rotate'));
  return [h('div', { class: 'art-frame' }, scene), replay];
}
