'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const read=file=>fs.readFileSync(path.join(__dirname,'../docs',file),'utf8')
const {horizonReview}=vm.runInNewContext(read('assets/outcomes.js')+'\n;({horizonReview})')
const {raw,biases}=require('../docs/modules/sessions/public.js').customSeries(read('data/daily.csv'))
// Use only raw close comparisons as an independent check, including early
// cutoffs. A future revision must not enter any of the three denominators.
const close=i=>raw.data[i][2]
const hit=(b,n)=>Math.sign(close(b.i+n)-b.c)*b.dir
for(let cut=20;cut<biases.length;cut++){
 for(const side of [0,1,-1]){
  const view=horizonReview(biases,raw,cut,side)
  const eligible=biases.filter(b=>b.i<=cut&&b.dir&&(!side||side===b.dir))
  const full=eligible.filter(b=>b.i+5<=cut)
  for(const mode of ['matched','available']){
   for(const h of view[mode]){
    const items=mode==='matched'?full:eligible.filter(b=>b.i+h.n<=cut)
    assert.equal(h.total,items.length)
    assert.equal(h.hits,items.filter(b=>hit(b,h.n)>0).length)
   }
  }
  const crossed=b=>[1,2,3,4,5].some(j=>(close(b.i+j)-b.stop)*b.dir<0)
  for(const [key,predicate] of Object.entries({
   complete:()=>true, faded:b=>hit(b,1)>0&&hit(b,5)<0, reversed:b=>hit(b,1)<0&&hit(b,5)>0,
   breached:crossed, regained:b=>crossed(b)&&hit(b,5)>0, intact:b=>!crossed(b)&&hit(b,5)>0
  })){
   assert.deepEqual(Array.from(view.cases[key],r=>r.b.date),Array.from(full.filter(predicate),b=>b.date))
  }
  assert.equal(view.excluded,eligible.length-full.length)
  for(const g of view.levels){
   const members=full.filter(b=>b.prevRange===g.level)
   assert.equal(g.count,members.length)
   assert.equal(g.breached,members.filter(crossed).length)
   assert.equal(g.regained,members.filter(b=>crossed(b)&&hit(b,5)>0).length)
  }
 }
}
function example(side,prices,cut=25){
 const data=Array.from({length:26},(_,i)=>['d'+i,100,prices[i-20]??100,5,205])
 const series=data.map((r,i)=>({i,dir:i===20?side:0,stop:100-2*side,prevRange:'MA5'}))
 return horizonReview(series,{data},cut)
}
const flat=example(1,[100,100,98,105,99,101])
assert.equal(flat.cases.breached.length,0,'a wick or an equal close cannot breach')
assert.equal(flat.cases.reversed.length,0,'flat is not opposite')
assert.equal(flat.matched[0].total,1)
assert.equal(flat.matched[0].hits,0)
const prices=[100,103,105,101,98,94]
const early=example(-1,prices,24)
assert.equal(early.available[0].total,1)
assert.equal(early.matched[0].total,0)
assert.equal(early.cases.breached.length,0)
const short=example(-1,prices)
assert.equal(short.cases.regained[0].outcome.breachDate,'d21')
assert.equal(short.cases.reversed.length,1)
assert.equal(short.cases.intact.length,0)
assert.throws(()=>horizonReview(biases,raw,biases.length))
console.log('Verified matched cohorts, individual maturity, reversals, invalidation levels and every historical cutoff.')
