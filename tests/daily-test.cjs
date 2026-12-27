const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict')
const src=['data','finance','fields','model','macro','import','outcomes','bias'].map(n=>fs.readFileSync(path.join(__dirname,'../docs/assets',n+'.js'),'utf8')).join('\n')
const {archiveDays:a,buildDailyBias,HIST,biasCsv,evaluateBias,customSeries,demoDailyCsv,availableAt}=vm.runInNewContext(src+'\n;({archiveDays,buildDailyBias,HIST,biasCsv,evaluateBias,customSeries,demoDailyCsv,availableAt})',{console,history:{},URL})
assert.equal(a.length,241)
assert.ok(a.slice(0,20).every(b=>b.dir===null))
const records=a.slice(20),directions=records.filter(b=>b.dir)
assert.equal(directions.length,47)
for(const b of records){
 const end=b.i+1
 const clipped={archive:true,data:HIST.data.slice(0,end),peers:Object.fromEntries(Object.entries(HIST.peers).map(([k,v])=>[k,v.slice(0,end)]))}
 assert.deepEqual(buildDailyBias(clipped,b.i),b)
 assert.ok(b.events.every(e=>availableAt(e,b.date)))
 assert.ok(b.latest.published<b.date&&b.vix.d<b.date&&b.us10.d<b.date)
 assert.ok(b.categories.length===4)
 assert.equal(evaluateBias(b,b.i).observed,0)
 if(b.dir){assert.ok((b.c-b.stop)*b.dir>0);assert.ok(b.move*b.dir>0&&b.exSOX*b.dir>0&&b.exIX*b.dir>0);assert.ok(!b.blocked&&b.env!==-b.dir)}
}
const on=date=>a.find(d=>d.date===date)
assert.ok(!on('2025-04-15').events.some(e=>e.id==='h'))
assert.ok(on('2025-04-16').important.some(e=>e.id==='h'))
assert.ok(!on('2025-05-13').events.some(e=>e.id==='s'))
assert.ok(on('2025-05-14').important.some(e=>e.id==='s'))
assert.equal(records.filter(b=>b.scheduled).length,4)
assert.equal(a.at(-2).action,'等待财报落地')
assert.equal(a.at(-2).latest.q,'25Q4')
assert.ok(!a.at(-2).events.some(e=>e.id==='q'))
assert.equal(a.at(-1).latest.q,'26Q1')
assert.equal(a.at(-1).dir,1)
assert.equal(a.at(-1).action,'等待回调确认')
assert.equal(a.at(-1).stop,137.4)
assert.equal(a.at(-1).exSOX.toFixed(2),'2.71')
const count=[0,1,2].map(i=>{
 const done=directions.map(d=>evaluateBias(d).horizons[i]).filter(h=>h.done)
 return [done.length,done.filter(h=>h.verdict==='同向').length,done.filter(h=>h.ret>0).length]
})
assert.deepEqual(count,[[46,20,26],[46,22,24],[46,15,25]])
const template=demoDailyCsv()
const local=customSeries(template)
assert.equal(local.biases.length,60)
assert.equal(local.biases.at(-1).latest,undefined)
assert.ok(!local.biases.at(-1).vix)
for(const [event,side] of [['risk',0],['pending',null],['positive',1],['mixed',1]]){
 const file=template.trimEnd().replace(/,,$/,','+event+',https://example.com/')
 assert.equal(customSeries(file).biases.at(-1).dir,side)
}
const csv=biasCsv(records)
assert.equal(csv.trimEnd().split('\r\n').length,222)
assert.ok(csv.includes('等待回调确认'))
if(process.argv.includes('--export')){
 const save=(name,text)=>fs.writeFileSync(path.resolve(__dirname,'../docs',name),text)
 save('NVDA-Daily-Review.csv',csv)
 save('NVDA-Template.csv',template)
}
console.log('Daily OK. 221 days, 47 directional. [matured, aligned, positive]',count)

