'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { TidalMarket } = require('../docs/assets/market-adapter.js')
const regime = require('../docs/modules/regime/index.js')
const { compute } = regime
const read = file => fs.readFileSync(path.join(__dirname, '../docs', file), 'utf8')
const ids = ['pullback_long', 'breakout_long', 'bad_news_reversal_long',
  'rally_short', 'breakdown_short', 'good_news_reversal_short']
const states = ['trend_up', 'trend_down', 'range', 'panic', 'unknown']
const noAllow = r => assert.ok(!Object.values(r.data.policy).includes('allow'))
const changes = rows => rows.slice(1).filter((r, i) => r.state !== 'unknown' &&
  rows[i].state !== 'unknown' && r.state !== rows[i].state).length

// Classic script must load without a document, storage, fetch, or other groups.
assert.equal(globalThis.NVDAResearch.regime, regime)
const browser = { NVDAResearch: { sibling: 42 } }
vm.runInNewContext(read('modules/regime/index.js'), browser)
assert.deepEqual(Object.keys(browser), ['NVDAResearch'])
assert.deepEqual(Object.keys(browser.NVDAResearch).sort(), ['regime', 'sibling'])
assert.equal(browser.NVDAResearch.sibling, 42)
assert.equal(typeof browser.NVDAResearch.regime.mount, 'function')

function check(ctx, expected) {
  const r = compute(ctx)
  assert.equal(r.version, 1)
  for (const key of ['asOf', 'sessionDate', 'phase']) assert.equal(r[key], ctx[key])
  assert.ok(['ok', 'partial', 'unavailable'].includes(r.status))
  for (const list of [r.reasons, r.warnings]) assert.ok(Array.isArray(list) && list.every(x => typeof x === 'string'))
  const { state, previousState, policy, metrics } = r.data
  assert.equal(state, expected, JSON.stringify([...r.reasons, ...r.warnings]))
  assert.ok(states.includes(previousState))
  assert.deepEqual(Object.keys(policy).sort(), [...ids].sort())
  for (const id of ids) {
    assert.ok(['allow', 'watch', 'block'].includes(policy[id]))
    assert.match(metrics.policyReasons[id], /\S/)
  }
  if (state === 'unknown' || state === 'panic') noAllow(r)
  return r
}

// 合成测试。用公开适配器的美东交易日历独立生成收盘时刻，包含夏令时和半日市。
const sessions = []
for (let ms = Date.parse('2026-01-01'); ms < Date.parse('2027-01-01'); ms += 86400000) {
  const date = new Date(ms).toISOString().slice(0, 10)
  const close = [17, 18, 20, 21].map(h => date + 'T' + h + ':00:00Z')
    .find(t => TidalMarket.lastClose(Date.parse(t)) === date)
  if (close) sessions.push({ date, knownAt: close, source: '合成测试' })
}
const base = sessionDate => ({ sessionDate, phase: 'post', asOf: sessionDate + 'T23:00:00Z',
  bars: [], bench: {}, news: [], quote: null, inputs: {}, config: {} })
const pathOf = (daily, n = 90) => Array.from({ length: n }, (_, i) => 100 * (1 + daily) ** i)
function synthetic(prices, end = '2026-12-23') {
  const dates = sessions.filter(s => s.date <= end).slice(-prices.length)
  assert.equal(dates.length, prices.length)
  const series = values => dates.map((s, i) => ({ ...s, value: values[i] }))
  return { ...base(end), bench: { IXIC: series(prices), SOX: series(prices.map(x => x * 2)) } }
}

