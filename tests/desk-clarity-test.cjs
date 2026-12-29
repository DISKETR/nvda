'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
const read = file => fs.readFileSync(path.join(__dirname,'../docs',file),'utf8')
const scripts=['data','finance','fields','model','macro','import','outcomes','bias','horizons','daily','market-adapter','evidence','live']
vm.runInNewContext(scripts.map(k=>read('assets/'+k+'.js')).join('\n')+`
const LIVE=true
S.page='live'
seedDesk(csv)
const hist=synced.biases,src=synced.raw
for (const b of hist.slice(20)) {
 const prev=hist[b.i-1]
 if (b.dir&&b.dir===prev.dir&&b.stop!==prev.stop) {
  assert.ok(publicChange(b).includes('$'+fmt(prev.stop)+' → $'+fmt(b.stop)))
 }
 if(b.action.startsWith('等待放量')){
  assert.ok(publicCondition(b).includes('$'+fmt(b.dir>0?b.upper:b.lower)))
  assert.ok(publicCondition(b).includes(volumeRatio(b)))
 }
 assert.doesNotMatch(publicEvidence(b),/无新增|未导入|undefined|NaN/)
 for(const side of [1,-1,0]){
  const eligible=hist.filter(x=>x.i>=20&&x.i+5<=b.i&&x.dir&&(!side||x.dir===side))
  const stats=biasStats(hist,src,b.i,side)
  assert.equal(stats.n,eligible.length)
  assert.equal(stats.hits,eligible.filter(x=>(hist[x.i+5].c-x.c)*x.dir>0).length)
  if(side&&side===b.dir&&stats.n)assert.ok(validationLine(b).includes('T+5 同向 '+stats.hits+' 次，共 '+stats.n+' 次'))
 }
}
assert.doesNotMatch(volumeRatio({ratio:.9999}),/1\\.00/)
desk.m={peers:[
 {symbol:'AMD',date:'2026-12-28',time:'2026-12-28T14:36:22Z',session:'盘中',pct:1.25},
 {symbol:'MU',date:'2026-12-24',session:'常规收盘',pct:-1.2,stale:true}
]}
const rail=peerWatch()
assert.match(rail,/12-28 09:36 · 盘中/)
assert.match(rail,/12-24 · 常规收盘 · 较早/)
assert.equal(journalRows(hist,1).length,hist.filter(x=>x.dir===1).length)
assert.equal(journalRows(hist,2).length,hist.filter(x=>x.dir===-1).length)
assert.doesNotMatch(journalRate([],5),/0 \\/ 0|NaN/)
`,{URL,history:{},document:{addEventListener(){}},csv:read('data/daily.csv'),assert})
console.log('Daily thresholds, direction-specific statistics, historical cutoffs and mixed quote sessions verified.')
