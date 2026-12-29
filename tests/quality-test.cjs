'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path')
const read=f=>fs.readFileSync(path.join(__dirname,'../docs',f),'utf8')
const {raw,biases}=require('../docs/modules/sessions/public.js').customSeries(read('data/daily.csv'))
const src=['outcomes','environments','quality'].map(k=>read('assets/'+k+'.js')).join('\n')
const {qualityCohort,qualitySeries,qualityCsv,qualityStats,qualityBaseline}=vm.runInNewContext(src+'\n;({qualityCohort,qualitySeries,qualityCsv,qualityStats,qualityBaseline})')
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,String(a)+' != '+b)
const data=raw.data
const avg=xs=>xs.reduce((a,b)=>a+b,0)/xs.length
const end=data.length-1
for(let cut=20;cut<=end;cut++){
 const q=qualityCohort(biases,raw,cut,(_,i)=>{
  assert.ok(i+5<=cut)
  return {date:data[i][0],state:'range'}
 })
 const full=biases.slice(20,cut+1).filter(b=>b.dir&&b.i+5<=cut)
 assert.equal(q.incomplete,0)
 assert.equal(q.rows.length,full.length)
 assert.equal(q.excluded,biases.slice(20,cut+1).filter(b=>b.dir&&b.i+5>cut).length)
 for(const [k,b] of full.entries()){
  const row=q.rows[k],entry=data[b.i+1][1],dir=b.dir
  assert.equal(row.b.date,b.date)
  assert.equal(row.market,'range')
  const ret=price=>100*(price/entry-1)*dir
  for(let n=1;n<=5;n++){
   const t=row.path[n-1],bars=data.slice(b.i+1,b.i+n+1)
   const j=bars.findIndex(r=>(r[2]-b.stop)*dir<0)
   const early=j!==-1&&j+1<n
   const exit=early?bars[j+1][1]:bars.at(-1)[2]
   const adverse=bars.map(r=>ret(r[dir>0?3:4]))
   assert.equal(t.early,early)
   assert.equal(t.breach,j===-1?null:bars[j][0])
   assert.equal(t.hit,(bars.at(-1)[2]-b.c)*dir>0)
   assert.equal(t.exit.date,(early?bars[j+1]:bars.at(-1))[0])
   near(t.hold.ret,ret(bars.at(-1)[2]))
   near(t.exit.ret,ret(exit))
   near(t.hold.mae,Math.min(0,...adverse))
   near(t.exit.mae,Math.min(0,...adverse.slice(0,early?j+1:n),ret(exit)))
   near(t.delta,t.exit.ret-t.hold.ret)
  }
 }
}
const snapshot=qualityCohort(biases,raw,end)
for(const side of [1,-1]){
 const group=qualitySeries(snapshot.rows,side)
 const selected=snapshot.rows.filter(r=>r.b.dir===side)
 for(const p of group.points){
  const list=selected.map(r=>r.path[p.n-1])
  assert.equal(p.total,selected.length)
  assert.equal(p.hits,list.filter(t=>t.hit).length)
  assert.equal(p.early,list.filter(t=>t.early).length)
  assert.equal(p.better,list.filter(t=>t.exit.ret>t.hold.ret).length)
  assert.equal(p.worse,list.filter(t=>t.exit.ret<t.hold.ret).length)
  near(p.diff,avg(list.map(t=>t.delta)))
  for(const key of ['hold','exit']){
   const stats=p[key],values=list.map(t=>t[key].ret).sort((a,b)=>a-b)
   const mid=Math.floor(values.length/2)
   near(stats.mean,avg(values))
   near(stats.median,values.length%2?values[mid]:(values[mid-1]+values[mid])/2)
   near(stats.winRate,100*values.filter(x=>x>0).length/values.length)
   near(stats.ratio,-avg(values.filter(x=>x>0))/avg(values.filter(x=>x<0)))
  }
 }
}
const all=qualityBaseline(raw,end,'all')
assert.equal(all.count,data.length-25)
all.means.forEach((v,i)=>near(v,avg(data.slice(20,-5).map((_,k)=>100*(data[k+21+i][2]/data[k+21][1]-1)))))
assert.equal(qualityBaseline(raw,end,'unknown'),null)
const fake=Array.from({length:26},(_,i)=>['2026-01-'+String(i+1).padStart(2,'0'),100,100,95,105])
const series=fake.map((r,i)=>({i,dir:i===20?1:0,date:r[0],stop:98}))
const sample=()=>qualityCohort(series,{data:fake},25)
fake[21][2]=98
fake[22][2]=97
fake[23]=[fake[23][0],90,99,50,120]
const d=sample().rows[0].path
assert.equal(d[0].breach,null,'no failure at equality or intraday')
assert.equal(d[1].early,false,'a last-session breach cannot exit early')
assert.equal(d[2].early,true)
near(d[2].exit.mae,-10)
near(d[2].hold.mae,-50)
assert.equal(sample().rows[0].market,'unknown')
assert.equal(qualityStats([]).mean,null)
assert.equal(qualityStats([{ret:1,mae:0}]).ratio,null)
fake[22][4]=null
assert.equal(sample().incomplete,1)
assert.equal(qualityBaseline({data:fake},25,'all'),null)
fake[22][4]=105
fake[25][2]=null
assert.equal(sample().incomplete,1)
assert.equal(sample().excluded,0)
const csv=qualityCsv(snapshot.rows,data[end][0],3).trim().split('\r\n')
assert.equal(csv.length,snapshot.rows.length+1)
assert.ok(csv.slice(1).every(r=>r.split('","').length===csv[0].split('","').length))
assert.ok(csv.slice(1).some(r=>Number(r.split('","')[15])<0))
console.log('Verified quality windows, gaps, paired exit paths, denominators, daily returns, MAE, missing prices and CSV.')
