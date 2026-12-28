'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const {execFileSync} = require('node:child_process')
const project = path.resolve(__dirname, '../../..')
const source = file => fs.readFileSync(path.join(project, 'docs', file), 'utf8')
const script = source('modules/sessions/engines.js')
const keys = ['regime', 'strength', 'patterns', 'opportunities', 'backtest']

function browser(extra = {}, load = true) {
  const env = vm.createContext({NVDAResearch: {sessions: {}}, window: {}, URL, setTimeout, clearTimeout, ...extra})
  if (load) vm.runInContext(script, env)
  return env
}

async function loader() {
  const files = []
  const origin = 'https://example.test'
  const env = browser({location: {origin}, document: {
    createElement() { return {remove() {}} },
    head: {append(node) {
      const file = node.src ?? node.href
      files.push(file)
      queueMicrotask(() => {
        if (file.includes('/strength/')) return node.onerror()
        if (node.src) env.NVDAResearch.regime = {compute() {}, mount() {}}
        node.onload()
      })
    }}
  }})
  const {loadEngines} = env.NVDAResearch.sessions
  const read = () => loadEngines(origin + '/nvda/', ['regime', 'strength', '../untrusted'])
  const results = await Promise.all([read(), read()])
  for (const engines of results) assert.deepEqual(Object.keys(engines), ['regime'])
  assert.deepEqual(files, ['regime/index.js', 'strength/index.js', 'regime/style.css']
    .map(relative => origin + '/nvda/modules/' + relative))
  await assert.rejects(() => loadEngines('https://untrusted.invalid/'), /同源/)
}

const clock = {asOf: '2026-12-24T18:45:00.000Z', sessionDate: '2026-12-24', phase: 'post'}
const output = data => ({...clock, data, version: 1, status: 'ok', reasons: [], warnings: []})
const root = () => ({textContent: '', replaceChildren() { this.textContent = '' }})

