import { uiText } from '../lang.js';
// PDF 암호 걸기 — 열 때 암호를 묻게 하거나, 인쇄·복사·고치기를 제한합니다(qpdf, AES-256).
import { baseName, UserError } from '../core/files.js';
import { qpdf } from '../core/pdf.js';
import { plainBytes } from './_op-pdfimg.js';

/** 관리 암호를 비워 두었을 때 쓰는 무작위 암호 */
function randomPassword(len = 16) {
  const set = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const buf = new Uint32Array(1), max = Math.floor(0x100000000 / set.length) * set.length;
  let s = '';
  while (s.length < len) { crypto.getRandomValues(buf); if (buf[0] < max) s += set[buf[0] % set.length]; }
  return s;
}
const ascii = s => /^[\x21-\x7e]+$/.test(s);
const isOpen = o => o.kind !== 'limit';

export default {
  action: uiText('암호 걸기'),
  dropTitle: uiText('암호를 걸 PDF를 골라 주세요'),
  help: [
    uiText('PDF를 넣고 열기 암호를 두 번 적습니다.'),
    uiText('인쇄·복사·고치기를 허용할지 고릅니다.'),
    uiText('암호를 잊으면 열 수 없으니 안전한 곳에 적어 두세요. 암호는 파일과 다른 경로(전화·문자)로 알려 주세요.'),
  ],
  options: [
    { id: 'kind', type: 'seg', label: uiText('보호 방법'), default: 'open', choices: [['open', uiText('열 때 암호 묻기')], ['limit', uiText('제한만 걸기')]], hint: uiText('‘제한만 걸기’는 누구나 열 수 있지만 인쇄·복사·고치기를 막습니다.') },
    { id: 'user', type: 'text', label: uiText('열기 암호'), default: '', placeholder: uiText('영문·숫자·기호 4자 이상'), showIf: isOpen, hint: uiText('파일을 여는 사람은 누구나 이 암호를 입력해야 합니다.') },
    { id: 'user2', type: 'text', label: uiText('암호 다시 입력'), default: '', showIf: isOpen },
    { type: 'heading', label: uiText('허용할 것') },
    { id: 'print', type: 'check', label: uiText('인쇄'), default: true },
    { id: 'copy', type: 'check', label: uiText('글자·그림 복사'), default: false },
    { id: 'modify', type: 'check', label: uiText('내용 고치기'), default: false },
    { id: 'owner', type: 'text', label: uiText('관리 암호 (선택)'), default: '', hint: uiText('제한을 풀 때 쓰는 암호입니다. 비워 두면 무작위로 정해져 쉽게 풀 수 없습니다.') },
  ],
  resultNote: uiText('암호를 잊으면 파일을 열 수 없습니다. 안전한 곳에 적어 두세요.'),
  async run({ files, opts, progress }) {
    const file = files[0];
    const open = isOpen(opts);
    const user = open ? String(opts.user || '') : '';
    let owner = String(opts.owner || '');
    if (open) {
      if (!user) throw new UserError(uiText('열기 암호를 적어 주세요.'));
      if (user.length < 4) throw new UserError(uiText('암호는 4자 이상으로 적어 주세요.'));
      if (user !== String(opts.user2 || '')) throw new UserError(uiText('두 번 적은 암호가 서로 다릅니다.'));
      if (!ascii(user)) throw new UserError(uiText('암호는 영문·숫자·기호로 적어 주세요. 한글이나 빈칸이 들어가면 다른 프로그램에서 열리지 않을 수 있습니다.'));
    } else if (opts.print && opts.copy && opts.modify) throw new UserError(uiText('모두 허용하면 걸 제한이 없습니다. 막을 것을 하나 이상 꺼 주세요.'));
    if (owner && !ascii(owner)) throw new UserError(uiText('관리 암호도 영문·숫자·기호로 적어 주세요.'));
    if (owner && owner === user) throw new UserError(uiText('관리 암호는 열기 암호와 다르게 적어 주세요.'));
    if (!owner) owner = randomPassword();
    progress(0.2, uiText('문서를 읽는 중'));
    const bytes = await plainBytes(file);         // 이미 암호가 걸린 파일은 먼저 풉니다
    progress(0.5, uiText('암호를 거는 중'));
    let out;
    try {
      out = await qpdf(bytes, ['--encrypt', user, owner, '256',
        '--print=' + (opts.print ? 'full' : 'none'), '--extract=' + (opts.copy ? 'y' : 'n'), '--modify=' + (opts.modify ? 'all' : 'none'), '--']);
    } catch (e) {
      if (e.name === 'LibError') throw e;
      throw new UserError(uiText('암호를 걸지 못했습니다. 파일이 손상되었다면 ‘PDF 복구’를 먼저 써 보세요.'));
    }
    return { name: baseName(file.name) + (open ? uiText('_암호.pdf') : uiText('_제한.pdf')), bytes: out };
  },
};
