'use strict'
const assert = require('node:assert/strict')
const { TidalMarket } = require('../../../docs/assets/market-adapter.js')

// 合成测试。用工作台的公开适配器独立确定交易日，不依赖待测模块生成日线。
function snapshot(asOf, phase = 'post') {
  const sessionDate = asOf.slice(0, 10)
  const bars = []
  for (let t = Date.parse('2026-12-24T22:00:00Z'); bars.length < 25; t -= 86400000) {
    const date = TidalMarket.lastClose(t)
    if (date !== new Date(t).toISOString().slice(0, 10)) continue
    const width = bars.length < 5 ? 1 : 3
    const early = ['2026-11-27', '2026-12-24'].includes(date)
    bars.unshift({
      date, open: 100, high: 100 + width, low: 100 - width, close: 100, volume: 100000,
      knownAt: date + (early ? 'T18:00:00Z' : 'T21:00:00Z'), source: '合成测试'
    })
  }
  const bench = {}
  for (const symbol of ['SOX', 'IXIC']) {
    bench[symbol] = bars.map(({ date, knownAt, source }, i) => ({ date, knownAt, source, value: 1000 - i }))
  }
  const policy = Object.fromEntries(['pullback_long', 'breakout_long', 'bad_news_reversal_long',
    'rally_short', 'breakdown_short', 'good_news_reversal_short'].map(id => [id, 'allow']))
  const windows = {}
  for (const n of [1, 3, 5, 20]) {
    const sox = bench.SOX.at(-1).value / bench.SOX.at(-1 - n).value - 1
    windows[n] = { nvda: 0, sox, ixic: sox, stockExcess: -sox, sectorExcess: 0 }
  }
  const upstream = data => ({ version: 1, sessionDate, asOf, phase, status: 'ok', data, reasons: [], warnings: [] })
  const inputs = {
    regime: upstream({ state: 'range', previousState: 'range', since: bars[0].date, metrics: {}, policy }),
    strength: upstream({ driver: 'stock', alignment: 'long', windows })
  }
  return { sessionDate, asOf, phase, bars, bench, news: [], quote: null, inputs, config: {} }
}

module.exports = function checkCalendar({ calendar, compute }) {
  for (const [date, hour] of [
    ['2021-11-26', 18], ['2022-01-03', 21], ['2023-07-03', 17], ['2024-03-08', 21],
    ['2024-03-11', 20], ['2025-01-10', 21], ['2026-12-24', 18], ['2027-11-26', 18], ['2028-07-03', 17]
  ]) {
    const close = date + 'T' + hour + ':00:00.000Z'
    assert.equal(calendar.closeAt(date), close)
    assert.equal(TidalMarket.lastClose(Date.parse(close)), date)
    assert.equal(calendar.shift(date, -1), TidalMarket.lastClose(Date.parse(close) - 1))
  }
  for (const d of ['2020-12-31', '2025-01-09', '2026-07-03', '2026-12-25', '2026-12-26', '2029-01-03']) {
    assert.equal(calendar.closeAt(d), null, d)
  }
  assert.equal(calendar.shift('2025-01-08', 1), '2025-01-10')
  assert.equal(calendar.shift('2028-12-29', 1), null)

  const early = snapshot('2026-12-24T17:59:59Z')
  early.bars.at(-1).knownAt = early.asOf
  assert.deepEqual(compute(early).data.events, [], '提前标作已知也不能绕过早收时间')

  const asOf = '2026-12-24T18:01:00Z'
  const result = compute(snapshot(asOf))
  const setup = result.data.setups.find(s => s.patternId === 'breakout_long')
  assert.ok(setup && result.data.events.some(e => e.setupId === setup.setupId && e.type === 'CANDIDATE'))
  assert.equal(setup.expiresOn, '2026-12-30', '三次收盘须跳过圣诞节与周末')

  const intra = snapshot('2026-12-28T16:00:00Z', 'intra')
  intra.config.activeSetups = [setup]
  intra.bars.push({ ...intra.bars.at(-1), date: intra.sessionDate, knownAt: intra.asOf,
    high: 104, low: 98, close: 103, volume: 200000 })
  const pending = compute(intra).data
  assert.deepEqual(pending.events, [], '盘中不能按当日高低收盘价触发或失效')
  assert.ok(pending.setups.some(s => s.setupId === setup.setupId))

  const historical = snapshot(asOf)
  delete historical.bars.at(-2).knownAt
  const assumed = compute(historical)
  assert.match([...assumed.reasons, ...assumed.warnings].join(' '), /假设|假定|推定/)
  const iex = snapshot(asOf)
  iex.bars.at(-1).source = 'Alpaca · IEX'
  assert.deepEqual(compute(iex).data.events, [], 'IEX 日线不能作为常规收盘')
}
