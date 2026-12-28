'use strict'
// Handwritten upstream observations only. This suite never generates a signal.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const entry = require.resolve('../../../docs/modules/backtest/index.js')
const deny = label => () => assert.fail('Unexpected access to ' + label)
const sandbox = {NVDAResearch: {sentinel: true}}
for (const key of ['document', 'localStorage', 'sessionStorage', 'fetch', 'XMLHttpRequest']) {
  Object.defineProperty(sandbox, key, {get: deny(key)})
}
vm.runInNewContext(fs.readFileSync(entry, 'utf8'), sandbox)
assert.deepEqual(Object.keys(sandbox.NVDAResearch), ['sentinel', 'backtest'])
assert.equal(sandbox.NVDAResearch.sentinel, true)
const api = require(entry)
assert.equal(api, globalThis.NVDAResearch.backtest)

// Last Friday on EST, then Monday on EDT. The two half sessions below also
// independently test summer and winter time without using the engine's clock.
const closes = ['2025-03-07T21:00:00Z', '2025-03-10T20:00:00Z', '2025-03-11T20:00:00Z',
  '2025-03-12T20:00:00Z', '2025-03-13T20:00:00Z']
const dates = closes.map(iso => iso.slice(0, 10))
function sample(stamps) {
  const bars = stamps.map((knownAt, i) => ({
    date: knownAt.slice(0, 10), open: 100, high: 110, low: 95, close: 101 + i, volume: 500,
    knownAt, source: '合成测试'
  }))
  const points = (base, source) => bars.map(({date, knownAt}, i) => ({date, knownAt, value: base + i, source}))
  return {
    bars, bench: {SOX: points(5000, 'SOX'), IXIC: points(20000, 'IXIC'), SOXX: points(250, 'SOXX')},
    sessionDate: bars.at(-1).date, phase: 'post', asOf: stamps.at(-1), news: [],
    quote: {price: 999, session: 'post', knownAt: stamps.at(-1), source: 'IEX', stale: false},
    inputs: {get regime() { assert.fail('current regime') }, get opportunities() { assert.fail('user book') }},
    config: {get events() { assert.fail('user events') }, get activeSetups() { assert.fail('user setups') }}
  }
}

function replay(ctx) {
  const decisions = []
  const observe = data => ({compute(day) {
    const {sessionDate, asOf, phase, quote, config, inputs, bars, bench, news} = day
    assert.equal(phase, 'post')
    assert.equal(quote, null)
    assert.deepEqual(config.events, [])
    assert.deepEqual(config.activeSetups, [])
    assert.deepEqual(inputs.opportunities?.data?.book?.byId ?? {}, {})
    assert.equal(inputs.backtest, undefined)
    for (const item of [...bars, ...Object.values(bench).flat(), ...news]) {
      if (item.date) assert.ok(item.date <= sessionDate)
      assert.ok(Date.parse(item.knownAt) <= Date.parse(asOf))
    }
    if (data.setups) decisions.push({
      date: sessionDate, cutoff: Date.parse(asOf), prices: bars.map(b => b.close),
      sox: bench.SOX.map(x => x.value), soxx: (bench.SOXX || []).map(x => x.value),
      rates: (bench.US10 || []).map(x => x.value),
      news: news.map(n => n.id).sort()
    })
    return {version: 1, sessionDate, asOf, phase, status: 'ok', data, reasons: [], warnings: []}
  }})
  const result = api.run(ctx, {
    regime: observe({state: 'range'}), strength: observe({driver: 'market'}),
    patterns: observe({setups: [], events: []}),
    opportunities: {reduce: deny('unexpected event'), readEvents: deny('readEvents'), appendEvents: deny('appendEvents')}
  }, {warmup: 0})
  return {decisions, equity: result.equity}
}

const story = (id, knownAt) => ({id, knownAt, source: '合成测试', tone: 'negative'})
function series(n) {
  const ctx = sample(closes.slice(0, n))
  // A macro observation may be published later than its observation date.
  // Preserve the first known version, even when a correction arrives.
  ctx.bench.US10 = [
    {date: dates[0], value: 4, knownAt: closes[1], source: '合成测试'},
    {date: dates[0], value: 9, knownAt: closes[2], source: '合成测试'},
    {date: dates[1], value: 5, knownAt: null, source: '合成测试'}
  ]
  ctx.news = [
    story('on-close', closes[0]), story('after', '2025-03-07T21:00:00.000000001Z'),
    story('unknown', null), story('invalid', '2025-03-07'), story('later', closes[2]),
    story('beyond', '2025-03-13T21:00:00Z')
  ]
  for (const rows of [ctx.bars, ...Object.values(ctx.bench), ctx.news]) {
    rows.forEach(Object.freeze)
    Object.freeze(rows)
  }
  return Object.freeze(ctx)
}
const full = replay(series(3))
assert.deepEqual(full.decisions.map(d => d.cutoff), closes.slice(0, 3).map(Date.parse))
assert.deepEqual(full.decisions.map(d => d.news), [['on-close'], ['after', 'on-close'], ['after', 'later', 'on-close']])
assert.deepEqual(full.decisions.map(d => d.prices), [[101], [101, 102], [101, 102, 103]])
assert.deepEqual(full.decisions.map(d => d.rates), [[], [4], [4]])
assert.deepEqual(full.decisions[2].sox, [5000, 5001, 5002])
assert.deepEqual(full.decisions[2].soxx, [250, 251, 252])
const prefix = replay(series(2))
assert.deepEqual(full.decisions.slice(0, 2), prefix.decisions)
assert.deepEqual(full.equity.slice(0, 2), prefix.equity)

for (const phase of ['pre', 'intra', 'post']) {
  // Even an inconsistent 'post' label cannot release an unfinished daily bar.
  const ctx = sample(closes.slice(0, 3))
  ctx.phase = phase
  ctx.asOf = dates[2] + (phase === 'pre' ? 'T12:00:00Z' : 'T19:59:59Z')
  Object.defineProperty(ctx.bars[2], 'close', {get: deny('unfinished close')})
  assert.deepEqual(replay(ctx).decisions.map(d => d.date), dates.slice(0, 2))
}

for (const stamp of ['2025-07-03T17:00:00Z', '2025-11-28T18:00:00Z']) {
  const ctx = sample([stamp])
  for (const row of [ctx.bars[0], ctx.bench.SOX[0], ctx.bench.IXIC[0]]) delete row.knownAt
  assert.deepEqual(replay(ctx).decisions.map(d => d.cutoff), [Date.parse(stamp)])
}

// An old observation delivered the next day cannot rewrite a historical
// close. Nor can a cached or single-venue candle replace the missing bar.
const gaps = sample(closes)
gaps.bars[1].knownAt = closes[2]
gaps.bars[2].source = 'Alpaca · IEX'
gaps.bars[3].stale = true
gaps.bench.SOX[1].knownAt = closes[2]
gaps.bench.SOX[2].source = 'SOXX'
gaps.bench.SOX[3].stale = true
const last = replay(gaps).decisions.at(-1)
assert.equal(last.date, dates[4])
assert.deepEqual(last.prices.filter(Number.isFinite), [101, 105])
assert.deepEqual(last.sox.filter(Number.isFinite), [5000, 5004])
console.log('Backtest prefixes OK: ET close, DST, half days, timestamped news, revisions and isolation.')
