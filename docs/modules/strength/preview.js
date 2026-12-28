;(function () {
  'use strict'

  const get = id => document.getElementById(id)
  const scenario = get('scenario'), refresh = get('refresh'), notice = get('notice')
  const local = location.protocol === 'file:'
  const clock = new Intl.DateTimeFormat('sv-SE', {timeZone: 'America/New_York',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'})
  const api = globalThis.NVDAResearch.strength
  let cleanup, request, daily, snapshot

  function real(now) {
    const stamp = clock.format(now), sessionDate = stamp.slice(0, 10)
    const phase = TidalMarket.lastClose(now) === sessionDate ? 'post' : stamp.slice(-5) < '09:30' ? 'pre' : 'intra'
    const ctx = {sessionDate, asOf: new Date(now).toISOString(), phase,
      bars: [], bench: {}, config: {}, quote: null, news: [], inputs: {}}
    if (!daily) return ctx
    const source = local ? '本地 CSV' : 'Yahoo Finance · daily.csv'
    ctx.bars = daily.data.map(([date, open, close, low, high, volume]) =>
      ({date, open, close, low, high, volume, knownAt: null, source}))
    for (const k of ['SOX', 'IXIC'])
      ctx.bench[k] = ctx.bars.map(({date}, i) => ({date, value: daily.peers[k][i], knownAt: null, source}))
    for (const k of ['SOXX', 'AMD', 'TSM', 'MU']) {
      const proof = snapshot?.proof[k]
      if (proof) ctx.bench[k] = snapshot.benchmarks[k].map(([date, value]) =>
        ({date, value, knownAt: proof.retrievedAt, source: proof.source, stale: proof.stale}))
    }
    return ctx
  }

  function synthetic(key) {
    const moves = {
      lag: [1.86, 9.10, 1], market: [4, 4, 4], stock: [6, -2, -1], weak: [-6, 2, 1],
      sector: [6, 6.1, -1], resist: [-2, -6, -4], conflict: [5, 0, 0], flat: [0, 0, 0]
    }
    const sessionDate = '2026-12-24'
    const ctx = {sessionDate, asOf: sessionDate + 'T19:00:00Z', phase: 'post', bars: [], bench: {},
      config: {}, inputs: {}, news: [], quote: null}
    if (key === 'empty') return ctx
    if (key === 'error') return {...ctx, asOf: 'invalid'}
    const days = [sessionDate]
    while (days.length < 21) days.unshift(TidalMarket.lastClose(Date.parse(days[0] + 'T06:00:00Z')))
    const changes = (moves[key] || moves.lag).concat([7.1, 4.9, 2.63, 3.01])
    const keys = ['NVDA', 'SOX', 'IXIC', 'SOXX', 'AMD', 'TSM', 'MU']
    days.forEach((date, i) => {
      if (key === 'stale' && i === 20) return
      const row = {date, source: '合成测试', knownAt: date + 'T22:00:00Z'}
      if (date === sessionDate) row.knownAt = date + 'T18:00:00Z'
      keys.forEach((k, j) => {
        if (key === 'gap' && i === 18 && k === 'SOX') return
        const path = i <= 15 ? 0 : [0.19, 0.51, 0.45, key === 'lag' ? 0 : 0.82, 1][i - 16]
        const value = key === 'conflict' && !j && i >= 17 && i < 20 ? 110 : 100 + changes[j] * path
        if (!j) ctx.bars.push({...row, open: value, high: value, low: value, close: value, volume: 10000})
        else (ctx.bench[k] ??= []).push({...row, value})
      })
    })
    return ctx
  }

  function show(ctx) {
    cleanup?.()
    const result = api.compute(ctx)
    cleanup = api.mount(get('strength'), {...ctx, inputs: {strength: result}})
  }

  async function load(includePeers = false) {
    request?.abort()
    const controller = request = new AbortController()
    const {signal} = controller
    const key = scenario.value
    refresh.hidden = key !== 'real'
    refresh.disabled = true
    get('picker').hidden = !local || key !== 'real'
    notice.textContent = ''
    if (key !== 'real') {
      notice.textContent = '合成测试 · 固定虚构价格，仅用于核对计算与缺测行为。'
      show(synthetic(key))
      return
    }
    if (local && !get('file').files.length) {
      notice.textContent = '直接打开时请用上方文件选择器载入日线，或通过本地 HTTP 预览。'
      show(real(Date.now()))
      return
    }
    const timer = setTimeout(() => controller.abort(), 15000)
    try {
      if (!daily) {
        cleanup?.()
        notice.textContent = '正在核验日线…'
        const response = local ? get('file').files[0] :
          await fetch('../../data/daily.csv', {signal, credentials: 'omit', cache: 'no-cache'})
        if (!local && !response.ok) throw Error('日线读取失败。')
        const text = await response.text()
        if (request !== controller) return
        daily = parseDailyCsv(text, TidalMarket.lastClose(Date.now()))
      }
      notice.textContent = ''
      if (includePeers) {
        snapshot = null
        notice.textContent = '正在核对潮汐公开同业日线…'
        const response = await fetch(TidalMarket.sources.market, {signal, credentials: 'omit', redirect: 'error'})
        if (!response.ok || Number(response.headers.get('content-length')) > 12582912) throw Error()
        const data = await response.json()
        if (request !== controller) return
        snapshot = TidalMarket.parse({market: data})
        const missing = ['SOXX', 'AMD', 'TSM', 'MU'].filter(k => !snapshot.proof[k])
        notice.textContent = missing.length ? '同业来源未通过校验 · ' + missing.join('、') : ''
      }
    } catch (error) {
      if (request !== controller) return
      notice.textContent = includePeers ? '同业快照暂不可用，主表继续使用同步日线。' :
        '无法读取同步日线，未填充样例。' + error.message
    } finally {
      clearTimeout(timer)
      if (request === controller) {
        refresh.disabled = false
        refresh.textContent = daily ? '加载同业' : '重试日线'
        show(real(Date.now()))
      }
    }
  }
  get('file').onchange = () => { daily = snapshot = null; load() }
  scenario.onchange = () => load()
  refresh.onclick = () => load(!!daily)
  load()
})()
