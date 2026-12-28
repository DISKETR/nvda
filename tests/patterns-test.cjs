'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const file = require.resolve('../docs/modules/patterns')
const p = require(file)
const { sample, checkRecognition } = require('./fixtures/patterns/recognition.cjs')
const { compute, calendar } = p
assert.equal(globalThis.NVDAResearch.patterns, p)
const env = { NVDAResearch: { other: 1 } }
vm.runInNewContext(fs.readFileSync(file, 'utf8'), env)
assert.deepEqual(Object.keys(env.NVDAResearch), ['other', 'patterns'])
assert.equal(typeof env.NVDAResearch.patterns.compute, 'function')
assert.equal(typeof env.NVDAResearch.patterns.mount, 'function')
assert.deepEqual(Object.keys(p.recognizers), ['pullback_long', 'breakout_long', 'bad_news_reversal_long',
  'rally_short', 'breakdown_short', 'good_news_reversal_short'])
require('./fixtures/patterns/calendar.cjs')(p)
checkRecognition(p)
console.log('Patterns: calendar, classic script, six hits / near misses / invalidations passed')

const copy = structuredClone
const box = 'breakout_long', news = 'bad_news_reversal_long'
const { start, next, setup } = sample(p, box)
const fresh = compute(start), hit = compute(next)
const emitted = ctx => compute(ctx).data.events
const types = ctx => emitted(ctx).map(e => e.type)
const nothing = ctx => assert.deepEqual(types(ctx), [])
const stopped = ctx => assert.ok(!types(ctx).includes('TRIGGERED'))
const key = setup.setupId

function step(ctx, patch = {}, tracked = ctx.config.activeSetups) {
  const c = copy(ctx)
  c.sessionDate = calendar.shift(ctx.sessionDate, 1)
  c.asOf = c.sessionDate + 'T20:05:00Z'
  c.config = { activeSetups: copy(tracked) }
  for (const input of Object.values(c.inputs)) Object.assign(input, { asOf: c.asOf, sessionDate: c.sessionDate })
  const knownAt = calendar.closeAt(c.sessionDate)
  c.bars.push({ ...c.bars.at(-1), ...patch, date: c.sessionDate, knownAt })
  for (const series of Object.values(c.bench)) series.push({ ...series.at(-1), date: c.sessionDate, knownAt })
  return c
}

function deepFreeze(x) {
  if (!x || typeof x !== 'object') return x
  for (const item of Object.values(x)) deepFreeze(item)
  return Object.freeze(x)
}
for (const c of [start, next]) {
  const original = copy(c)
  const a = compute(deepFreeze(c))
  assert.deepEqual(a, compute(copy(c)))
  assert.deepEqual(c, original)
  assert.equal(a.version, 1)
  assert.deepEqual(Object.keys(a.data).sort(), ['events', 'setups'])
  assert.ok(a.warnings.every(w => typeof w === 'string'))
  assert.equal(a.reasons.length, 6)
  assert.deepEqual(JSON.parse(JSON.stringify(a)), a)
}
assert.equal(compute({}).status, 'unavailable')
assert.equal(compute({ ...next, bars: [] }).status, 'unavailable')
assert.equal(compute({ ...next, asOf: '2026-08-11T20:05:00' }).status, 'unavailable')
assert.deepEqual(Object.keys(setup).sort(), ['setupId', 'patternId', 'side', 'createdAt', 'trigger',
  'stop', 'target', 'expiresOn', 'ruleVersion', 'regime', 'driver'].sort())
assert.deepEqual(Object.keys(hit.data.events[0]).sort(), ['eventId', 'setupId', 'at', 'type', 'payload'].sort())
assert.deepEqual(hit.data.events[0].payload, { reason: '量价与强弱均确认', regime: 'trend_up', driver: 'stock' })

