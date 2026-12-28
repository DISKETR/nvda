'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const api = require('../docs/modules/backtest')
const example = vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../docs/modules/backtest/scenarios.js'), 'utf8') +
  '\nbacktestExample')
const near = (actual, expected) => assert.ok(Number.isFinite(actual) &&
  Math.abs(actual - expected) < 1e-8, actual + ' != ' + expected)
const free = {feeBps: 0, slippageBps: 0, borrowRate: 0}
function clip(ctx, count) {
  const bars = ctx.bars.slice(0, count)
  const {date, knownAt} = bars.at(-1)
  return {...ctx, sessionDate: date, asOf: knownAt, bars,
    bench: Object.fromEntries(Object.entries(ctx.bench).map(([k, rows]) => [k, rows.slice(0, count)]))}
}
function play(count = 38, overrides = {}, arrange = () => {}) {
  const {ctx, engines, options} = example()
  const sample = clip(ctx, count)
  arrange(sample, engines)
  const before = JSON.stringify(sample)
  const out = api.run(sample, engines, {...options, ...free, ...overrides})
  assert.equal(JSON.stringify(sample), before)
  return out
}

const {ctx, engines, options} = example()
assert.equal(api.compute(ctx).status, 'unavailable')
assert.equal(api.compute(ctx).data, null)
assert.throws(() => api.run(ctx, {}), /regime.*strength.*patterns.*opportunities/)
assert.throws(() => api.run(ctx, engines, {maxPositionFraction: 1.01}), /仓位/)
assert.throws(() => api.run(ctx, engines, {maxHoldDays: 0}), /持有/)
assert.throws(() => api.run(ctx, engines, {initialCapital: NaN}), /资金/)
assert.throws(() => api.run({...ctx, bars: []}, engines), /没有/)
const status = play(2)
assert.equal(status.metrics.closed, 0)
assert.equal(status.metrics.pending, 1)
assert.equal(status.metrics.unfinished, 0)
assert.equal(status.metrics.profitFactor, null)
assert.equal(status.metrics.winRate, null)
assert.equal(status.metrics.expectancy, null)
assert.equal(status.metrics.avgNetR, null)
assert.equal(status.metrics.maxDrawdown, 0)
assert.equal(status.equity.at(-1).equity, 1000)
assert.equal(api.compute({...ctx, config: {backtestResult: status}}).data, status)
assert.equal(api.compute({...clip(ctx, 1), config: {backtestResult: status}}).data, null)

// The first handwritten plan is the common D/D+1 acceptance case.
const first = play(3, {}, (c, e) => {
  const original = e.patterns.compute
  e.patterns.compute = daily => {
    const i = daily.bars.length - 1
    if (i === 1) {
      assert.equal(daily.config.activeSetups[0].trigger, 100)
      assert.equal(daily.inputs.opportunities.data.book.byId['example-2026-01-05'].status, 'candidate')
      assert.equal(daily.bars.at(-1).close, 101)
    }
    if (i === 2) {
      assert.equal(daily.config.activeSetups.length, 0)
      assert.equal(daily.config.events.at(-1).type, 'EXITED')
    }
    return original(daily)
  }
})
const one = first.trades[0]
assert.deepEqual([one.signalDate, one.entryDate, one.exitDate, one.qty, one.entryPrice, one.exitPrice, one.exitReason],
  ['2026-01-06', '2026-01-07', '2026-01-07', 1, 102, 97, '止损'])
assert.deepEqual([one.risk, one.grossPnl, one.netPnl, one.netR], [5, -5, -5, -1])
assert.equal(first.groups.matrix.trend_up.breakout_long.closed, 1)
assert.equal(first.groups.driver.stock.expectancy, -5)
assert.equal(first.groups.driver.mixed.closed, 0)
assert.deepEqual(first.diagnostics.events.map(e => e.type), ['CANDIDATE','TRIGGERED','FILLED','EXITED'])
assert.equal(first.diagnostics.events[2].at, '2026-01-07T14:30:00.000Z')
near(first.metrics.maxDrawdown, 5 / 1000)
near(first.metrics.exposure, 1 / 3)
assert.equal(first.metrics.profitFactor, 0)
assert.equal(first.metrics.avgWin, null)
assert.equal(first.metrics.avgLoss, -5)
assert.equal(first.metrics.longestLossStreak, 1)
assert.equal(first.metrics.avgHoldingDays, 1)
const win = play(3, {}, c => { c.bars[2].low = 99 })
assert.equal(win.metrics.profitFactor, null)
assert.equal(win.metrics.netPnl, 4)
assert.equal(win.metrics.avgLoss, null)
near(win.metrics.buyHold, 100 / 98 - 1)
const cancelled = play(6)
assert.equal(cancelled.metrics.closed, 1)
assert.equal(cancelled.diagnostics.orders[0].date, '2026-01-12')
assert.match(cancelled.diagnostics.orders[0].reason, /止损/)
for (const open of [97, 106]) {
  const invalid = play(3, {}, c => { c.bars[2].open = open })
  assert.equal(invalid.metrics.closed, 0)
  assert.equal(invalid.metrics.avgNetR, null)
  assert.equal(invalid.diagnostics.orders.length, 1)
}
for (const opt of [{minShares: 2}, {riskFraction: 0}, {maxPositionFraction: 0}, {warmup: 2}])
  assert.equal(play(3, opt).metrics.closed, 0)
