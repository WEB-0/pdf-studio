import { uiText } from '../lang.js';
// PDF 암호 풀기 — 열기 암호와 인쇄·복사 제한을 없앤 사본을 만듭니다.
import { baseName, readBytes, UserError } from '../core/files.js';
import { looksEncrypted, plainBytes } from './_op-pdfimg.js';

export default {
  action: uiText('암호 풀기'),
  dropTitle: uiText('암호를 풀 PDF를 골라 주세요'),
  help: [
    uiText('암호가 걸린 PDF를 넣습니다. 열기 암호가 있으면 암호를 묻습니다.'),
    uiText('‘암호 풀기’를 누르면 암호와 인쇄·복사 제한이 없는 사본이 만들어집니다.'),
    uiText('암호를 모르는 파일은 풀 수 없습니다.'),
  ],
  options: [],
  note: uiText('내가 권한을 가진 문서에만 사용하세요. 열기 암호를 모르는 파일은 풀 수 없습니다.'),
  async run({ files, progress }) {
    const file = files[0];
    if (!looksEncrypted(await readBytes(file))) throw new UserError(uiText('암호가 걸려 있지 않은 파일입니다.'));
    progress(0.4, uiText('암호를 푸는 중'));
    const bytes = await plainBytes(file);        // 빈 암호로 먼저 해 보고, 안 되면 암호를 묻습니다
    return { name: baseName(file.name) + uiText('_암호해제.pdf'), bytes };
  },
};
