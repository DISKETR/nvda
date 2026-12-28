'use strict'
const assert = require('node:assert/strict')

// 合成测试。每一行给出预期冻结价位和刚好达标的确认日成交量。
const cases = {
  pullback_long:            ['trend', 101, 99.25, 104.50, 100000],
  breakout_long:            ['box',   101, 98.75, 105.50, 150000],
  bad_news_reversal_long:   ['news',  101, 95.76, 111.48, 100000],
  rally_short:              ['trend',  99, 100.75, 95.50, 100000],
  breakdown_short:          ['box',    99, 101.25, 94.50, 150000],
  good_news_reversal_short: ['news',   99, 104.26, 88.48, 100000]
}

function sample(patterns, id) {
  const [kind, , , , volume] = cases[id]
  const side = id.endsWith('_long') ? 'long' : 'short'
  const k = side === 'long' ? 1 : -1
  const day = '2026-08-10'
  const source = '合成测试'
  const policy = Object.fromEntries(Object.keys(cases).map(key => [key, key.endsWith(side) ? 'allow' : 'watch']))
  const news = kind === 'news' ? [{
    id: 'synthetic-' + id, source, tone: k > 0 ? 'negative' : 'positive', knownAt: day + 'T12:00:00Z'
  }] : []

  function bar(offset, open, high, low, close, volume = 100000) {
    const date = patterns.calendar.shift(day, offset)
    return { date, open, high, low, close, volume, source, knownAt: patterns.calendar.closeAt(date) }
  }
  const bars = []
  for (let i = -24; i < 0; i++) {
    // 趋势组前收 101 / 99，前 MA5 均为 100。平台组近五日振幅收窄。
    const c = kind === 'trend' ? 100 + k * (i + 3) / 2 : 100
    const width = kind === 'box' && i >= -4 ? 1 : 3
    bars.push(bar(i, c, c + width, c - width, c))
  }
  if (kind === 'box') bars.push(bar(0, 100, 101, 99, 100))
  if (kind === 'trend') bars.push(k > 0
    ? bar(0, 100.8, 101.2, 99.5, 100, 80000) : bar(0, 99.2, 100.5, 98.8, 100, 80000))
  if (kind === 'news') bars.push(k > 0
    ? bar(0, 98, 101, 96, 99, 160000) : bar(0, 102, 104, 99, 101, 160000))
  const confirmation = k > 0
    ? bar(1, 100, 102.5, 99.8, 102, volume) : bar(1, 100, 100.2, 97.5, 98, volume)

  function context(rows, confirming) {
    const sessionDate = rows.at(-1).date, asOf = sessionDate + 'T20:05:00Z', phase = 'post'
    const upstream = data => ({ version: 1, sessionDate, asOf, phase, status: 'ok', data, reasons: [], warnings: [] })
    const bench = { SOX: [], IXIC: [] }, windows = {}
    rows.forEach(({ date, knownAt }, i) => {
      bench.SOX.push({ date, knownAt, source, value: 5000 - 5 * k * i })
      bench.IXIC.push({ date, knownAt, source, value: 20000 })
    })
    for (const n of [1, 3, 5, 20]) {
      const nvda = rows.at(-1).close / rows.at(-1 - n).close - 1
      const sox = bench.SOX.at(-1).value / bench.SOX.at(-1 - n).value - 1
      windows[n] = { nvda, sox, ixic: 0, stockExcess: nvda - sox, sectorExcess: sox }
    }
    const state = confirming ? (k > 0 ? 'trend_up' : 'trend_down') : 'range'
    const alignment = windows[1].stockExcess > 0 ? 'long' : 'short'
    const inputs = {
      regime: upstream({ state, previousState: 'range', since: sessionDate, metrics: {}, policy: { ...policy } }),
      strength: upstream({ driver: confirming ? 'stock' : 'sector', alignment, windows })
    }
    return { sessionDate, asOf, phase, bars: rows, bench, news: structuredClone(news), quote: null, inputs, config: {} }
  }

  const start = context(bars, false)
  const setup = patterns.compute(start).data.setups.find(s => s.patternId === id)
  assert.ok(setup, id + ' 候选未建立')
  const next = context([...structuredClone(bars), confirmation], true)
  next.config.activeSetups = [structuredClone(setup)]
  return { start, next, setup }
}

function checkRecognition(patterns) {
  for (const [id, [, trigger, stop, target, volume]] of Object.entries(cases)) {
    const { start, next, setup } = sample(patterns, id)
    const recognize = patterns.recognizers[id]
    const eventsFor = ctx => patterns.compute(ctx).data.events.filter(e => e.setupId === setup.setupId)
    const candidate = recognize(start)
    assert.equal(candidate.id, id)
    assert.equal(candidate.type, 'CANDIDATE', id)
    assert.equal(candidate.state, 'candidate', id)
    assert.deepEqual(candidate.setup, setup)
    assert.deepEqual([setup.trigger, setup.stop, setup.target], [trigger, stop, target], id)
    assert.equal(setup.createdAt, start.asOf)
    assert.equal(setup.expiresOn, '2026-08-13')
    assert.deepEqual([setup.regime, setup.driver], ['range', 'sector'])
    assert.deepEqual(eventsFor(start).map(e => e.payload), [{ setup }])

    // 达标，触发事件按确认日分组，原始计划保持冻结。
    const hit = recognize(next)
    assert.equal(hit.type, 'TRIGGERED', id)
    assert.equal(hit.state, 'triggered', id)
    assert.equal(hit.volume, 100000, id)
    assert.ok(hit.confirm.every(test => test.pass), id)
    const events = eventsFor(next)
    assert.deepEqual(events.map(e => e.type), ['TRIGGERED'], id)
    assert.equal(events[0].at, next.asOf)
    const { regime, driver, reason } = events[0].payload
    assert.deepEqual([regime, driver], [next.inputs.regime.data.state, 'stock'])
    assert.ok(reason)
    const tracked = patterns.compute(next).data.setups.find(s => s.setupId === setup.setupId)
    for (const key of Object.keys(setup)) assert.equal(tracked[key], setup[key], id + ' ' + key)

    // 只比门槛少一股，其余条件仍全部通过。
    const miss = structuredClone(next)
    miss.bars.at(-1).volume = volume - 1
    const waiting = recognize(miss)
    assert.equal(waiting.state, 'candidate', id)
    assert.deepEqual(waiting.confirm.filter(t => !t.pass).map(t => t.label), ['确认量比'], id)
    assert.ok(waiting.reason)
    assert.deepEqual(eventsFor(miss), [], id)
    assert.deepEqual(waiting.setup, setup)

    // 收盘与成交量仍达标，但当日刚触及失效位，应优先失效。
    const stopped = structuredClone(next)
    stopped.bars.at(-1)[setup.side === 'long' ? 'low' : 'high'] = setup.stop
    assert.equal(recognize(stopped).type, 'INVALIDATED', id)
    assert.deepEqual(eventsFor(stopped).map(e => e.type), ['INVALIDATED'], id)
    assert.ok(!patterns.compute(stopped).data.setups.some(s => s.setupId === setup.setupId), id)
  }
}

module.exports = { checkRecognition, sample }
