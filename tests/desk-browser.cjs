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
  assert.deepEqual(errors,[])
  assert.equal(await p.evaluate(()=>Object.keys(localStorage).some(s=>s.includes(':opportunities:')||s.includes(':sessions:'))),false)
  console.log(width+'px OK')
  await p.close()
 }
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
