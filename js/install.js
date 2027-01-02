import { locale } from './lang.js';
import { appleMobile, mobile, system, labelShortcut } from './platform.js';
import { h, fill, icon } from './core/dom.js';

// The web app and the native apps are independent. Only offer a download
// from the site. Browser installation remains available as a separate option.
const native = window.fileplyDesktop === true;
const site = !native && /^https?:$/.test(location.protocol);
const top = document.getElementById('desktop-install');
const foot = document.getElementById('install-app');
const mode = matchMedia('(display-mode: standalone), (display-mode: window-controls-overlay)');
const params = new URLSearchParams(location.search);
const requested = params.get('install');
// The public Fileply listing in Microsoft Store.
// Query strings, browser storage and external data cannot change this destination.
const storeProductId = '9P96N0CDM12D';
const storeUrl = /^9[A-Z0-9]{11}$/.test(storeProductId) ? 'https://apps.microsoft.com/detail/'+storeProductId : null;
const t = (ko, en, ja, cn, tw) => ({ko, en, ja, 'zh-CN':cn, 'zh-TW':tw}[locale] || en);
const downloadLabel = t('앱 다운로드','Download app','アプリをダウンロード','下载应用','下載應用程式');
const installLabel = t('앱 설치','Install app','アプリをインストール','安装应用','安裝應用程式');
const guide = t('앱 설치 안내','Install guide','インストール方法','安装指南','安裝指南');
const macNotice = t('Mac 앱은 아직 Apple 공증을 받지 않았습니다.',
  'Apple has not yet notarized the Mac app.','Mac 版はまだ Apple の公証を受けていません。',
  'Mac 版应用尚未经过 Apple 公证。','Mac 版 App 尚未經過 Apple 公證。');
const close = t('닫기','Close','閉じる','关闭','關閉');
const titles = {
  windows:t('Windows용 Fileply','Fileply for Windows','Windows 版 Fileply','Windows 版 Fileply','Windows 版 Fileply'),
  mac:t('Mac용 Fileply','Fileply for Mac','Mac 版 Fileply','Mac 版 Fileply','Mac 版 Fileply'),
  other:guide
};
const dialog = h('dialog',{class:'install-sheet','aria-labelledby':'setup-title'});
const body = h('div',{class:'setup-content'});
const dismiss = h('button',{class:'icon-btn setup-close',type:'button','aria-label':close,
  onclick:()=>dialog.close()},icon('close'));
let pending = null;
let installing = false;
let installed = mode.matches;
let current = system;
function external(url, label) {
  return h('a',{href:url,target:'_blank',rel:'noopener noreferrer'},label);
}

function desktopWebButton() {
  const style = current==='windows' && storeUrl ? 'btn' : 'btn btn-primary';
  if (installed) return h('button',{class:'btn',type:'button',disabled:true},
    t('웹앱 설치됨','Web app installed','Web アプリはインストール済み','网页应用已安装','網頁 App 已安裝'));
  if (pending) return h('button',{class:style+' setup-cta',type:'button',onclick:promptInstall},
    t('웹앱 설치','Install web app','Web アプリをインストール','安装网页应用','安裝網頁 App'));
  return h('button',{class:style+' setup-web-guide',type:'button',
    'aria-controls':'web-install-help','aria-expanded':'false',onclick:event=>{
      const help=body.querySelector('#web-install-help');
      help.hidden=!help.hidden;
      event.currentTarget.setAttribute('aria-expanded',String(!help.hidden));
    }},t('웹앱 설치 방법','Install web app','Web アプリの追加方法','网页应用安装方法','網頁 App 安裝方式'));
}

