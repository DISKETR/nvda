/* Preview only. The production module never loads these scenarios. */
const opportunityPreview = (() => {
  'use strict'
  const ny = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23'
  })
  function context(datasetId, asOf, mode, phase) {
    return {
      sessionDate: ny.format(Date.parse(asOf)).slice(0, 10), asOf, phase,
      bars: [], bench: {}, quote: null, news: [], inputs: {}, config: {datasetId, mode, events: []}
    }
  }

  // Ask the existing calendar whether the exchange closed at 13:00 or 16:00 ET.
  function closeAt(date) {
    const noon = Date.parse(date + 'T12:00:00Z')
    const early = noon + (13 - Number(ny.format(noon).slice(-2))) * 3600000
    const ms = TidalMarket.lastClose(early) === date ? early : early + 3 * 3600000
    if (TidalMarket.lastClose(ms) !== date) throw Error('日线含非交易日或超出已核日历。')
    return ms
  }
  async function real() {
    const now = Date.now()
    try {
      const expected = TidalMarket.lastClose(now)
      if (!expected) throw Error('当前日期超出已核交易日历。')
      const response = await fetch('../../data/daily.csv', {credentials: 'omit', cache: 'no-store', redirect: 'error'})
      if (!response.ok) throw Error('日线文件读取失败。')
      const {data, peers} = parseDailyCsv(await response.text(), expected)
      const last = data.at(-1)[0], source = 'Yahoo Finance · daily.csv'
      const ctx = context('preview-public', new Date(closeAt(last)).toISOString(), 'manual', 'post')
      ctx.bench = {SOX: [], IXIC: []}
      let gap = false
      data.forEach(([date, open, close, low, high, volume], i) => {
        const ms = closeAt(date), knownAt = new Date(ms).toISOString()
        if (i && TidalMarket.lastClose(ms - 1) !== data[i - 1][0]) gap = true
        ctx.bars.push({date, open, close, low, high, volume, knownAt, source})
        for (const symbol of ['SOX', 'IXIC']) ctx.bench[symbol].push({date, value: peers[symbol][i], knownAt, source})
      })
      const warnings = (gap ? '交易日缺行，未补值。' : '') + (last !== expected ? '最新应为 ' + expected + '，仅供历史回看。' : '')
      return {ctx, note: source + ' · ' + last + ' 收盘 $' + ctx.bars.at(-1).close.toFixed(2) +
        '，研究假设为交易所收盘时已知。' + warnings + '独立预览未接入形态模块，不从日线推断交易。'}
    } catch (error) {
      const ctx = context('preview-unavailable', new Date(now).toISOString(), 'manual', 'post')
      return {ctx, note: '真实数据不可用。' + error.message + ' 请通过本地 HTTP 服务核对日线。'}
    }
  }

  const date = d => '2025-01-' + d
  const time = (d, hour = '21:00') => date(d) + 'T' + hour + ':00Z'
  function empty() {
    return {ctx: context('demo-empty-v1', time(22, '16:00'), 'paper', 'intra'), note: '合成测试 · 无形态输入、报价或历史记录。'}
  }
  function synthetic() {
    const ctx = context('demo-v1', time(22, '16:00'), 'paper', 'intra')
    const events = ctx.config.events
    function add(setupId, type, at, payload) {
      events.push({eventId: setupId + '-' + type, setupId, type, at, payload})
    }
    function plan(setupId, patternId, created, expires, trigger, stop, target) {
      const side = patternId.endsWith('_long') ? 'long' : 'short'
      const setup = {setupId, patternId, side, createdAt: time(created), trigger, stop, target,
        expiresOn: date(expires), ruleVersion: 'v1.0', regime: '中性', driver: '同步'}
      add(setupId, 'CANDIDATE', setup.createdAt, {setup})
      return setup
    }
    function trigger(id, d, reason, up) {
      add(id, 'TRIGGERED', time(d), {reason, regime: up ? '偏多' : '偏空', driver: up ? '个股领先' : '个股落后'})
    }
    function trade(id, type, at, reason, price, qty, fees) {
      add(id, type, at, {reason, price, qty, fees, mode: 'paper'})
    }

    plan('RL-020', 'rally_short', 13, 14, 98, 101, 92)
    plan('BR-021', 'breakout_long', 14, 17, 100, 97, 106)
    plan('PB-022', 'pullback_long', 14, 17, 99, 96, 105)
    add('RL-020', 'EXPIRED', time(15, '14:30'), {reason: '有效期内未出现反弹信号'})
    trigger('BR-021', 15, '放量收盘 101，突破区间上沿 100', true)
    add('PB-022', 'INVALIDATED', time(15), {reason: '回调形态失效，未参与'})
    plan('RS-023', 'good_news_reversal_short', 15, 21, 104, 107, 98)
    trade('BR-021', 'FILLED', time(16, '14:30'), '次日开盘成交', 102, 1, 0)
    trade('BR-021', 'EXITED', time(16), '日内最高 107、最低 96，按先止损模拟', 97, 1, 0)
    trigger('RS-023', 16, '利好后冲高回落，收盘跌回触发位下方', false)
    plan('BD-024', 'breakdown_short', 16, 22, 97, 100, 91)
    trade('RS-023', 'FILLED', time(17, '14:30'), '次日开盘做空', 103.5, 4, 0.5)
    trade('RS-023', 'EXITED', time(17, '19:35'), '触及目标，全额退出', 98, 4, 0.5)
    trigger('BD-024', 17, '收盘跌破区间下沿', false)
    plan('BR-027', 'breakout_long', 17, 24, 100, 97, 106)
    trade('BD-024', 'FILLED', time(21, '14:30'), '开盘跌破支撑', 95.5, 3, 0.3)
    plan('PB-025', 'pullback_long', 21, 24, 103, 99, 111)
    trigger('BR-027', 21, '放量收复 100，等待登记成交', true)

    ctx.quote = {price: 101.8, knownAt: ctx.asOf, source: '合成测试', session: 'regular', stale: false}
    ctx.inputs.patterns = {
      version: 1, asOf: ctx.asOf, sessionDate: ctx.sessionDate, phase: ctx.phase, status: 'ok', reasons: [], warnings: [],
      data: {
        setups: events.filter(e => e.type === 'CANDIDATE' && ['PB-025','BR-027'].includes(e.setupId)).map(e => e.payload.setup),
        events: events.slice(-2)
      }
    }
    return {ctx, note: '合成测试 · 固定时点报价 $101.80，登记仅用于演示。'}
  }
  function broken() {
    const {ctx} = synthetic()
    ctx.config.datasetId = 'demo-conflict-v1'
    const last = ctx.inputs.patterns.data.events.at(-1)
    ctx.inputs.patterns.data.events = [{...last, payload: {...last.payload, reason: '与已记录的触发原因不同'}}]
    return {ctx, note: '合成测试 · 同一事件编号出现两种内容，应拒绝冲突并保留原始记录。'}
  }
  return {real, synthetic, empty, broken}
})()