const up = pathOf(0.004)
const ctx = synthetic(up)
const before = structuredClone(ctx)
const rise = check(ctx, 'trend_up')
assert.deepEqual(ctx, before)
assert.deepEqual(compute(ctx), rise)
assert.equal(rise.data.policy.pullback_long, 'allow')
assert.equal(rise.data.previousState, 'trend_up')
const m = rise.data.metrics
assert.equal(m.history.length, 20)
assert.ok(m.days > 20)
assert.ok(m.ma20 > m.ma50 && m.slope20 > 0 && m.slope50 > 0)
for (const n of [20, 50]) {
  const mean = up.slice(-n).reduce((a, b) => a + b, 0) / n
  assert.ok(Math.abs(m['ma' + n] - mean) < 1e-8)
}
const drift = check(synthetic(pathOf(-0.0025)), 'trend_down')
assert.equal(drift.data.policy.rally_short, 'allow')
assert.ok(drift.data.metrics.slope50 < 0)
check(synthetic(up.map((_, i) => 100 + (i % 2) * 0.1)), 'range')
check(synthetic(up.slice(0, 54)), 'unknown')
check(base('2026-12-23'), 'unknown')

// A one-day shock is insufficient. A second large loss overrides trend confirmation.
const first = [...up, up.at(-1) * 0.93]
assert.notEqual(compute(synthetic(first)).data.state, 'panic')
const crash = [...first, first.at(-1) * 0.965]
const panic = check(synthetic(crash), 'panic')
assert.ok(panic.data.metrics.drawdown5 <= -0.05)
assert.ok(panic.data.metrics.rv5 > panic.data.metrics.volBaseline)
const repair = [...crash]
for (let i = 0; i < 12; i++) repair.push(repair.at(-1) * 1.004)
const after = compute(synthetic(repair)).data.metrics.history.slice(-13).map(row => row.state)
assert.deepEqual(after.slice(0, 2), ['panic', 'panic'])
assert.equal(after.find(state => state !== 'panic'), 'range')

// Alternate across the current MA20. Require more than one close to flip direction.
const noisy = [...up]
for (let i = 0; i < 16; i++) {
  const mean = noisy.slice(-19).reduce((a, b) => a + b, 0) / 19
  noisy.push(mean * (i % 2 ? 1.01 : 0.99))
}
const band = compute(synthetic(noisy)).data.metrics.history
assert.ok(band.every(row => row.state !== 'unknown'))
assert.ok(changes(band) <= 2)

// No optional series, NVDA price, quote or undated event may define the environment.
const extras = structuredClone(ctx)
extras.bars = ctx.bench.IXIC.map(({ value, ...row }) =>
  ({ ...row, open: 300 - value, close: 300 - value, high: 301 - value, low: 299 - value, volume: 1000 }))
extras.news = [{ id: '<img onerror=alert(1)>', tone: 'negative', knownAt: null, source: '合成测试' }]
extras.quote = { price: 1, session: 'post', knownAt: ctx.asOf, source: 'IEX', stale: false }
extras.bench.VIX = [{ ...ctx.bench.IXIC.at(-1), value: 99 }]
assert.deepEqual(check(extras, 'trend_up').data.policy, rise.data.policy)
assert.equal(rise.data.metrics.sources.VIX.count, 0)
assert.match(rise.warnings.join(' '), /VIX/)
const dated = structuredClone(ctx)
dated.bench.VIX = [{ ...ctx.bench.IXIC.at(-2), value: 16 }, { ...ctx.bench.IXIC.at(-1), knownAt: null, value: 89 }]
dated.bench.US10 = [{ ...ctx.bench.IXIC.at(-1), value: 0.043, knownAt: '2026-12-24T00:30:00Z' }]
dated.bench.AMD = [{ ...ctx.bench.IXIC.at(-1), value: 123 }]
const evidence = check(dated, 'trend_up').data.metrics.sources
assert.equal(evidence.VIX.lag, 1)
assert.equal(evidence.VIX.value, 16)
assert.equal(evidence.US10.value, null)
assert.equal(evidence.AMD.count, 1)
const divergence = structuredClone(ctx)
divergence.bench.SOX.forEach((row, i) => { row.value = 200 - i })
noAllow(check(divergence, 'trend_up'))
const gap = structuredClone(ctx)
gap.bench.SOX.pop()
gap.bench.SOXX = ctx.bench.SOX
const mismatch = check(gap, 'trend_up')
assert.equal(mismatch.status, 'partial')
assert.match(mismatch.warnings.join(' '), /SOX/)
noAllow(mismatch)
const etf = structuredClone(ctx)
etf.bench.SOX.at(-1).source = 'Yahoo Finance · SOXX'
noAllow(check(etf, 'trend_up'))
const missing = structuredClone(ctx)
missing.bench.IXIC.splice(-5, 1)
check(missing, 'unknown')
const late = structuredClone(ctx)
late.bench.IXIC.at(-1).knownAt = '2026-12-23T23:00:01Z'
check(late, 'unknown')
const stale = structuredClone(ctx)
stale.bench.IXIC.pop()
stale.bench.SOX.pop()
noAllow(compute(stale))

