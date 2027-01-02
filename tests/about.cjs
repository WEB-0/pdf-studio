const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:19743/';
(async()=>{
  const b=await chromium.launch({channel:'chrome'});
  try {
    const p=await b.newPage({reducedMotion:"no-preference"});
    p.setDefaultTimeout(18000);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.addInitScript(() => {
      Object.defineProperty(navigator, 'userAgentData', {value:{platform:location.pathname.endsWith('ko.html')?'Windows':'macOS'}});
    });
    for(const lang of ['ko','en']){
      const path=base+'about/'+(lang==='ko'?'ko.html':'');
      await p.goto(path);
      await p.evaluate(()=>document.fonts.ready);
      assert.equal(await p.locator('html').getAttribute('lang'),lang);
      assert.equal(await p.locator('#privacy details').count(),5);
      assert.equal(await p.locator('.facts a[href="#privacy"]').count(),1);
      assert.match(await p.locator('.intro p').innerText(),lang==='ko'?/사용자의 기기/:/on your device/);
      assert.match(await p.locator('#privacy').textContent(),/GitHub Pages/);
      assert.match(await p.locator('#privacy').textContent(),/Cloudflare/);
      assert.match(await p.locator('#privacy').textContent(), /Microsoft Store/);
      assert.doesNotMatch(await p.content(), /Fileply\.exe/i);
      assert.equal(await p.locator('.safety-links a').count(),2);
      await p.locator('#privacy details').evaluateAll(list => list.forEach(d => { d.open=true; }));
      const macHelp = p.locator('#privacy [data-platform="mac"] a[href*="help=open"]');
      assert.equal(await macHelp.getAttribute('href'), 'https://fileply.kr/?lang='+lang+'&install=mac&help=open');
      assert.equal(await macHelp.isVisible(), lang==='en'); // The test emulates Windows in Korean and Mac in English.
      const notice = await p.innerText('#privacy');
      assert.match(notice, lang==='ko' ? /직접 선택한[^.]+\. 신체 노출 콘텐츠 공유는 금지/ : /people you choose and trust\. Sharing content that contains nudity is prohibited/);
      assert.doesNotMatch(notice, /2\.[01]/);
      assert.match(notice, lang==='ko' ? /앱 자동 업데이트/ : /automatic app updates/);
      assert.match(notice, lang==='ko' ? /Windows/ : /Finder/);
      assert.doesNotMatch(notice, lang==='ko' ? /Finder|손쉬운 사용/ : /Windows|WebView2/);
      const illustration = p.locator('.art .still');
      assert.match(await illustration.getAttribute('src'), /assets\/folder\/still\.webp/);
      assert.ok(await illustration.evaluate(e=>e.naturalWidth >= 660 && e.naturalWidth > e.naturalHeight));
      await p.waitForSelector('.art.layered');
      assert.deepEqual(await p.locator('.art .part').evaluateAll(parts => parts.map(part =>
        [part.classList[1], part.complete && part.naturalWidth > 0]
      )), ['folder-back','paper','movie','photo','folder-cover'].map(name=>[name,true]));
      // Hovering a sheet lifts it without disabling its topic link.
      for (const [id,layer] of [['doc','paper'],['photo','photo'],['av','movie']]) {
        await p.locator('[data-pick='+id+']').hover();
        await p.waitForFunction(layer => {
          const element = document.querySelector('.art .'+layer);
          const transform = getComputedStyle(element).transform;
          return transform !== 'none' && new DOMMatrixReadOnly(transform).m42 < -5;
        }, layer);
      }
      await p.mouse.move(1,1);
      assert.equal(await p.locator('.primary').evaluate(e=>e.href),base+'?lang='+lang);
      assert.equal(await p.locator('a.tool').count(),12);
      assert.deepEqual(await p.evaluate(async()=>{
        const {getTool}=await import('../js/registry.js');
        return [...document.querySelectorAll('.tool,.safety-links a')].map(el=>el.hash.slice(2)).filter(id=>!getTool(id));
      }),[]);
      for(const width of [320,390,768,850,1366]){
        await p.setViewportSize({width,height:830});
        for(const key of ['doc','photo','av','convert']){
          await p.locator('#'+key).check();
          assert.equal(await p.locator('.tool:visible').count(),3);
          assert.equal(await p.locator('.'+key+' .tool:visible').count(),3);
          assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        }
      }
      await p.click('.language');
      assert.equal(await p.locator('html').getAttribute('lang'),lang==='ko'?'en':'ko');
      await p.goto(path);
      await p.click('.secondary');
      await p.locator('.fileitem').nth(1).waitFor();
      await p.click('.work-run .btn-primary');
      await p.waitForSelector('.result-item');
      for (const width of [320, 1024, 1500]) {
        await p.setViewportSize({width,height:1020});
        const ext = p.locator('.result-item .name-row .ext').first();
        assert.equal((await ext.innerText()).trim(), '.pdf');
        assert.equal(await ext.evaluate(el=>{
          const range = document.createRange();
          range.selectNodeContents(el);
          return range.getClientRects().length;
        }), 1, 'Keep the PDF extension on one line');
        assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      }
      assert.equal(await p.evaluate(async()=>{
        const {shelf}=await import('./js/core/shelf.js');
        const {openDoc}=await import('./js/core/pdf.js');
        const doc=await openDoc(shelf.selection[0]);
        try{return doc.numPages;}finally{await doc.destroy();}
      }),2);
      console.log(lang,'about layout, tool links, language and two-page live example passed');
    }
    // A missing layer must not replace the still with an incomplete stack.
    const fallback = await b.newPage({ serviceWorkers:'block', reducedMotion:'no-preference' });
    fallback.setDefaultTimeout(7000);
    fallback.on('pageerror',e=>errors.push(e.message));
    await fallback.route('**/assets/folder/movie.webp', route => route.abort());
    await Promise.all([fallback.waitForEvent('requestfailed', r => r.url().endsWith('/folder/movie.webp')), fallback.goto(base+'about/')]);
    await fallback.waitForSelector('.art.ready .still');
    assert.equal(await fallback.locator('.art .part').count(),0);
    await fallback.locator('[data-pick=photo]').click();
    assert.ok(await fallback.locator('#photo').isChecked());
    assert.deepEqual(errors,[]);
  } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