function webInstallHelp() {
  const browser = /Edg\//.test(navigator.userAgent) ? 'Edge' : /Chrome\//.test(navigator.userAgent) ? 'Chrome'
    : current==='mac' ? 'Safari' : 'Other';
  const instructions = {
    Safari:t('Safari에서 fileply.kr을 열고 파일 → Dock에 추가 → 추가를 선택하세요.',
      'Open fileply.kr in Safari, then choose File → Add to Dock → Add.',
      'Safari で fileply.kr を開き、「ファイル」→「Dock に追加」→「追加」を選びます。',
      '在 Safari 浏览器中打开 fileply.kr，选择“文件”→“添加到程序坞”→“添加”。',
      '在 Safari 打開 fileply.kr，選取「檔案」→「加入 Dock」→「加入」。'),
    Chrome:t('Chrome에서 주소창 오른쪽의 설치 아이콘을 누르거나 ⋮ → 전송, 저장 및 공유 → 페이지를 앱으로 설치를 선택하세요.',
      'In Chrome, click Install in the address bar or choose ⋮ → Cast, save, and share → Install page as app.',
      'Chrome のアドレスバーのインストールアイコン、または ⋮ →「キャスト、保存、共有」→「ページをアプリとしてインストール」を選びます。',
      '在 Chrome 地址栏点按安装图标，或在 ⋮ 菜单的“投放、保存和分享”中选择将网页安装为应用。',
      '在 Chrome 網址列按一下安裝圖示，或在 ⋮ 選單的「投放、儲存及分享」中將網頁安裝為應用程式。'),
    Edge:t('Edge 주소창 오른쪽의 앱 설치 아이콘을 누른 뒤 ‘설치’를 선택하세요.',
      'In Edge, click the app install icon in the address bar and choose Install.',
      'Edge のアドレスバーのアプリのインストールアイコンを押し、「インストール」を選びます。',
      '点按 Edge 地址栏中的应用安装图标，然后选择“安装”。','按一下 Edge 網址列的安裝圖示，再選取「安裝」。'),
    Other:t('Edge나 Chrome에서 fileply.kr을 열고 주소창 오른쪽의 앱 설치 아이콘을 누르세요.',
      'Open fileply.kr in Edge or Chrome and select the install icon in the address bar.',
      'Edge または Chrome で fileply.kr を開き、アドレスバーのインストールアイコンを押します。',
      '使用 Edge 或 Chrome 打开 fileply.kr，然后点按地址栏中的安装图标。',
      '使用 Edge 或 Chrome 開啟 fileply.kr，再按一下網址列的安裝圖示。')
  };
  return h('p',{id:'web-install-help',hidden:true},instructions[browser]);
}

function macChoices(button) {
  return h('div',{class:'setup-mac'},
    h('div',{class:'setup-notice'},
      h('strong',null,macNotice),
      h('p',null,t('처음 열 때 macOS가 실행을 차단할 수 있습니다. 보안 설정을 바꾸지 않고 사용하려면 웹앱을 선택하세요.',
        'macOS may block the app the first time you open it. Choose the web app to keep your security settings unchanged.',
        '初回起動時に macOS が実行をブロックする場合があります。セキュリティ設定を変更せずに使うには Web アプリを選んでください。',
        '首次打开时，macOS 可能会阻止应用运行。如不想更改安全设置，请选择网页应用。',
        '首次打開時，macOS 可能會阻止 App 執行。若不想更改安全性設定，請選擇網頁 App。'))),
    h('div',{class:'setup-choices'},
      h('div',null,h('div',{class:'setup-browser'},desktopWebButton()),
        h('small',null,t('Finder 단축키 없음','No Finder shortcut','Finder ショートカットなし','无访达快捷键','無 Finder 快速鍵'))),
      h('div',null,button,h('small',null,t('Finder 단축키 지원','Finder shortcut','Finder ショートカット対応','支持访达快捷键','支援 Finder 快速鍵'),
        ' ',h('kbd',{'data-shortcut':''},'/')))),
    webInstallHelp());
}

function windowsChoices() {
  const web=h('div',null,h('div',{class:'setup-browser'},desktopWebButton()),
    h('small',null,t('탐색기 단축키 없음','No Explorer shortcut','エクスプローラー連携なし','无资源管理器快捷键','無檔案總管快速鍵')));
  const store=storeUrl && h('div',null,
    h('a',{class:'btn btn-primary setup-store',href:storeUrl,target:'_blank',rel:'noopener noreferrer'},
      t('Microsoft Store에서 설치','Get it on Microsoft Store','Microsoft Store で入手',
        '从 Microsoft Store 获取','從 Microsoft Store 取得'),' ↗'),
    h('small',null,t('탐색기 단축키 지원','Explorer shortcut','エクスプローラーに対応','支持资源管理器快捷键','支援檔案總管快速鍵'),
      ' ',h('kbd',{'data-shortcut':''},'/')));
  return h('div',{class:'setup-windows'},
    !storeUrl && h('div',{class:'setup-notice'},
      h('strong',null,t('Microsoft Store 설치 링크를 사용할 수 없습니다.',
        'The Microsoft Store link is unavailable.','Microsoft Store のリンクを利用できません。',
        'Microsoft Store 链接暂不可用。','Microsoft Store 連結目前無法使用。'))),
    h('div',{class:'setup-choices'},store,web),
    webInstallHelp());
}

