'use strict'
// 合成测试。固定于美东 2026-12-24 提前收盘，独立于网络、浏览器和本机日期。
const assert = require('node:assert/strict')
const strength = require('../docs/modules/strength/index.js')
const { TidalMarket } = require('../docs/assets/market-adapter.js')
const { compute, inspect } = strength
assert.equal(globalThis.NVDAResearch.strength, strength)
assert.equal(typeof strength.mount, 'function')

const calendar = Array.from({length:120}, (_, i) => TidalMarket.lastClose(Date.UTC(2026, 11, 24-i, 22)))
const dates = [...new Set(calendar)].reverse().slice(-80)
const end = '2026-12-24', asOf = end+'T18:00:00Z'
const empty = {nvda:null, sox:null, ixic:null, stockExcess:null, sectorExcess:null}
const near = (actual, expected) => assert.ok(Number.isFinite(actual) && Math.abs(actual-expected) < 1e-10,
  actual+' expected ≈ '+expected)

function fixture(final = [100,100,100], length = 21) {
  const ctx = {sessionDate:end, phase:'post', asOf, bars:[], bench:{SOX:[], IXIC:[]},
    quote:null, news:[], inputs:{}, config:{}}
  dates.slice(-length).forEach((date, i) => {
    const [close, sox, ixic] = typeof final === 'function' ? final(i) : date === end ? final : [100,100,100]
    const row = {date, knownAt:null, source:'合成测试'}
    ctx.bars.push({...row, open:close, high:close, low:close, close, volume:1000})
    ctx.bench.SOX.push({...row, value:sox})
    ctx.bench.IXIC.push({...row, value:ixic})
  })
  return ctx
}
function freeze(obj) {
  if (obj && typeof obj === 'object') {
    Object.values(obj).forEach(freeze)
    Object.freeze(obj)
  }
  return obj
}
function verdict(ctx, driver, alignment) {
  const {data} = compute(ctx)
  assert.equal(data.driver, driver)
  assert.equal(data.alignment, alignment)
}

const lag = freeze(fixture([101.86,109.10,101]))
const result = compute(lag)
assert.deepEqual(compute(lag), result)
assert.deepEqual([result.version,result.asOf,result.phase,result.sessionDate], [1,asOf,'post',end])
for (const list of [result.reasons,result.warnings]) assert.ok(Array.isArray(list) && list.every(x => typeof x === 'string'))
assert.equal(result.data.alignment, 'short')
assert.deepEqual(Object.keys(result.data.windows), ['1','3','5','20'])
near(result.data.windows[1].nvda, .0186)
near(result.data.windows[1].sox, .091)
near(result.data.windows[1].stockExcess * 100, -7.24)
assert.match(result.reasons.join(' '), /上涨跑输.*跑输 7\.24 个百分点/)
assert.match(result.warnings.join(' '), /研究假设/)
assert.equal(inspect(lag).lines[5].length, 6)
assert.deepEqual(inspect(lag).lines[5][0].values, [100,100,100])
near(inspect(lag).lines[5].at(-1).values[0], 101.86)

verdict(fixture([104,104,104]), 'market', 'neutral')
verdict(fixture([106,98,99]), 'stock', 'long')
verdict(fixture([94,102,101]), 'stock', 'short')
verdict(fixture([106,106,99]), 'sector', 'neutral')
verdict(fixture(), 'mixed', 'neutral')
const resilient = compute(fixture([98,94,96])).data
assert.ok(resilient.windows[5].nvda < 0 && resilient.windows[5].stockExcess > 0)
assert.equal(resilient.alignment, 'long')
assert.match(compute(fixture([98,94,96])).reasons.join(' '), /抗跌不代表绝对做多/)
const tied = fixture([105,102,100])
verdict(tied, 'stock', 'long')
tied.config.strength = {dominance:1.5}
verdict(tied, 'mixed', 'long')
const noise = fixture([102,100,100])
verdict(noise, 'stock', 'long')
noise.config.strength = {noise:.03}
verdict(noise, 'mixed', 'neutral')
const reversal = fixture(i => [i === 20 ? 105 : i >= 17 ? 110 : 100, 100, 100])
verdict(reversal, 'mixed', 'neutral') // 5 日跑赢，但 1、3 日均明显跑输。