assert.equal(play(3, {maxPositionFraction: 1}).trades[0].qty, 2) // $10 risk / $5
assert.equal(play(3, {maxPositionFraction: 1, riskFraction: 1}).trades[0].qty, 9)
const missingIndex = play(3, {}, c => { c.bench.SOX[1].value = null })
assert.equal(missingIndex.metrics.closed, 0)
assert.match(missingIndex.diagnostics.orders[0].reason, /基准/)
for (const key of ['open','high','close','volume']) {
  const noFill = play(3, {}, c => { c.bars[2][key] = null })
  assert.equal(noFill.metrics.closed, 0)
  assert.equal(noFill.metrics.pending, 0)
  assert.match(noFill.diagnostics.orders[0].reason, /缺行/)
}
const gap = play(4, {}, c => { c.bars.splice(2, 1) })
assert.equal(gap.metrics.closed, 0)
assert.equal(gap.diagnostics.events[2].type, 'EXPIRED')
assert.ok(gap.diagnostics.warnings.some(w => w.includes('缺行')))

// A second handwritten trigger tests arbitration independently of rule logic.
// These receipts intentionally accept any order and do not implement transitions.
function competing(side, atIndex) {
  return play(3, {}, (c, e) => {
    const id = 'z-competitor', long = side === 'long'
    const setup = {setupId: id, patternId: long ? 'pullback_long' : 'rally_short', side,
      createdAt: c.bars[0].knownAt, expiresOn: c.bars[2].date, trigger: 100,
      stop: long ? 95 : 110, target: long ? 110 : 90, ruleVersion: 1, regime: 'range', driver: 'mixed'}
    if (atIndex === 2) Object.assign(c.bars[2], {high: 104, low: 99})
    const read = e.patterns.compute, receipt = e.opportunities.reduce
    const extra = {0: {eventId: 'za', setupId: id, type: 'CANDIDATE', at: setup.createdAt, payload: {setup}},
      [atIndex]: {eventId: 'zb', setupId: id, type: 'TRIGGERED', at: c.bars[atIndex].knownAt,
        payload: {reason: '合成竞争', regime: 'range', driver: 'market'}}}
    e.patterns.compute = day => {
      const r = read(day), event = extra[day.bars.length - 1]
      if (event) r.data.events = [event, ...r.data.events]
      return r
    }
    e.opportunities.reduce = (book, event) => {
      if (event.setupId !== id) return receipt(book, event)
      const status = {CANDIDATE: 'candidate', TRIGGERED: 'triggered', INVALIDATED: 'invalidated'}[event.type]
      assert.ok(status)
      return {...book, byId: {...book.byId, [id]: {setup, status, events: [event]}}}
    }
  })
}
assert.equal(competing('long', 1).trades[0].setupId, one.setupId)
assert.equal(competing('short', 1).metrics.closed, 0)
assert.match(competing('long', 2).diagnostics.orders[0].reason, /不加仓/)
assert.match(competing('short', 2).diagnostics.orders[0].reason, /不反手/)