async function workflow() {
  const {analyze, mountEngines} = browser().NVDAResearch.sessions
  const ctx = Object.freeze({...clock, bars: [], bench: {}, news: [], quote: null,
    inputs: Object.freeze({sessions: output({direction: 'unchanged'}), patterns: output({old: true})}),
    config: Object.freeze({events: ['ignored']})})
  const original = JSON.stringify(ctx)
  const calls = [], storage = []
  let writes = 0, runs = 0, reads = 0, mounts = 0, disposed = 0
  const event = {type: 'TRIGGERED', at: clock.asOf, setupId: 'A', eventId: 'trade-A'}
  const install = data => ({
    compute() { return output(data) },
    mount(node) { mounts++; node.textContent = 'ok'; return () => disposed++ }
  })
  const engines = {
    regime: {...install(), compute() { calls.push('regime'); return output({state: 'trend_up'}) }},
    strength: {...install(), compute() { calls.push('strength'); return output({driver: 'stock'}) }},
    patterns: {...install(), compute(day) {
      calls.push('patterns')
      assert.equal(day.inputs.regime.data.state, 'trend_up')
      assert.equal(day.inputs.strength.data.driver, 'stock')
      assert.equal(day.inputs.opportunities.data.book.byId.B.status, 'triggered')
      assert.deepEqual(Array.from(day.config.activeSetups, row => row.setupId), ['A', 'B'])
      const events = day.inputs.opportunities.data.book.byId.A.status === 'candidate' ? [event] : []
      return output({setups: day.config.activeSetups, events})
    }},
    opportunities: {
      ...install(),
      async readEvents(id) { calls.push('read'); reads++; assert.equal(id, 'public'); return storage.slice() },
      async appendEvents(id, fresh) {
        writes++; calls.push('append')
        assert.equal(id, 'public')
        assert.deepEqual(Array.from(fresh), [event])
        storage.push(...fresh)
        return storage.slice()
      },
      compute(day) {
        calls.push(day.inputs.patterns ? 'after' : 'before')
        const events = [...day.config.events, ...(day.inputs.patterns?.data?.events ?? [])]
        const row = (setupId, status) => ({status, setup: {setupId}})
        const byId = {A: row('A', events.length ? 'triggered' : 'candidate'), B: row('B', 'triggered'),
          C: row('C', 'filled'), D: row('D', 'expired')}
        return output({events, book: {byId}, summary: {candidates: 4, triggered: 2, filled: 1}})
      }
    },
    backtest: {
      compute(day) {
        assert.equal(day.config.events, undefined)
        assert.equal(day.inputs.opportunities, undefined)
        assert.equal(day.config.backtestEngines.opportunities?.readEvents, undefined)
        return output(null)
      },
      run() { runs++ },
      mount(node, day) {
        assert.equal(day.config.activeSetups, undefined)
        node.click = () => engines.backtest.run()
        return () => { delete node.click }
      }
    }
  }
  const live = () => analyze(ctx, engines, {persist: true})
  const first = await live()
  assert.deepEqual(calls, ['regime', 'strength', 'read', 'before', 'patterns', 'after', 'append'])
  assert.equal(first.inputs.sessions, ctx.inputs.sessions)
  assert.equal(first.config.engineWarnings.length, 0)
  const second = await live()
  assert.equal(second.inputs.patterns.data.events.length, 0)
  assert.equal(writes, 1)
  assert.equal(reads, 2)
  assert.equal(JSON.stringify(ctx), original)
  const preview = await analyze(ctx, engines)
  const synthetic = await analyze({...ctx, config: {synthetic: true}}, engines, {persist: true})
  assert.equal(synthetic.config.recordEvents, false)
  const nodes = Object.fromEntries(keys.map(key => [key, root()]))
  const release = mountEngines(nodes, preview, engines)
  assert.match(nodes.opportunities.textContent, /只读/)
  assert.equal(mounts, 3)
  assert.equal(reads, 2)
  assert.equal(writes, 1)
  assert.equal(runs, 0)
  nodes.backtest.click()
  assert.equal(runs, 1)
  const close = mountEngines(nodes, second, engines)
  release()
  assert.equal(disposed, 3)
  assert.equal(nodes.opportunities.textContent, 'ok')
  close()
  close()
  assert.equal(disposed, 7)
  assert.equal(nodes.backtest.click, undefined)

  const absent = {regime: engines.regime, strength: {compute() { throw Error('offline') }}}
  const partial = await analyze(ctx, absent)
  assert.equal(partial.inputs.regime.status, 'ok')
  assert.equal(partial.inputs.strength.status, 'unavailable')
  assert.match(partial.config.engineWarnings.join(), /相对强弱/)
  const dispose = mountEngines(nodes, partial, absent)
  assert.match(nodes.patterns.textContent, /待接入/)
  assert.equal(nodes.regime.textContent, 'ok')
  dispose()

  const historyOnly = await analyze(ctx, engines, {readOnly: true})
  assert.equal(historyOnly.config.events.length, 1)
  assert.equal(historyOnly.config.recordEvents, false)
  assert.equal(reads, 3)
  storage.push({...event, at: '2026-12-24T18:45:00.000001Z', eventId: 'later'})
  const future = await live()
  assert.equal(future.config.events.length, 1)
  assert.equal(future.config.recordEvents, false)
  storage.length = 0
  engines.opportunities.appendEvents = async () => { throw Error('quota') }
  const failed = await live()
  assert.equal(failed.config.recordEvents, false)
  assert.match(failed.config.engineWarnings.join(), /未能追加/)
  engines.opportunities.readEvents = async () => { throw Error('corrupt') }
  const damaged = await live()
  assert.equal(damaged.inputs.patterns.status, 'unavailable')
  assert.match(damaged.config.engineWarnings.join(), /读取失败/)
  assert.equal(damaged.inputs.regime.status, 'ok')
  assert.equal(runs, 1)
  assert.equal(writes, 1)
}