// 三方同时缺一天也必须识别，不能用日期交集压缩窗口或以 ETF 代替 SOX。
for (const all of [false,true]) {
  const gap = structuredClone(lag)
  gap.bench.SOXX = structuredClone(gap.bench.SOX)
  gap.bench.SOX.splice(-3,1)
  if (all) { gap.bars.splice(-3,1); gap.bench.IXIC.splice(-3,1) }
  const {data,status,warnings} = compute(gap)
  assert.equal(status, 'partial')
  assert.ok(warnings.length)
  assert.deepEqual(data.windows[1], result.data.windows[1])
  for (const n of [3,5,20]) assert.deepEqual(data.windows[n], empty)
  verdict(gap, 'unknown', 'unknown')
  assert.deepEqual(inspect(gap).lines[5], [])
  assert.equal(inspect(gap).refs.SOXX.count, 6)
  near(inspect(gap).refs.SOXX.value, .091)
}
const missing = fixture()
missing.bench.SOXX = missing.bench.SOX
delete missing.bench.SOX
assert.equal(compute(missing).status, 'unavailable')
assert.equal(compute({...missing, bars:[], bench:{}}).status, 'unavailable')
assert.deepEqual(compute(fixture(undefined,20)).data.windows[20], empty)
for (const edit of [
  row => { row.value = 0 }, row => { row.value = NaN }, row => { row.date = '2026-12-32' },
  row => { row.knownAt = 'invalid' }, row => { row.knownAt = end+'T18:00:01Z' },
  row => { row.knownAt = row.date+'T15:00:00Z' }, row => { row.source = 'Alpaca · IEX' }
]) {
  const bad = fixture()
  edit(bad.bench.SOX.at(-2))
  assert.deepEqual(compute(bad).data.windows[1], empty)
}

const stale = fixture()
stale.bench.SOX.at(-2).stale = true
assert.equal(compute(stale).status, 'partial')
assert.ok(inspect(stale).stale)
assert.match(compute(stale).warnings.join(' '), /SOX 标记为过期/)
const intraday = fixture()
Object.defineProperty(intraday.bars.at(-1), 'close', {get() { throw Error('读取了当日最终收盘') }})
assert.equal(inspect({...intraday, phase:'intra'}).end, '2026-12-23')
const precise = fixture()
precise.bench.SOX.at(-1).knownAt = end+'T18:00:00.000000001Z'
assert.equal(inspect(precise).end, '2026-12-23')
assert.equal(inspect({...precise, asOf:precise.bench.SOX.at(-1).knownAt}).end, end)
assert.equal(compute({...lag, asOf:'2026-12-24T18:00:00'}).status, 'unavailable')
const duplicate = fixture()
duplicate.bench.SOX.splice(-1,0,{...duplicate.bench.SOX.at(-2), value:500})
assert.deepEqual(compute(duplicate).data.windows[1], empty)
const delayed = fixture([101.86,109.1,101])
delayed.bench.SOX.at(-1).knownAt = end+'T18:00:01Z'
const history = inspect(delayed)
assert.deepEqual([history.end,history.expected,history.stale], ['2026-12-23',end,true])
assert.equal(compute(delayed).status, 'partial')
near(compute(delayed).data.windows[1].nvda, 0)
assert.deepEqual(compute({...delayed, asOf:end+'T18:00:01Z'}).data, result.data)
for (const [phase,hour] of [['pre','12'],['intra','16'],['intra','18']]) {
  const ctx = {...structuredClone(lag), phase, asOf:end+'T'+hour+':00:00Z'}
  for (const series of [ctx.bars,ctx.bench.SOX,ctx.bench.IXIC]) series.at(-1).knownAt = ctx.asOf
  assert.equal(inspect(ctx).end, '2026-12-23')
  near(compute(ctx).data.windows[1].nvda, 0)
}
const future = structuredClone(lag)
for (const series of [future.bars,future.bench.SOX,future.bench.IXIC]) {
  const shock = series === future.bars ? {open:80,close:80,high:80,low:80} : {value:135}
  series.push({...series.at(-1), ...shock, date:'2026-12-28', knownAt:'2026-12-28T21:00:00Z'})
}
future.quote = {price:1, source:'IEX', knownAt:asOf, session:'post', stale:false}
future.news = [{id:'x', tone:'positive', knownAt:null, source:'合成测试'}]
assert.deepEqual(compute(future), result)
assert.deepEqual(inspect(future), inspect(lag))

