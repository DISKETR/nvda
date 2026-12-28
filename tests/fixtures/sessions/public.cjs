'use strict'
// 合成测试。All network transports below are local fakes, including the IEX mirror.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const s = require('../../../docs/modules/sessions/index.js')
const {buildContext, bias, customSeries} = require('../../../docs/modules/sessions/public.js')

const sessionDate = '2024-07-03'
const asOf = '2024-07-03T16:00:00Z'
const published = '2024-07-03T15:58:00Z'
const rows = ['date,open,high,low,close,volume,sox,ixic,event,source']
for (let d = Date.parse('2024-05-01'); d <= Date.parse(sessionDate); d += 86400000) {
  const date = new Date(d).toISOString().slice(0, 10)
  if (!s.closeAt(date)) continue
  const n = rows.length
  rows.push([date, 100+n, 103+n, 99+n, 102+n, 10000+n, 4000+n, 15000+n, '', ''].join(','))
}
const csv = rows.join('\n')
const options = {csv, sessionDate, asOf, phase: 'intra'}
const prior = '2024-07-02'
const settle = {...options, asOf: '2024-07-03T17:45:00Z', phase: 'post'}
const context = overrides => buildContext({...options, ...overrides})

function daily() {
  const pre = context({asOf: '2024-07-03T13:10:00Z', phase: 'pre'})
  const intra = context()
  assert.deepEqual(pre.bars, intra.bars)
  assert.equal(intra.bars.at(-1).date, prior)
  assert.equal(intra.bench.SOX.at(-1).date, prior)
  assert.equal(intra.bench.IXIC.at(-1).date, prior)
  assert.deepEqual(context({csv: rows.slice(0, -1).concat(sessionDate + ',invalid').join('\n')}).bars, intra.bars)
  const post = context(settle)
  const n = rows.length - 1
  const bar = post.bars.at(-1)
  assert.deepEqual([bar.open, bar.high, bar.low, bar.close, bar.volume], [100+n, 103+n, 99+n, 102+n, 10000+n])
  assert.equal(bar.knownAt, '2024-07-03T17:00:00.000Z')
  assert.equal(bar.assumedAtClose, true)
  assert.equal(bar.volumeUnit, '股')
  assert.equal(post.bench.SOX.at(-1).value, 4000+n)
  assert.equal(post.bench.IXIC.at(-1).value, 15000+n)
  const legacy = customSeries(csv, sessionDate).biases.at(-1)
  const current = bias(post.bars, post.bench)
  for (const key of ['dir','why','action','stop','ma5','ma20','ratio','exSOX','exIX']) {
    assert.equal(current[key], legacy[key], key)
  }
  assert.equal(bias(post.bars, {...post.bench, SOX: post.bench.SOX.slice(1)}), null)
  const partial = context({...settle, csv: csv.replace(/,[0-9]+,[0-9]+,[0-9]+,,$/, ',0,1,1,,')})
  assert.deepEqual(partial.bars, intra.bars)
  assert.equal(s.compute(partial).data.snapshot.confirmed, false)
  assert.equal(s.compute(post).data.snapshot.confirmed, true)
  const gap = context({...settle, csv: rows.filter(line => !line.startsWith(prior)).join('\n')})
  assert.ok(gap.config.warnings.some(text => text.includes('缺行')))
  assert.equal(s.compute(gap).status, 'unavailable')
  assert.equal(context({...settle, csv: csv.replace(/,,$/, ',positive,https://example.org/')}).bars.length, 0)
  assert.equal(context({csv: null}).bars.length, 0)
  const holiday = context({asOf: '2024-07-04T16:00:00Z', sessionDate: '2024-07-04', phase: null})
  assert.deepEqual(holiday.bars, post.bars)
  assert.equal(holiday.quote, null)
  assert.equal(s.compute(holiday).data.snapshot, null)
  const beyond = context({asOf: '2029-01-05T16:00:00Z', sessionDate: '2029-01-05'})
  assert.equal(beyond.bars.length, 0)
}

function news() {
  const event = {iso: '2024-07-03T12:00:00Z', updated: published, source: 'nvidia',
    title: 'NVIDIA raises revenue guidance', topic: 'guidance', direction: 1,
    url: 'https://investor.nvidia.com/news/press-release-details/2024/guidance/'}
  const feed = e => ({ok: true, checked: published, events: [{...event, ...e}]})
  const n = context({news: feed()}).news
  assert.equal(n[0].tone, 'positive')
  assert.equal(n[0].publishedAt, event.iso)
  assert.equal(n[0].knownAt, published)
  assert.equal(context({news: feed(), asOf: '2024-07-03T13:10:00Z', phase: 'pre'}).news.length, 0)
  const later = {...feed(), checked: asOf}
  assert.equal(context({news: later, config: {priorNews: n}}).news[0].knownAt, published)
  later.events[0].direction = -1
  assert.equal(context({news: later, config: {priorNews: n}}).news[0].knownAt, asOf)
  for (const patch of [{cached: true}, {stale: true}, {iso: null}, {updated: asOf},
    {iso: '2024-07-02T19:59:59Z'}, {iso: '2024-07-03T16:01:00Z'}]) {
    assert.equal(context({news: feed(patch)}).news.length, 0)
  }
}

