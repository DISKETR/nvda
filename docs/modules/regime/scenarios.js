// Preview only. No synthetic data is loaded by the production module.
const regimeScenarios = (() => {
  'use strict'
  const labels = Object.freeze({
    up: '单边上涨', down: '阴跌', range: '横盘震荡', panic: '连续急跌',
    recovery: '急跌后修复', whipsaw: '阈值反复', missing: '缺少 VIX',
    mismatch: 'SOX 落后一天', warmup: '预热不足', intra: '盘中快照', empty: '无数据'
  })
  const sessionDate = '2026-12-23'
  const source = '合成测试'

  function sessions(count) {
    const dates = []
    // 22:00 UTC is after the regular close in both EST and EDT.
    for (let t = Date.parse(sessionDate + 'T22:00:00Z'); dates.length < count; t -= 86400000) {
      const date = new Date(t).toISOString().slice(0, 10)
      const last = TidalMarket.lastClose(t)
      if (!last) throw Error('合成测试日期超出交易日历')
      if (last === date) dates.push(date)
    }
    return dates.reverse()
  }

  function make(key) {
    if (!Object.hasOwn(labels, key)) throw Error('未知合成测试场景')
    const intra = key === 'intra'
    const asOf = sessionDate + (intra ? 'T16:30:00Z' : 'T22:00:00Z')
    const ctx = { sessionDate, phase: intra ? 'intra' : 'post', asOf, bars: [], bench: {},
      news: [], quote: null, inputs: {}, config: {} }
    if (key === 'empty') return ctx

    const dates = sessions(key === 'warmup' ? 32 : 90)
    const series = fn => dates.map((date, i) => ({
      date, value: fn(i), knownAt: date + 'T21:15:00Z', source
    }))
    const prices = dates.map((_, i) => {
      if (key === 'down') return 26500 * 0.998 ** i
      if (key === 'range') return 23000 + 180 * Math.sin(i * Math.PI / 5)
      // Alternate around the MA20 slope threshold without two confirming closes.
      if (key === 'whipsaw') return 22000 * (1 + 0.000303 * i + (i < 70 ? 0 : i % 2 ? 0.0016 : -0.0016))
      return 20000 * 1.0025 ** i
    })
    const shock = key === 'panic' || key === 'recovery'
    const start = dates.length - (key === 'recovery' ? 8 : 2)
    if (shock) {
      // After two deep losses, six quiet closes give two full calm five-day windows.
      for (let i = start; i < dates.length; i++) {
        prices[i] = prices[i - 1] * (i === start ? 0.955 : i === start + 1 ? 0.962 : 1.004)
      }
    }
    if (intra) {
      // This deliberately impossible-to-know final close must not enter the snapshot.
      prices[prices.length - 1] *= 0.75
      ctx.quote = { price: 120, session: 'intra', knownAt: asOf, source, stale: true }
    }
    ctx.bench.IXIC = series(i => prices[i])
    ctx.bench.SOX = series(i => prices[i] * 0.36)
    if (key === 'mismatch') ctx.bench.SOX.pop()
    if (key !== 'missing') ctx.bench.VIX = series(i => shock && i >= start ? 37 - (i - start) * 2 : 16)
    ctx.bench.US10 = series(() => 0.043)
    return ctx
  }
  return Object.freeze({ labels, make })
})()
