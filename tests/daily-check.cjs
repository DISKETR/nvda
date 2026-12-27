const open=require('./pa.cjs'),fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path')
const out=path.resolve(__dirname,'../docs')
const file='file://'+out+'/Tidal-NVDA.html'
;(async()=>{
let browser=await open(),errors=[]
try{
 const init=async(opt={})=>{
  let p=await browser.newPage({viewport:{width:1440,height:900},...opt})
  p.on('pageerror',e=>errors.push(e.message))
  p.setDefaultTimeout(3500)
  await p.goto(file);await p.evaluate(()=>document.fonts.ready);return p
 }
 let p=await init()
 const cmd=s=>p.locator('[data-do="'+s+'"]:visible').first().click()
 const item=()=>p.evaluate(()=>[biasNow().date,biasNow().name,biasNow().action,useLocal()?1:0])
 const download=async s=>{
  const [d]=await Promise.all([p.waitForEvent('download'),cmd(s)])
  return fs.readFileSync(await d.path(),'utf8')
 }
 await p.locator('main [data-do="go:dailySample"]').first().click()
 assert.deepEqual(await item(),['2025-05-29','偏多','等待回调确认',0])
 await cmd('rules');await p.waitForSelector('#dialog[open]');await cmd('close')
 await cmd('session:239')
 assert.deepEqual(await item(),['2025-05-28','中性','等待财报落地',0])
 assert.doesNotMatch(await p.locator('main').textContent(),/45 亿美元|440\.62|139\.19|FY26Q1/)
 await p.locator('details[data-group="0"] summary').click()
 assert.match(await p.locator('details[data-group="0"]').innerText(),/FY25Q4/)
 await p.selectOption('[data-c="tradeDay"]','240')
 assert.match(await p.locator('details[data-group="0"]').innerText(),/FY26Q1/)
 const invalid=await p.evaluate(()=>{
  const errs=[]
  for(let b of archiveDays.slice(20)){
   const ev=companyEvidence(b)
   if(ev.length!==12||/NaN|undefined/.test(JSON.stringify(ev)))errs.push(b.date)
   const past=biasStats(archiveDays,HIST,b.i)
   if(past.n!==archiveDays.filter(a=>a.dir&&a.i+5<=b.i).length)errs.push('count '+b.date)
  }
  return errs
 })
 assert.deepEqual(invalid,[])
 await cmd('btab:1')
 await cmd('result:233')
 assert.match(await p.innerText('#journalDetail'),/2025-05-19/)
 assert.match(await p.innerText('#journalDetail'),/反向/)
 assert.ok(await p.evaluate(()=>evaluateBias(biasNow()).horizons.every((x,i)=>{
  const cells=document.querySelectorAll('#journalDetail tbody tr')[i].querySelectorAll('td')
  return cells[2].innerText===signed(x.exSOX)+' pp'&&cells[3].innerText===signed(x.exIXIC)+' pp'
 })))
 await p.selectOption('[data-c="bFilter"]','2')
 assert.equal(await p.evaluate(()=>biasNow().dir),-1)
 await cmd('pg:1')
 assert.equal(await p.evaluate(()=>S.bPage),1)
 await p.selectOption('[data-c="bFilter"]','4')
 await cmd('allbias')
 const review=await download('export')
 assert.equal(review.trimEnd().split('\r\n').length,222)
 assert.ok(review===fs.readFileSync(path.join(out,'NVDA-Daily-Review.csv'),'utf8'))
 await cmd('btab:0')
 await cmd('import')
 const sample=await download('samplefile')
 assert.ok(sample===fs.readFileSync(path.join(out,'NVDA-Template.csv'),'utf8'))
 const upload=async text=>p.setInputFiles('#dailyFile',{name:'local.csv',mimeType:'text/csv',buffer:Buffer.from(text)})
 await upload('bad')
 await p.waitForSelector('#importPreview .down')
 await upload(sample);await cmd('usefile')
 assert.equal((await item())[3],1)
 assert.match(await p.innerText('main'),/本地导入/)
 await cmd('appendClose')
 const fill=async (k,v)=>p.fill('#addclose input[name="'+k+'"]',v)
 for(const [k,v] of Object.entries({date:'2025-05-29',open:'138.72',high:'139.62',low:'132.92',close:'135.13',volume:'333170900',sox:'4900',ixic:'19000'}))await fill(k,v)
 await p.click('#addclose button[type="submit"]')
 assert.match(await p.innerText('#addErr'),/日期重复/)
 await fill('date','2025-05-30')
 await p.selectOption('#addclose select','pending')
 await fill('source','https://example.com/')
 await p.click('#addclose button[type="submit"]')
 assert.deepEqual(await item(),['2025-05-30','证据不足','等待核实',1])
 await p.reload()
 assert.deepEqual(await item(),['2025-05-30','证据不足','等待核实',1])
 await cmd('btab:1')
 assert.equal((await download('export')).trimEnd().split('\r\n').length,42)
 await cmd('go:daily')
 assert.equal((await item())[3],1)
 await cmd('dataset:0')
 assert.deepEqual(await item(),['2025-05-29','偏多','等待回调确认',0])
 console.log('Interactions, date isolation, upload, append, persistence, CSV output and 221 sets of evidence pass.')
 for(const [width,height] of [[1920,1080],[1440,900],[1280,800],[1024,768],[768,1024],[390,844],[430,932],[375,812]]){
  await p.setViewportSize({width,height});await p.waitForTimeout(145)
  const bad=await p.evaluate(()=>{
   let bad=[]
   for(const page of ['daily','journal'])for(const localData of [false,true]){
    S={...defaults,page,localData,openGroups:[0,1,2,3],zoom:{},bi:localData?60:233}
    render()
    if(document.body.scrollWidth>innerWidth||document.documentElement.scrollWidth>innerWidth)bad.push([page,localData,document.body.scrollWidth])
    if(page==='daily'&&(document.querySelectorAll('.evdetail').length!==12||!document.querySelector('#biaschart canvas')||zs.some(z=>z.ch.getWidth()<100)))bad.push('chart')
    if(document.querySelector('main').innerText.match(/NaN|undefined|Infinity/))bad.push([page,localData,document.querySelector('main').innerText.split('\n').filter(t=>/NaN|undefined|Infinity/.test(t))])
   }
   return bad
  })
  console.log(width,bad);assert.deepEqual(bad,[])
 }
 await p.close()
 p=await init({viewport:{width:375,height:812},hasTouch:true,isMobile:true})
 const tap=async name=>p.locator('[data-do="'+name+'"]:visible').first().tap()
 await tap('go:daily')
 await tap('session:239')
 assert.equal((await item())[0],'2025-05-28')
 await tap('btab:1');await tap('result:233')
 assert.ok(await p.evaluate(()=>document.querySelector('#journalDetail').getBoundingClientRect().top<innerHeight))
 await tap('go:daily')
 assert.equal((await item())[0],'2025-05-19')
 await tap('import')
 assert.equal(await p.evaluate(()=>document.body.scrollWidth),375)
 await p.close()
}finally{await browser.close();console.log('Errors',errors);assert.deepEqual(errors,[])}
})()

