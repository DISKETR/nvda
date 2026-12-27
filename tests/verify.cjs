const open=require('./pa.cjs'),assert=require('node:assert/strict'),fs=require('fs')
const out='file://'+require('path').resolve('docs/Tidal-NVDA.html')
;(async()=>{let b=await open(),fails=[],checks=[]
try{
const make=async(w,h)=>{let p=await b.newPage({viewport:{width:w,height:h},hasTouch:w<1000,isMobile:w<720})
 p.setDefaultTimeout(3000);p.on('pageerror',e=>fails.push(e.message+' '+e.stack.slice(0,300)));await p.goto(out);await p.evaluate(()=>document.fonts.ready);return p}
let p=await make(1440,900),ev=(f,...a)=>p.evaluate(f,...a),hit=async cmd=>{let s=p.locator('[data-do="'+cmd+'"]:visible').first();await s.click()},back=async()=>{await hit('back');await p.waitForTimeout(150)},check=async(name,assertion)=>{assert(assertion,name);checks.push(name)}
await hit('go:cat:0');await hit('go:dim:0');await hit('growth:1');await p.selectOption('[data-c="metric"]','dc')
await check('finance',await ev(()=>S.page==='dim'&&S.metric==='dc'&&S.growth===1&&!!document.querySelector('a[href*="Earnings-Call"]')))
await ev(()=>scrollTo(0,398));await p.waitForTimeout(70);await hit('go:sources');await back()
await check('restore',await ev(()=>S.metric==='dc'&&S.growth===1&&Math.abs(scrollY-398)<3))
await back();await back();await hit('go:event:q');await hit('replay:q');await check('replay',await ev(()=>S.page==='replay'&&!document.body.innerText.includes('139.19')&&!document.body.innerText.includes('05/29')))
await back();await hit('go:event:h');await hit('replay:h');await check('no hindsight',await ev(()=>!document.body.innerText.includes('45 亿')&&!document.body.innerText.includes('Q2')));await back();await back();await back()
await hit('go:cat:1');await hit('go:dim:5');await check('valuation',await ev(()=>!!$('pe')&&!!$('revisions')));await back();await back()
await hit('go:cat:2');await hit('go:dim:6');await hit('expiry:1');await hit('strike:5');await check('options',await ev(()=>S.expiry===1&&S.strike===5&&!!$('iv')))
await hit('go:home');await hit('go:chart');await hit('sub:1');await hit('sub:2');await hit('sub:0');await hit('frequency:1');await hit('frequency:0')
let pt=await ev(()=>{let ch=zs.find(z=>z.key==='stock').ch,point=ch.convertToPixel({xAxisIndex:2,yAxisIndex:2},['2025-04-15',.73]),r=$('stock').getBoundingClientRect();return [r.left+point[0],r.top+point[1]]})
await p.mouse.click(...pt);await p.waitForTimeout(100)
await check('event marker',await ev(()=>S.focusDay==='2025-04-15'&&$('dayEvidence').textContent.includes('55 亿')||S.focusDay==='2025-04-15'&&$('dayEvidence').textContent.includes('计提')))
await hit('zoom:stock:-1');await p.waitForTimeout(100);await check('zoom',await ev(()=>!!S.zoom.stock&&S.zoom.stock[0]>0));await hit('zoom:stock:0')
await hit('go:history');await hit('range:1');await p.selectOption('[data-c="filter:level"]','高')
await check('filter',await ev(()=>document.querySelectorAll('.page-history .eventrow').length===1));await hit('go:event:q');await back();await check('filter restore',await ev(()=>S.filters.level==='高'&&S.range==='昨天'))
await hit('range:4');await p.locator('[data-c=date1]').fill('2025-04-14');await p.locator('[data-c=date2]').fill('2025-04-16');await check('dates',await ev(()=>!!document.querySelector('[data-do="go:event:h"]')))
await hit('go:review');await hit('horizon:2');await p.fill('#note','核查测试');await hit('note');await check('save',await ev(()=>notes[0]?.text==='核查测试'))
await hit('theme');await hit('settings');await hit('color');await hit('close');await check('prefs',await ev(()=>light&&red))
await hit('search');await p.fill('#find','amd');await p.locator('dialog [data-do="symbol:AMD"]').click();await check('switch',await ev(()=>quote().code==='AMD'))
await hit('about');await hit('mode:A');await hit('focus:1');await check('A',await ev(()=>S.focus===1&&!!$('matrix')))
await hit('about');await hit('mode:C');await hit('pick:h');await check('C',await ev(()=>S.pick==='h'))
await p.close()
console.log('Interaction checks',checks)
for(let [w,h] of [[1920,1080],[1440,900],[1280,800],[1024,768],[768,1024],[390,844],[430,932],[375,812]]){
 p=await make(w,h)
 const res=await ev(()=>{let broken=[],views=[['home'],['home',0,'A'],['home',0,'C'],...GROUP.map((_,i)=>['cat',i]),...DIM.map((_,i)=>['dim',i]),['event','q'],['event','h'],['history'],['review'],['chart'],['calendar'],['sources'],['market'],['saved'],['replay','h'],['other','AAPL'],['daily'],['journal']]
 for(let [page,id=0,mode='B'] of views){
 S={...defaults,page,id,mode};render()
 let list=[...document.querySelectorAll('main *,header *')].filter(e=>{let r=e.getBoundingClientRect();return r.right>innerWidth+2&&e.offsetWidth>0&&!e.closest('.tablewrap')})
 if(document.body.scrollWidth>innerWidth+1||list.length)broken.push([page,id,mode,document.body.scrollWidth,list.map(x=>x.className).slice(0,4)])
 if([...document.querySelectorAll('.plot')].some(e=>!e.clientWidth||!e.clientHeight)||/undefined|NaN/.test(document.body.innerText))broken.push(['render',page,id])
 }
 return {broken,count:views.length}})
 console.log(w,res.count,JSON.stringify(res.broken).slice(0,700));if(res.broken.length)fails.push([w,res.broken]);await p.close()
}
}finally{console.log('Errors:',JSON.stringify(fails).slice(0,1000));await b.close();if(fails.length)process.exitCode=1}
})()