// Appending the future must not change today's numbers, decisions or diagnostics.
{
  const polluted = copy(next)
  const future = '2026-08-12T20:00:00Z'
  polluted.bars.push({ ...next.bars.at(-1), knownAt: future, volume: 1 },
    { ...next.bars.at(-1), knownAt: future, date: '2026-08-12', close: 0.1 })
  polluted.news.push({ id: 'future', tone: 'positive', knownAt: future, source: '合成测试' })
  polluted.bench.SOX.push({ date: '2026-08-12', value: 1, knownAt: future, source: '合成测试' })
  polluted.config.events = [{ ...hit.data.events[0], at: future }]
  polluted.inputs.opportunities = { asOf: future, data: { book: { byId: { [key]: { setup, status: 'filled' } } } } }
  assert.deepEqual(compute(polluted), hit)
  for (const phase of ['pre', 'intra']) {
    const c = copy(next)
    c.asOf = '2026-08-11T' + (phase === 'pre' ? '12' : '17') + ':00:00Z'
    c.phase = phase
    for (const v of Object.values(c.inputs)) Object.assign(v, { phase, asOf: c.asOf })
    c.quote = { knownAt: c.asOf, price: 110, source: 'IEX', stale: false, session: phase === 'pre' ? 'pre' : 'regular' }
    Object.assign(c.bars.at(-1), { low: 80, knownAt: c.asOf })
    nothing(c)
    assert.equal(p.recognizers[box](c).distance, -9)
    c.quote.stale = true
    assert.match(compute(c).warnings.join(''), /报价过期/)
    nothing(c)
  }
}

// Missing, stale and contradictory inputs must not be treated as passes.
for (const mutate of [
  c => { delete c.inputs.regime }, c => { delete c.inputs.regime.data.policy },
  c => { c.inputs.regime.data.state = 'unknown' }, c => { c.inputs.regime.status = 'partial' },
  c => { delete c.inputs.strength.data.driver }, c => { c.inputs.strength.data.alignment = 'unknown' },
  c => { c.inputs.strength.data.windows[1].stockExcess = null }, c => { c.inputs.strength.stale = true },
  c => { c.inputs.strength.sessionDate = '2026-08-10' }, c => { c.inputs.strength.asOf = '2026-08-11T20:06:00Z' },
  c => { c.bars.at(-1).knownAt = '2026-08-11T20:06:00Z' }, c => { c.bars.at(-1).source = '' },
  c => { c.bars.at(-1).stale = true }, c => { c.bars.at(-1).volume = null },
  c => { c.bars.at(-2).volume *= 2 }, c => { c.bars.splice(-5, 1) },
  c => { c.config.activeSetups[0].trigger = 100 }, c => { c.config.activeSetups[0].ruleVersion = 'old' }
]) {
  const c = copy(next)
  mutate(c)
  stopped(c)
  assert.notEqual(compute(c).status, 'ok')
  assert.ok(compute(c).warnings.length)
}
for (const policy of ['watch', 'block']) {
  for (const c of [copy(start), copy(next)]) {
    c.inputs.regime.data.policy[box] = policy
    nothing(c)
  }
}
{
  const c = copy(start)
  c.inputs = {}
  nothing(c)
  assert.equal(p.recognizers[box](c).state, 'watch')
  assert.equal(p.recognizers[box](c).projected.trigger, setup.trigger)
}
for (const side of ['neutral', 'short']) {
  const c = copy(next)
  c.inputs.strength.data.alignment = side
  nothing(c)
}
for (const id of [box, 'breakdown_short']) {
  const { next: c, setup: a } = sample(p, id)
  c.bars.at(-1).close = a.trigger
  nothing(c) // High/low alone is insufficient, including a close exactly on the edge.
  c.bars.at(-1).close = 100
  nothing(c)
  for (const bad of [{ stop: a.trigger }, { target: a.stop }, { trigger: null }]) {
    c.config.activeSetups = [{ ...a, ...bad }]
    assert.deepEqual(types(c), ['INVALIDATED'])
  }
}
{
  const c = copy(next)
  c.config.events = fresh.data.events
  c.config.activeSetups[0].trigger = 100
  c.bars.at(-1).close = 100.1
  nothing(c)
  assert.equal(compute(c).data.setups[0].trigger, 101)
  const duplicates = copy(next)
  duplicates.config.activeSetups.push({ ...setup, setupId: 'other-id', triggeredAt: next.asOf })
  nothing(duplicates)
  assert.equal(compute(duplicates).data.setups.length, 2)
}

