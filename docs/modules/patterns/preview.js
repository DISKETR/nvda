;(function () {
  'use strict'
  const patterns = globalThis.NVDAResearch.patterns
  const scenario = document.getElementById('scenario')
  const notice = document.getElementById('notice')
  const scan = document.getElementById('scan')
  const snapshot = document.getElementById('snapshot')
  let request, cleanup

  function emptyContext(sessionDate) {
    return {
      sessionDate, phase: 'post', asOf: sessionDate + 'T21:15:00Z',
      bars: [], bench: {}, news: [], quote: null, inputs: {}, config: {}
    }
  }

  async function readDaily(signal) {
    if (location.protocol === 'file:') {
      throw Error('直接打开时可选合成测试。读取同步日线请从工作树运行 python3 -m http.server 8313 --bind 127.0.0.1 --directory docs 并打开 http://127.0.0.1:8313/modules/patterns/preview.html')
    }
    const response = await fetch('../../data/daily.csv', { signal, credentials: 'omit', cache: 'no-cache' })
    if (!response.ok) throw Error('日线请求失败，HTTP ' + response.status)
    const latest = TidalMarket.lastClose(Date.now())
    const { data, peers } = parseDailyCsv(await response.text(), latest)
    const date = data.at(-1)[0]
    const ctx = emptyContext(date)
    const source = 'Yahoo Finance · daily.csv'
    // The CSV contains session dates only. Never assign publication times to its event column.
    ctx.bars = data.map(([date, open, close, low, high, volume]) =>
      ({ date, open, close, low, high, volume, source, knownAt: null }))
    for (const key of ['SOX', 'IXIC']) {
      ctx.bench[key] = data.map(([date], i) => ({ date, value: peers[key][i], knownAt: null, source }))
    }
    const freshness = !latest ? '日历范围外，时效待核。' :
      date < latest ? '未更新至 ' + latest + '，仅供回看。' : ''
    return { ctx, note: '真实日线 · ' + date + ' · NVDA / SOX / IXIC · ' + data.length +
      ' 个交易日。' + freshness + '独立预览未接入环境与强弱模块，不补录历史新闻。' }
  }

  async function checkSnapshot(signal) {
    snapshot.hidden = false
    snapshot.textContent = '正在核对潮汐公开行情与新闻…'
    const sources = await Promise.allSettled([
      TidalMarket.load({
        signal,
        fetchImpl: (url, options) => fetch(url === 'data/iex.json' ? '../../data/iex.json' : url, options)
      }),
      TidalNews.load({ signal })
    ])
    if (signal.aborted) return
    const quote = sources[0].value?.quote
    const wire = sources[1].value
    const price = quote
      ? [quote.source, quote.session, quote.time || quote.date, '$' + quote.price.toFixed(2), quote.stale ? '已过期' : ''].join(' ')
      : '暂无核验报价'
    const reports = wire?.ok
      ? wire.events.filter(e => !e.cached && !e.stale && e.direction !== 0).length + ' 条方向明确的有效新闻，核查于 ' + wire.checked
      : '暂无可核验新闻'
    snapshot.textContent = '潮汐当前快照（独立核对，不回填历史） · ' + price + ' · ' + reports
  }

  // Fixed synthetic sessions only, 2026-07-06 through 2026-08-11, all on EDT.
  function synthetic(scene) {
    const ctx = emptyContext('2026-08-10')
    const source = '合成测试'
    const addBar = (date, open, high, low, close, volume) => {
      const knownAt = date + 'T20:00:00Z'
      ctx.bars.push({ date, open, high, low, close, volume, knownAt, source })
      for (const [key, value] of [['SOX', 5000], ['IXIC', 18000]]) {
        ;(ctx.bench[key] ??= []).push({ date, value, source, knownAt })
      }
    }
    for (let t = Date.UTC(2026, 6, 6); t <= Date.UTC(2026, 7, 10); t += 86400000) {
      const day = new Date(t)
      if (day.getUTCDay() % 6 === 0) continue
      const date = day.toISOString().slice(0, 10)
      const width = date >= '2026-08-04' ? 1 : 3
      addBar(date, 99.5, 100 + width, 100 - width, 97.5 + ctx.bars.length / 10, 100000)
    }
    const policy = {
      pullback_long: 'allow', breakout_long: 'allow', bad_news_reversal_long: 'allow',
      rally_short: 'watch', breakdown_short: 'watch', good_news_reversal_short: 'watch'
    }
    function inputs() {
      const { sessionDate, phase, asOf, bars } = ctx
      const upstream = data => ({ version: 1, asOf, sessionDate, phase, status: 'ok', data, reasons: [], warnings: [] })
      const windows = {}
      for (const n of [1, 3, 5, 20]) {
        const nvda = bars.at(-1).close / bars.at(-1 - n).close - 1
        windows[n] = { nvda, sox: 0, ixic: 0, stockExcess: nvda, sectorExcess: 0 }
      }
      ctx.inputs = {
        regime: upstream({ state: 'range', previousState: 'range', since: '2026-07-06', metrics: {}, policy }),
        strength: upstream({ driver: 'stock', alignment: 'long', windows })
      }
    }
    inputs()
    if (scene === 'candidate') return ctx
    const previous = patterns.compute(ctx)
    ctx.config = { activeSetups: previous.data.setups, events: previous.data.events }
    ctx.sessionDate = '2026-08-11'
    if (scene === 'intra') {
      ctx.phase = 'intra'
      ctx.asOf = '2026-08-11T17:00:00Z'
      ctx.quote = { price: 100.95, session: 'regular', knownAt: ctx.asOf, source, stale: false }
    } else {
      ctx.asOf = '2026-08-11T20:15:00Z'
      addBar(ctx.sessionDate, 100, 102.5, scene === 'stop' ? 98 : 99.8, 102, scene === 'volume' ? 120000 : 160000)
    }
    inputs()
    return ctx
  }

  async function render(remount = false) {
    request?.abort()
    const { signal } = request = new AbortController()
    cleanup?.()
    cleanup = null
    snapshot.hidden = true
    const scene = scenario.value
    notice.removeAttribute('data-error')
    notice.removeAttribute('data-test')
    notice.textContent = '正在核对输入…'
    let ctx, note
    try {
      if (scene === 'daily' || scene === 'public') {
        ;({ ctx, note } = await readDaily(signal))
        if (signal.aborted) return
        if (scene === 'public') checkSnapshot(signal)
      } else if (scene === 'empty') {
        ctx = emptyContext('2026-08-10')
        note = '无数据 · 未提供日线、新闻或上游结果。'
      } else if (scene === 'error') {
        parseDailyCsv('date,close\n2026-08-10,100')
      } else {
        ctx = synthetic(scene)
        notice.setAttribute('data-test', '')
        note = '合成测试 · 平台放量突破 · 固定日线与上游输入，仅供检查规则。'
      }
    } catch (error) {
      if (signal.aborted) return
      notice.setAttribute('data-error', '')
      note = '数据不可用 · ' + error.message
      ctx = emptyContext(TidalMarket.lastClose(Date.now()) || '2026-08-10')
    }
    notice.textContent = (remount ? '已重新挂载 · ' : '') + note
    cleanup = patterns.mount(scan, ctx)
  }
  scenario.addEventListener('change', () => render())
  document.getElementById('reload').addEventListener('click', () => render(true))
  render()
})()