async function integration(branches) {
  const entry = key => 'modules/' + key + '/index.js'
  const missing = keys.filter(key => !fs.existsSync(path.join(project, 'docs', entry(key))))
  if (missing.length && !branches) {
    console.log('SKIP sessions integration, modules not merged:', missing.join(', '))
    return
  }
  // Explicit developer opt-in only. No checkout, branch mutation or live browser storage.
  const csv = source('data/daily.csv')
  const end = Date.parse(csv.trimEnd().split('\n').at(-1).slice(0, 10) + 'T23:00:00Z')
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [end])) }
    static now() { return end }
  }
  const logs = new Map()
  let saves = 0
  const env = browser({Date: Clock, csv, navigator: {locks: {request: (key, commit) => commit()}},
    localStorage: {
      getItem: key => logs.get(key) ?? null,
      setItem(key, text) { saves++; logs.set(key, text) }
    }}, false)
  const files = ['assets/market-adapter.js', 'assets/news-adapter.js', 'assets/import.js',
    'modules/sessions/bias-env.js', 'assets/bias.js', 'assets/outcomes.js', 'modules/sessions/index.js',
    'modules/sessions/public.js', 'modules/sessions/engines.js']
  for (const file of files) vm.runInContext(source(file), env, {filename: file})
  for (const key of keys) {
    const code = branches ? execFileSync('git', ['show', 'feat/nvda-' + key + ':docs/' + entry(key)],
      {cwd: project, encoding: 'utf8'}) : source(entry(key))
    vm.runInContext(code, env, {filename: entry(key)})
  }
  const engines = env.NVDAResearch
  const build = asOf => {
    const {sessionDate, phase} = engines.sessions.plan(asOf)
    const context = engines.sessions.buildContext({sessionDate, phase, asOf, csv})
    context.inputs.sessions = engines.sessions.compute(context)
    return context
  }
  const ctx = build(new Date(end).toISOString())
  assert.equal(ctx.inputs.sessions.status, 'ok')
  assert.equal(ctx.bars.length, csv.trimEnd().split('\n').length - 1)
  const out = await engines.sessions.analyze(ctx, engines)
  assert.equal(out.inputs.sessions, ctx.inputs.sessions)
  assert.equal(out.inputs.regime.status, 'ok')
  assert.equal(out.inputs.strength.status, 'ok')
  assert.ok(['ok', 'partial'].includes(out.inputs.patterns.status))
  assert.equal(out.inputs.opportunities.data.rejected, 0)
  assert.equal(out.inputs.backtest.data, null)
  assert.equal(out.config.engineWarnings.length, 0)
  for (const phase of ['pre', 'intra']) {
    const earlier = build(ctx.inputs.sessions.data.plan.targets[phase])
    const assessment = await engines.sessions.analyze(earlier, engines)
    const prior = ctx.bars.at(-2).date
    assert.equal(earlier.phase, phase)
    assert.equal(earlier.bars.at(-1).date, prior)
    assert.equal(assessment.inputs.regime.data.metrics.date, prior)
    assert.equal(assessment.inputs.sessions.data.snapshot.anchor.date, prior)
    assert.equal(assessment.inputs.opportunities.data.rejected, 0)
    assert.equal(assessment.config.engineWarnings.length, 0)
  }
  const result = engines.backtest.run(ctx, {...engines, buildDailyBias: env.buildDailyBias,
    evaluateBias: env.evaluateBias}, {warmup: 20})
  assert.equal(result.equity.length, ctx.bars.length)
  assert.equal(saves, 0)
  const candidate = result.diagnostics.events.find(e => e.type === 'CANDIDATE')
  if (candidate) {
    const day = build(candidate.at)
    const first = await engines.sessions.analyze(day, engines, {persist: true})
    assert.equal(first.inputs.opportunities.data.book.byId[candidate.setupId].status, 'candidate')
    assert.equal(saves, 1)
    const next = await engines.sessions.analyze(day, engines, {persist: true})
    assert.ok(next.config.activeSetups.some(s => s.setupId === candidate.setupId))
    assert.equal(next.inputs.patterns.data.events.length, 0)
    assert.equal(saves, 1)
  }
  console.log('Sessions real modules OK:', ctx.bars.length, 'days,', result.diagnostics.events.length, 'replay events')
}

async function test(branches = false) {
  await loader()
  await workflow()
  console.log('Sessions module loading, lifecycle, simulation and adapter isolation OK')
  await integration(branches)
}
module.exports = test
if (require.main === module) test(process.argv.includes('--branches')).catch(error => {
  console.error(error)
  process.exitCode = 1
})
