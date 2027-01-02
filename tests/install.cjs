// Use a clean Chrome or Edge profile. This does not install anything on the host.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
const channel = process.argv[3] || 'chrome';
const requireStore = process.env.FILEPLY_EXPECT_STORE === '1';
const publishedId = '9P96N0CDM12D';

// Chromium may send a real offer after our simulated dismissal. Keep the
// installability check, but only let this test's simulated offers reach the app.
function isolatePrompt() {
  window.addEventListener('beforeinstallprompt', event => {
    if (!event.isTrusted) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, {capture:true});
}

async function checkNoDesktopDownload(page) {
  // Include hidden links, collapsed details, accessible labels and checksum URLs.
  assert.equal(await page.locator('a[href*=".exe" i], [download*=".exe" i], .setup-portable, .setup-exe-warning').count(),0);
  const sheet = page.locator('.install-sheet');
  assert.equal(await sheet.locator('.setup-download, [download], a[href*="downloads/" i]').count(),0);
  assert.doesNotMatch(await sheet.evaluate(el=>el.outerHTML),
    /\bEXE\b|Fileply\.dmg|직접 다운로드|Direct download|直接ダウンロード|直接下载|直接下載/i);
}

async function checkStoreFallback(page) {
  await checkNoDesktopDownload(page);
  assert.equal(await page.locator('.setup-store, a[href^="https://apps.microsoft.com/"]').count(),0);
  assert.equal(await page.locator('.setup-choices .btn').count(),1);
  assert.equal(await page.locator('.setup-shortcut').count(),0);
  const notice = page.locator('.setup-windows .setup-notice');
  assert.ok(await notice.isVisible());
  assert.match(await notice.innerText(),/Microsoft Store/);
  assert.ok(await page.isVisible('.setup-windows .setup-browser button'));
}

async function checkStore(page, id) {
  await checkNoDesktopDownload(page);
  const store = page.locator('a.setup-store');
  assert.equal(await store.count(),1,'Expected one Microsoft Store link');
  assert.equal(await page.locator('.setup-windows a[href^="https://apps.microsoft.com/"]').count(),1);
  assert.equal(await store.getAttribute('href'),'https://apps.microsoft.com/detail/'+id);
  assert.equal(await store.getAttribute('target'),'_blank');
  assert.match(await store.getAttribute('rel'),/\bnoopener\b/);
  assert.match(await store.getAttribute('rel'),/\bnoreferrer\b/);
  assert.equal(await page.locator('.setup-windows .setup-notice').count(),0);
  assert.match(await store.innerText(),/Microsoft Store/);
  assert.match(await page.innerText('.setup-shortcut'),/Fileply/);
  assert.doesNotMatch(await page.innerText('.setup-windows'),/배포를 준비|is planned|配布を準備|正在准备|正在準備/);
  assert.equal(await page.locator('.setup-choices .btn').count(),2);
  assert.equal(await page.locator('.setup-choices .btn-primary').count(),1);
  assert.ok(await page.isVisible('.setup-choices > :first-child .setup-store.btn-primary'));
  assert.ok(await page.isVisible('.setup-choices .setup-browser button'));
}

// Test both release states without navigating to a product or invoking a native installer.
async function storeChoices(browser) {
  // The installed PWA's service worker must not serve a cached real module
  // in place of a fixture, or cache a test ID for any subsequent page.
  const ctx = await browser.newContext({serviceWorkers:'block'});
  await ctx.addInitScript(isolatePrompt);
  const p = await ctx.newPage();
  p.setDefaultTimeout(10000);
  try {
    await p.addInitScript(()=>Object.defineProperty(navigator,'userAgentData',{value:{platform:'Windows'}}));
    let product = '';
    const js = fs.readFileSync(path.join(__dirname,'../js/install.js'),'utf8');
    const setting = /const storeProductId = '[^']*';/;
    assert.match(js,setting);
    await p.route(/\/js\/install\.js(?:\?v=\d+)?$/,route=>route.fulfill({
      contentType:'text/javascript',body:js.replace(setting,'const storeProductId = '+JSON.stringify(product)+';')
    }));
    const testId='9TEST0000001';
    for (const value of ['',testId+'/other',testId]) {
      product=value;
      await p.goto(base+'?lang=ko&install=windows&storeProductId=9INVALIDXXXX');
      await p.waitForSelector('.setup-windows');
      if (value!==testId) {
        await checkStoreFallback(p);
        assert.match(await p.innerText('.setup-notice'),/Microsoft Store 설치 링크를 사용할 수 없습니다/);
        await p.click('.setup-browser .setup-web-guide');
        assert.match(await p.innerText('#web-install-help'),channel==='msedge'?/Edge/:/Chrome/);
        continue;
      }
      await checkStore(p,testId);
      if(process.env.INSTALL_SHOTS) await p.screenshot({path:path.join(process.env.INSTALL_SHOTS,channel+'-win-store-test.png')});
      await p.click('.setup-updates summary');
      assert.match(await p.innerText('.setup-updates'),/Microsoft Store.*웹앱/s);
      await checkNoDesktopDownload(p);
      for(const width of [320,414,1060]) {
        await p.setViewportSize({width,height:780});
        assert.ok(await p.locator('.install-sheet').evaluate(el=>el.scrollWidth<=el.clientWidth));
      }
    }
  } finally { await ctx.close(); }
}