// A later NY-day correction must not become a prior close. A wrong phase
// after the bell may retain yesterday's state but cannot unlock any new signal.
const delayed = structuredClone(ctx)
delayed.bench.IXIC.at(-2).knownAt = '2026-12-23T17:00:00Z'
check({ ...delayed, phase: 'intra', asOf: '2026-12-23T17:00:00Z' }, 'unknown')
assert.equal(check(delayed, 'unknown').data.previousState, 'unknown')
const conflict = check({ ...ctx, phase: 'intra' }, 'trend_up')
assert.equal(conflict.status, 'partial')
noAllow(conflict)
for (const patch of [
  { knownAt: '2026-12-23T19:00:00Z' }, { knownAt: 'invalid' }, { source: 'Alpaca · IEX' },
  { value: null }, { value: NaN }, { stale: true }
]) {
  const bad = structuredClone(ctx)
  Object.assign(bad.bench.IXIC.at(-1), patch)
  assert.equal(check(bad, 'unknown').data.metrics.rv5, null)
}
for (const asOf of ['2026-12-23T21:00:00', '2026-12-23T20:59:59Z', '2026-02-30T23:00:00Z']) {
  check({ ...ctx, asOf }, 'unknown')
}
check({ ...ctx, sessionDate: '2029-01-02', asOf: '2029-01-02T23:00:00Z' }, 'unknown')

// A half-day, a holiday weekend and DST. Today's fabricated final bar must be unreadable.
for (const [today, prior] of [['2026-12-28', '2026-12-24'], ['2026-07-06', '2026-07-02']]) {
  const full = synthetic(crash, today)
  const settled = compute(synthetic(first, prior)).data
  for (const phase of ['pre', 'intra']) {
    const snapshot = { ...full, phase, asOf: today + (phase === 'pre' ? 'T12:00:00Z' : 'T16:00:00Z') }
    for (const rows of Object.values(full.bench)) {
      const last = rows.at(-1)
      last.knownAt = snapshot.asOf
      Object.defineProperty(last, 'value', { get() { throw Error('Read an unfinished close') } })
    }
    const r = compute(snapshot)
    assert.equal(r.data.metrics.date, prior)
    assert.equal(r.data.state, settled.state)
    assert.equal(r.data.since, settled.since)
    assert.deepEqual(r.data.policy, settled.policy)
  }
}
for (const [end, close] of [['2026-12-24', '18'], ['2026-07-02', '20'], ['2026-12-23', '21']]) {
  const sample = synthetic(up, end)
  sample.asOf = end + 'T' + close + ':00:00Z'
  for (const rows of Object.values(sample.bench)) for (const row of rows) row.knownAt = null
  assert.equal(check(sample, 'trend_up').data.metrics.date, end)
  const justBefore = new Date(Date.parse(sample.asOf) - 1).toISOString()
  noAllow(compute({ ...sample, asOf: justBefore }))
}

