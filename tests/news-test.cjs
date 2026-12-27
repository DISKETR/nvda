const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
const code=fs.readFileSync(path.join(__dirname,'../docs/assets','news-adapter.js'),'utf8')
const context=vm.createContext({AbortController,setTimeout,clearTimeout})
vm.runInContext(code,context)
const {load,parse,endpoint}=context.TidalNews
assert.equal(endpoint,'https://disketr.github.io/tidal-macro/store/news.json')
const checked='2026-12-26T14:00:00Z'
const now=Date.parse(checked)
const early='2026-12-24T18:00:00Z'
const after='2026-12-24T18:00:01Z'
const item=(id,title,iso=early)=>({title,source:'nvidia',iso,
  url:'https://investor.nvidia.com/news/press-release-details/2026/'+id})
const positive=item('guide','NVIDIA raises revenue guidance')
const negative=item('cut','NVIDIA cuts revenue guidance',after)
const sources=['nvidia','blog','media','wire','policy','micron','sk','arm']
const feed=(...items)=>({checked:checked.replace('Z','+00:00'),nvda:{
  sources:Object.fromEntries(sources.map(s=>[s,{at:checked,ok:true}])),items}})
const old=feed(negative,positive)
const parsed=parse(old,now)
assert.equal(parsed.ok,true)
assert.equal(parsed.checked,checked)
assert.equal(parsed.sourceCount,8)
assert.equal(parsed.activeCount,8)
assert.equal(parsed.candidateCount,2)
assert.equal(parsed.events.length,2)
assert.equal(parsed.issues.length,0)
assert.equal(parsed.rows.length,10)
assert.equal(parsed.rows[0].date,'2026-12-24')
assert.equal(parsed.rows[0].verdict,'利多')
assert.equal(parsed.rows[0].events[0].session,'2026-12-24')
assert.equal(parsed.live.verdict,'利空')
assert.equal(parsed.events[0].session,'live')
assert.equal(parsed.events[0].iso,after)
assert.equal(parsed.events[0].tone,'利空')
assert.equal(parsed.events[0].categoryName,'财报与指引')
assert.equal(parsed.events[0].sourceName,'英伟达公告')
assert.equal(parsed.financial.iso,'2026-11-17T21:20:00Z')
assert.equal(parsed.financial.facts.revenueM,115844)
assert.equal(parsed.financial.facts.yoyPct,103)
assert.equal(parse(feed(),now).events.length,0)
assert.equal(parse(feed(),now).ok,true)
assert.equal(parse(feed(),now).issues.length,1)
assert.equal(parse(feed(negative,positive),Date.parse(early)).ok,false)
assert.equal(parse(feed({...positive,iso:after},positive),now).events[0].iso,early)
assert.equal(parse(feed({...positive,iso:after,url:positive.url+'/'},positive),now).live.events.length,0)
assert.equal(parse(feed({...negative,url:positive.url+'/'},positive),now).ok,false)
assert.match(parse(feed({...negative,url:positive.url+'/'},positive),now).issues.join(''),/冲突/)
assert.equal(parse(feed(positive,negative),now).ok,false)
const alias=item('new','NVDA raises revenue guidance',after)
assert.equal(parse(feed(alias,positive),now).events.length,1)
assert.equal(parse(feed(alias,positive),now).events[0].iso,early)
const badIssuer=item('unknown','Example Co raises revenue guidance')
assert.equal(parse(feed(badIssuer),now).events.length,0)
const cached=feed(negative,positive)
cached.nvda.sources.nvidia.ok=false
assert.equal(parse(cached,now).activeCount,7)
assert.equal(parse(cached,now).events[0].cached,true)
assert.equal(parse(cached,now).events[0].tone,'待核实')
assert.equal(parse(cached,now).events[0].direction,0)
const stale=parse(old,now+25*3600000)
assert.equal(stale.activeCount,0)
assert.equal(stale.events[0].stale,true)
assert.equal(stale.events[0].tone,'待核实')
assert.match(stale.issues.join(''),/24 小时/)
const missing=feed(positive)
delete missing.nvda.sources.nvidia
assert.equal(parse(missing,now).events.length,0)
assert.match(parse(missing,now).issues.join(''),/未覆盖/)
for(const bad of [
  {url:'javascript:alert(0)'},{url:positive.url+'?key=x'},
  {url:positive.url+'/../test'},{url:positive.url+'%2Fevil'},
  {url:positive.url.replace('.com/','.com.bad.example/')},
  {url:positive.url.replace('https://','https://a@')},
  {title:'<img onerror=alert(0)>'},{title:'NVIDIA\u202e raises revenue guidance'},
  {title:'NVIDIA raises revenue guidance\n'},{source:'__proto__'},{raw:'extra'},
  {facts:{revenueM:34,yoyPct:40}},{iso:'2026-11-31T12:01:00Z'},
  {iso:'2026-12-23T24:00:00Z'},{iso:'2026-12-26T14:00:01Z'},
]){
  const a=parse(feed({...positive,...bad}),now)
  assert.equal(a.events.length,0)
  assert.equal(a.ok,false)
}
for(const x of [null,undefined,{},[],{nvda:{}},feed(...Array(361).fill(positive))]){
  const out=parse(x,now)
  assert.equal(out.ok,false)
  assert.ok(out.issues.length)
  assert.equal(out.financial,null)
}
const before=JSON.stringify(old)
parse(old,now)
assert.equal(JSON.stringify(old),before)
for (const [date,close,prior] of [
  ['2026-03-09','2026-03-09T20:00:00Z','2026-03-06T21:00:00Z'],
  ['2026-11-02','2026-11-02T21:00:00Z','2026-10-30T20:00:00Z'],
  ['2025-07-03','2025-07-03T17:00:00Z','2025-07-02T20:00:00Z']
]){
  const f=feed()
  f.checked=close
  Object.values(f.nvda.sources).forEach(s=>s.at=close)
  const row=parse(f,Date.parse(close)).rows[0]
  assert.equal(row.date,date)
  assert.equal(Date.parse(row.from),Date.parse(prior))
  assert.equal(Date.parse(row.to),Date.parse(close))
  assert.equal(row.financial,null)
}
async function verifyFetch(){
  const fakeClock=class extends Date{static now(){return now}}
  context.Date=fakeClock
  let requested
  context.fetch=async(url,init)=>{
    requested=[url,init.credentials,init.redirect,init.cache]
    return {ok:true,headers:new Map(),text:async()=>JSON.stringify(old)}
  }
  assert.equal((await load()).events.length,2)
  assert.deepEqual(requested,[endpoint,'omit','error','no-store'])
  context.fetch=async()=>{throw Error('request error')}
  assert.equal((await load()).ok,false)
  context.fetch=async()=>({ok:false})
  assert.equal((await load()).ok,false)
  const cancel=new AbortController()
  cancel.abort()
  assert.equal((await load({signal:cancel.signal})).ok,false)
  if(process.argv[2]){
    const input=JSON.parse(fs.readFileSync(process.argv[2],'utf8'))
    const out=parse(input,Date.parse(input.checked))
    assert.ok(out.ok)
    assert.equal(out.rows.length,10)
    assert.ok(out.activeCount>0)
    console.log('Public feed metrics',out.checked,out.activeCount,out.candidateCount,out.events.length)
  }
  console.log('News OK. Publication windows, first release, source validation, masks, status, fetch.')
}
verifyFetch().catch(e=>{console.error(e);process.exitCode=1})
