'use strict'
// Optional end-to-end check against the local preview. No public requests.
const assert = require('node:assert/strict')
const open = require('../../pa.cjs')
const patterns = require('../../../docs/modules/patterns')
const { sample } = require('./recognition.cjs')
const url = 'http://127.0.0.1:8313/modules/patterns/preview.html'

async function verify(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 930 }, hasTouch: width < 600 })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(5000)
  await page.route('**/*', route => route.request().url().startsWith('http://127.0.0.1:8313/')
    ? route.continue() : route.abort())
  await page.goto(url)
  const rows = page.locator('#scan .pt-row:visible')
  const text = selector => page.locator(selector).innerText()
  const choose = value => page.selectOption('#scenario', value)
  async function check() {
    assert.equal(await rows.count(), 6)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    assert.doesNotMatch(await text('#scan'), /undefined|NaN|Infinity/)
  }
  await page.waitForSelector('#scan .pt-row')
  await page.evaluate(() => document.fonts.ready)
  await check()
  assert.match(await text('#notice'), /真实日线/)
  assert.match(await text('#scan'), /数据缺口/)
  const buttons = page.locator('.pt-buttons button')
  await buttons.nth(1).press('Enter')
  assert.equal(await rows.count(), 3)
  await buttons.nth(2).press('Space')
  assert.equal(await rows.count(), 3)
  assert.match(await rows.first().innerText(), /做空/)
  await page.selectOption('.pt-select', 'triggered')
  assert.equal(await rows.count(), 0)
  assert.ok(await page.locator('.pt-empty').isVisible())
  for (const [value, expected] of Object.entries({
    candidate: /候选/, intra: /0\.05/, volume: /成交量还差 30,000 股/, trigger: /已触发/, stop: /失效/, empty: /缺数据/, error: /缺数据/
  })) {
    await choose(value)
    await check()
    const focus = rows.nth(1).locator('summary')
    assert.match(await focus.innerText(), expected)
    await focus.press('Enter')
    const detail = rows.nth(1).locator('.pt-detail')
    assert.ok(await detail.isVisible())
    await check()
    if (value === 'trigger') {
      assert.match(await detail.innerText(), /2\.00 : 1/)
      await page.selectOption('.pt-select', 'triggered')
      assert.equal(await rows.count(), 1)
    }
    if (value === 'error') assert.match(await text('#notice'), /第 1 行，需要 10 列/)
    await page.click('#reload')
    await page.click('#reload')
    assert.equal(await page.locator('#scan .pt-scan').count(), 1)
    await check()
  }
  const { next } = sample(patterns, 'bad_news_reversal_long')
  const unsafe = '<img src=x onerror="window.unsafe=1">'
  // Rebuild the candidate from hostile text, then display the cached trigger.
  const original = sample(patterns, 'bad_news_reversal_long').start
  original.news[0].source = next.news[0].source = unsafe
  next.config.activeSetups = patterns.compute(original).data.setups
  next.inputs.patterns = patterns.compute(next)
  next.inputs.patterns.warnings.push(unsafe)
  const safe = await page.evaluate(test => {
    const root = document.getElementById('scan')
    const { mount } = globalThis.NVDAResearch.patterns
    const raw = structuredClone(test)
    delete raw.inputs.patterns
    const cleanup = mount(root, raw)
    const liveRows = root.querySelector('.pt-table').textContent
    cleanup()
    const first = mount(root, test)
    const same = liveRows === root.querySelector('.pt-table').textContent
    const second = mount(root, test)
    first()
    const ok = same && root.querySelectorAll('.pt-triggered').length === 1 && !root.querySelector('img') &&
      root.querySelector('.pt-table').textContent.includes('<img') && root.querySelector('.pt-notices').textContent.includes('<img') &&
      !window.unsafe
    second()
    second()
    return ok && !root.children.length
  }, next)
  assert.ok(safe)
  assert.deepEqual(errors, [])
  await page.close()
  console.log('Preview passed at', width)
}

;(async () => {
  const browser = await open()
  try {
    for (const width of [1366, 390, 768, 320]) await verify(browser, width)
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