function desktop(os) {
  const mac = os === 'mac';
  if (!mac && !storeUrl) return [windowsChoices()];
  const pick = mac ? t('Finder에서 파일 선택','Select files in Finder','Finder でファイルを選択','在访达中选择文件','在 Finder 中選取檔案')
    : t('탐색기에서 파일 선택','Select files in Explorer','エクスプローラーでファイルを選択','在资源管理器中选择文件','在檔案總管中選取檔案');
  const hint = !mac ? t(
    '스토어에서 설치한 뒤 시작 메뉴에서 Fileply를 한 번 실행하세요.',
    'After installing from the Store, open Fileply once from Start.',
    'ストアからインストールしたら、スタートメニューから Fileply を一度起動してください。',
    '从商店安装后，在开始菜单中启动一次 Fileply。',
    '從商店安裝後，請從開始功能表啟動一次 Fileply。'
  ) : t('Fileply가 실행 중이면 선택한 파일이 작업창에 열립니다.',
    'Keep Fileply running to use the shortcut.',
    'Fileply の起動中に使えます。',
    'Fileply 运行时可使用此快捷键。','Fileply 執行時可使用此快速鍵。');
  const demo = os === system ? external(locale === 'ko' ? './about/ko.html#shortcut' : './about/#shortcut',
    t('7초 사용법 보기','Watch the 7s demo','7秒の使い方動画（英語）','观看 7 秒演示（英语）','觀看 7 秒示範（英語）')) : null;
  const shortcut=h('div',{class:'setup-shortcut'},h('div',null,h('strong',null,pick),
    h('span',{'aria-hidden':'true'},'→'),h('kbd',{'data-shortcut':''},'/')),h('p',null,hint,demo && [' ',demo]));
  if (!mac) return [windowsChoices(),shortcut,windowsHelp(),updateHelp(false)];

  const file = 'Fileply.dmg';
  const build = 240;
  const button = h('a',{class:'btn setup-download',
    href:'./downloads/'+file+'?v='+build,download:file},
    icon('download'),t('Mac 앱 다운로드','Download Mac app','Mac 版をダウンロード','下载 Mac 版','下載 Mac 版'));
  const steps = [
    t('Fileply.dmg를 열고 Fileply를 응용 프로그램 폴더로 끌어 놓으세요. 그 폴더에서 앱을 여세요.',
      'Open Fileply.dmg, drag Fileply to Applications and open it from there.',
      'Fileply.dmg を開き、Fileply を「アプリケーション」にドラッグし、そこから起動します。',
      '打开 Fileply.dmg，将 Fileply 拖到“应用程序”，再从该文件夹打开。','打開 Fileply.dmg，將 Fileply 拖到「應用程式」，再從該資料夾開啟。'),
    t('단축키 권한 안내가 뜨면 ‘손쉬운 사용 열기’를 눌러 Fileply를 켜세요. Finder 제어 요청은 용도를 확인한 뒤 허용하세요.',
      'If the shortcut needs access, open Accessibility and enable Fileply. If prompted, review and allow Finder control.',
      '案内が表示されたらアクセシビリティ設定で Fileply をオンにします。必要に応じて内容を確認し、Finder の制御を許可します。',
      '如有提示，请在辅助功能中开启 Fileply。如需控制访达，请确认用途后允许。','如有提示，請在輔助使用中開啟 Fileply。若需要控制 Finder，請確認用途後允許。')
  ];
  const checksum = external('./downloads/'+file+'.sha256?v='+build,'SHA-256');
  const instructions = h('details',{class:'setup-help setup-mac-steps'},
    h('summary',null,t('Mac 앱 설치와 사용법','Install and use the Mac app','Mac 版のインストールと使い方','安装和使用 Mac 版','安裝和使用 Mac 版')),
    h('ol',{class:'setup-steps'},...steps.map(text=>h('li',null,text))),shortcut);
  button.addEventListener('click',()=>{ instructions.open=true; });
  return [
    macChoices(button),instructions,macOpenHelp(),macHelp(),updateHelp(true),
    h('small',{class:'setup-note'},t('Mac 앱 파일 확인','Verify the Mac download','Mac 版のファイル確認','验证 Mac 安装包','驗證 Mac 安裝檔'),' ',checksum)
  ];
}

