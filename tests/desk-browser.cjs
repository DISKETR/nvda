'use strict'
// Run with a local HTTP server rooted at docs/. No external feeds or user profile.
const {strict:assert}=require('node:assert')
const launch=require('./pa.cjs')
const base=process.env.NVDA_TEST_URL||'http://127.0.0.1:8316/'
;(async()=>{
 const browser=await launch()
 try{
 for(const width of [1440,1024,390,320]){
  const p=await browser.newPage({viewport:{width,height:900}})
  const errors=[]
  p.setDefaultTimeout(5000)
  p.on('pageerror',e=>errors.push(e.message))
  await p.clock.setFixedTime(new Date('2026-12-28T14:03:00Z'))
  await p.route('**/*',r=>r.request().url().startsWith(base)?r.continue():r.abort('internetdisconnected'))
  const fit=async n=>{
   const diff=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
   assert.ok(diff<=1,n+' · '+width+' · '+diff)
   assert.doesNotMatch(await p.locator('body').innerText(),/undefined|NaN|Tidal Macro/)
   if(process.env.NVDA_CAPTURE)await p.screenshot({path:process.env.NVDA_CAPTURE+'/'+n+'-'+width+'.png'})
  }
  await p.goto(base)
  await p.waitForFunction(()=>!desk.checking&&!!synced)
  assert.equal(await p.locator('.rail .brand, .liveTop .mobilebrand, a[href*="lab.html"]').count(),0)
  assert.equal(await p.evaluate(()=>!!NVDAResearch.opportunities||!!NVDAResearch.backtest||!!NVDAResearch.patterns||!!NVDAResearch.sessions),false)
  assert.equal(await p.locator('.context-line').count(),1)
  const initial=await p.locator('.biasTitle strong').innerText()
  await fit('home')
  await p.locator('.context-line').click()
  await fit('relative')
  for(const n of [1,3,20,5]){
   await p.locator('#dialog [data-do="marketCompare:'+n+'"]').click()
   await p.locator('#dialog [data-do="comparePlot:'+n+'"]').waitFor()
  }
  await p.locator('#dialog [data-do="comparePlot:5"]').click()
  assert.equal(await p.locator('.verdict .biasTitle strong').innerText(),initial)
  await fit('judgment')
  for(const n of [1,3,20,5]){
   await p.locator('#relativePlot [data-do="compareDays:'+n+'"]').click()
   assert.equal(await p.evaluate(()=>echarts.getInstanceByDom(document.getElementById('biaschart')).getOption().xAxis[0].data.length),n+1)
  }
  await p.locator('.liveTop [data-do="theme"]').click()
  await fit('light')
  await p.goBack()
  await p.locator('.page-live').waitFor()
  const plot=p.locator('#publicChart')
  // Use actual plot coordinates to select a historic close. A refresh of
  // independent feeds should leave the plot, date and chart position intact.
  const clickBar=async index=>{
   const x=await p.evaluate(i=>echarts.getInstanceByDom(document.getElementById('publicChart')).convertToPixel({xAxisIndex:0},i),index)
   await plot.click({position:{x,y:64}})
  }
  const readout=p.locator('#chartRead')
  await clickBar(52)
  assert.ok(await p.evaluate(()=>S.chartDay===synced.biases.at(-12).date))
  const picked=await readout.innerText()
  const original=await plot.elementHandle()
  const start=(await plot.boundingBox()).y
  await p.evaluate(()=>refreshDesk())
  assert.ok(await original.evaluate(node=>node.isConnected),'background update remounted chart')
  assert.equal(await readout.innerText(),picked)
  assert.ok(Math.abs((await plot.boundingBox()).y-start)<1)
  await p.locator('.toolbar [data-do="span:3"]').click()
  await clickBar(9)
  assert.ok(await readout.isDisabled())
  assert.doesNotMatch(await p.locator('#kAverages').innerText(),/NaN|undefined/)
  await clickBar(60)
  assert.ok(await readout.isEnabled())
  await p.locator('.toolbar [data-do="lens:1"]').click()
  assert.match(await readout.innerText(),/NVDA.*费半.*纳指/)
  await readout.click()
  assert.ok(await p.evaluate(()=>biasNow().date===synced.biases[60].date))
  await p.locator('.datepick select').selectOption({index:0})
  assert.equal(await p.locator('.close-inputs .input-row').count(),4)
  assert.doesNotMatch(await p.locator('main').innerText(),/无新增|未导入|条件不变/)
  assert.ok(await p.evaluate(()=>document.querySelector('.decision-price').innerText.includes(fmt(biasNow().c))))
  await fit('daily-price')
  await p.locator('.daily-hd [data-do="rules"]').click()
  assert.match(await p.locator('#dialog').innerText(),/盘中报价、新闻和财报不参与计算/)
  await p.locator('#dialog [data-do="close"]').click()
  await p.locator('.b-past [data-do="verifySide"]').click()
  assert.equal(await p.locator('[data-c="bFilter"]').inputValue(),'1')
  await p.selectOption('[data-c="bFilter"]','0')
  await fit('journal')
  await p.selectOption('[data-c="bFilter"]','2')
  await p.locator('.datepick [aria-label="前一条记录"]').click()
  assert.ok(await p.evaluate(()=>S.bFilter===2&&biasNow().dir===-1&&document.querySelector('.jr.current')?.dataset.do==='result:'+S.bi))
  await p.locator('.datepick select').selectOption({index:11})
  assert.ok(await p.evaluate(()=>S.bFilter===2&&S.bPage===1&&biasNow().dir===-1))
  await fit('journal-filter')
  if(width===1440){
   await p.locator('.rail [data-do="go:live"]').click()
   await p.locator('.peer-quote').first().click()
   assert.ok(await p.locator('#peerQuotes .pill').isVisible())
  }

  assert.deepEqual(errors,[])
  assert.equal(await p.evaluate(()=>Object.keys(localStorage).some(s=>s.includes(':opportunities:')||s.includes(':sessions:'))),false)
  console.log(width+'px OK')
  await p.close()
 }
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
