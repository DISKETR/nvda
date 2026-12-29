'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path')
const read=file=>fs.readFileSync(path.join(__dirname,'../docs',file),'utf8')
const {raw,biases}=require('../docs/modules/sessions/public.js').customSeries(read('data/daily.csv'))
const classify=require('../docs/assets/context.js').read
const {TidalMarket}=require('../docs/assets/market-adapter.js')
const engines={regime:require('../docs/modules/regime'),strength:require('../docs/modules/strength')}
const review=vm.runInNewContext(read('assets/outcomes.js')+'\n'+read('assets/environments.js')+'\n;environmentReview')
raw.public=true
const end=biases.length-1
const now=Date.parse(biases[end].date+'T23:00:00Z')
const contexts=biases.map((b,i)=>classify(raw,i,engines,TidalMarket,now))
const stateAt=i=>contexts[i]?.state||'unknown'
assert.ok(contexts.slice(0,54).every(c=>!c?.state))
assert.ok(new Set(contexts.map(c=>c?.state).filter(Boolean)).size>=3)
const close=i=>raw.data[i][2]
const dates=rows=>Array.from(rows,b=>b.date)
const indices=Array.from(biases.slice(20),b=>b.i)
for(const n of [1,3,5]){
 for(const cut of [20,24,25,54,58,81,110,152,180,223,end]){
  const view=review(biases,raw,cut,n,(r,i)=>{
   assert.ok(i+5<=cut)
   return contexts[i]
  })
  const full=indices.filter(i=>i+5<=cut)
  const signals=full.filter(i=>biases[i].dir)
  assert.equal(view.total,signals.length)
  assert.equal(view.known,signals.filter(i=>stateAt(i)!=='unknown').length)
  assert.equal(view.excluded,indices.filter(i=>i<=cut&&i+5>cut&&biases[i].dir).length)
  assert.deepEqual([...view.labels.keys()],signals)
  // Independently reconstruct rates from prices, including the neutral days
  // in each market benchmark. Later invalidations must not change T+1 or T+3.
  for(const group of Object.values(view.groups)){
   const {state,side}=group
   const same=i=>side*(close(i+n)-close(i))>0
   const crossed=i=>Array.from({length:n},(_,k)=>i+k+1).some(j=>side*(close(j)-biases[i].stop)<0)
   const all=full.filter(i=>stateAt(i)===state)
   const sample=all.filter(i=>biases[i].dir===side)
   assert.equal(group.base.total,state==='unknown'?0:all.length)
   assert.equal(group.base.hits,state==='unknown'?0:all.filter(same).length)
   assert.equal(group.episodes.size,state==='unknown'?0:new Set(sample.map(i=>contexts[i].since)).size)
   const cases={rows:()=>true,hits:same,breached:crossed,regained:i=>same(i)&&crossed(i),intact:i=>same(i)&&!crossed(i)}
   for(const [key,match] of Object.entries(cases)){
    assert.deepEqual(dates(group[key]),sample.filter(match).map(i=>biases[i].date))
   }
   for(const i of sample)assert.equal(view.labels.get(i).breached,crossed(i))
  }
 }
}
for(const missing of [()=>null,()=>({state:'panic',date:'2099-01-01'})]){
 const v=review(biases,raw,end,5,missing)
 assert.equal(v.known,0)
 assert.ok(v.total>0&&v.initial.startsWith('unknown_'))
}
const origin=indices.find(i=>i>80&&biases[i].dir&&contexts[i]?.state)
const shifted=structuredClone(raw)
shifted.peers.IXIC.fill(1,origin+1)
shifted.peers.SOX.fill(null,origin+1)
assert.deepEqual(classify(shifted,origin,engines,TidalMarket,now),contexts[origin])
assert.throws(()=>review(biases,raw,end,2,()=>null),/周期/)
console.log('Verified as-of market labels, matched benchmarks, path cutoffs, episodes and unknown states.')