function macOpenHelp() {
  const region = t('ko-kr','en-us','ja-jp','zh-cn','zh-tw');
  const section = h('details',{class:'setup-help setup-first-open'},
    h('summary',null,t('Mac이 Fileply 실행을 차단했나요?','Did your Mac block Fileply?',
      'Mac で Fileply が開けないとき','Mac 阻止了 Fileply 打开？','Mac 阻止 Fileply 開啟嗎？')),
    h('p',null,macNotice,' ',t(
      'fileply.kr에서 받은 앱이 변조되지 않았음을 확인한 경우에만 진행하세요. 악성 코드가 감지됐거나 앱이 손상됐다는 경고가 뜨면 열지 마세요.',
      'Only continue if you trust the download from fileply.kr and have verified it is unchanged. If your Mac reports malware or a damaged app, do not open it.',
      'fileply.kr から入手し、改ざんされていないことを確認した場合のみ進んでください。マルウェアの検出や破損の警告が出た場合は開かないでください。',
      '仅在确认应用来自 fileply.kr 且未被篡改后继续。如果提示已检测到恶意软件或应用已损坏，请勿打开。',
      '請確認 App 來自 fileply.kr 且未遭竄改後再繼續。如果提示偵測到惡意軟體或 App 已損毀，請勿打開。')),
    h('ol',{class:'setup-steps'},
      h('li',null,t(
        'Apple이 악성 코드 유무를 확인할 수 없다는 경고에서 ‘완료’를 누르세요.',
        'If Apple says it cannot check Fileply for malware, click Done.',
        'Apple が悪質なソフトウェアの有無を確認できないと表示されたら「完了」を押します。',
        '如果 Apple 提示无法检查 Fileply 是否包含恶意软件，请点按“完成”。',
        '如果 Apple 提示無法檢查 Fileply 是否含有惡意軟體，請按一下「完成」。')),
      h('li',null,t(
        '시스템 설정 → 개인정보 보호 및 보안에서 아래로 내려 ‘보안’을 찾으세요.',
        'Open System Settings → Privacy & Security. Scroll down to Security.',
        '「システム設定」→「プライバシーとセキュリティ」を開き、「セキュリティ」までスクロールします。',
        '打开“系统设置”→“隐私与安全性”，向下滚动到“安全性”。',
        '打開「系統設定」→「隱私權與安全性」，向下捲動至「安全性」。')),
      h('li',null,t(
        'Fileply 옆 ‘그래도 열기’를 누르세요. 확인 창에서 ‘열기’를 선택하고 필요하면 Mac에서 인증하세요.',
        'Click Open Anyway next to Fileply, then Open. Authenticate on your Mac if asked.',
        'Fileply の横の「このまま開く」を押し、「開く」を選びます。必要に応じて Mac で認証します。',
        '点按 Fileply 旁的“仍要打开”，然后选择“打开”。如有提示，请在 Mac 上验证身份。',
        '按一下 Fileply 旁的「強制打開」，再選取「打開」。如有提示，請在 Mac 上驗證身分。'))),
    h('p',null,t(
      '버튼은 실행을 시도한 뒤 약 1시간 동안 보입니다. 시간이 지났다면 응용 프로그램에서 Fileply를 다시 열어 보세요.',
      'The button appears for about an hour after you try to open the app. If it expired, try opening Fileply from Applications again.',
      'ボタンが表示されるのは約1時間です。時間が経った場合は「アプリケーション」から Fileply をもう一度開いてください。',
      '按钮会显示约 1 小时。超时后，请从“应用程序”中再次尝试打开 Fileply。',
      '按鈕會顯示約 1 小時。逾時後，請從「應用程式」再次嘗試打開 Fileply。')),
    external('https://support.apple.com/'+region+'/102445',
      t('Apple의 보안 경고 안내 ↗','Apple’s guide to security alerts ↗','Apple のセキュリティ警告について ↗','Apple 安全提醒说明 ↗','Apple 安全提示說明 ↗')),
    h('button',{type:'button',class:'text-button',onclick:()=>{
      section.open=false;
      section.querySelector('summary').focus();
    }},t('설치 안내로 돌아가기','Back to installation','インストール手順に戻る','返回安装指南','返回安裝指南')));
  section.addEventListener('toggle',()=>{ if (section.open) dialog.scrollTop=0; });
  return section;
}

