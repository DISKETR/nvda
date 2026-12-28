'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const base = path.join(__dirname, '../docs/modules/opportunities')
const api = require(path.join(base, 'index.js'))
const {events, bars} = require('./fixtures/opportunities/breakout.cjs')
const [candidate, skipped, trigger, invalid, fill, exit] = events
const {setupId} = candidate
const quote = {price: 96.5, knownAt: bars[2].knownAt, session: 'regular', source: '合成测试 · IEX', stale: false}
const ctx = {
  sessionDate: bars[2].date, phase: 'post', asOf: bars[2].knownAt,
  bars, bench: {}, quote: null, news: [],
  config: {events: [candidate, skipped]},
  inputs: {patterns: {data: {events: [candidate, trigger, invalid], setups: []}}}
}
const calc = (history, incoming = [], changes = {}) => api.compute({
  ...ctx, config: {events: history}, inputs: {patterns: {data: {events: incoming}}}, ...changes
})

function computation() {
  const old = structuredClone(ctx)
  const first = api.compute(ctx)
  assert.deepEqual(ctx, old)
  assert.deepEqual(Object.keys(first), ['version','asOf','sessionDate','phase','status','data','reasons','warnings'])
  assert.equal(first.version, 1)
  assert.equal(first.status, 'ok')
  assert.deepEqual(first.data.events, events.slice(0, 4))
  assert.deepEqual(first.data.book, api.replay(events.slice(0,4)))
  assert.deepEqual(api.compute({...ctx, config: {events: first.data.events}}), first)
  assert.deepEqual(first.data.summary, {
    candidates: 2, triggered: 1, filled: 0, triggerRate: 0.5, fillRate: 0,
    unfilledReasons: [{reason: '已触发，未登记成交', count: 1}, {reason: invalid.payload.reason, count: 1}],
    open: 0, openRisk: 0, closed: 0, wins: 0, winRate: null, netPnl: null
  })
  const bad = calc(events, [{...candidate, payload: {setup: {...candidate.payload.setup, stop: 95}}}])
  assert.equal(bad.status, 'partial')
  assert.match(bad.warnings.join(''), /CONFLICT/)
  assert.deepEqual(bad.data.book, api.replay(events))
  const wrongSource = calc(first.data.events, [fill, exit])
  assert.equal(wrongSource.data.rejected, 2)
  assert.deepEqual(wrongSource.data.book, first.data.book)
  const unknown = calc([], [{...candidate, at: null}])
  assert.equal(unknown.data.rejected, 1)
  assert.deepEqual(unknown.data.book, api.replay([]))
  const outOfOrder = calc([candidate, trigger], [skipped])
  assert.match(outOfOrder.warnings.join(''), /ORDER/)
  const closed = calc(events)
  assert.equal(closed.data.summary.winRate, 0)
  assert.equal(closed.data.byMode.paper.closed, 1)
  assert.equal(closed.data.byMode.manual.closed, 0)
  assert.equal(closed.data.byMode.manual.winRate, null)
  assert.equal(closed.data.summary.netPnl, -5)
  assert.equal(closed.data.summary.fillRate, 1)
  const open = events.slice(0, 5)
  const warned = calc(open, [{...invalid, setupId, at: exit.at, eventId: 'risk'}])
  assert.equal(warned.data.rows[0].riskAlert, true)
  assert.equal(warned.data.book.byId[setupId].status, 'filled')
  assert.equal(warned.data.summary.openRisk, 5)
  assert.equal(warned.data.summary.winRate, null)
  assert.equal(warned.data.rows[0].metrics.holdingMs, 23400000)
  assert.equal(warned.data.summary.netPnl, null)
  assert.deepEqual(warned.data.book, api.replay(open))
  assert.deepEqual(api.reduce(warned.data.book, exit), closed.data.book)
  for (const changes of [{at: 'bad'}, {at: trigger.at}, {eventId: fill.eventId}, {payload:{}}]) {
    const ignored = calc(open, [{...invalid, setupId, at: exit.at, eventId:'risk', ...changes}])
    assert.equal(ignored.data.rows[0].riskAlert, false)
    assert.equal(ignored.data.rejected, 1)
  }

  // No final daily bar reads intraday, even if it has been supplied in error.
  const forbidden = {get close() { throw Error('look-ahead') }, date: ctx.sessionDate, knownAt: ctx.asOf}
  for (const phase of ['pre', 'intra']) {
    const projected = calc(open, [], {phase, bars: [forbidden]})
    assert.equal(projected.data.rows[0].reference, null)
    assert.equal(projected.status, 'partial')
  }
  const mark = calc(open, [], {quote})
  assert.equal(mark.data.rows[0].riskAlert, true)
  assert.equal(mark.data.rows[0].reference.price, 96.5)
  assert.equal(mark.data.summary.open, 1)
  for (const changes of [{knownAt: null}, {knownAt: '2025-01-16T21:00:01Z'}, {stale: true},
    {knownAt: bars[1].knownAt}, {knownAt: '2025-01-16T14:00:00Z'}]) {
    const ignored = calc(open, [], {quote: {...quote, ...changes}, phase: 'intra'})
    assert.equal(ignored.data.rows[0].reference, null)
    assert.equal(ignored.data.rows[0].riskAlert, false)
    assert.ok(ignored.warnings.length)
  }
  for (const bar of [{...bars[2], source: 'IEX'}, {...bars[2], knownAt: null}, bars[1]]) {
    assert.equal(calc(open, [], {bars: [bar]}).data.rows[0].reference, null)
  }
  assert.deepEqual(calc(events, [], {sessionDate: bars[1].date, asOf: bars[1].knownAt}).data.book, first.data.book)
  for (const updates of [{asOf: '2025-01-16T21:00:01Z'}, {sessionDate: bars[0].date}, {status: 'unavailable'}]) {
    const inputs = {patterns: {...ctx.inputs.patterns, ...updates}}
    assert.equal(api.compute({...ctx, inputs}).data.book.byId[setupId].status, 'candidate')
  }
  assert.equal(api.compute({}).status, 'unavailable')
  assert.equal(calc([], [], {inputs: {}}).status, 'unavailable')
  assert.equal(calc(events, [], {inputs: {}}).status, 'partial')
  assert.equal(calc([]).data.summary.triggerRate, null)
  assert.equal(calc([candidate]).data.summary.fillRate, null)
}

