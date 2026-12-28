'use strict'

const assert = require('node:assert/strict')
const { events, assertExample } = require('./breakout.cjs')

// A shared origin with FIFO exclusive locks. Both tabs must read the latest log
// inside the critical section and each update can commit at most one whole value.
function origin() {
  const data = new Map(), pending = new Map(), held = new Set()
  const locks = {
    request(key, callback) {
      const job = (pending.get(key) ?? Promise.resolve()).then(async () => {
        held.add(key)
        try { return await callback() } finally { held.delete(key) }
      })
      pending.set(key, job.catch(() => {}))
      return job
    }
  }
  const storage = {
    writes: 0,
    getItem: key => data.get(key) ?? null,
    setItem(key, value) {
      assert.ok(held.has(key), 'write outside the dataset lock')
      if (storage.full) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' })
      storage.writes++
      data.set(key, value)
    }
  }
  return { data, locks, storage }
}

module.exports = async api => {
  const { createAdapter, preflight, exportJSON, replay } = api
  const { data, locks, storage } = origin()
  const open = () => createAdapter(() => storage, () => locks)
  const a = open(), b = open(), id = '合成测试:a/b', paper = 'paper'
  const prefix = 'tidal-nvda:v1:opportunities:'
  const key = prefix + 'paper:' + encodeURIComponent(id)
  const [candidate, skipped, trigger, invalid, fill, exit] = events
  const first = events.slice(0, 4)
  const file = exportJSON(id, events, paper)
  assert.deepEqual(JSON.parse(file), { version: 1, datasetId: id, mode: paper, events })
  assert.deepEqual(await a.readEvents(id), [])
  assert.equal(data.size, 0)
  assert.throws(() => exportJSON(id, events), { code: 'MODE' })
  await assert.rejects(a.appendEvents(id, events), { code: 'MODE' })
  await assert.rejects(a.readEvents(id, 'all'), { code: 'SCOPE' })
  await assert.rejects(a.appendEvents('', []), { code: 'SCOPE' })
  assert.equal(data.size, 0)

  // A reload or a duplicate tab does not rewrite the log. Equal instants may
  // have different ISO precisions. An old conflicting event still fails.
  const same = first.map(e => ({ ...e, at: e.at.replace('Z', '.000Z') }))
  const updates = await Promise.all([a.appendEvents(id, first, paper), b.appendEvents(id, same, paper)])
  assert.deepEqual(updates, [first, first])
  assert.equal(storage.writes, 1)
  const saved = data.get(key)
  assert.ok(saved)
  const conflict = { ...trigger, payload: { ...trigger.payload, reason: '被修改' } }
  await assert.rejects(b.appendEvents(id, [conflict], paper), { code: 'CONFLICT' })
  await assert.rejects(a.appendEvents(id, [fill, { ...exit, payload: { ...exit.payload, qty: 2 } }], paper),
    { code: 'QTY' })
  assert.equal(data.get(key), saved)
  assert.deepEqual(await open().readEvents(id, paper), first)

  // Preflight is read-only. Simulate a quota failure on both append and import.
  const plan = preflight(id, file, first, paper)
  assert.deepEqual(plan, { added: 2, duplicates: 4, events })
  storage.full = true
  await assert.rejects(a.appendEvents(id, [fill], paper), { code: 'STORAGE' })
  await assert.rejects(b.importJSON(id, file, paper, plan.events), { code: 'STORAGE' })
  assert.equal(data.get(key), saved)
  assert.equal(storage.writes, 1)
  storage.full = false
  assert.deepEqual(await a.importJSON(id, file, paper, plan.events), events)
  assert.deepEqual(await b.importJSON(id, file, paper), events)
  assert.equal(storage.writes, 2)
  const restored = await open().readEvents(id, paper)
  assert.deepEqual(assertExample(api, restored), replay(events))
  restored.pop()
  assert.deepEqual(await b.readEvents(id, paper), events)

  // Equal setup/event IDs may have independent trades in different modes.
  const manual = structuredClone(events)
  manual[4].payload.mode = manual[5].payload.mode = 'manual'
  manual[5].payload.price = 106
  assert.deepEqual(await a.appendEvents(id, manual), manual)
  assert.deepEqual(await b.readEvents(id, 'manual'), manual)
  assert.deepEqual(await b.readEvents(id, paper), events)
  assert.deepEqual(await b.readEvents(id + '-other'), [])
  assert.ok([...data.keys()].every(k => k.startsWith(prefix)))
  assert.equal(data.size, 2)

  const race = 'two-tabs'
  await a.appendEvents(race, first, paper)
  const competing = { ...fill, payload: { ...fill.payload, price: 103 } }
  const [winner, loser] = await Promise.allSettled([
    a.appendEvents(race, [fill], paper), b.appendEvents(race, [competing], paper)
  ])
  assert.equal(winner.status, 'fulfilled')
  assert.equal(loser.status, 'rejected')
  assert.equal(loser.reason.code, 'CONFLICT')
  assert.deepEqual(await b.appendEvents(race, [exit], paper), events)

  const intact = new Map(data)
  const count = storage.writes
  const doc = JSON.parse(file)
  const repeated = JSON.stringify({ ...doc, events: [...events, fill] })
  assert.deepEqual(preflight(id, repeated, [], paper), { added: 6, duplicates: 1, events })
  assert.deepEqual(await b.importJSON(id, repeated, paper), events)
  const attempts = [
    '{', { ...doc, version: 2 }, { ...doc, datasetId: 'other' }, { ...doc, mode: 'manual' },
    { ...doc, book: {} }, { ...doc, events: null }
  ]
  for (const mutate of [
    log => { log[0].status = 'exited' },
    log => { log[0].payload.setup.account = 'extra' },
    log => { log[2].payload = { ...log[2].payload, ['__proto__']: { bad: true } } },
    log => { log[1].eventId = 'constructor' },
    log => { log[1].setupId = log[1].payload.setup.setupId = '__proto__' },
    log => { log[2].type = 'UNKNOWN' },
    log => { log[4].payload.fees = -1 },
    log => { log[4].payload.mode = 'manual' },
    log => { log.splice(4, 1) }, // exit without a fill
    log => { log.reverse() },
    log => { log[5].payload.price++ } // valid alone, conflicting with local history
  ]) {
    const copy = structuredClone(doc)
    mutate(copy.events)
    attempts.push(copy)
  }
  for (const attempt of attempts) {
    const text = typeof attempt === 'string' ? attempt : JSON.stringify(attempt)
    assert.throws(() => preflight(id, text, events, paper))
    await assert.rejects(a.importJSON(id, text, paper))
    assert.deepEqual(data, intact)
  }
  assert.equal(storage.writes, count)

  // A stale preflight must be repeated after another tab extends the log.
  // Interleave two valid streams, keeping local records first on equal clocks.
  const other = 'merge'
  const subset = exportJSON(other, [candidate, trigger, fill, exit], paper)
  const stale = preflight(other, subset, [], paper)
  await b.appendEvents(other, [skipped, invalid], paper)
  await assert.rejects(a.importJSON(other, subset, paper, stale.events), { code: 'CHANGED' })
  assert.deepEqual(await b.readEvents(other, paper), [skipped, invalid])
  const merged = [skipped, candidate, invalid, trigger, fill, exit]
  assert.deepEqual(await a.importJSON(other, subset, paper), merged)
  assert.deepEqual(await open().readEvents(other, paper), merged)

  const blocked = createAdapter(() => { throw new Error('denied') }, () => locks)
  await assert.rejects(blocked.readEvents(id), { code: 'STORAGE' })
  await assert.rejects(blocked.appendEvents(id, manual), { code: 'STORAGE' })
  const unlocked = createAdapter(() => storage, () => null)
  assert.deepEqual(await unlocked.readEvents(id), manual)
  await assert.rejects(unlocked.appendEvents(id, manual), { code: 'LOCK' })
  for (const broken of ['{', JSON.stringify({ ...doc, events: [exit] })]) {
    data.set(key, broken)
    await assert.rejects(a.readEvents(id, paper), { code: 'CORRUPT' })
    await assert.rejects(a.appendEvents(id, events, paper), { code: 'CORRUPT' })
    await assert.rejects(b.importJSON(id, file, paper), { code: 'CORRUPT' })
    assert.equal(data.get(key), broken)
    assert.deepEqual(await a.readEvents(id), manual)
  }
}
