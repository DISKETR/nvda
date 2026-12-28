'use strict'
// Render the published response, including when the daily and news feeds are unavailable.
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {resolve} = require('node:path')
const {buildHome} = require('../scripts/nvda_sessions/home.cjs')
const launch = require('./pa.cjs')
const read = file => readFileSync(resolve(__dirname,'../docs',file),'utf8')
const csv = read('data/daily.csv')
const rows = csv.trimEnd().split(/\r?\n/)
const date = rows.at(-1).split(',')[0]
const html = buildHome(read('index.html'), csv, date)
const base = process.env.NVDA_TEST_URL || 'http://127.0.0.1:8316/'
;(async()=>{
  const browser = await launch()
  try {
    for (const width of [1440,390,320]) {
      const p = await browser.newPage({viewport:{width,height:910}})
      const errors = []
      p.setDefaultTimeout(8000)
      p.on('pageerror',e=>errors.push(e.message))
      await p.clock.setFixedTime(new Date(date+'T22:00:00Z'))
      await p.addInitScript(()=>{
        window.emptyStates = []
        new MutationObserver(list=>{
          for (const change of list) for (const node of change.addedNodes) {
            if (node.nodeType===1 && /正在核验收盘数据|正在读取 NVDA 日线|收盘数据不可用/.test(node.innerText||''))
              window.emptyStates.push(node.nodeName)
          }
        }).observe(document,{childList:true,subtree:true})
      })
      let releaseMain, releaseDaily
      const main = new Promise(r=>{releaseMain=r})
      const daily = new Promise(r=>{releaseDaily=r})
      let failure = true
      await p.route('**/*',async r=>{
        const url = r.request().url()
        if (url===base) return r.fulfill({contentType:'text/html; charset=utf-8',body:html})
        if (!url.startsWith(base)) return r.abort('internetdisconnected')
        if (url.endsWith('assets/main.js')) await main
        if (url.endsWith('data/daily.csv')) {
          await daily
          return failure ? r.abort('failed') : r.fulfill({contentType:'text/csv',body:csv})
        }
        return r.continue()
      })
      async function check(stage) {
        assert.equal(await p.locator('.price strong').innerText(),Number(rows.at(-1).split(',')[4]).toFixed(2))
        assert.ok((await p.locator('.marketstatus').innerText()).includes(date))
        assert.ok((await p.locator('.biasTitle strong').innerText()).trim())
        assert.equal(await p.locator('.brand,.mobilebrand').count(),0)
        assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
        assert.deepEqual(await p.evaluate(()=>window.emptyStates),[])
        if (process.env.NVDA_CAPTURE) await p.screenshot({path:process.env.NVDA_CAPTURE+'/'+stage+'-'+width+'.png'})
      }
      await p.goto(base,{waitUntil:'commit'})
      await p.waitForSelector('.closePreview #publicChart svg')
      await check('static')
      releaseMain()
      await p.waitForSelector('#publicChart canvas')
      await check('pending')
      releaseDaily()
      await p.waitForSelector('.syncWarn')
      await check('failed')
      failure=false
      await p.waitForFunction(()=>!desk.checking)
      await p.locator('.syncWarn [data-do="refreshDesk"]').click()
      await p.waitForFunction(()=>!desk.checking&&!desk.fail)
      assert.equal(await p.locator('.syncWarn').count(),0)
      await p.reload()
      await p.waitForFunction(()=>!desk.checking&&!!synced)
      await check('reopened')
      assert.deepEqual(errors,[])
      console.log(width+'px: verified published HTML, delayed scripts and CSV, network failure, retry and reload')
      await p.close()
    }
  } finally { await browser.close() }
})().catch(e=>{console.error(e);process.exitCode=1})
