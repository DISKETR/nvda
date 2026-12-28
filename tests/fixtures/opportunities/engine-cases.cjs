'use strict'

const assert = require('node:assert/strict')
const { events, assertExample } = require('./breakout.cjs')
const coded = error => typeof error.code === 'string' && !!error.code
const withPayload = (event, changes) => ({ ...event, payload: { ...event.payload, ...changes } })
const reverseKeys = obj => Object.fromEntries(Object.entries(obj).reverse())

module.exports = api => {
  const { reduce, replay } = api
  const original = structuredClone(events)
  const result = assertExample(api)
  const [candidate, , trigger, , fill, exit] = events
  const { setupId, payload: { setup } } = candidate
  const invalid = { ...events[3], setupId, eventId: 'invalid' }
  const expired = {
    setupId, eventId: 'expired', type: 'EXPIRED', at: '2025-01-21T14:30:00Z', payload: { reason: '已到期' }
  }
  const book = replay([candidate, trigger, fill])
  const { metrics } = book.byId[setupId]
  assert.equal(metrics.entryDelta, 2)
  assert.equal(metrics.netPnl, null)
  assert.equal(metrics.netR, null)
  assert.equal(result.byId[setupId].metrics.exitDelta, -9)
  assert.equal(result.byId[setupId].metrics.holdingMs, 6.5 * 3600000)
  assert.equal(result.byId[setupId].setup.regime, '中性')
  assert.equal(result.byId[setupId].events[1].payload.driver, '个股领先')

  // Try every event from every state, always with a fresh ID and a nondecreasing clock.
  const states = [
    ['empty', [], ['CANDIDATE']],
    ['candidate', [candidate], ['TRIGGERED', 'INVALIDATED', 'EXPIRED']],
    ['triggered', [candidate, trigger], ['FILLED', 'INVALIDATED', 'EXPIRED']],
    ['filled', [candidate, trigger, fill], ['EXITED']],
    ['exited', [candidate, trigger, fill, exit], []],
    ['expired', [candidate, expired], []],
    ['invalidated', [candidate, trigger, invalid], []]
  ]
  for (const [state, prefix, allowed] of states) {
    const before = replay(prefix)
    const snapshot = structuredClone(before)
    for (const sample of [candidate, trigger, fill, exit, invalid, expired]) {
      const at = sample === expired || state === 'expired' ? expired.at : '2025-01-17T14:30:00Z'
      const event = { ...sample, eventId: 'new-' + sample.type, at }
      if (sample === candidate) event.payload = { setup: { ...setup, createdAt: at, expiresOn: '2025-01-24' } }
      const label = state + ' → ' + event.type
      if (allowed.includes(event.type)) {
        const after = reduce(before, event)
        assert.notEqual(after, before)
        assert.equal(after.byId[setupId].status, event.type.toLowerCase(), label)
        assert.deepEqual(replay([...prefix, event]), after)
      } else assert.throws(() => reduce(before, event), coded, label)
      assert.deepEqual(before, snapshot, label + ' mutated the prior book')
    }
  }

  // Replay preserves insertion order even when several events share the same clock.
  const sameClock = [candidate, trigger, fill, exit].map(e => ({ ...e, at: fill.at }))
  sameClock[0].payload = { setup: { ...setup, createdAt: fill.at } }
  assert.deepEqual(replay(sameClock).byId[setupId].events.map(e => e.type),
    ['CANDIDATE', 'TRIGGERED', 'FILLED', 'EXITED'])
  assert.throws(() => replay([sameClock[0], sameClock[2], sameClock[1]]), coded)
  assert.throws(() => replay([candidate, trigger, { ...fill, at: trigger.at }]), coded)
  assert.throws(() => replay([candidate, trigger, { ...fill, at: candidate.at }]), coded)
  assert.throws(() => replay([candidate, trigger, fill, { ...exit, at: trigger.at }]), coded)
  assert.throws(() => replay([candidate, trigger, { ...fill, at: expired.at }]), coded)
  assert.throws(() => replay([candidate, { ...expired, at: fill.at }]), coded)
  assert.equal(replay([candidate, trigger, fill, { ...exit, at: expired.at }]).byId[setupId].status, 'exited')
  assert.throws(() => replay([candidate, invalid, fill]), coded)
  assert.throws(() => replay([candidate, trigger, fill, { ...invalid, at: exit.at }]), coded)
  assert.throws(() => replay([candidate, trigger, fill, { ...exit, setupId: 'wrong' }]), coded)
  assert.throws(() => replay([candidate, trigger, fill, withPayload(exit, { qty: 2 })]), coded)
  assert.throws(() => replay([candidate, trigger, fill, withPayload(exit, { mode: 'manual' })]), coded)
  const ordered = withPayload(fill, { orderId: 'ord-1' })
  assert.throws(() => replay([candidate, trigger, ordered, withPayload(exit, { orderId: 'ord-2' })]), coded)
  const matched = replay([candidate, trigger, ordered, withPayload(exit, { orderId: 'ord-1' })])
  assert.equal(matched.byId[setupId].status, 'exited')

  for (const [field, values] of Object.entries({
    price: [0, -1, NaN, Infinity, '100', null],
    qty: [0, -1, 1.2, '1', Number.MAX_SAFE_INTEGER + 1],
    fees: [-0.01, Infinity, NaN, '0', null],
    mode: ['', null, 'live'], reason: ['', null]
  })) {
    for (const v of values) {
      const changes = { [field]: v }
      assert.throws(() => replay([candidate, trigger, withPayload(fill, changes)]), coded, 'FILLED ' + field)
      assert.throws(() => reduce(book, withPayload(exit, changes)), coded, 'EXITED ' + field)
    }
  }
  for (const changes of [
    { setupId: 'different' }, { trigger: null }, { stop: -1 }, { target: NaN },
    { side: 'unknown' }, { patternId: 'unknown' }, { expiresOn: '2025-02-30' }
  ]) assert.throws(() => replay([withPayload(candidate, { setup: { ...setup, ...changes } })]), coded)
  for (const at of ['2025-02-30T14:30:00Z', '2025-01-16T14:30:00', '', null])
    assert.throws(() => replay([candidate, trigger, { ...fill, at }]), coded)

  const reordered = reverseKeys({ ...candidate, payload: { setup: reverseKeys(setup) } })
  assert.deepEqual(reduce(result, reordered), result)
  assert.deepEqual(replay([...events, ...events]), result)
  assert.throws(() => reduce(result, withPayload(exit, { price: 105 })), coded)
  assert.throws(() => reduce(result, withPayload(candidate, { setup: { ...setup, stop: 96 } })), coded)
  assert.deepEqual(events, original)
  const mutable = structuredClone(events)
  const snapshot = replay(mutable)
  mutable[0].payload.setup.stop = 123
  mutable[0].payload.setup.driver = '事后改写'
  mutable[2].payload.regime = '事后改写'
  mutable[4].payload.price = 1
  assert.deepEqual(snapshot, result)

  const short = { ...setup, side: 'short', patternId: 'breakdown_short', stop: 103, target: 94 }
  const trade = { mode: 'manual', qty: 4 }
  const sold = withPayload(fill, { ...trade, price: 99, fees: 0.75 })
  const bought = withPayload(exit, { ...trade, price: 95, fees: 0.25 })
  const closed = replay([withPayload(candidate, { setup: short }), trigger, sold, bought])
  const m = closed.byId[setupId].metrics
  assert.equal(m.mode, 'manual')
  assert.equal(m.entryDelta, -1)
  assert.equal(m.exitDelta, 1)
  assert.equal(m.initialRisk, 16)
  assert.equal(m.grossPnl, 16)
  assert.equal(m.fees, 1)
  assert.equal(m.netPnl, 15)
  assert.equal(m.netR, 15 / 16)
}
