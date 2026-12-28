;(function () {
  'use strict'
  const $ = id => document.getElementById(id)
  const scene = $('scene'), origin = $('origin'), error = $('problem'), extra = $('extra')
  const distribution = document.querySelector('.rg-distribution')
  const api = globalThis.NVDAResearch.regime
  const ny = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    hourCycle: 'h23', hour: '2-digit', minute: '2-digit'
  })
  let raw, cleanup, problem, request
  for (const [key, label] of Object.entries(regimeScenarios.labels)) {
    $('samples').append(new Option('合成测试 · ' + label, key))
  }

  function realContext(replay, now, optional) {
    const local = ny.format(now), today = local.slice(0, 10)
    const sessionDate = replay && raw ? raw.data.at(-1)[0] : today
    const done = TidalMarket.lastClose(now)
    const tradingDay = TidalMarket.lastClose(Date.parse(today + 'T23:00:00Z')) === today
    const phase = replay || !tradingDay || done === today ? 'post' : local.slice(-5) < '09:30' ? 'pre' : 'intra'
    const asOf = replay ? sessionDate + 'T23:00:00Z' : new Date(now).toISOString()
    const bench = {}
    for (const key of ['IXIC', 'SOX']) {
      bench[key] = (raw?.data ?? []).map(([date], i) => ({
        date, value: raw.peers[key][i], knownAt: null, source: 'daily.csv'
      }))
    }
    // Optional observations are visible only from the validated snapshot time.
    // Never import an IEX quote, SOXX or the snapshot's IXIC into the CSV series.
    if (optional && !replay) {
      for (const key of ['VIX', 'US10', 'AMD', 'TSM', 'MU']) {
        const proof = optional.proof[key]
        if (!proof || proof.stale) continue
        bench[key] = optional.benchmarks[key].map(([date, v]) => ({
          date, value: key === 'US10' ? v / 100 : v, knownAt: optional.asOf, source: proof.source
        }))
      }
    }
    return { sessionDate, phase, asOf, bench, bars: [], news: [], quote: null, inputs: {}, config: {} }
  }

  function stats(d) {
    distribution.hidden = !d?.total
    if (!d?.total) return
    $('period').textContent = d.from + ' 至 ' + d.to + ' · ' + d.total + ' 个交易日'
    $('switches').textContent = '已知状态切换 ' + d.switches + ' 次'
    $('segments').replaceChildren()
    $('counts').replaceChildren()
    const labels = { trend_up: '上涨', trend_down: '下跌', range: '震荡', panic: '恐慌', unknown: '数据不足' }
    for (const [key, count] of Object.entries(d.counts)) {
      const segment = document.createElement('span')
      segment.dataset.state = key
      if (count) {
        segment.style.flex = String(count)
        $('segments').append(segment)
      }
      const label = document.createElement('span')
      label.dataset.state = key
      label.textContent = labels[key] + ' ' + count + ' 日'
      $('counts').append(label)
    }
  }

  function refresh(optional) {
    const test = Object.hasOwn(regimeScenarios.labels, scene.value)
    const ctx = test ? regimeScenarios.make(scene.value) : realContext(scene.value === 'replay', Date.now(), optional)
    const result = api.compute(ctx)
    cleanup?.()
    cleanup = api.mount($('card'), { ...ctx, inputs: { regime: result } })
    stats(result.data.metrics.distribution)
    origin.dataset.test = String(test)
    origin.textContent = test ? '合成测试 · ' + regimeScenarios.labels[scene.value] + ' · 不含真实行情' :
      (raw ? 'daily.csv · ' + raw.data.length + ' 行 · IXIC 与 SOX 按美东收盘时已知（研究假设）' : '真实日线未载入')
    extra.hidden = !raw || scene.value !== 'real'
    $('file').hidden = test || (location.protocol !== 'file:' && !problem)
    error.hidden = test || !problem
    error.textContent = test ? '' : problem || ''
  }
  scene.addEventListener('change', () => {
    request?.abort()
    refresh()
  })

  // Optional network access is explicit and limited to the public market feed.
  extra.addEventListener('click', async () => {
    const ctrl = new AbortController()
    request = ctrl
    const timeout = setTimeout(() => ctrl.abort(), 15000)
    extra.disabled = true
    extra.textContent = '正在核验…'
    try {
      const response = await fetch(TidalMarket.sources.market, { signal: ctrl.signal, credentials: 'omit', redirect: 'error' })
      if (!response.ok || Number(response.headers.get('content-length')) > 12582912) throw Error()
      const market = await response.json()
      const optional = TidalMarket.parse({ market }, Date.now())
      const keys = ['VIX', 'US10', 'AMD', 'TSM', 'MU'].filter(k => optional.proof[k] && !optional.proof[k].stale)
      if (!keys.length) throw Error()
      if (!ctrl.signal.aborted) {
        refresh(optional)
        origin.textContent += ' · 已补充 ' + keys.join('、')
      }
    } catch {
      if (scene.value === 'real') {
        refresh()
        error.hidden = false
        error.textContent = '潮汐补充数据未取得或已过期，保留 CSV 判断。'
      }
    } finally {
      clearTimeout(timeout)
      extra.disabled = false
      extra.textContent = '补充潮汐公开数据'
    }
  })

  async function load(file) {
    try {
      let text
      if (file) text = await file.text()
      else {
        if (location.protocol === 'file:') throw Error('请在此选择 docs/data/daily.csv，或切换到合成测试。')
        const response = await fetch('../../data/daily.csv', { credentials: 'omit', redirect: 'error', cache: 'no-store' })
        if (!response.ok) throw Error('daily.csv 加载失败，HTTP ' + response.status)
        text = await response.text()
      }
      raw = parseDailyCsv(text, TidalMarket.lastClose(Date.now()))
      problem = null
    } catch (err) {
      raw = null
      problem = '真实日线不可用。' + err.message
    }
    refresh()
  }
  $('file').addEventListener('change', event => {
    if (event.target.files[0]) load(event.target.files[0])
  })
  load()
})()
