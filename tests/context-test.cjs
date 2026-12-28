'use strict'
const assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm'), path=require('node:path')
const api=require('../docs/assets/context.js')
const {TidalMarket}=require('../docs/assets/market-adapter.js')
const engines={regime:require('../docs/modules/regime'),strength:require('../docs/modules/strength')}
const csv=fs.readFileSync(path.join(__dirname,'../docs/data/daily.csv'),'utf8')
const js=fs.readFileSync(path.join(__dirname,'../docs/assets/import.js'),'utf8')
const raw=vm.runInNewContext(js+'\n;parseDailyCsv(csv)',{csv,URL})
const at=Date.parse(raw.data.at(-1)[0]+'T23:00:00Z')
const i=raw.data.length-1
const get=(index,now=at)=>api.read(raw,index,engines,TidalMarket,now)
assert.equal(get(i),null,'only public data')
raw.public=true
const last=get(i),start=get(i-20)
assert.equal(last.date,raw.data[i][0])
for(const d of api.periods){
 const w=last.windows[d]
 if(!w)continue
 assert.equal(w.from,raw.data[i-d][0])
 assert.ok(Math.abs(w.vsIndex-(raw.peers.NVDA[i]/raw.peers.NVDA[i-d]-raw.peers.IXIC[i]/raw.peers.IXIC[i-d]))<1e-10)
 assert.ok(Math.abs(w.stockExcess-w.nvda+w.sox)<1e-10)
}
assert.equal(get(i,at-24*3600000),null)
raw.peers.SOX[i]=null
assert.deepEqual(get(i-20),start,'future data cannot change past comparisons')
assert.equal(get(i),null)
assert.equal(api.lead({stockExcess:.08,vsIndex:-.002}),'强于费半，弱于纳指')
assert.match(api.caveat({windows:{5:{stockExcess:.01},20:{stockExcess:-.04}}},5),/跑输费半/)
assert.equal(get(19).market,null)
console.log('Verified public-only context, matched closes, no look-ahead, fallback and cross-benchmark disagreement.')