function updateHelp(mac) {
  return h('details',{class:'setup-help setup-updates'},
    h('summary',null,t('자동 업데이트는 언제 적용되나요?','When do updates take effect?',
      '自動更新はいつ適用されますか？','何时自动更新？','何時自動更新？')),
    !mac && h('p',null,t(
      '스토어 앱은 Microsoft Store의 자동 업데이트 설정을 따릅니다. 서명된 작업 화면은 새 창부터 적용됩니다.',
      'The Store app uses Microsoft Store update settings. Verified workspace changes appear in new windows.',
      'ストア版は Microsoft Store の自動更新設定に従います。署名を確認した作業画面は新しいウィンドウに反映されます。',
      '商店版遵循 Microsoft Store 的自动更新设置。已验证的工作区更新将在新窗口中生效。',
      '商店版依照 Microsoft Store 的自動更新設定更新。已驗證的工作區更新會在新視窗套用。')),
    !mac && h('p',null,t(
      '웹앱은 인터넷에 연결된 상태에서 다시 열거나 새로고침하면 최신 작업 화면을 불러옵니다.',
      'Reopen or refresh the web app while online to load the latest workspace.',
      'Web アプリはオンラインで開き直すか再読み込みすると、最新の作業画面を取得します。',
      '联网后重新打开或刷新网页应用即可加载最新工作区。',
      '連線後重新開啟或重新整理網頁 App，即可載入最新工作區。')),
    mac && h('p',null,t(
      '서명과 무결성을 확인한 뒤 작업 화면은 새 창부터, 앱은 완전히 종료할 때 업데이트합니다. 업데이트 확인 시 선택한 파일이나 파일 정보는 보내지 않습니다.',
      'Fileply verifies each update. Workspace changes apply in new windows. The app updates when you quit. Update checks send no selected files or file details.',
      '署名と整合性を確認後、新しいウインドウから画面の更新を適用し、アプリは終了時に更新します。選択したファイルやその情報は送信しません。',
      '验证签名和完整性后，工作界面在新窗口中更新，应用在完全退出时更新。检查更新不会发送所选文件或文件信息。',
      '驗證簽章和完整性後，工作介面在新視窗中更新，應用程式在完全結束時更新。檢查更新不會傳送所選檔案或檔案資訊。')),
    mac && h('p',null,t(
      '메뉴 막대의 /를 눌러 ‘Fileply 종료’를 선택하세요. 같은 메뉴에서 ‘앱 자동 업데이트’를 끌 수 있습니다.',
      'Choose / in the menu bar, then Quit Fileply. You can turn off automatic app updates in the same menu.',
      'メニューバーの / から Fileply を終了します。同じメニューでアプリの自動更新をオフにできます。',
      '在菜单栏点击 / 并退出 Fileply。也可在该菜单中关闭应用自动更新。',
      '在選單列按一下 / 並結束 Fileply。也可在此選單中關閉應用程式自動更新。')));
}

