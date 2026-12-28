'use strict'
// All inputs are local and all price scenarios below are synthetic.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const api = require('../docs/modules/sessions/index.js')
const {compute, plan, lastClose, closeAt, validate, append, diff} = api
const read = name => fs.readFileSync(path.resolve(__dirname,'..',name),'utf8')

function calendar() {
  // Cross-check every exception in the Python source without invoking Python
  // or generating __pycache__ in a shared directory.
  const source = read('scripts/refresh.py')
  const exception = key => new Set(source.split(key + ' = set("""')[1].split('"""')[0].trim().split(/\s+/))
  const holidays = exception('CLOSED'), short = exception('SHORT')
  const ny = new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
  for (let t = Date.UTC(2021,0,1); t < Date.UTC(2029,0,1); t += 86400000) {
    const d = new Date(t).toISOString().slice(0,10), close = closeAt(d)
    if (holidays.has(d) || !(new Date(t).getUTCDay()%6)) assert.equal(close,null,d)
    else assert.equal(ny.format(new Date(close)),short.has(d) ? '13:00' : '16:00',d)
  }
  for (const [day, hour] of [['2026-03-06',14],['2026-03-09',13],['2026-10-30',13],['2026-11-02',14]]) {
    const p = plan(day + 'T12:00:00Z')
    assert.equal(p.plannedAt,day + 'T' + hour + ':10:00.000Z')
    assert.equal(p.targets.intra,day + 'T' + (hour+3) + ':00:00.000Z')
    assert.equal(p.targets.post,day + 'T' + (hour+7) + ':45:00.000Z')
  }
  assert.equal(plan('2026-11-27T17:59:59Z').phase,'intra')
  assert.equal(plan('2026-11-27T18:00:00Z').phase,'post')
  assert.equal(plan('2026-11-27T18:45:00Z').nextAt,'2026-11-30T14:10:00.000Z')
  assert.equal(plan('2025-07-03T17:00:00Z').plannedAt,'2025-07-03T17:45:00.000Z')
  assert.equal(plan('2025-07-04T00:31:00Z').sessionDate,'2025-07-03')
  assert.equal(plan('2025-01-09T17:00:00Z').trading,false)
  assert.equal(plan('2026-07-04T12:00:00Z').nextAt,'2026-07-06T13:10:00.000Z')
  assert.equal(plan('2028-12-31T17:00:00Z').nextAt,null)
  assert.equal(plan('2029-01-01T17:00:00Z').sessionDate,null)
  assert.equal(plan('2026-12-24T18:45:00').trading,false)
  assert.equal(plan('2024-02-30T18:45:00Z').trading,false)
  assert.equal(plan('2025-07-03T17:00:00Z',{schedule:{postMinutes:20}}).plannedAt,'2025-07-03T17:20:00.000Z')
  assert.throws(() => plan('2026-03-09T15:00:00Z',{schedule:{intra:'13:30'}}))
}

const day = '2025-07-03'
const stamps = plan(day+'T13:10:00Z').targets
const quote = {price:102,session:'regular',knownAt:day+'T15:59:10Z',time:day+'T15:59:00Z',
  stale:false,source:'Alpaca · IEX'}
const event = {id:'one',topic:'guidance',tone:'positive',knownAt:day+'T16:03:00Z',publishedAt:day+'T15:04:00Z',
  title:'<img src=x onerror=alert(1)>',source:'nvidia'}
