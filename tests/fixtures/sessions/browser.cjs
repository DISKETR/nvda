'use strict'
// Optional Playwright smoke tests. A disposable browser context isolates all
// page storage. Only the local docs server is reachable from the test pages.
const assert = require('node:assert/strict')
const launch = require('../../pa.cjs')
const origin = 'http://127.0.0.1:8316/'
const fixed = new Date('2026-12-24T18:45:00Z')

async function exercise(browser) {
  const page = await browser.newPage({viewport:{width:1280,height:900}})
  page.setDefaultTimeout(6000)
  const errors = []
  let calls = 0, broken = false, online
  page.on('pageerror',e => errors.push(e.message))
  await page.clock.setFixedTime(fixed)
  await page.addInitScript(() => {
    const register = window.setInterval
    window.setInterval = (fn,period,...args) => {
      if (period === 30000) window.testVisibleTick = fn
      return register(fn,period,...args)
    }
  })
  await page.route('**/*', route => {
    const request = route.request(), url = request.url()
    if (request.method() !== 'GET') errors.push('unexpected ' + request.method())
    if (!url.startsWith(origin) || request.method() !== 'GET') return route.abort('internetdisconnected')
    if (url.endsWith('/data/daily.csv')) {
      calls++
      if (broken) return route.abort()
    }
    if (url.endsWith('/data/sessions.json') && online) return route.fulfill({json:online})
    return route.continue()
  })
  const main = page.locator('#workspace')
  const ready = () => page.locator('#status').filter({hasText:'已核对'}).waitFor()
  const read = () => main.innerText()
  const check = async () => {
    assert.doesNotMatch(await read(),/NaN|undefined|核对失败/)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),false)
  }
  try {
    await page.goto(origin + 'modules/sessions/preview.html')
    await ready()
    assert.match(await read(),/13:45/)
    assert.match(await read(),/收盘确认/)
    assert.doesNotMatch(await read(),/合成测试/)
    for (const width of [1280,390,320]) {
      await page.setViewportSize({width,height:900})
      for (const [scenario,text] of [['empty',/缺少连续/],['error',/交易日历越界/],['late',/尚未到齐/],['cycle',/收盘确认/]]) {
        await page.selectOption('#scenario',scenario)
        await ready()
        assert.match(await read(),text)
        await check()
      }
      await main.locator('[data-phase="intra"]').press('Enter')
      assert.match(await read(),/临时倾向/)
      const versions = main.locator('.detail-grid select')
      assert.equal(await versions.locator('option').count(),2)
      await versions.selectOption('0')
      assert.match(await main.locator('.transition').first().innerText(),/待确认/)
      await versions.selectOption('1')
      assert.match(await main.locator('.transition').first().innerText(),/偏多/)
      await main.locator('summary').first().press('Enter')
      assert.match(await read(),/上调收入指引/)
      await check()
    }
    const result = await page.evaluate(() => {
      const s = NVDAResearch.sessions, ctx = s.sample('cycle')
      ctx.news[0].title = '<img src=x onerror="alert(1)">'
      const host = document.createElement('div')
      const prepared = s.compute(ctx)
      const first = s.mount(host,ctx)
      const second = s.mount(host,{...ctx,bars:[],inputs:{sessions:prepared}})
      first()
      const count = host.querySelectorAll('.phase').length
      const escaped = !host.querySelector('img') && host.textContent.includes('<img')
      second()
      return [count,escaped,host.childElementCount,localStorage.length]
    })
    assert.deepEqual(result,[3,true,0,0])
    await page.selectOption('#scenario','live')
    await ready()
    assert.equal(await page.evaluate(() => localStorage.length),0)
    await page.goto(origin + 'lab.html')
    await ready()
    const saved = () => page.evaluate(() => {
      const key = Object.keys(localStorage).find(k => k.includes(':sessions:'))
      return JSON.parse(localStorage.getItem(key))
    })
    const prior = await saved()
    assert.equal(prior.snapshots.length,1)
    const before = calls
    await page.evaluate(() => {
      for (let i=0;i<5;i++) {
        window.dispatchEvent(new Event('focus'))
        document.getElementById('refresh').click()
      }
    })
    await ready()
    assert.equal(calls,before+1)
    assert.deepEqual(await saved(),prior)
    await page.evaluate(() => {
      Object.defineProperty(document,'hidden',{configurable:true,value:true})
      document.dispatchEvent(new Event('visibilitychange'))
      window.dispatchEvent(new Event('focus'))
    })
    assert.equal(calls,before+1)
    await page.evaluate(() => {
      delete document.hidden
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await ready()
    assert.equal(calls,before+2)
    await page.clock.setFixedTime(new Date('2026-12-24T18:51:00Z'))
    await page.evaluate(() => window.testVisibleTick())
    await ready()
    assert.equal(calls,before+3)
    assert.deepEqual(await saved(),prior)
    broken = true
    await page.reload()
    await ready()
    assert.match(await read(),/缺少连续/)
    assert.match(await read(),/收盘确认/)
    assert.deepEqual(await saved(),prior)
    online = prior
    await page.evaluate(() => localStorage.clear())
    await page.reload()
    await ready()
    assert.match(await read(),/发布快照/)
    online = {version:1,snapshots:[{...prior.snapshots[0],journal:'should not render'}]}
    await page.locator('#refresh').click()
    await ready()
    assert.match(await read(),/公开历史未能核验/)
    assert.doesNotMatch(await read(),/should not render/)
    assert.match(await read(),/发布快照/)
    broken = false
    await page.setViewportSize({width:1280,height:900})
    for (const key of ['live','daily','journal']) {
      await page.goto(origin + 'index.html' + (key === 'live' ? '' : '#' + key))
      if (key !== 'live') await page.reload()
      await page.waitForFunction(k => S.page === k && !!synced && !desk.checking,key)
      assert.equal(await page.locator('main.page-'+key+' .siteFoot a[href="lab.html"]').count(),0)
      assert.equal(await page.locator('.rail .brand,.liveTop .mobilebrand').count(),0)
      assert.equal(await page.evaluate(() => liveLast().date),'2026-12-24')
      assert.equal(await page.evaluate(() => liveLast().name),'偏多')
    }
    await page.goto(origin+'Tidal-NVDA.html')
    await page.locator('[data-do="go:dailySample"]').first().click()
    assert.equal(await page.evaluate(() => biasNow().date),'2025-05-29')
    assert.deepEqual(errors,[])
    console.log('Preview, phone, refresh, storage recovery, live, #daily, #journal and archive OK')
  } finally { await page.close() }
}

;(async () => {
  const browser = await launch()
  try { await exercise(browser) }
  finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode=1 })
