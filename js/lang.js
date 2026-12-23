// An explicit URL always wins. Only a deliberate switch changes the preference.
const override = new URLSearchParams(globalThis.location?.search).get('lang');
function preference() {
  try { return localStorage.getItem('ps:language'); } catch { return null; }
}
export const english = (['en', 'ko'].includes(override) ? override : preference()) === 'en';
const translations = english ? (await import('./lang-en.js')).default : null;

// Translate source literals before rendering, never file names or document contents.
// Substitute parameters once, even when a file name contains placeholder syntax.
export function uiText(source, ...args) {
  if (typeof source === 'string') return translations?.[source] ?? source;
  const key = source.reduce((s, part, i) => s + '@' + i + part);
  return (translations?.[key] ?? key).replace(/@(\d+)/g, (_, n) => String(args[Number(n) - 1]));
}