// 精确双因子模型。自变量为 IXIC 与 SOX−IXIC 每日收益，另造一组完全共线的因子。
function model(collinear = false) {
  let n = 100, s = 50, x = 200
  return fixture(i => {
    const m = (i % 5 - 2) * .003
    const b = collinear ? .5*m : (i % 3 - 1) * .004
    n *= 1 + .0003 + 1.6*m - .7*b
    s *= 1 + m + b
    x *= 1 + m
    return [n,s,x]
  }, 80)
}
const sample = freeze(model())
const {risk,starts} = inspect(sample)
assert.equal(risk.available, true)
assert.equal(risk.count, 60)
assert.equal(risk.to, dates.at(-7))
assert.ok(risk.to < starts[5])
near(risk.betaMarket, 1.6)
near(risk.betaSector, -.7)
near(risk.residual, 0)
const full = compute(sample)
assert.equal(full.status, 'ok')
for (const days of [1,3,5,20]) {
  const w = full.data.windows[days]
  const change = (rows,field) => rows.at(-1)[field] / rows.at(-1-days)[field] - 1
  assert.equal(starts[days], dates.at(-1-days))
  near(w.nvda, change(sample.bars,'close'))
  near(w.sox, change(sample.bench.SOX,'value'))
  near(w.ixic, change(sample.bench.IXIC,'value'))
  near(w.stockExcess, w.nvda-w.sox)
  near(w.sectorExcess, w.sox-w.ixic)
  near(w.ixic+w.sectorExcess+w.stockExcess, w.nvda)
}
const perturb = structuredClone(sample)
for (const key of ['open','close','high','low']) perturb.bars.at(-6)[key] *= .95
const adjusted = inspect(perturb).risk
near(adjusted.betaMarket, risk.betaMarket)
near(adjusted.betaSector, risk.betaSector)
near(adjusted.residual, compute(perturb).data.windows[5].nvda - full.data.windows[5].nvda)
const late = structuredClone(sample)
late.bench.IXIC.at(-10).knownAt = dates.at(-6)+'T18:00:00Z'
for (const ctx of [lag, fixture(undefined,80), model(true), late]) {
  const check = inspect(ctx).risk
  assert.equal(check.available, false)
  assert.ok(check.reason)
  assert.equal(check.residual, null)
  assert.ok(Number.isFinite(compute(ctx).data.windows[5].nvda))
}
// Browser registration must be inert even before the shared adapter is loaded.
const vm = require('node:vm'), fs = require('node:fs')
const sandbox = {NVDAResearch:{other:true}, fetch() { throw Error('unexpected network') }}
for (const key of ['document','localStorage'])
  Object.defineProperty(sandbox, key, {get() { throw Error('unexpected '+key) }})
vm.runInNewContext(fs.readFileSync(require.resolve('../docs/modules/strength/index.js'), 'utf8'), sandbox)
assert.deepEqual(Object.keys(sandbox.NVDAResearch), ['other','strength'])
assert.equal(sandbox.NVDAResearch.strength.compute(lag).status, 'unavailable')
sandbox.TidalMarket = TidalMarket
assert.equal(JSON.stringify(sandbox.NVDAResearch.strength.compute(lag)), JSON.stringify(result))
console.log('板块相对强弱合成测试通过')