function macHelp() {
  return h('details',{class:'setup-help setup-permissions'},
    h('summary',null,t('단축키 권한 설정 방법','How to enable the shortcut','アクセス権の設定方法','如何开启权限','如何開啟權限')),
    h('p',null,t(
      '시스템 설정 → 개인정보 보호 및 보안 → 손쉬운 사용에서 Fileply를 켜세요. ‘기기 제어 및 데이터 접근’으로 표시될 수도 있습니다. 목록에 없으면 +를 눌러 응용 프로그램의 Fileply를 추가하세요.',
      'Go to System Settings → Privacy & Security → Accessibility and enable Fileply. If missing, click + and add Fileply from Applications.',
      'システム設定 → プライバシーとセキュリティ → アクセシビリティで Fileply を有効にします。一覧にない場合は + で追加します。',
      '在系统设置 → 隐私与安全性 → 辅助功能中开启 Fileply。若未列出，请点 + 从“应用程序”添加。',
      '在系統設定 → 隱私權與安全性 → 輔助使用中開啟 Fileply。若未列出，請按 + 從「應用程式」加入。')),
    h('p',null,t(
      'Finder 제어를 거절했다면 같은 화면의 자동화 → Fileply에서 Finder를 켜세요. 직접 파일을 열 때는 이 권한이 필요 없습니다.',
      'If you denied Finder access, enable Finder under Automation → Fileply. These permissions are for the shortcut. You can open files manually without them.',
      'Finder を拒否した場合は「オートメーション」→ Fileply で Finder をオンにします。手動で開く場合は不要です。',
      '如已拒绝，请在自动化 → Fileply 中启用访达。手动打开文件无需这些权限。',
      '如已拒絕，請在自動化 → Fileply 中啟用 Finder。手動開啟檔案無需這些權限。')),
    external('https://support.apple.com/'+(locale==='ko'?'ko-kr':'en-us')+'/guide/mac-help/mh43185/mac',
      t('Apple의 권한 안내 ↗','Apple permission guide ↗','Apple の説明 ↗','Apple 支持 ↗','Apple 支援 ↗')));
}
function windowsHelp() {
  return h('details',{class:'setup-help'},
    h('summary',null,t('실행이나 단축키가 안 되나요?','Trouble opening Fileply or using the shortcut?',
      '起動やショートカットで困ったとき','无法启动或使用快捷键？','無法啟動或使用快速鍵？')),
    h('p',null,t(
      'Microsoft WebView2 설치 안내가 뜨면 안내에 따라 설치하고 Fileply를 다시 여세요.',
      'If prompted, install Microsoft WebView2 and reopen Fileply.',
      'Microsoft WebView2 の案内が出たら、インストールして Fileply を開き直してください。',
      '如有提示，请安装 Microsoft WebView2 并重新打开 Fileply。','如有提示，請安裝 Microsoft WebView2 並重新開啟 Fileply。')),
    h('p',null,t(
      '알림 영역에서 Fileply 아이콘을 우클릭해 단축키가 일시 정지됐는지 확인하세요. 검색창이나 파일 이름을 입력할 때는 단축키가 작동하지 않습니다.',
      'Right-click Fileply in the system tray and check that the shortcut is active. It stays off while you search or rename a file.',
      '通知領域で Fileply を右クリックし、ショートカットが有効か確認してください。検索や名前の変更中は使えません。',
      '右键点击系统托盘中的 Fileply，检查快捷键是否已暂停。搜索或重命名文件时快捷键不生效。',
      '在系統匣的 Fileply 圖示上按右鍵，確認快速鍵是否已暫停。搜尋或重新命名檔案時快速鍵不會生效。')),
    external('./desktop/windows/webview2/LICENSE.txt','WebView2 License'),' · ',
    external('./desktop/windows/webview2/NOTICE.txt','Notices'));
}
function browserOption() {
  if (installed) return h('p', null, t(
    '브라우저에서 이미 설치한 앱입니다.', 'This web app is already installed.',
    'この Web アプリはインストール済みです。','已安装此网页应用。','已安裝此網頁應用程式。'));
  if (pending) return h('button',{type:'button',class:'text-button setup-cta',onclick:promptInstall},installLabel);
  if (appleMobile) return h('p',null,t(
    'Safari에서 공유 버튼을 누른 뒤 ‘홈 화면에 추가’를 선택하세요.',
    'In Safari, tap Share, then Add to Home Screen.',
    'Safari の共有から「ホーム画面に追加」を選びます。',
    '在 Safari 中轻点“分享”，再选“添加到主屏幕”。','在 Safari 中點選「分享」，再選「加入主畫面」。'));
  return h('p',null,t('브라우저 메뉴에서 앱 설치 또는 홈 화면에 추가를 선택하세요.',
    'Choose Install app or Add to Home Screen in your browser menu.',
    'ブラウザのメニューからインストールしてください。','请使用浏览器菜单安装。','請使用瀏覽器選單安裝。'));
}
function render() {
  const os = current;
  const arch = os === 'mac' ? 'DMG · macOS 15+ · Apple Silicon / Intel' : 'Windows 10 / 11';
  const alternatives = mobile ? [] : ['mac','windows'].filter(other=>other!==os);
  const switchLabel = t('다른 운영체제용 앱','Other operating system','別の OS 用アプリ','其他系统版本','其他系統版本');
  fill(body,
    h('div',{class:'setup-heading'},h('img',{src:'./assets/icon-192.png',width:46,height:46,alt:''}),
      h('div',null,h('h2',{id:'setup-title'},titles[os]),os==='other'?null:h('small',null,arch))),
    ...(os==='other' ? [] : desktop(os)),
    h('div',{class:'setup-bottom'},...alternatives.map(other=>
      h('button',{type:'button',class:'text-button setup-platform',onclick:()=>{
        current=other;
        render();
        dialog.scrollTop=0;
        dismiss.focus();
      }},os==='other' ? titles[other] : switchLabel)),
      os==='other' && h('div',{class:'setup-browser'},browserOption())));
  labelShortcut(body);
}
function show(os=system) {
  current=mobile ? 'other' : os;
  render();
  dialog.scrollTop=0;
  if (!dialog.open) dialog.showModal();
}
function display() {
  if (!site) return;
  const label = system === 'other' && !installed ? installLabel : downloadLabel;
  top.hidden = mobile || (installed && system === 'other');
  top.setAttribute('aria-label',label);
  top.title=label;
  fill(top,icon('download'),h('span',null,label));
  foot.hidden = mobile && installed;
  foot.textContent = mobile ? installLabel : guide;
  // A deferred browser event must not collapse the permission instructions.
  if (dialog.open) {
    if (current!=='other') body.querySelector('#web-install-help').hidden=true;
    fill(body.querySelector('.setup-browser'), current==='other' ? browserOption() : desktopWebButton());
  }
}
async function promptInstall() {
  if (installing || installed || !pending) return;
  const event=pending;
  pending=null;
  installing=true;
  try {
    const result=await event.prompt() || await event.userChoice;
    if (result?.outcome==='accepted') {
      markInstalled();
      if (dialog.open) dialog.close();
    }
  } catch { if (!dialog.open) show('other'); }
  finally { installing=false; display(); }
}
export function markInstalled() {
  installed=true;
  pending=null;
  display();
}
if (site) {
  dialog.append(dismiss,body);
  document.body.append(dialog);
  dialog.addEventListener('click',event=>{
    if(event.target!==dialog) return;
    const box=dialog.getBoundingClientRect();
    if(event.clientX<box.left || event.clientX>box.right || event.clientY<box.top || event.clientY>box.bottom) dialog.close();
  });
  top.onclick=()=>show();
  foot.onclick=()=>mobile && pending ? promptInstall() : show();
  window.addEventListener('beforeinstallprompt',event=>{
    event.preventDefault();
    if (installed) return;
    pending=event;
    display();
  });
  window.addEventListener('appinstalled',markInstalled);
  mode.addEventListener('change',()=>{ if(mode.matches) markInstalled(); });
  display();
  if (!installed && ['1','mac','windows'].includes(requested)) {
    const target=requested==='1' ? system : requested;
    const openGuide=()=>{
      if (document.querySelector('dialog:modal')) return;
      show(target);
      if (current==='mac' && params.get('help')==='open') {
        const section=body.querySelector('.setup-first-open');
        section.open=true;
        dialog.scrollTop=0;
      }
    };
    if (document.readyState==='complete') queueMicrotask(openGuide);
    else window.addEventListener('load',openGuide,{once:true});
  }
}