function boundary() {
  const session = (sessionDate, asOf) => ({sessionDate, asOf, phase: 'pre'})
  const last = session('2025-01-17','2025-01-18T04:59:59Z')
  const next = session('2025-01-18','2025-01-18T05:00:00Z')
  for (const prefix of [[candidate], [candidate, trigger]]) {
    assert.equal(calc(prefix, [], last).data.book.byId[setupId].status, prefix.at(-1).type.toLowerCase())
    const expired = calc(prefix, [], next)
    assert.equal(expired.data.book.byId[setupId].status, 'expired')
    assert.deepEqual(calc(expired.data.events, [], next), expired)
    assert.deepEqual(api.replay(expired.data.events), expired.data.book)
    assert.throws(() => api.reduce(expired.data.book, {...fill, at: next.asOf}), {code: 'TRANSITION'})
  }
  assert.equal(calc(events.slice(0,5), [], next).data.book.byId[setupId].status, 'filled')
  const later = {...candidate, payload: {setup: {...candidate.payload.setup, expiresOn: '2025-01-21'}}}
  for (const at of ['2025-01-16T05:01:00Z','2025-01-18T14:30:00Z','2025-01-20T14:30:00Z']) {
    assert.throws(() => api.replay([later, trigger, {...fill, at}]), {code: 'CLOSE'})
  }
  const occupied = {...candidate, eventId: 'auto-expire:' + setupId}
  assert.equal(calc([occupied], [], next).data.book.byId[setupId].status, 'expired')
  const summer = {...candidate, payload: {setup: {...candidate.payload.setup, expiresOn: '2025-07-03'}}}
  const short = {...trigger, at: '2025-07-03T17:00:00Z'}
  assert.throws(() => api.replay([summer, short, {...fill, at: short.at}]), {code:'CLOSE'})
  assert.equal(calc([summer], [], session('2025-07-04','2025-07-04T04:00:00Z')).data.book.byId[setupId].status, 'expired')
  const finer = {...candidate, at: candidate.at.replace('Z','.000001Z')}
  assert.throws(() => api.replay([finer, {...trigger, at: candidate.at}]), {code: 'ORDER'})
  const even = {...fill, payload: {...fill.payload, price: 97}}
  assert.equal(api.replay([candidate, trigger, even, exit]).byId[setupId].metrics.netR, null)
}

async function run() {
  assert.equal(globalThis.NVDAResearch.opportunities, api)
  const sandbox = {NVDAResearch: {other: 42}}
  for (const key of ['document', 'fetch', 'localStorage', 'navigator']) {
    Object.defineProperty(sandbox, key, {get() { throw Error('unexpected access to ' + key) }})
  }
  vm.runInNewContext(fs.readFileSync(path.join(base, 'index.js'), 'utf8'), sandbox)
  assert.deepEqual(Object.keys(sandbox.NVDAResearch), ['other', 'opportunities'])
  assert.equal(sandbox.NVDAResearch.opportunities.compute(ctx).data.summary.triggered, 1)
  assert.equal(sandbox.NVDAResearch.opportunities.replay(events).byId[setupId].metrics.netPnl, -5)
  require('./fixtures/opportunities/engine-cases.cjs')(api)
  computation()
  boundary()
  await require('./fixtures/opportunities/storage-cases.cjs')(api)
  const preview = vm.runInNewContext(fs.readFileSync(path.join(base, 'preview-data.js'), 'utf8') + '\n;opportunityPreview')
  const sample = api.compute(preview.synthetic().ctx)
  assert.equal(sample.status, 'ok')
  assert.equal(sample.data.summary.netPnl, 16)
  assert.equal(sample.data.summary.winRate, 0.5)
  assert.equal(sample.data.summary.openRisk, 13.5)
  assert.equal(sample.data.rows.filter(r => r.riskAlert).length, 1)
  assert.equal(api.compute(preview.broken().ctx).data.rejected, 1)
  assert.equal(api.compute(preview.empty().ctx).status, 'unavailable')
  console.log('Opportunities verified: transitions, cutoff, metrics, storage, import and isolated replay.')
}
run().catch(error => { console.error(error); process.exitCode = 1 })
