'use strict'

// 合成测试。第 5 组可直接复用 bars、events 或将独立模拟产生的事件交给 assertExample。
// 日线仅用于复核执行顺序，不作为生成形态的完整回看窗口。冬令时收盘按 21:00 UTC。
const assert = require('node:assert/strict')
const bars = [
  ['2025-01-14', 98, 100, 97.5, 99, 1000000],
  ['2025-01-15', 99, 103, 98, 101, 2200000],
  ['2025-01-16', 102, 107, 96, 103, 1800000]
].map(([date, open, high, low, close, volume]) => ({
  date, open, high, low, close, volume, knownAt: date + 'T21:00:00Z', source: '合成测试'
}))

const setup = {
  setupId: 'breakout-01', patternId: 'breakout_long', side: 'long',
  createdAt: bars[0].knownAt, trigger: 100, stop: 97, target: 106, expiresOn: '2025-01-17',
  ruleVersion: 'fixture-v1', regime: '中性', driver: '同步'
}
const skipped = { ...setup, setupId: 'pullback-02', patternId: 'pullback_long' }
const event = (id, type, at, payload) => ({ eventId: id + '-' + type, setupId: id, type, at, payload })
const trade = { mode: 'paper', qty: 1, fees: 0 }
const events = [
  event(setup.setupId, 'CANDIDATE', setup.createdAt, { setup }),
  event(skipped.setupId, 'CANDIDATE', skipped.createdAt, { setup: skipped }),
  event(setup.setupId, 'TRIGGERED', bars[1].knownAt,
    { reason: '放量收盘 101，突破上沿 100', regime: '偏多', driver: '个股领先' }),
  event(skipped.setupId, 'INVALIDATED', bars[1].knownAt, { reason: '回调条件失效，未参与' }),
  event(setup.setupId, 'FILLED', bars[2].date + 'T14:30:00Z',
    { ...trade, price: bars[2].open, reason: '下一交易日开盘' }),
  // 同日触及目标和止损，模拟器按先止损处理。只有收盘后才知道日内区间。
  event(setup.setupId, 'EXITED', bars[2].knownAt, { ...trade, price: setup.stop, reason: '先止损' })
]

function assertExample(api, log = events) {
  const close = api.replay(log.filter(e => Date.parse(e.at) <= Date.parse(bars[1].knownAt)))
  assert.equal(close.byId[setup.setupId].status, 'triggered')
  assert.equal(close.byId[skipped.setupId].status, 'invalidated')

  const book = api.replay(log)
  const filled = Object.values(book.byId).filter(row => row.events.some(e => e.type === 'FILLED'))
  assert.deepEqual(filled.map(row => row.setup.setupId), [setup.setupId])
  const row = filled[0]
  assert.equal(row.status, 'exited')
  const entry = row.events.find(e => e.type === 'FILLED')
  assert.equal(Date.parse(entry.at), Date.parse('2025-01-16T14:30:00Z'))
  assert.equal(entry.payload.price, 102)
  assert.equal(entry.payload.qty, 1)
  assert.equal(entry.payload.mode, 'paper')
  assert.equal(row.events.at(-1).payload.price, 97)
  assert.equal(row.metrics.initialRisk, 5)
  assert.equal(row.metrics.fees, 0)
  assert.equal(row.metrics.grossPnl, -5)
  assert.equal(row.metrics.netPnl, -5)
  assert.equal(row.metrics.netR, -1)
  return book
}

module.exports = { bars, events, assertExample }
if (require.main === module) {
  assertExample(require('../../../docs/modules/opportunities/index.js'))
  console.log('合成测试通过。放量收盘仅触发，次日开盘模拟一股，先止损，净损益 −5 美元，净 R 为 −1。')
}
