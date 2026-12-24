// Run with Chrome and playwright-core: node tests/favorites.cjs http://localhost:4173/
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({channel: 'chrome'});
  try {
    const ctx = await browser.newContext();
    const [catalog, tool] = await Promise.all([ctx.newPage(), ctx.newPage()]);
    const url = process.argv[2] || 'http://localhost:4173/';
    await catalog.goto(url + '?lang=en#/tools');
    await catalog.evaluate(() => localStorage.setItem('ps:fav', '[]'));
    await catalog.reload();
    await tool.goto(url + '?lang=en#/merge');
    await tool.locator('.fav-btn').waitFor();
    const body = await tool.locator('.tool-body').elementHandle();
    await catalog.fill('.search-inp','merge');
    await tool.click('.fav-btn');
    await catalog.waitForSelector('.save-tool[data-tool="merge"][aria-pressed="true"]');
    assert.equal(await catalog.inputValue('.search-inp'), 'merge');
    await catalog.goto(url + '?lang=en#/favorites');
    await catalog.click('.save-tool[data-tool="merge"]');
    await tool.waitForSelector('.fav-btn[aria-pressed="false"]');
    assert.ok(await body.evaluate(el => el.isConnected));
    await tool.click('.fav-btn');
    await catalog.waitForSelector('.save-tool[data-tool="merge"]');
    console.log('Favorites sync passed');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