(async () => {
  const ctx = await chromium.launchPersistentContext('', { channel, acceptDownloads:true });
  const errors = [];
  try {
    await ctx.addInitScript(isolatePrompt);
    const page = await ctx.newPage();
    ctx.on('weberror', e => errors.push(e.error().message));
    ctx.setDefaultTimeout(15000);
    const shot = async name => {
      if (process.env.INSTALL_SHOTS) await page.screenshot({path:path.join(process.env.INSTALL_SHOTS, channel+'-'+name+'.png')});
    };
    async function checkMacDownload() {
      const link = page.locator('.setup-download');
      const name = 'Fileply.dmg', build = 240;
      assert.equal(await link.getAttribute('download'), name);
      assert.equal(await link.getAttribute('href'), './downloads/'+name+'?v='+build);
      assert.equal(await page.locator('.setup-note a').getAttribute('href'), './downloads/'+name+'.sha256?v='+build);
      assert.match(await page.innerText('.setup-updates summary'), /자동 업데이트/);
      const copy = await page.textContent('.install-sheet');
      assert.doesNotMatch(copy, /2\.[01]|기존 사용자|이전 버전|업그레이드|교체하세요/);
      assert.doesNotMatch(copy, /Windows|탐색기|파일 탐색기|WebView2|Fileply\.exe|HOX|ODT/);
      await page.click('.setup-updates summary');
      assert.match(await page.innerText('.setup-updates'), /서명과 무결성.*새 창.*완전히 종료/);
      assert.match(await page.innerText('.setup-updates'), /선택한 파일이나 파일 정보는 보내지 않습니다/);
      assert.match(await page.innerText('.setup-updates'), /메뉴 막대.*Fileply 종료/);
      assert.match(await page.innerText('.setup-updates'), /앱 자동 업데이트.*끌 수 있습니다/);
      await page.click('.setup-updates summary');
      const file = await ctx.request.get(await link.evaluate(a=>a.href));
      assert.equal(file.status(), 200);
      assert.ok(fs.readFileSync(path.join(__dirname,'../downloads',name)).equals(await file.body()));
      const sum = await ctx.request.get(await page.locator('.setup-note a').evaluate(a=>a.href));
      assert.equal(await sum.text(), fs.readFileSync(path.join(__dirname,'../downloads',name+'.sha256'),'utf8'));
      await checkShortcut();
    }
    async function checkShortcut() {
      assert.equal(await page.innerText('.setup-shortcut kbd'), '/');
      const demo = page.locator('.setup-shortcut a');
      assert.equal(await demo.getAttribute('href'), './about/ko.html#shortcut');
      assert.equal(await demo.getAttribute('target'), '_blank');
      assert.match(await demo.getAttribute('rel'), /noopener/);
    }
    await page.addInitScript(() => {
      if (!location.search.includes('testWin')) {
        Object.defineProperty(navigator,'userAgentData',{value:{platform:'macOS'}});
      }
    });
    await page.goto(base + '?lang=ko&install=1');
    await page.locator('.install-sheet[open]').waitFor();
    assert.match(await page.innerText('.install-sheet'), /Finder/);
    assert.doesNotMatch(await page.innerText('.install-sheet'), /단축어|Fileply\.exe/);
    assert.equal(await page.locator('a[href$=".shortcut"]').count(), 0);
    assert.equal(await page.innerText('.setup-notice strong'),'Mac 앱은 아직 Apple 공증을 받지 않았습니다.');
    assert.match(await page.innerText('.setup-notice p'), /보안 설정.*웹앱/);
    assert.match(await page.innerText('.setup-choices'), /웹앱 설치.*Finder 단축키 없음.*Mac 앱 다운로드.*Finder 단축키 지원/s);
    assert.ok(await page.evaluate(()=>document.querySelector('.setup-notice').getBoundingClientRect().bottom <=
      document.querySelector('.setup-download').getBoundingClientRect().top));
    await shot('mac');
    // Never open an OS installer. A simulated browser prompt tests both outcomes.
    const files = [];
    page.on('download',file=>files.push(file.suggestedFilename()));
    async function offerWeb(outcome) {
      await page.evaluate(outcome=>{
        window.attempts ??= 0;
        const event = new Event('beforeinstallprompt',{cancelable:true});
        event.prompt=async()=>{ window.attempts++;return {outcome}; };
        window.dispatchEvent(event);
      },outcome);
    }
    await offerWeb('dismissed');
    await page.click('.setup-choices .setup-cta');
    assert.equal(await page.evaluate(()=>window.attempts),1);
    assert.ok(await page.isVisible('.install-sheet[open]'));
    await page.click('.setup-web-guide');
    assert.match(await page.innerText('#web-install-help'),channel==='msedge'?/Edge/:/Chrome/);
    await page.click('.setup-web-guide');
    assert.deepEqual(files,[]);
    const [dmg] = await Promise.all([page.waitForEvent('download'),page.click('.setup-download')]);
    assert.deepEqual(files,['Fileply.dmg']);
    assert.equal(await dmg.failure(),null);
    assert.ok(await page.isVisible('.setup-mac-steps[open] .setup-shortcut'));
    await checkMacDownload();
    await page.click('.setup-mac-steps summary');
    const first = page.locator('.setup-first-open');
    assert.equal(await first.evaluate(el=>el.open),false);
    await first.locator('summary').click();
    assert.match(await first.innerText(), /변조.*악성 코드.*손상.*열지 마세요/);
    assert.match(await first.innerText(), /완료.*개인정보 보호 및 보안.*Fileply 옆 ‘그래도 열기’.*약 1시간/s);
    assert.equal(await first.locator('a').getAttribute('href'),'https://support.apple.com/ko-kr/102445');
    await first.locator('summary').click();
    const help = page.locator('.setup-permissions');
    await help.locator('summary').click();
    assert.match(await help.innerText(), /개인정보 보호 및 보안 → 손쉬운 사용/);
    assert.match(await help.innerText(), /자동화 → Fileply/);
    await shot('permission');
    const cdp = await ctx.newCDPSession(page);
    const { manifest, errors:manifestErrors } = await cdp.send('Page.getAppManifest');
    const {installabilityErrors} = await cdp.send('Page.getInstallabilityErrors');
    console.log(channel, manifest?.id, manifestErrors, installabilityErrors);
    assert.deepEqual(manifestErrors, []);
    assert.deepEqual(installabilityErrors, []);
    assert.equal(manifest.id, new URL('./',base).href);
    const handlers = await page.evaluate(async () => (await (await fetch(document.querySelector("[rel=manifest]").href)).json()).file_handlers);
    assert.equal(handlers.length, 1);
    assert.equal(new URL(handlers[0].action, base).href, manifest.id);
    await page.keyboard.press('Escape');
    await page.locator('.install-sheet').waitFor({state:'hidden'});
    await shot('home');
    assert.ok(await page.locator('#desktop-install').isVisible());

    await page.goto(base + '?lang=ko&install=mac&help=open');
    await page.waitForSelector('.setup-first-open[open] summary');
    assert.ok(await page.locator('.setup-close').evaluate(el => el.getBoundingClientRect().top>=0));
    await shot('mac-open');
    for (const width of [320, 640, 1280]) {
      await page.setViewportSize({width,height:740});
      assert.ok(await page.locator('.install-sheet').evaluate(el=>el.scrollWidth<=el.clientWidth));
    }
    await first.locator('button').click();
    assert.ok(await page.locator('.setup-download').isVisible());
    assert.equal(await first.evaluate(el=>el.open),false);
    await offerWeb('accepted');
    await page.click('.setup-choices .setup-cta');
    await page.locator('.install-sheet').waitFor({state:'hidden'});
    assert.deepEqual(files,['Fileply.dmg']);
    await page.click('#desktop-install');
    assert.equal(await page.innerText('.setup-browser button:disabled'),'웹앱 설치됨');

    // Emulate Windows on a Mac/Linux test host, without changing browser defaults.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'userAgentData', {value:{platform:'Windows'}});
    });
    await page.goto(base + '?lang=ko&install=1&testWin');
    await page.locator('.setup-windows').waitFor();
    // Use the served module, before any fixture intercepts a request.
    const hasStore = await page.locator('.setup-store').count() > 0;
    if (requireStore || hasStore) {
      await checkStore(page,publishedId);
      assert.match(await page.innerText('.setup-shortcut'), /탐색기/);
      assert.match(await page.innerText('.setup-shortcut'),/시작 메뉴에서 Fileply를 한 번 실행/);
      await checkShortcut();
    } else await checkStoreFallback(page);
    await shot('win');
    await offerWeb('dismissed');
    await page.click('.setup-browser .setup-cta');
    await page.click('.setup-web-guide');
    assert.match(await page.innerText('#web-install-help'),channel==='msedge'?/Edge/:/Chrome/);
    await page.click('.setup-web-guide');
    assert.deepEqual(files,['Fileply.dmg']);
    await checkNoDesktopDownload(page);
    assert.equal(await first.count(),0);
    assert.equal(await page.locator('.setup-mac').count(),0);
    for (const width of [320, 768, 1024, 1440]) {
      await page.setViewportSize({width,height:780});
      assert.ok(await page.locator('.install-sheet').evaluate(el => el.scrollWidth <= el.clientWidth));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await page.click('.setup-close');
    // Do not invoke the native prompt in an automated test.
    await page.evaluate(() => {
      window.requests = 0;
      const e = new Event('beforeinstallprompt',{cancelable:true});
      e.prompt = async () => { window.requests++; return {outcome:'accepted'}; };
      window.dispatchEvent(e);
    });
    await page.click('#desktop-install');
    assert.equal(await page.evaluate(()=>window.requests),0);
    await page.click('.setup-cta');
    await page.locator('.install-sheet').waitFor({state:'hidden'});
    assert.equal(await page.locator('#desktop-install').getAttribute('aria-label'), '앱 다운로드');
    await page.click('#desktop-install');
    await page.locator('.setup-windows').waitFor();
    assert.equal(await page.evaluate(()=>window.requests),1);
    await checkNoDesktopDownload(page);
    await page.click('.setup-platform');
    assert.equal(await page.locator('.setup-download').getAttribute('download'),'Fileply.dmg');
    assert.equal(await page.locator('.setup-cta').count(),0);
    // Force a specific platform with an explicit link, then check that a fresh
    // open re-detects the system. Do not offer desktop downloads on iPadOS.
    const labels = {en:'Open Anyway',ja:'このまま開く','zh-CN':'仍要打开','zh-TW':'強制打開'};
    for (const [lang,label] of Object.entries(labels)) {
      await page.goto(base + '?lang='+lang+'&install=mac&help=open&testWin');
      await page.locator('.setup-first-open[open]').waitFor();
      assert.ok((await first.innerText()).includes(label));
      await first.locator('button').click();
      assert.equal(await page.locator('.setup-download').getAttribute('download'),'Fileply.dmg');
      assert.doesNotMatch(await page.textContent('.install-sheet'),/2\.[01]|Windows|Fileply\.exe/);
      await page.click('.setup-close');
      await page.click('#desktop-install');
      await page.locator('.setup-windows').waitFor();
      if (requireStore || hasStore) await checkStore(page,publishedId);
      else await checkStoreFallback(page);
      assert.doesNotMatch(await page.textContent('.install-sheet'),/2\.[01]|Mac|Finder|Fileply\.dmg/);
    }
    if (hasStore) {
      const shortcut = await ctx.newPage();
      await shortcut.route('**/assets/desktop-settings.json', route =>
        route.fulfill({contentType:'application/json',body:'{"shortcut":"shift-slash"}'}));
      await shortcut.goto(base+'?lang=ko&install=windows');
      await shortcut.locator('.setup-shortcut kbd').filter({hasText:'Shift + /'}).waitFor({timeout:8000});
      await shortcut.close();
    }
    await storeChoices(ctx.browser());

    const tablet = await ctx.newPage();
    await tablet.addInitScript(() => {
      Object.defineProperty(navigator,'userAgentData',{value:{platform:'macOS'}});
      Object.defineProperty(navigator,'maxTouchPoints',{value:5});
    });
    for (const target of ['1','windows']) {
      await tablet.goto(base+'?lang=ko&install='+target);
      await tablet.locator('.install-sheet[open]').waitFor();
      await checkNoDesktopDownload(tablet);
      assert.equal(await tablet.locator('.setup-store,.setup-platform').count(),0);
      assert.equal(await tablet.locator('#desktop-install').isVisible(),false);
      assert.doesNotMatch(await tablet.textContent('.install-sheet'),/Microsoft Store|Windows|Finder/);
      assert.match(await tablet.innerText('.setup-browser'),/Safari/);
    }
    await tablet.close();
    assert.deepEqual(errors, []);
    console.log(channel,'Store routing, web-only fallback, Mac download and checksum, permissions, PWA file handlers and layout passed');
  } finally { await ctx.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
