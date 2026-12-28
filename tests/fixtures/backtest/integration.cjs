// Run unchanged on the integration branch. Never fall back to the preview fixtures.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const docs = path.resolve(__dirname, '../../../docs')
const stages = ['regime', 'strength', 'patterns']
const moduleFile = name => path.join(docs, 'modules', name, 'index.js')

function publicSeries() {
  const csv = fs.readFileSync(path.join(docs, 'data/daily.csv'), 'utf8')
  const scripts = ['data', 'finance', 'fields', 'model', 'macro', 'import', 'outcomes', 'bias']
    .map(name => fs.readFileSync(path.join(docs, 'assets', name + '.js'), 'utf8')).join('\n')
  // Pin the importer's wall clock after the final close, even on an older test host.
  const end = Date.parse(csv.trimEnd().split('\n').at(-1).slice(0, 10) + 'T23:00:00Z')
  class SnapshotDate extends Date {
    constructor(...args) { super(...(args.length ? args : [end])) }
    static now() { return end }
  }
  return vm.runInNewContext(scripts + '\n;({raw: parseDailyCsv(csv), buildDailyBias, evaluateBias})',
    {csv, URL, history: {}, Date: SnapshotDate})
}

// A real price history need not produce any entries. Exercise paper fills
// separately against the real reducer, including an invalidation and a live mark.
function checkPaperLedger(run, {reduce, replay}) {
  const script = fs.readFileSync(path.join(docs, 'modules/backtest/scenarios.js'), 'utf8')
  const example = vm.runInNewContext(script + '\nbacktestExample()')
  let book
  const opportunities = {reduce(previous, event) {
    book = reduce(previous, event)
    return book
  }}
  const {metrics, trades, diagnostics} = run(example.ctx, {...example.engines, opportunities}, example.options)
  const events = diagnostics.events
  assert.equal(metrics.closed, 8)
  assert.equal(metrics.unfinished, 1)
  assert.equal(trades.length, 8)
  assert.equal(events.filter(e => e.type === 'FILLED').length, 9)
  assert.equal(events.filter(e => e.type === 'EXITED').length, 8)
  assert.equal(events.filter(e => e.type === 'INVALIDATED').length, 1)
  const replayed = replay(events)
  assert.deepEqual(book, replayed)
  assert.equal(replayed.byId[diagnostics.openPosition.setupId].status, 'filled')
  for (const trade of trades) {
    const row = replayed.byId[trade.setupId]
    assert.equal(row.status, 'exited')
    assert.ok(Math.abs(row.metrics.netPnl - trade.netPnl) < 1e-8, trade.setupId + ' net P&L mismatch')
  }
  console.log('Backtest paper ledger OK: real reducer and replay, 8 closed, 1 open')
}

