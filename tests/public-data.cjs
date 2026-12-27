const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path')
const dir=path.resolve(__dirname,'../docs')
const csv=fs.readFileSync(path.join(dir,'data/daily.csv'),'utf8')
const src=['data','finance','fields','model','macro','import','outcomes','bias'].map(n=>fs.readFileSync(path.join(dir,'assets',n+'.js'),'utf8')).join('\n')
const d=vm.runInNewContext(src+'\n;customSeries(csv)',{console,history:{},URL,csv})
assert(d.biases.length>=200)
assert.equal(d.raw.events.length,0)
for(const b of d.biases.slice(20)){
 assert.ok(Number.isFinite(b.exSOX)&&Number.isFinite(b.exIX)&&b.c>0&&b.ratio>0&&(!b.dir||b.stop>0))
 assert.ok(!b.latest&&!b.scheduled&&!b.important.length)
}
console.log('Verified synchronized settlement',d.biases.length,d.biases.at(-1).date)