// Replay the repository's CSV with a fixed parser clock. No fixture or network fallback.
const csv = read('data/daily.csv')
const tail = csv.trimEnd().split('\n').at(-1).split(',')[0]
class Clock extends Date {
  constructor(...args) { super(...(args.length ? args : [tail + 'T23:00:00Z'])) }
}
const raw = vm.runInNewContext(read('assets/import.js') + '\nparseDailyCsv(csv, tail)', { csv, tail, Date: Clock, URL })
const real = base(tail)
for (const id of ['IXIC', 'SOX']) {
  real.bench[id] = Array.from(raw.data, ([date], i) => ({ date, value: raw.peers[id][i], knownAt: null, source: 'daily.csv' }))
}
const counts = Object.fromEntries(states.map(s => [s, 0]))
const results = []
for (const [i, { date }] of real.bench.IXIC.entries()) {
  const prefix = base(date)
  for (const id of ['IXIC', 'SOX']) prefix.bench[id] = real.bench[id].slice(0, i + 1)
  const { state, previousState, metrics } = compute(prefix).data
  assert.ok(states.includes(state))
  assert.equal(previousState, results.at(-1)?.state ?? 'unknown')
  results.push({ date, state })
  counts[state]++
  assert.deepEqual(metrics.history.map(({ date, state }) => ({ date, state })), results.slice(-20))
}
assert.ok(counts.unknown >= 54 && counts.unknown < results.length)
const distribution = compute(real).data.metrics.distribution
assert.deepEqual(distribution.counts, counts)
assert.equal(distribution.switches, changes(results))
assert.equal(distribution.total, results.length)
console.log('daily.csv', results[0].date, tail, results.length, counts, '相邻已知状态切换', changes(results))

// Both as-of replay and the overlapping part of the extended band must preserve the prefix.
const extended = synthetic(repair)
const prior = synthetic(up, extended.bench.IXIC[up.length - 1].date)
const reference = compute(prior).data
const replay = compute({ ...prior, bench: extended.bench }).data
assert.deepEqual(replay.metrics.history, reference.metrics.history)
assert.deepEqual(replay.policy, reference.policy)
const overlap = compute(extended).data.metrics.history.filter(row => row.date <= prior.sessionDate)
assert.ok(overlap.length > 0)
assert.deepEqual(overlap, reference.metrics.history.slice(-overlap.length))
// Compare a non-constant reference percentile against disjoint prior observations.
const prices = real.bench.IXIC.map(row => row.value)
const returns = prices.slice(1).map((v, i) => v / prices[i] - 1)
const vols = returns.slice(4).map((_, i) =>
  Math.sqrt(returns.slice(i, i + 5).reduce((sum, r) => sum + r ** 2, 0) * 252 / 5))
const baseline = vols.slice(-45, -5).sort((a, b) => a - b)[29]
const measured = compute(real).data.metrics
assert.ok(Math.abs(measured.volBaseline - baseline) < 1e-12)
assert.ok(Math.abs(measured.rv5 - vols.at(-1)) < 1e-12)
const shock = structuredClone(real)
shock.bench.IXIC.at(-1).value *= 0.5
assert.equal(compute(shock).data.metrics.volBaseline, measured.volBaseline)
console.log('Regime checks passed.')

