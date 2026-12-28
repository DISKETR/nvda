'use strict'
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const path = require('node:path')
const {execFileSync} = require('node:child_process')
const root = path.resolve(__dirname, '../../..')
const cli = path.join(root, 'scripts/nvda_sessions/collect.cjs')
const {route, verifyDaily, collect, encode, decode, marker, restore, prepare} = require(cli)
const {buildContext} = require('../../../docs/modules/sessions/public.js')
const {closeAt} = require('../../../docs/modules/sessions/index.js')

function syntheticCsv() {
  const rows = ['date,open,high,low,close,volume,sox,ixic,event,source']
  for (let t = Date.parse('2025-01-01'); t <= Date.parse('2025-11-28'); t += 86400000) {
    const date = new Date(t).toISOString().slice(0, 10)
    if (closeAt(date)) rows.push(date + ',100,105,96,101,20000,5000,19000,,')
  }
  return rows.join('\n') + '\n'
}

async function testCollector() {
  const workflow = readFileSync(path.join(root, '.github/workflows/pages.yml'), 'utf8')
  const crons = [...workflow.matchAll(/- cron: '([^']+)'/g)].map(m => m[1])
  assert.equal((workflow.match(/actions\/deploy-pages@/g) || []).length, 1)
  assert.ok(crons.includes('23 22 * * 1-5') && crons.includes('31 0 * * 2-6'))
  assert.ok(workflow.includes("steps.sessions.outputs.changed == 'true'"))
  const active = asOf => crons.filter(c => route(asOf, c).mode === 'stage')
  assert.deepEqual(active('2026-03-06T14:20:00Z'), ['10,20 14 * * 1-5'])
  assert.deepEqual(active('2026-03-09T13:12:00Z'), ['10,20 13 * * 1-5'])
  assert.deepEqual(active('2026-03-09T13:30:00Z'), [])
  assert.deepEqual(active('2026-10-30T16:00:00Z'), ['0,15 16 * * 1-5'])
  assert.deepEqual(active('2026-11-02T17:22:00Z'), ['0,15 17 * * 1-5'])
  assert.deepEqual(active('2026-10-30T20:48:00Z'), ['45,55 20 * * 1-5'])
  assert.deepEqual(active('2026-11-02T21:48:00Z'), ['45,55 21 * * 1-5'])
  assert.deepEqual(active('2026-11-26T18:45:00Z'), [])
  assert.deepEqual(active('2026-11-27T18:44:00Z'), [])
  assert.deepEqual(active('2026-11-27T18:45:00Z'), ['45,55 18 * * 1-5'])
  assert.deepEqual(active('2026-11-28T18:45:00Z'), [])
  assert.deepEqual(active('2029-10-30T20:48:00Z'), [])
  assert.deepEqual(route('2025-07-04T00:31:00Z', '31 0 * * 2-6'), {mode: 'daily', phase: 'post'})
  assert.deepEqual(route('2026-11-28T00:31:00Z', '31 0 * * 2-6'), {mode: 'daily', phase: 'post'})
  assert.deepEqual(route('2026-11-28T00:31:00Z', '31 0 * * 2-6', true), {mode: 'daily', phase: null})
  assert.equal(route('2026-11-27T18:45:00Z', '45,55 18 * * 1-5', true).mode, 'skip')
  assert.equal(route('2026-11-27T18:45:00Z', '').mode, 'code')
  assert.equal(route('2026-11-27T18:35:00Z', '30,40 18 * * 1-5', false,
    {schedule: {postMinutes: 30}}).phase, 'post')

  const csv = syntheticCsv()
  const pre = '2025-11-28T14:12:00.000Z', post = '2025-11-28T18:46:00.000Z'
  const date = verifyDaily(csv, post)
  assert.equal(date, '2025-11-28')
  assert.throws(() => verifyDaily(csv, pre))
  const run = (history, asOf, phase, end = asOf) =>
    collect({history, csv, asOf, phase, load: buildContext, clock: () => end})
  assert.deepEqual(await run([], pre, 'pre', '2025-11-28T14:30:01.000Z'), [])
  assert.deepEqual(await run([], post, 'intra'), [])
  const first = await run([], pre, 'pre')
  assert.equal(first.length, 1)
  assert.equal(first[0].anchor.date, '2025-11-26')
  const retry = await run(first, '2025-11-28T14:23:00.000Z', 'pre')
  assert.deepEqual(retry, first)
  const next = await run(retry, post, 'post')
  assert.equal(next.length, 2)
  assert.equal(next.at(-1).confirmed, true)
  assert.equal(next.at(-1).plannedAt, '2025-11-28T18:45:00.000Z')
  assert.deepEqual(decode(encode(next)), next)
  assert.equal(decode('{"version":1,"snapshots":[],"journal":"private"}'), null)
  assert.equal(decode(encode(first).replace('"version":1,', '"version":2,')), null)
  assert.equal(decode(encode(first).replace('"phase":', '"account":"test","phase":')), null)
  const online = {lab: marker(next, date), site: encode(next), cached: null}
  const restored = prior => restore(prior, date, post).history
  assert.deepEqual(restored(online), next)
  assert.deepEqual(restored({...online, cached: encode(first)}), next)
  assert.deepEqual(restored({...online, site: null, cached: encode(next)}), next)
  assert.deepEqual(restored({lab: marker(first, date), site: encode(first), cached: encode(next)}), next)
  assert.throws(() => restored({...online, site: null}))
  assert.throws(() => restored({lab: marker([], date), site: null, cached: null}))
  assert.throws(() => restored({...online, site: encode([])}))
  assert.throws(() => restored({...online, site: null, cached: encode(first)}))
  assert.throws(() => restore(online, '2025-11-26', post))
  assert.throws(() => restore(online, date, pre))
  const legacy = {lab: null, site: null, live: 'function liveShell() {}', legacyDaily: csv}
  assert.deepEqual(restored(legacy), [])
  assert.throws(() => restored({...legacy, legacyDaily: null}))
  assert.throws(() => restore(legacy, '2025-11-26', post))
  assert.throws(() => restored({...legacy, live: 'function liveShell() {return "lab.html"}'}))
  assert.throws(() => restored({...legacy, site: undefined}))
  // Run the same release builder as CI without network or filesystem writes.
  const yesterday = csv.trimEnd().split('\n').slice(0, -1).join('\n') + '\n'
  const lab = readFileSync(path.join(root, 'docs/lab.html'), 'utf8')
  const job = {csv: yesterday, lab, asOf: post, clock: () => post,
    prior: {lab: marker(first, '2025-11-26'), site: encode(first)}, cron: '45,55 18 * * 1-5', load: buildContext}
  const pending = await prepare(job)
  assert.equal(pending.changed, true) // Stage-only change while the last close is unchanged.
  assert.equal(decode(pending.body).at(-1).confirmed, false)
  const prior = {lab: pending.page, site: pending.body}
  const duplicate = await prepare({...job, prior})
  assert.equal(duplicate.changed, false)
  assert.equal(duplicate.body, pending.body)
  const late = '2025-11-28T22:23:00.000Z'
  const confirmed = await prepare({...job, prior, csv, asOf: late, clock: () => late, cron: '23 22 * * 1-5'})
  assert.equal(confirmed.changed, true)
  assert.equal(confirmed.total, 3)
  assert.equal(decode(confirmed.body).at(-1).confirmed, true)
  const preserved = await prepare({...job, prior, disabled: true, load: () => assert.fail('disabled')})
  assert.equal(preserved.body, pending.body)
  assert.ok(pending.page.includes('data-schedule=""'))
  const configured = await prepare({...job, config: {schedule: {pre: '09:05', postMinutes: 30}}})
  assert.ok(configured.page.includes('data-schedule="09:05,12:00,30"'))
  await assert.rejects(prepare({...job, config: {schedule: {pre: '09:10" onclick="'}}}))
  const dry = JSON.parse(execFileSync(process.execPath, [cli, '--dry-run', '--at=' + post],
    {encoding: 'utf8', env: {NVDA_SESSIONS_DISABLED: 'true'}}))
  assert.equal(dry.dryRun, true)
  assert.equal(dry.snapshot, null)
  console.log('Verified UTC schedules, half-day capture, archive recovery and disabled dry-run')
}
module.exports = testCollector
if (require.main === module) testCollector().catch(error => { console.error(error); process.exitCode = 1 })