function integration(engines) {
  const {run, fromDaily} = require(moduleFile('backtest'))
  const {raw, buildDailyBias, evaluateBias} = publicSeries()
  assert.equal(raw.events.length, 0)
  const options = {warmup: 20, splitDate: '2026-09-01'}

  function check(series) {
    const ctx = fromDaily(series)
    const before = JSON.stringify(ctx)
    const dates = Array.from(series.data, row => row[0])
    let steps = 0, reductions = 0, latestBook
    const observed = {buildDailyBias, evaluateBias}
    for (const name of stages) {
      observed[name] = {compute(day) {
        const i = Math.floor(steps / stages.length)
        assert.equal(name, stages[steps++ % stages.length])
        assert.equal(day.phase, 'post')
        assert.equal(day.sessionDate, dates[i])
        assert.equal(day.quote, null)
        assert.equal(day.news.length, 0)
        if (name === 'regime') {
          assert.equal(day.bars.length, i + 1)
          const bar = day.bars[i]
          assert.deepEqual([bar.date, bar.open, bar.close, bar.low, bar.high, bar.volume], Array.from(series.data[i]))
          for (const key of ['SOX', 'IXIC']) {
            const rows = day.bench[key]
            assert.equal(rows.length, i + 1)
            assert.equal(rows[i].date, dates[i])
            assert.equal(rows[i].value, series.peers[key][i])
            assert.ok(Date.parse(rows[i].knownAt) <= Date.parse(day.asOf))
          }
          assert.ok(Date.parse(bar.knownAt) <= Date.parse(day.asOf))
        } else {
          assert.equal(day.inputs.regime.asOf, day.asOf)
          if (name === 'patterns') {
            assert.equal(day.inputs.strength.asOf, day.asOf)
            const active = new Set((day.config.activeSetups ?? []).map(row => row.setupId))
            for (const {setup, status} of Object.values(latestBook?.byId ?? {})) {
              if (status === 'candidate' && setup.expiresOn >= day.sessionDate) {
                assert.ok(active.has(setup.setupId), 'lost candidate ' + setup.setupId)
              }
            }
          }
        }
        return engines[name].compute(day)
      }}
    }
    // Expose only the pure ledger methods. A call to a persistent adapter must fail.
    observed.opportunities = {
      reduce(book, event) {
        reductions++
        latestBook = engines.opportunities.reduce(book, event)
        return latestBook
      },
      replay: engines.opportunities.replay
    }
    const out = run(ctx, observed, options)
    assert.equal(JSON.stringify(ctx), before, 'run mutated the original context')
    assert.equal(steps, dates.length * stages.length)
    assert.deepEqual(Array.from(out.equity, point => point.date), dates)
    assert.ok(out.equity.every(point => Number.isFinite(point.equity) && Number.isFinite(point.drawdown)))
    const events = out.diagnostics.events
    assert.equal(reductions, events.length)
    const book = engines.opportunities.replay(events)
    if (latestBook) assert.deepEqual(latestBook, book)
    assert.equal(Object.keys(book.seen).length, events.length)
    assert.equal(Object.values(book.byId).filter(row => row.status === 'exited').length, out.trades.length)
    assert.equal(out.metrics.closed, out.trades.length)
    for (const trade of out.trades) {
      assert.ok(trade.signalDate < trade.entryDate && trade.entryDate <= trade.exitDate)
      assert.ok(Number.isFinite(trade.netPnl) && Number.isFinite(trade.netR))
    }
    // Directly verify the site's T+1 denominator independently of fills and exits.
    const verdicts = series.data.slice(options.warmup, -1).map((_, j) => {
      const i = options.warmup + j
      return evaluateBias(buildDailyBias(series, i), i + 1, series).horizons[0].verdict
    })
    const hits = verdicts.filter(v => v === '同向').length
    const count = verdicts.filter(v => ['同向', '反向', '持平'].includes(v)).length
    assert.equal(out.metrics.direction.hits, hits)
    assert.equal(out.metrics.direction.count, count)
    assert.equal(out.metrics.direction.rate, count ? hits / count : null)
    return out
  }

  const full = check(raw)
  const cut = raw.data.length - 20
  const prefix = check({
    data: raw.data.slice(0, cut), events: [],
    peers: Object.fromEntries(Object.entries(raw.peers).map(([k, rows]) => [k, rows.slice(0, cut)]))
  })
  const last = raw.data[cut - 1][0]
  assert.deepEqual(prefix.equity, full.equity.slice(0, cut))
  assert.deepEqual(prefix.trades, full.trades.filter(t => t.exitDate <= last))
  assert.deepEqual(prefix.diagnostics.events, full.diagnostics.events.filter(e => e.at.slice(0, 10) <= last))
  checkPaperLedger(run, engines.opportunities)
  console.log('Backtest integration OK:', full.equity.length, 'sessions,', full.trades.length, 'closed')
  return full
}

module.exports = integration
const modules = [...stages, 'opportunities']
const missing = modules.filter(name => !fs.existsSync(moduleFile(name)))
if (missing.length) {
  console.log('SKIP backtest integration: missing docs/modules/' + missing.join(', docs/modules/'))
} else {
  integration(Object.fromEntries(modules.map(name => [name, require(moduleFile(name))])))
}