// No inferred polarity. Suppress only news-dependent candidates if reports are absent.
for (const id of [news, 'good_news_reversal_short']) {
  const { start: a, next: b } = sample(p, id)
  const event = a.news[0]
  const opposite = event.tone === 'positive' ? 'negative' : 'positive'
  for (const patch of [{ knownAt: null }, { knownAt: '2026-08-10T21:00:00Z' },
    { knownAt: '2026-08-10T14:00:00Z' }, { tone: 'mixed' }, { tone: 'unknown' },
    { id: '' }, { source: '' }, { id: 'bad\ud800' }, { stale: true }]) {
    const c = copy(a)
    Object.assign(c.news[0], patch)
    assert.ok(!compute(c).data.setups.some(s => s.patternId === id))
  }
  const c = copy(a)
  c.news.push(copy(event))
  assert.deepEqual(compute(c), compute(a))
  c.news.push({ ...event, tone: opposite })
  nothing(c)
  const after = copy(b)
  after.news.push({ ...event, tone: opposite, knownAt: '2026-08-11T12:00:00Z' })
  stopped(after)
  after.news[1].knownAt = '2026-08-11T20:30:00Z'
  assert.deepEqual(compute(after), compute(b))
  stopped({ ...b, news: [] })
  const wrongIndex = copy(b)
  wrongIndex.bench.SOXX = wrongIndex.bench.SOX
  delete wrongIndex.bench.SOX
  stopped(wrongIndex)
  assert.match(compute(wrongIndex).warnings.join(''), /SOX/)
  const hidden = copy(b)
  hidden.bench.SOX.at(-2).knownAt = b.asOf
  stopped(hidden)
  const contrary = copy(b)
  contrary.inputs.strength.data.windows[1].stockExcess *= -1
  stopped(contrary)
  assert.deepEqual(types(next), ['TRIGGERED'])
}
console.log('Patterns: point-in-time inputs, frozen levels, policies, risk and news passed')

// Candidate and trigger refresh, then later stop or expiry without a book.
nothing({ ...start, config: { activeSetups: fresh.data.setups } })
nothing({ ...start, config: { events: fresh.data.events } })
nothing({ ...next, config: { activeSetups: hit.data.setups } })
const history = [...fresh.data.events, ...hit.data.events]
nothing({ ...next, config: { events: history } })
const later = step(next, {}, hit.data.setups)
nothing(later)
const stoppedLater = step(later, { low: 90 }, compute(later).data.setups)
assert.deepEqual(types(stoppedLater), ['INVALIDATED'])
const stopEvents = emitted(stoppedLater)
assert.equal(compute(stoppedLater).data.setups.length, 0)
nothing({ ...stoppedLater, config: { events: history.concat(stopEvents) } })
for (const status of ['triggered', 'filled', 'exited', 'invalidated', 'expired']) {
  const c = copy(next)
  c.inputs.opportunities = { ...c.inputs.regime, data: { book: { byId: { [key]: { status, setup, events: history } }, seen: {} } } }
  stopped(c)
  assert.equal(compute(c).data.setups.some(a => a.setupId === key), status === 'triggered')
}

{
  const waiting = copy(next)
  waiting.bars.at(-1).volume = 100000
  const second = step(waiting)
  nothing(second)
  const last = step(second, { volume: 150000 })
  assert.equal(last.sessionDate, setup.expiresOn)
  assert.deepEqual(types(last), ['TRIGGERED'])
  const gap = copy(last)
  gap.bars.splice(-2, 1)
  stopped(gap)
  const priorStop = copy(last)
  priorStop.bars.at(-2).low = setup.stop
  assert.deepEqual(types(priorStop), ['INVALIDATED'])
  for (const active of [[setup], compute(last).data.setups]) {
    const past = step(last, { low: 90 }, active)
    assert.deepEqual(types(past), ['EXPIRED'])
    assert.deepEqual(compute(past).data.setups, [])
  }
}

// Two valid plans from different days overlap. Both price and volume tests
// pass, so the one-sided strength signal cannot silently break the tie.
{
  const c = copy(next)
  Object.assign(c.bars.at(-1), { open: 103, high: 106, low: 102, close: 103, volume: 120000 })
  c.news = [{ id: 'positive', source: '合成测试', knownAt: '2026-08-11T11:00:00Z', tone: 'positive' }]
  c.inputs.regime.data.policy.good_news_reversal_short = 'allow'
  const both = compute(c)
  assert.deepEqual(both.data.setups.map(a => a.trigger), [101, 102])
  const conflict = step(c, { open: 103, high: 104, low: 101.1, close: 101.5, volume: 200000 }, both.data.setups)
  nothing(conflict)
  assert.equal(p.recognizers[box](conflict).state, 'candidate')
  assert.equal(compute(conflict).reasons.filter(t => t.includes('多空量价冲突')).length, 2)
  conflict.inputs.regime.data.policy.good_news_reversal_short = 'block'
  assert.deepEqual(types(conflict), ['TRIGGERED'])
}
console.log('Patterns: replay, idempotency, pending triggers, expiry, conflicts passed')
