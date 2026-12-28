// The page and the collector share a single public input boundary. No local
// imports, preferences, opportunity book or journal are consulted here.
;(function (root) {
  'use strict'
  const node = typeof module === 'object' && module.exports
  const sessions = () => node ? require('./index.js') : root.NVDAResearch.sessions
  const optional = ['SOXX', 'VIX', 'US10', 'AMD', 'TSM', 'MU']
  const iso = t => new Date(t).toISOString()
  const time = stamp => typeof stamp === 'string' && /Z$/.test(stamp) ? Date.parse(stamp) : NaN
  const day = 86400000
  let adapters

  function sources() {
    if (!node) return { parseDailyCsv, buildDailyBias, loadTidalMarket, TidalNews, TidalMarket }
    if (adapters) return adapters
    // The legacy scripts are classic scripts, not CommonJS. Evaluate only
    // these checked-in files in an isolated context without browser storage.
    const { readFileSync } = require('node:fs')
    const { resolve } = require('node:path')
    const scripts = ['../../assets/import.js', 'bias-env.js', '../../assets/bias.js', '../../assets/news-adapter.js']
    const source = scripts.map(file => readFileSync(resolve(__dirname, file), 'utf8')).join('\n')
    const legacy = require('node:vm').runInNewContext(
      source + '\n;({parseDailyCsv, buildDailyBias, customSeries, TidalNews})',
      { URL, AbortController, setTimeout, clearTimeout, fetch: (...args) => fetch(...args) }
    )
    adapters = { ...legacy, ...require('../../assets/market-adapter.js') }
    return adapters
  }

  // Same row order and empty event list as the site's public closing model.
  function bias(bars, bench) {
    if (!bars.length) return null
    const peers = {}
    for (const key of ['SOX', 'IXIC']) {
      const rows = bench?.[key]
      if (!rows || rows.length !== bars.length ||
          bars.some((b, i) => rows[i]?.date !== b.date || !(rows[i].value > 0))) return null
      peers[key] = rows.map(row => row.value)
    }
    const data = bars.map(b => [b.date, b.open, b.close, b.low, b.high, b.volume])
    return sources().buildDailyBias({ data, peers, events: [], public: true }, data.length - 1)
  }

  function daily(csv, end, warnings) {
    if (typeof csv !== 'string' || !csv || csv.length > 200000) throw Error('daily.csv')
    const { closeAt, lastClose } = sessions()
    const read = lines => sources().parseDailyCsv(lines.join('\n'), end)
    // Exclude still-open and future rows before parsing any prices/volume.
    const dateOf = line => /^\s*"?(\d{4}-\d\d-\d\d)"?\s*,/.exec(line)?.[1]
    const lines = csv.trimEnd().split(/\r\n?|\n/).filter(line => !(dateOf(line) > end))
    let raw
    try { raw = read(lines) }
    catch (error) {
      // A single pending final settlement must not erase a valid prior day.
      if (dateOf(lines.at(-1)) !== end || dateOf(lines.at(-2)) === end) throw error
      raw = read(lines.slice(0, -1))
      warnings.push(end + ' 末行量价或指数未通过核验，暂用前一收盘。')
    }
    if (raw.events.length) throw Error('unexpected events')
    const result = { bars: [], SOX: [], IXIC: [] }
    let gap
    for (const [i, [date, open, close, low, high, volume]] of raw.data.entries()) {
      const knownAt = closeAt(date)
      if (!knownAt) throw Error('calendar')
      if (i && lastClose(iso(time(knownAt) - 1)) !== raw.data[i - 1][0]) {
        gap = date
      }
      const row = { date, knownAt, assumedAtClose: true }
      result.bars.push({ ...row, open, close, low, high, volume, unit: 'USD', volumeUnit: '股',
        source: 'Yahoo Finance · NVDA' })
      for (const key of ['SOX', 'IXIC']) {
        result[key].push({ ...row, value: raw.peers[key][i], unit: '点', source: 'Yahoo Finance · ^' + key })
      }
    }
    if (gap) warnings.push('同步日线缺行，' + gap + ' 之前的区间不可连续比较。')
    const tail = result.bars.at(-1).date
    if (tail !== end) warnings.push('日线仅至 ' + tail + '，尚缺 ' + end + ' 同步收盘。')
    warnings.push('历史日线仅有日期，研究时假设交易所收盘即已知，最早在下一可交易时点成交。')
    return result
  }

  function references(market, bench, end, now, warnings) {
    const missing = [], stale = []
    for (const key of optional) {
      const proof = market?.proof?.[key], knownAt = market?.asOf
      if (time(proof?.retrievedAt) <= time(knownAt) && time(knownAt) <= now) {
        for (const [date, v] of market.benchmarks[key]) {
          if (date > end || date > proof.date || !Number.isFinite(v)) continue
          const unit = key === 'VIX' ? '点' : key === 'US10' ? '小数' : 'USD'
          bench[key].push({ date, value: key === 'US10' ? v / 100 : v, unit, knownAt,
            source: proof.source, retrievedAt: proof.retrievedAt, stale: proof.stale })
        }
      }
      if (!bench[key].length) missing.push(key)
      else if (proof.stale) stale.push(key)
    }
    if (missing.length) warnings.push(missing.join('、') + ' 缺少可核验的参考数据。')
    if (stale.length) warnings.push(stale.join('、') + ' 来源较早，仅供对照。')
  }

  function trade(q, date, phase, now, warnings) {
    if (q?.symbol !== 'NVDA' || !['Alpaca · IEX', 'Alpaca · IEX（备份）'].includes(q.source)) return null
    const session = ({ 盘前: 'pre', 盘中: 'regular', 盘后: 'post' })[q.session]
    const knownAt = q.publishedAt ?? iso(now)
    if (!session || !Number.isFinite(q.price) || q.price <= 0 ||
        !(time(q.time) <= time(knownAt) && time(knownAt) <= now)) return null
    const observed = sessions().plan(q.time)
    const stale = q.stale !== false || q.date !== date || now - time(q.time) >= 900000 ||
      observed.sessionDate !== date || observed.phase !== phase ||
      (phase === 'pre' && time(q.time) < time(observed.openAt) - 330 * 60000) ||
      session !== (phase === 'intra' ? 'regular' : phase)
    if (stale) warnings.push('IEX 报价已过期或时段不符，不作当前判断。')
    return { price: q.price, date: q.date, time: q.time, session, unit: 'USD', knownAt,
      source: q.source, stale }
  }

  function evidence(feed, previous, now, priorNews, warnings) {
    if (!feed?.ok || !(time(feed.checked) <= now)) {
      warnings.push('潮汐新闻快照未通过来源或采集时点核验。')
      return []
    }
    if (feed.activeCount < feed.sourceCount) warnings.push('部分新闻源未更新或已超过 24 小时，报道可能有遗漏。')
    const prior = new Map((priorNews || []).map(e => [e.id, e]))
    const events = []
    for (const e of feed.events) {
      const published = time(e.iso), checked = time(feed.checked)
      if (e.cached || e.stale || !(published <= time(e.updated) && time(e.updated) <= checked) ||
          now - time(e.updated) > day) continue
      const id = e.url.replace(/\/$/, '')
      const tone = e.direction === 1 ? 'positive' : e.direction === -1 ? 'negative'
        : e.topic === 'mixed' ? 'mixed' : 'unknown'
      // A late story cannot be backdated to its headline. Retain the first
      // observed public batch only for the exact same piece of evidence.
      const old = prior.get(id)
      const knownAt = old && old.publishedAt === e.iso && old.source === e.source &&
        old.title === e.title && old.tone === tone && old.topic === e.topic &&
        published <= time(old.knownAt) && time(old.knownAt) <= checked ? old.knownAt : feed.checked
      if (published <= previous && time(knownAt) > previous) continue
      events.push({ id, tone, source: e.source, topic: e.topic, title: e.title, url: e.url,
        knownAt, publishedAt: e.iso, updated: e.updated })
    }
    if (feed.events.length !== events.length) warnings.push('新闻已排除缓存、过期、时间不明或跨收盘补录的旧闻。')
    if (events.length && events.every(e => e.tone === 'unknown')) warnings.push('新闻影响均待核实，暂不提供方向依据。')
    return events
  }

  // market/news here are outputs of the existing allowlisting adapters,
  // never upstream JSON bodies. Keep ancillary series separate from SOX/IXIC.
  function buildContext({ asOf, sessionDate, phase, csv, market, news, config = {} }) {
    const { closeAt, lastClose, plan } = sessions()
    const { priorNews, ...settings } = config
    const warnings = [...(settings.warnings || [])]
    const bench = Object.fromEntries(['SOX', 'IXIC', ...optional].map(key => [key, []]))
    const ctx = { sessionDate, phase, asOf, bars: [], bench, news: [], quote: null, inputs: {},
      config: { ...settings, warnings } }
    const now = time(asOf)
    const clock = plan(asOf)
    if (!clock.lastClose || clock.sessionDate !== sessionDate) {
      warnings.push('交易日或采集时点无法核验，暂停更新。')
      return ctx
    }
    const previous = clock.trading ? lastClose(iso(time(clock.closeAt) - 1)) : clock.lastClose
    // During a holiday the common history and the manual backtest stay
    // available. No fresh phase, trade, or live news is inferred.
    const end = phase === 'post' ? clock.lastClose : previous
    if (!end) {
      warnings.push('缺少上一交易日历。')
      return ctx
    }
    try {
      const raw = daily(csv, end, warnings)
      ctx.bars = raw.bars
      bench.SOX = raw.SOX
      bench.IXIC = raw.IXIC
    } catch {
      warnings.push('同步日线不可用，需核对 NVDA 量价与同日 SOX、IXIC。')
    }
    references(market, bench, end, now, warnings)
    if (!clock.trading || phase !== clock.phase) {
      warnings.push(clock.trading ? '采集已跨时段，仅展示已确认日线。' : '当前休市，保留最近已确认日线供回看。')
      return ctx
    }
    ctx.quote = trade(market?.quote, sessionDate, phase, now, warnings)
    ctx.news = evidence(news, time(closeAt(previous)), now, priorNews, warnings)
    return ctx
  }

  async function local(name, base, options) {
    if (node) {
      const path = require('node:path').resolve(__dirname, '../../data', name)
      return new Response(await require('node:fs/promises').readFile(path, { signal: options.signal }))
    }
    const url = new URL('data/' + name, base)
    if (url.origin !== root.location.origin) throw Error('origin')
    return fetch(url.href, options)
  }

  async function loadCsv(base, signal) {
    const controller = new AbortController()
    const stop = () => controller.abort()
    const timeout = setTimeout(stop, 12000)
    signal?.addEventListener('abort', stop, { once: true })
    try {
      const response = await local('daily.csv', base, {
        signal: controller.signal, credentials: 'omit', cache: 'no-cache', redirect: 'error', referrerPolicy: 'no-referrer'
      })
      if (!response.ok || Number(response.headers.get('Content-Length')) > 200000) throw Error('daily.csv')
      return await response.text()
    } finally {
      clearTimeout(timeout)
      signal?.removeEventListener('abort', stop)
    }
  }

  async function loadContext(options) {
    const { base, signal, asOf } = options
    if (!sessions().lastClose(asOf)) return buildContext(options)
    signal?.throwIfAborted()
    const { loadTidalMarket, TidalNews, TidalMarket: { sources: endpoints } } = sources()
    // The market adapter preserves the trade timestamp but only its backup
    // exposes the publication clock. Keep that clock for the verified direct
    // selection too. Never consume an unvalidated trade from the raw response.
    const published = new Map()
    async function fetchImpl(url, opts) {
      if (url === 'data/iex.json') return local('iex.json', base, opts)
      const response = await fetch(url, opts)
      const source = url.split('?')[0]
      if (![endpoints.board, endpoints.detail].includes(source)) return response
      return { ok: response.ok, headers: response.headers, async json() {
        const data = await response.json()
        const row = source === endpoints.board ? data?.rows?.NVDA : data
        published.set(source, row?.generatedAt)
        return data
      } }
    }
    const [csv, market, news] = await Promise.allSettled([
      options.csv ?? loadCsv(base, signal),
      loadTidalMarket({ signal, now: time(asOf), fetchImpl }), TidalNews.load({ signal })
    ])
    signal?.throwIfAborted()
    let checked = market.value
    const q = checked?.quote
    if (q && !q.backup && published.has(q.url)) {
      checked = { ...checked, quote: { ...q, publishedAt: published.get(q.url) } }
    }
    return buildContext({ ...options, csv: csv.value, market: checked, news: news.value })
  }

  const api = { loadContext, buildContext, bias }
  if (node) module.exports = { ...api, customSeries: (...args) => sources().customSeries(...args) }
  else Object.assign(root.NVDAResearch.sessions, api)
})(globalThis)
