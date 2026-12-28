'use strict'
// Optional, offline integration with a temporary docs server on 127.0.0.1:8316.
// --branches reads only the ten fixed JS/CSS files below. No working tree changes.
const assert = require('node:assert/strict')
const path = require('node:path')
const {execFileSync} = require('node:child_process')
const launch = require('../../pa.cjs')
const origin = 'http://127.0.0.1:8316'
const keys = ['regime', 'strength', 'patterns', 'opportunities', 'backtest']
const project = path.resolve(__dirname, '../../..')
const overrides = new Map()
if (process.argv.includes('--branches')) {
  for (const key of keys) {
    for (const file of ['index.js', 'style.css']) {
      const relative = 'modules/' + key + '/' + file
      overrides.set('/' + relative, execFileSync('git', ['show', 'feat/nvda-' + key + ':docs/' + relative],
        {cwd: project, encoding: 'utf8'}))
    }
  }
}

// Even within a disposable browser context, replace all persistence with a
// per-document in-memory test double. Only the application's adapter writes.
function fixture() {
  const values = new Map(), writes = []
  const storage = {
    getItem(key) { return values.get(key) ?? null },
    setItem(key, value) { values.set(key, value); writes.push(key) }
  }
  Object.defineProperty(window, 'localStorage', {value: storage})
  window.testEventWrites = () => writes.filter(key => key.startsWith('tidal-nvda:v1:opportunities:')).length
}

async function exercise(browser, width) {
  const phone = width < 700
  const page = await browser.newPage({viewport: {width, height: phone ? 780 : 920}, isMobile: phone, hasTouch: phone})
  page.setDefaultTimeout(7000)
  const errors = [], requested = []
  let omitRegime = false
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(fixture)
  await page.clock.setFixedTime(new Date('2026-09-23T20:45:00.000Z'))
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url())
    if (request.method() !== 'GET') errors.push('Unexpected request: ' + request.method())
    if (url.origin !== origin || request.method() !== 'GET') return route.abort('internetdisconnected')
    if (!url.pathname.startsWith('/nvda/')) errors.push('Path escaped /nvda/: ' + url.pathname)
    url.pathname = url.pathname.slice('/nvda'.length)
    requested.push(url.pathname)
    if (omitRegime && url.pathname === '/modules/regime/index.js') return route.fulfill({status: 404})
    if (overrides.has(url.pathname)) {
      return route.fulfill({contentType: url.pathname.endsWith('.js') ? 'text/javascript' : 'text/css',
        body: overrides.get(url.pathname)})
    }
    return route.continue({url: url.href})
  })

  const view = page.locator('#workspace')
  const ready = () => page.locator('#status').filter({hasText: '已核对'}).waitFor()
  const writeCount = () => page.evaluate(() => window.testEventWrites())
  async function select(key) {
    const target = page.locator('nav a[href="#' + key + '"]')
    await target.press('Enter')
    await view.locator('.nvda-' + key).first().waitFor()
    await fit(key)
  }
  async function fit(key) {
    const width = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    assert.ok(width <= 1, key + ' overflow ' + width + 'px')
    assert.doesNotMatch(await view.innerText(), /undefined|NaN|显示失败|时点不符|待接入/)
  }
  try {
    await page.goto(origin + '/nvda/lab.html')
    await ready()
    await fit('sessions')
    await select('regime')
    assert.match(await view.innerText(), /2026-09-23/)
    await select('strength')
    await view.getByRole('button', {name: '20 日', exact: true}).press('Enter')
    assert.match(await view.innerText(), /20 日比较起点/)
    await select('patterns')
    assert.match(await view.innerText(), /等待下一交易日收盘|候选/)
    await select('opportunities')
    await view.getByText(/1 条事件/).waitFor()
    assert.equal(await writeCount(), 1)
    assert.ok(!requested.includes('/modules/backtest/index.js'))
    await select('backtest')
    assert.equal(await view.locator('.bt-results').count(), 0)
    await view.locator('.bt-run').press('Enter')
    await view.locator('.bt-results').first().waitFor()
    assert.match(await view.innerText(), /回测完成/)
    await fit('backtest results')
    assert.equal(await writeCount(), 1)
    await select('sessions')
    await select('opportunities')
    await page.locator('#refresh').click()
    await ready()
    await view.getByText(/1 条事件/).waitFor()
    assert.equal(await writeCount(), 1)
    await page.clock.setFixedTime(new Date('2026-09-24T20:45:00.000Z'))
    await page.locator('#refresh').click()
    await view.getByText(/2 条事件/).waitFor()
    assert.match(await view.innerText(), /已失效/)
    assert.equal(await writeCount(), 2)
    await page.clock.setFixedTime(new Date('2026-09-26T16:00:00.000Z'))
    await page.locator('#refresh').click()
    await view.getByText(/已核验本地历史 2 条事件/).waitFor()
    assert.equal(await writeCount(), 2)
    assert.equal(await view.locator('.op-actions').count(), 0)
    for (const key of keys) {
      for (const file of ['index.js', 'style.css']) {
        assert.equal(requested.filter(name => name === '/modules/' + key + '/' + file).length, 1, key + '/' + file)
      }
    }
    await page.clock.setFixedTime(new Date('2026-09-23T20:45:00.000Z'))
    await page.goto(origin + '/nvda/modules/sessions/preview.html')
    await ready()
    await page.locator('nav a[href="#opportunities"]').press('Enter')
    await view.getByText(/只读预览/).waitFor()
    assert.equal(await writeCount(), 0)
    omitRegime = true
    await page.goto(origin + '/nvda/lab.html#regime')
    await ready()
    await view.getByText(/待接入/).waitFor()
    await select('strength')
    assert.match(await view.innerText(), /板块相对强弱/)
    assert.equal(await writeCount(), 0)
    assert.deepEqual(errors, [])
    console.log('Sessions browser integration OK:', width, 'px, six modules, candidate, invalidation, backtest, holiday, preview isolation, missing regime')
  } catch (error) {
    console.error({width, errors, requests: requested.slice(-20), page: (await page.locator('body').innerText()).slice(0, 750)})
    throw error
  } finally { await page.close() }
}

;(async () => {
  const browser = await launch()
  try {
    for (const width of [1380, 320]) await exercise(browser, width)
  } finally { await browser.close() }
})().catch(error => {
  console.error(error)
  process.exitCode = 1
})