// Optional UI pass. The default suite stays offline and needs no Playwright.
async function browserChecks() {
  const browser = await require('./pa.cjs')()
  const url = 'http://127.0.0.1:8311/modules/regime/preview.html'
  const errors = []
  try {
    const page = await browser.newPage()
    page.on('pageerror', e => errors.push(e.message))
    page.setDefaultTimeout(5000)
    await page.goto(url)
    await page.waitForSelector('#card .rg-card')
    await page.selectOption('#scene', 'replay')
    assert.match(await page.innerText('#switches'), new RegExp(String(changes(results))))
    assert.equal(await page.locator('.rg-band button').count(), 20)
    await page.locator('.rg-band button').last().focus()
    await page.keyboard.press('ArrowLeft')
    assert.match(await page.innerText('.rg-readout'), new RegExp(results.at(-2).date))
    await page.keyboard.press('Home')
    assert.match(await page.innerText('.rg-readout'), new RegExp(results.at(-20).date))
    await page.keyboard.press('End')
    await page.locator('summary').focus()
    await page.keyboard.press('Enter')
    assert.ok(await page.locator('.rg-checks').isVisible())
    const cases = {
      up: 'trend_up', down: 'trend_down', range: 'range', panic: 'panic', recovery: 'range',
      whipsaw: 'range', missing: 'trend_up', mismatch: 'trend_up', warmup: 'unknown', intra: 'trend_up', empty: 'unknown'
    }
    for (const [key, state] of Object.entries(cases)) {
      await page.selectOption('#scene', key)
      assert.match(await page.innerText('#origin'), /合成测试/)
      assert.equal(await page.getAttribute('.rg-lead strong', 'data-state'), state)
      assert.equal(await page.locator('.rg-rule').count(), 6)
      if (['panic', 'recovery', 'mismatch', 'warmup', 'empty'].includes(key)) {
        assert.equal(await page.locator('[data-policy="allow"]').count(), 0)
      }
      if (key === 'intra') assert.match(await page.innerText('#card'), /盘中沿用 2026-12-22/)
      if (key === 'empty') assert.ok(await page.locator('.rg-empty').isVisible())
      await page.locator('summary').click()
      for (const width of [1440, 1024, 820, 768, 390, 320]) {
        await page.setViewportSize({ width, height: 844 })
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
        assert.equal(overflow, false, key + ' at ' + width)
        assert.doesNotMatch(await page.innerText('#card'), /undefined|NaN|Infinity/)
      }
    }
    await page.selectOption('#scene', 'replay')
    await page.getByRole('button', { name: '前一交易日' }).click()
    assert.match(await page.innerText('.rg-readout'), new RegExp(results.at(-2).date))
    const safe = await page.evaluate(() => {
      const root = document.getElementById('card'), api = globalThis.NVDAResearch.regime
      const input = api.compute(regimeScenarios.make('down'))
      const unsafe = '<img src=x onerror="throw Error()">'
      input.data.metrics.sources.IXIC.source = unsafe
      input.reasons.push(unsafe)
      const old = api.mount(root, regimeScenarios.make('up'))
      const clean = api.mount(root, { inputs: { regime: input } })
      old()
      const result = [root.children.length, root.querySelector('.rg-lead strong').dataset.state,
        root.textContent.includes(unsafe), root.querySelectorAll('img,script').length]
      clean()
      clean()
      return [...result, root.children.length]
    })
    assert.deepEqual(safe, [1, 'trend_down', true, 0, 0])
    await page.route('**/data/daily.csv', route => route.fulfill({ status: 503, body: 'Unavailable' }))
    await page.goto(url)
    await page.waitForSelector('#problem:visible')
    assert.match(await page.innerText('#problem'), /503/)
    assert.equal(await page.locator('[data-policy="allow"]').count(), 0)
    await page.setInputFiles('#file', { name: 'bad.csv', mimeType: 'text/csv', buffer: Buffer.from('<bad>') })
    await page.getByText(/第 1 行，.*10 列/).waitFor()
    await page.setInputFiles('#file', path.resolve(__dirname, '../docs/data/daily.csv'))
    await page.waitForSelector('#problem', { state: 'hidden' })
    // Synthetic public snapshot through the same adapter. Do not contact the live feed.
    const at = tail + 'T23:00:00Z'
    await page.clock.setFixedTime(new Date(at))
    const snapshot = { asOf: at, series: {
      vix: { source: 'Yahoo Finance · ^VIX', url: 'https://finance.yahoo.com/quote/%5EVIX/',
        unit: '点', frequency: '日线', asOf: at, retrievedAt: at, points: [[tail, 19.75]] },
      us10y: { source: '美国财政部', unit: '%', frequency: '交易日', asOf: tail,
        url: 'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve',
        retrievedAt: at, points: [[tail, 4.25]] }
    } }
    await page.route('https://disketr.github.io/**', route => route.fulfill({ json: snapshot }))
    await page.click('#extra')
    await page.getByText(/已补充 VIX、US10/).waitFor()
    await page.locator('summary').click()
    assert.match(await page.innerText('.rg-sources'), /19\.75/)
    assert.match(await page.innerText('.rg-sources'), /4\.25%/)
    await page.route('https://disketr.github.io/**', route => route.abort())
    await page.click('#extra')
    await page.getByText(/保留 CSV 判断/).waitFor()
    assert.deepEqual(errors, [])
    console.log('Regime browser checks passed.')
  } finally {
    await browser.close()
  }
}
if (process.argv.includes('--browser')) browserChecks().catch(err => { console.error(err); process.exitCode = 1 })