function input(phase, overrides = {}) {
  const bars = [], bench = {SOX:[],IXIC:[]}
  let date = day
  for (let i=0; i<25; i++) {
    const base = {date,knownAt:closeAt(date),source:'合成测试'}
    bars.unshift({...base,open:100,high:106,low:99,close:i ? 100 : 105,volume:i ? 5000 : 8000})
    bench.SOX.unshift({...base,value:i ? 5000 : 5050})
    bench.IXIC.unshift({...base,value:i ? 15000 : 15150})
    date = lastClose(date+'T12:00:00Z')
  }
  return {asOf:stamps[phase],sessionDate:day,phase,bars,bench,news:[event],quote,inputs:{},config:{},...overrides}
}
const capture = ctx => compute(ctx).data.snapshot
function controls() {
  assert.equal(api,globalThis.NVDAResearch.sessions)
  const blank = {}
  for (const k of ['document','localStorage','fetch']) {
    Object.defineProperty(blank,k,{get() { assert.fail('load touched ' + k) }})
  }
  vm.runInNewContext(read('docs/modules/sessions/index.js'),blank)
  assert.deepEqual(Object.keys(blank.NVDAResearch),['sessions'])
  assert.equal(blank.NVDAResearch.sessions.compute({}).status,'unavailable')
  const ctx = input('pre')
  const before = structuredClone(ctx)
  const pre = capture(ctx)
  assert.deepEqual(ctx,before)
  assert.equal(pre.anchor.date,'2025-07-02')
  assert.equal(pre.anchor.dir,0)
  assert.equal(pre.direction,null)
  assert.equal(pre.quote,null)
  assert.equal(pre.events.length,0)
  assert.equal(capture(input('pre',{asOf:stamps.intra})),null)
  const intra = capture(input('intra'))
  assert.equal(intra.quote.price,102)
  assert.equal(intra.anchor.close,100)
  assert.equal(intra.anchor.volume,5000)
  assert.equal(intra.direction,null)
  assert.equal(intra.events.length,0)
  assert.equal(intra.confirmed,false)
  const future = input('intra')
  Object.defineProperty(future.bars.at(-1),'volume',{get() { assert.fail('intraday final volume') }})
  Object.defineProperty(future.bench.SOX.at(-1),'value',{get() { assert.fail('intraday final index') }})
  assert.deepEqual(capture(future),intra)
  const next = input('intra',{asOf:day+'T16:04:00Z'})
  const changed = capture(next)
  assert.equal(changed.direction,1)
  assert.equal(changed.confirmed,false)
  assert.equal(changed.events.length,1)
  assert.equal(changed.dataAt,day+'T16:03:00.000Z')
  assert.equal(diff(intra,changed).added.length,1)
  assert.match(diff(intra,changed).added[0],/晚到.*业绩指引/)
  assert.equal(diff(intra,changed).from,'待确认')
  assert.equal(diff(intra,changed).to,'偏多')
  assert.equal(diff(changed,intra).removed.length,1)
  assert.equal(capture({...next,news:[event,{...event,id:'two',tone:'negative'}]}).reason,'mixed')
  for (const bad of [{stale:true},{source:'Yahoo Finance'},{session:'post'},{time:day+'T15:49:00Z'},
    {knownAt:day+'T16:04:01Z'},{time:day+'T16:02:00Z'},{price:NaN}]) {
    assert.equal(capture({...next,quote:{...quote,...bad}}).quote,null)
  }
  for (const bad of [{stale:true},{cached:true},{knownAt:null},{publishedAt:null},
    {publishedAt:'2025-07-02T18:00:00Z'},{knownAt:day+'T17:01:00Z'}]) {
    assert.equal(capture({...next,news:[{...event,...bad}]}).events.length,0)
  }
  const post = capture(input('post'))
  assert.equal(post.confirmed,true)
  assert.equal(post.direction,1)
  assert.equal(post.quote,null)
  assert.equal(post.anchor.date,day)
  assert.equal(post.anchor.volume,8000)
  assert.equal(post.plannedAt,'2025-07-03T17:45:00.000Z')
  assert.equal(compute(input('post')).status,'ok')
  for (const key of ['SOX','IXIC','volume','future']) {
    const ctx = input('post')
    if (key === 'volume') ctx.bars.at(-1).volume = 0
    else if (key === 'future') ctx.bars.at(-1).knownAt = day+'T17:46:00Z'
    else ctx.bench[key].pop()
    const delayed = capture(ctx)
    assert.equal(delayed.confirmed,false)
    assert.equal(delayed.anchor.date,'2025-07-02')
    assert.equal(delayed.reason,'lag')
    assert.equal(delayed.direction,null)
    assert.ok(append([delayed],post).length === 2)
  }
  assert.equal(compute(input('post',{bars:[]})).status,'unavailable')
  assert.deepEqual(capture(input('post',{inputs:{patterns:{data:{setups:[{setupId:'PRIVATE'}]}}},
    config:{events:[{secret:'PRIVATE'}],activeSetups:['PRIVATE']}})),post)
  const history = [pre,intra,changed,post].reduce(append,[])
  assert.ok(Object.isFrozen(history) && Object.isFrozen(history[2].events[0]))
  assert.throws(() => { history[0].direction = 1 })
  const repeated = capture({...next,asOf:day+'T16:05:00Z',quote:{...quote,knownAt:day+'T16:01:00Z'},
    news:[{...event,knownAt:day+'T16:05:00Z'}]})
  assert.equal(append(history,repeated),history)
  assert.equal(history.length,4)
  const serialized = JSON.stringify(history)
  assert.doesNotMatch(serialized,/img|PRIVATE|onerror|setupId|https?:/)
  assert.ok(validate(JSON.parse(serialized)))
  assert.equal(validate([...history,post]),false)
  assert.equal(validate([...history].reverse()),false)
  for (const patch of [{phase:'pre'},{ruleVersion:'unknown'},{checksum:'invalid'},{notes:'private'},
    {anchor:{...post.anchor,close:999}}]) {
    assert.ok(!validate([{...post,...patch}]))
    assert.throws(() => append(history,{...post,...patch}))
  }
  assert.throws(() => append([{invalid:true}],pre))
  assert.equal(capture(input('post',{asOf:'2025-07-04T13:10:00Z'})),null)
  assert.equal(capture(input('pre',{asOf:'2029-01-03T14:10:00Z'})),null)
}

async function run() {
  calendar()
  controls()
  console.log('Sessions calendar, cutoff, evidence changes and immutable revisions OK')
  await require('./fixtures/sessions/public.cjs')()
  await require('./fixtures/sessions/engines.cjs')()
  await require('./fixtures/sessions/collector.cjs')()
}
run().catch(error => { console.error(error); process.exitCode = 1 })