// Executions are the same, with both commissions computed on slipped prices.
const long = play(3, {slippageBps: 100, feeBps: 10}).trades[0]
near(long.entryPrice, 103.02)
near(long.exitPrice, 96.03)
near(long.entryFee, 0.10302)
near(long.exitFee, 0.09603)
near(long.netPnl, -7.18905)
near(long.netR, -7.18905 / 6.02)
const short = play(10, {slippageBps: 100, feeBps: 10, borrowRate: 0.365}).trades[1]
near(short.grossPnl, 8)
near(short.entryPrice, 93.06)
near(short.exitPrice, 86.86)
near(short.borrow, 0.09306)
near(short.netPnl, 6.20 - 0.17992 - 0.09306)
near(short.netR, short.netPnl / 6.94)
const both = play(9, {}, c => { Object.assign(c.bars[8], {high: 101, low: 85}) })
assert.equal(both.trades[1].exitPrice, 100)
assert.equal(both.trades[1].exitReason, '止损')
assert.equal(both.metrics.longestLossStreak, 2)
assert.equal(play(9, {maxHoldDays: 1}).trades[1].exitReason, '持有到期')
const halted = play(10, {borrowRate: 0.365}, c => { c.bars[9].volume = 0 })
assert.equal(halted.metrics.unfinished, 1)
assert.equal(halted.equity.at(-1).mark, 91)
near(halted.equity.at(-1).equity, 995 + 3 - 0.094)
const weekend = play(11, {borrowRate: 0.365}, c => { c.bars[9].low = c.bars[9].close })
near(weekend.trades[1].borrow, 0.47) // Thursday -> Tuesday includes weekend and MLK holiday.
const full = play()
assert.deepEqual(full.trades.map(t => t.netPnl), [-5, 8, -10, 8, 6, -10, 8, 8])
assert.deepEqual([full.trades[2].exitReason, full.trades[2].exitPrice], ['跳空止损', 79])
assert.deepEqual([full.trades[5].exitReason, full.trades[5].exitPrice], ['跳空止损', 111])
assert.equal(full.metrics.closed, 8)
assert.equal(full.metrics.unfinished, 1)
assert.equal(full.metrics.netPnl, 13)
assert.equal(full.metrics.finalEquity, 1017)
assert.equal(full.metrics.winRate, 5 / 8)
near(full.metrics.avgNetR, (-1 + 8 / 6 - 10 / 7 + 8 / 7 + 1 - 10 / 7 + 8 / 7 + 8 / 7) / 8)
near(full.metrics.profitFactor, 38 / 25)
near(full.metrics.expectancy, 13 / 8)
near(full.metrics.maxDrawdown, (1009 - 997) / 1009) // peaks include unrealized marks
assert.equal(full.diagnostics.openPosition.exitPrice, null)
assert.equal(full.diagnostics.openPosition.netPnl, 4)
assert.equal(full.metrics.train.closed, 4)
assert.equal(full.metrics.test.closed, 4)
const costs = api.run(ctx, engines, Object.freeze(options))
near(costs.metrics.netPnl, 11.84799845068504)
near(costs.metrics.finalEquity, 1015.769587250685)
near(costs.metrics.sensitivity[0].netPnl, 13)
near(costs.metrics.sensitivity[2].netPnl, 13 - 2 * (13 - 11.84799845068504))
for (const t of costs.trades) {
  near(t.grossPnl, t.netPnl + t.costs)
  near(t.costs, t.entryFee + t.exitFee + t.entrySlippage + t.exitSlippage + t.borrow)
}

// Cut before a gap-down exit. Two different futures must leave identical
// training marks, statistics, groups and past event sequences.
const split = {splitDate: '2026-01-23'}
const past = play(13, split)
const adverse = play(14, split)
const favorable = play(14, split, c => {
  Object.assign(c.bars[13], {open: 96, high: 98, low: 95, close: 96})
})
assert.equal(past.metrics.unfinished, 1)
assert.equal(adverse.metrics.crossing, 1)
assert.notEqual(adverse.metrics.netPnl, favorable.metrics.netPnl)
assert.equal(adverse.metrics.test.closed, 0)
assert.equal(adverse.metrics.train.closed, 2)
for (const r of [adverse, favorable]) {
  assert.deepEqual(r.metrics.train, past.metrics.train)
  assert.deepEqual(r.diagnostics.boundary.openPosition, past.diagnostics.openPosition)
  assert.equal(r.diagnostics.boundary.openPosition.exitPrice, null)
  assert.deepEqual(r.equity.slice(0, 13), past.equity)
  assert.deepEqual(r.diagnostics.events.slice(0, past.diagnostics.events.length), past.diagnostics.events)
}
const csv = api.tradeCsv([{...one, setupId: ' =1+2', signalReason: '开盘"报价",\r\n确认'}])
assert.ok(csv.startsWith('\uFEFF'))
assert.ok(csv.includes("' =1+2") && csv.includes('开盘""报价"", 确认'))
assert.equal(csv.split('\r\n').length, 3)
console.log('Backtest matching OK: next open, gaps, sizing, fees, short borrow, MTM, split and CSV.')
require('./fixtures/backtest/prefix.cjs')
require('./fixtures/backtest/integration.cjs')
