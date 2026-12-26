// Run with Chrome and playwright-core: node tests/start.cjs http://localhost:4173/
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage();
    const url = process.argv[2] || 'http://localhost:4173/';
    const errors = [];
    p.setDefaultTimeout(15000);
    p.on('pageerror', error => errors.push(error.message));
    const fit = async () => {
      await p.evaluate(() => document.fonts.ready);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    };
    await p.goto(url + '?lang=ko');
    await p.locator('.hero-cta').waitFor();
    await p.click('.top-nav a[href="#/tools/hangul"]');
    await p.locator('.catalog h1').waitFor();
    for (const id of ['hwp-copies', 'hwp-batch', 'hwp-to-pdf', 'image-to-hwpx', 'pdf-to-hwpx', 'merge']) {
      assert.equal(await p.locator('.tool-link[href="#/' + id + '"]').count(), 1);
    }
    await p.click('#brand');
    await p.locator('.hero-cta').waitFor();
    await p.fill('.search-inp', 'HWPX');
    assert.ok(await p.locator('.tool-link[href="#/hwp-copies"]').count());
    await p.fill('.search-inp', '');
    const names = await p.evaluate(async () => {
      const { lib } = await import('./js/core/libs.js');
      const { HwpDocument } = await lib.rhwp();
      const doc = HwpDocument.createEmpty();
      const dataTransfer = new DataTransfer();
      try {
        doc.createBlankDocument();
        doc.insertText(0, 0, 0, '학급 안내');
        dataTransfer.items.add(new File([doc.exportHwpx()], '안내.hwpx'));
      } finally { doc.free(); }
      const { sampleFiles } = await import('./js/sample.js');
      dataTransfer.items.add((await sampleFiles())[0]);
      const c = document.createElement('canvas');
      c.getContext('2d').fillRect(0, 0, 80, 60);
      dataTransfer.items.add(new File([await new Promise(resolve => c.toBlob(resolve))], '사진.png', { type: 'image/png' }));
      document.querySelector('.studio-hero').dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
      return Array.from(dataTransfer.files, file => file.name);
    });
    assert.deepEqual(await p.locator('.start-row span').allTextContents(), names);
    assert.equal(await p.locator('.start-grid button').count(), 1);
    await p.click('.start-grid [data-tool=merge]');
    await p.locator('.fileitem').nth(2).waitFor();
    assert.deepEqual(await p.locator('.fi-name').allTextContents(), names);
    await p.click('.work-side .btn-primary');
    await p.locator('.result-item span.fi-meta').filter({ hasText: '3쪽' }).waitFor();
    assert.match(await p.locator('.result-item').innerText(), /3쪽/);

    for (const width of [320, 390, 768, 1024, 1440]) {
      await p.setViewportSize({ width, height: 840 });
      await p.goto(url + '?lang=en');
      await p.getByRole('button', { name: 'Choose files' }).waitFor();
      await fit();
      const input = p.locator('.studio-hero input');
      const file = name => ({ name, buffer: Buffer.from('x'), mimeType: 'application/octet-stream' });
      const longName = 'long'.repeat(40) + '.hwpx';
      await input.setInputFiles([file(longName), file('b.hwp')]);
      await fit();
      assert.equal(await p.locator('.start-grid [data-tool=hwp-copies]').count(), 0);
      await input.setInputFiles(file('unsupported.zip'));
      assert.equal(await p.locator('.start-grid button').count(), 0);
      await p.locator('.start-row button').last().click();
      assert.equal(await p.locator('.start-row').count(), 2);
      await p.click('.start-grid [data-tool=hwp-batch]');
      await p.locator('.fileitem').nth(1).waitFor();
      assert.deepEqual(await p.locator('.fi-name').allTextContents(), [longName, 'b.hwp']);
      await fit();
      if (width <= 1020) {
        await p.click('#toggle-rail');
        assert.ok(await p.locator('#rail:modal').isVisible());
        await p.keyboard.press('Escape');
        await p.click('#toggle-rail');
      }
      await p.click('#brand');
      await p.locator('.hero-cta').waitFor();
      assert.equal(await p.locator('.start-row').count(), 0);
      await input.setInputFiles(file('worksheet.docx'));
      assert.equal(await p.locator('.start-grid [data-tool=doc-to-pdf]').count(), 1);
      await p.click('.start-top button');
      assert.ok(await p.locator('.hero-cta').isVisible());
      await p.click('.layout-toggle [data-id=list]');
      assert.ok(await p.locator('.tool-grid.as-list').isVisible());
      await p.click('.layout-toggle [data-id=grid]');
      if (width > 1020) {
        await p.click('#toggle-rail');
        assert.equal(await p.locator('#rail').isVisible(), false);
        await p.click('#toggle-rail');
        await p.click('.top-nav a[href="#/recent"]');
        await p.locator('.tool-link[href="#/hwp-batch"]').waitFor();
        await p.click('.catalog-heading .text-button');
        await p.locator('.catalog-empty').waitFor();
      }
    }
    await p.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await p.click('#brand');
    await p.locator('.hero-cta').waitFor();
    assert.match(await p.locator('#brand img').evaluate(el => getComputedStyle(el).colorScheme), /light/);
    const chooser = p.waitForEvent('filechooser');
    await p.keyboard.press('Control+o');
    assert.ok((await chooser).isMultiple());
    await p.click('.tool-link[href="#/merge"]');
    await p.click('#view-name a[href="#/tools/organize"]');
    await p.locator('.tool-link[href="#/split"]').waitFor();
    assert.deepEqual(errors, []);
    console.log('Home selection, mixed three-page export, responsive layout and batch handoff passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
