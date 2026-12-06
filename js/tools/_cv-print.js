// 문서를 격리된 틀(iframe) 안에 넣고 브라우저의 인쇄 기능으로 PDF를 만들 때 쓰는 공통 함수
// hwp-to-pdf, doc-to-pdf 가 함께 씁니다.

export const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// 틀 안의 문서는 스크립트를 실행할 수 없고(sandbox), 바깥 주소의 그림·글꼴도 불러오지 못합니다(CSP).
const CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src data:">`;

/** 틀에 넣을 HTML 문서 전체를 만듭니다. css 는 <style id="base">, optCss 는 <style id="opt"> 로 들어갑니다. */
export function frameHtml({ title = '', css = '', optCss = '', body = '' }) {
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8">${CSP}<title>${esc(title)}</title>`
    + `<style id="base">${css}</style><style id="opt">${optCss}</style></head><body>${body}</body></html>`;
}

/**
 * 격리된 틀을 만들어 parent 에 붙이고, 내용이 다 실리면 돌려줍니다.
 * parent 를 주지 않으면 화면 밖에 숨겨 둡니다(인쇄 전용).
 */
export function makeFrame(html, { parent = null, cls = '' } = {}) {
  return new Promise(resolve => {
    const f = document.createElement('iframe');
    f.setAttribute('sandbox', 'allow-same-origin allow-modals');
    if (cls) f.className = cls;
    if (!parent) f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    f.addEventListener('load', () => resolve(f), { once: true });
    f.srcdoc = html;
    (parent || document.body).append(f);
  });
}

/** 틀의 내용을 인쇄합니다. 인쇄 창의 기본 파일 이름이 문서 이름이 되도록 제목을 잠깐 바꿉니다. */
export function printFrame(frame, title) {
  const win = frame.contentWindow;
  const old = document.title;
  if (title) document.title = title;
  const restore = () => { document.title = old; };
  win.addEventListener('afterprint', restore, { once: true });
  setTimeout(restore, 60000);
  win.focus();
  win.print();
}