async function browser() {
  const base = 'https://example.org/nvda/'
  const requests = []
  let mode = 'offline'
  const trade = {symbol: 'NVDA', source: 'alpaca', feed: 'iex', currency: 'USD', isMock: false,
    price: 151, previousClose: null, baselineDate: null, change: null, changePercent: null,
    session: 'regular', eventTime: '2024-07-03T15:57:00Z', receivedAt: published,
    tradingDate: sessionDate, isCached: false, isStale: false}
  const board = {version: 2, rows: {NVDA: {generatedAt: published, quote: trade}}}
  const info = {source: 'Yahoo Finance · SOXX', frequency: '日线', unit: 'USD',
    url: 'https://finance.yahoo.com/quote/SOXX/', asOf: '2024-07-02T20:00:00Z',
    retrievedAt: published, points: [[prior, 221.25]]}
  const yieldInfo = {source:'美国财政部', unit:'%', frequency:'交易日',
    url:'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve',
    asOf:prior, retrievedAt:published, points:[[prior,4.9]]}
  const article = {iso: '2024-07-03T12:00:00Z', source: 'nvidia', title: 'NVIDIA raises revenue guidance',
    url: 'https://investor.nvidia.com/news/press-release-details/2024/guidance/'}
  const feed = {checked: published, nvda: {sources: {nvidia: {ok: true, at: published}},
    items: [article, {...article, url: 'https://example.org/invalid'}]}}
  const fetch = async (url, opts) => {
    assert.equal(opts.credentials, 'omit')
    assert.equal(opts.redirect, 'error')
    requests.push(url)
    if (mode === 'offline') throw Error('offline')
    if (url === base + 'data/daily.csv') return new Response(csv)
    if (url.endsWith('/store/news.json')) return Response.json(feed)
    if (url.endsWith('/store/market.json')) return Response.json({asOf: published, series: {soxx:info, us10y:yieldInfo}})
    if (url.includes('/directory-v2.json')) return Response.json(board)
    return new Response('', {status: 404})
  }
  class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : [Date.parse(asOf)])) }
    static now() { return Date.parse(asOf) }
  }
  const actual = vm.createContext({fetch, AbortController, Date: FixedDate, URL, setTimeout, clearTimeout,
    location: {origin:'https://example.org'}})
  let accessed = false
  for (const key of ['document','localStorage','sessionStorage']) {
    Object.defineProperty(actual, key, {get() { accessed = true; throw Error('unexpected access') }})
  }
  const scripts = ['assets/market-adapter','assets/news-adapter','assets/import','modules/sessions/bias-env',
    'assets/bias','modules/sessions/index','modules/sessions/public']
  for (const file of scripts) {
    const code = fs.readFileSync(path.resolve(__dirname, '../../../docs', file + '.js'), 'utf8')
    vm.runInContext(code, actual, {filename: file})
  }
  assert.equal(requests.length, 0)
  const load = opts => actual.NVDAResearch.sessions.loadContext({...options, csv: undefined, base, ...opts})
  const offline = await load()
  assert.equal(offline.bars.length, 0)
  assert.equal(offline.quote, null)
  assert.equal(offline.news.length, 0)
  assert.ok(requests.includes(base + 'data/iex.json'))
  assert.ok(requests.includes(base + 'data/daily.csv'))
  assert.ok(requests.includes('https://disketr.github.io/tidal-macro/store/news.json'))
  mode = 'ready'
  const good = await load()
  assert.equal(good.news.length, 1)
  assert.equal(good.news[0].url, article.url)
  assert.equal(good.news[0].knownAt, published)
  assert.equal(good.news[0].tone, 'positive')
  assert.equal(good.quote.knownAt, published)
  assert.equal(good.quote.time, trade.eventTime)
  assert.equal(good.quote.stale, false)
  assert.equal(good.quote.session, 'regular')
  assert.equal(good.bench.SOXX.at(-1).value, 221.25)
  assert.equal(good.bench.US10.at(-1).value, 4.9 / 100)
  assert.notEqual(good.bench.SOX.at(-1).value, good.bench.SOXX.at(-1).value)
  assert.equal(good.bars.at(-1).date, prior)
  assert.equal((await load({asOf:'2024-07-03T16:12:00Z'})).quote.stale, true)
  trade.feed = 'sip'
  assert.equal((await load()).quote, null)
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(load({signal: controller.signal}), {name: 'AbortError'})
  assert.equal(accessed, false)
}

async function testPublic() {
  daily()
  news()
  await browser()
}
module.exports = testPublic
if (require.main === module) testPublic().then(() => console.log('Sessions public adapters OK'))
