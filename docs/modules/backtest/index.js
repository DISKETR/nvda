;(function () {
  'use strict'

  const defaults = Object.freeze({
    initialCapital: 10000, riskFraction: 0.01, maxPositionFraction: 0.25, minShares: 1,
    feeBps: 1, slippageBps: 5, borrowRate: 0.03, maxHoldDays: 5, warmup: 0, splitDate: null
  })
  const patterns = {
    pullback_long: '回踩做多', breakout_long: '突破做多', bad_news_reversal_long: '利空反转',
    rally_short: '反弹做空', breakdown_short: '跌破做空', good_news_reversal_short: '利好反转'
  }
  const regimes = {trend_up: '上升趋势', trend_down: '下降趋势', range: '震荡', panic: '恐慌', unknown: '未知'}
  const sides = {long: '做多', short: '做空'}
  const drivers = {stock: '个股', sector: '板块', market: '大盘', mixed: '混合', unknown: '未知'}
  const smallSample = 30
  const dayMs = 86400000
  const positive = n => Number.isFinite(n) && n > 0
  const list = value => Array.isArray(value) ? value : []
  const validDate = d => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) &&
    Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d
  const validUTC = t => typeof t === 'string' && /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?Z$/.test(t) &&
    validDate(t.slice(0, 10))
  const instant = t => t.slice(0, 19) + t.slice(20, -1).padEnd(9, '0')
  const visible = (at, limit) => validUTC(at) && instant(at) <= instant(limit)

  function parameters(options = {}) {
    const p = Object.fromEntries(Object.keys(defaults).map(k => [k, options[k] ?? defaults[k]]))
    if (!positive(p.initialCapital) || p.initialCapital > 1e12 ||
        ![p.riskFraction, p.maxPositionFraction].every(v => Number.isFinite(v) && v >= 0 && v <= 1) ||
        ![p.minShares, p.maxHoldDays].every(v => Number.isSafeInteger(v) && v >= 1) ||
        !Number.isSafeInteger(p.warmup) || p.warmup < 0 ||
        ![p.feeBps, p.slippageBps].every(v => Number.isFinite(v) && v >= 0 && v < 10000) ||
        !Number.isFinite(p.borrowRate) || p.borrowRate < 0 || p.borrowRate > 10 ||
        (p.splitDate !== null && !validDate(p.splitDate))) {
      throw new RangeError('请检查资金、仓位、成本、持有天数和样本外首日。')
    }
    return Object.freeze(p)
  }

  // Reuse the desk's exchange calendar, including half days. Never consult the
  // wall clock during a replay. Cache only inside this run.
  function calendar() {
    const market = typeof TidalMarket !== 'undefined' ? TidalMarket :
      typeof module === 'object' && typeof require === 'function' ? require('../../assets/market-adapter.js').TidalMarket : null
    if (!market?.lastClose) throw Error('缺少交易日历，请加载 market-adapter.js。')
    const hours = new Intl.DateTimeFormat('en-US', {timeZone: 'America/New_York', hour: '2-digit', hourCycle: 'h23'})
    const cache = new Map()
    return date => {
      if (!validDate(date)) return null
      if (cache.has(date)) return cache.get(date)
      const noon = Date.parse(date + 'T12:00:00Z')
      const et = hour => noon + (hour - Number(hours.format(noon))) * 3600000
      const early = market.lastClose(et(13)) === date
      const value = early || market.lastClose(et(16)) === date ? {
        date, openAt: new Date(et(9.5)).toISOString(), asOf: new Date(et(early ? 13 : 16)).toISOString(),
        previous: market.lastClose(noon)
      } : null
      cache.set(date, value)
      return value
    }
  }

  // Input is the return value of the existing parseDailyCsv, not CSV field order.
  function fromDaily(raw) {
    const session = calendar()
    const bars = [], bench = {SOX: [], IXIC: []}
    for (const [i, [date, open, close, low, high, volume]] of list(raw?.data).entries()) {
      const knownAt = session(date)?.asOf
      if (!knownAt) throw Error('交易日历无法核验 ' + date)
      bars.push({date, open, high, low, close, volume, knownAt, source: 'daily.csv · NVDA'})
      for (const key of Object.keys(bench)) {
        bench[key].push({date, value: raw.peers?.[key]?.[i] ?? null, knownAt, source: 'daily.csv · ' + key})
      }
    }
    if (!bars.length) throw Error('没有同步日线。')
    return {bars, bench, news: [], quote: null, inputs: {}, config: {}, phase: 'post',
      sessionDate: bars.at(-1).date, asOf: bars.at(-1).knownAt}
  }

  function envelope(ctx, data, warnings = []) {
    return {version: 1, asOf: ctx.asOf ?? null, sessionDate: ctx.sessionDate ?? null, phase: ctx.phase ?? null,
      status: !data ? 'unavailable' : warnings.length ? 'partial' : 'ok', data,
      reasons: [data ? '已按冻结参数逐日回放。' : '尚未运行，请确认参数后运行回测。'], warnings}
  }
  function compute(ctx = {}) {
    const data = ctx.config?.backtestResult ?? null
    if (data && tooLate(ctx, data))
      return envelope(ctx, null, ['已有结果晚于当前可见收盘，请按当前时点重算。'])
    return envelope(ctx, data, list(data?.diagnostics?.warnings))
  }
  function tooLate(ctx, result) {
    const end = result?.diagnostics?.last
    if (!validDate(end)) return false
    return end > ctx.sessionDate || (end === ctx.sessionDate && ctx.phase !== 'post') ||
      validUTC(ctx.asOf) && !visible(calendar()(end)?.asOf, ctx.asOf)
  }

  // Freeze a core observation at its own close. A later correction (even a
  // fraction of a second later) cannot replace history. No quotes or live book.
  function prepare(ctx, warnings) {
    if (!validUTC(ctx.asOf) || !validDate(ctx.sessionDate) || !['pre','intra','post'].includes(ctx.phase))
      throw Error('需要有效的美东交易日、交易阶段和 UTC 截止时间。')
    const session = calendar()
    const allowed = date => date < ctx.sessionDate || (date === ctx.sessionDate && ctx.phase === 'post')
    function core(rows, key) {
      const found = new Map()
      for (const row of list(rows)) {
        const date = row?.date
        if (!allowed(date)) continue
        const day = session(date)
        if (!day) {
          warnings.add('已忽略休市日、无效日期或日历覆盖范围外的记录。')
          continue
        }
        if (!visible(day.asOf, ctx.asOf)) continue
        const assumed = row.knownAt == null || row.knownAt === date
        if (assumed) warnings.add('仅有日期的常规量价和指数按美东交易所收盘时刻可知，含提前收盘。')
        const at = assumed ? day.asOf : row.knownAt
        if (!validUTC(at) || instant(at) !== instant(day.asOf)) {
          warnings.add('已排除时间异常或晚于当日收盘的日线，未用修订值回填。')
          continue
        }
        if (row.stale || !row.source || /\bIEX\b/i.test(row.source) || key === 'SOX' && /\bSOXX\b/i.test(row.source)) {
          warnings.add('已排除来源缺失、过期或市场口径不符的记录。')
          continue
        }
        if (found.has(date)) {
          warnings.add('同日重复记录有歧义，该日对应序列停用。')
          found.set(date, null)
          continue
        }
        const source = row.source
        if (key !== 'NVDA') {
          if (positive(row.value)) found.set(date, {date, value: row.value, knownAt: at, source})
          continue
        }
        const {open, high, low, close, volume} = row
        const valid = [open, high, low, close, volume].every(positive) &&
          low <= Math.min(open, close) && high >= Math.max(open, close)
        if (!valid) warnings.add('停牌、缺价或量价异常日不撮合，不更新收盘信号，持仓沿用上次有效标记。')
        found.set(date, valid ? {date, open, high, low, close, volume, knownAt: at, source} : null)
      }
      return found
    }
    const bars = core(ctx.bars, 'NVDA')
    const dates = [...bars.keys()].sort()
    if (![...bars.values()].some(Boolean)) throw Error('没有截止时点可用的 NVDA 常规日线。')
    const indices = {SOX: core(ctx.bench?.SOX, 'SOX'), IXIC: core(ctx.bench?.IXIC, 'IXIC')}
    const other = ['SOXX','VIX','US10','AMD','TSM','MU']
    // Optional observations need publication times. Freeze the first release
    // per observation date, then expose it only from its publication onward.
    const ancillary = {}
    const finalClose = session(dates.at(-1)).asOf
    for (const key of other) {
      const earliest = new Map()
      for (const row of list(ctx.bench?.[key])) {
        if (!validDate(row?.date) || row.date > dates.at(-1) || !visible(row.knownAt, finalClose) ||
            row.stale || !row.source || !Number.isFinite(row.value) || /\bIEX\b/i.test(row.source)) continue
        const old = earliest.get(row.date)
        if (!old || instant(row.knownAt) < instant(old.knownAt))
          earliest.set(row.date, {date: row.date, value: row.value, knownAt: row.knownAt, source: row.source})
      }
      ancillary[key] = [...earliest.values()]
    }
    const news = list(ctx.news).filter(n => visible(n?.knownAt, ctx.asOf) && !n.stale && n.id && n.source)
      .sort((a, b) => instant(a.knownAt).localeCompare(instant(b.knownAt)))
    const prefix = [], aligned = {SOX: [], IXIC: []}, releases = new Map()
    const days = []
    let previous, nextNews = 0
    for (const date of dates) {
      const day = session(date), bar = bars.get(date)
      const gap = !!previous && day.previous !== previous
      if (gap) warnings.add('交易日有缺行，隔断的待单取消，持仓缺口内无法判断触价。')
      previous = date
      if (!bar) {
        days.push({...day, gap, bar: null})
        continue
      }
      prefix.push(bar)
      const bench = {}
      for (const key of Object.keys(indices)) {
        const point = indices[key].get(date)
        if (point) aligned[key].push(point)
        bench[key] = aligned[key].slice()
      }
      const synced = !!(indices.SOX.get(date) && indices.IXIC.get(date))
      if (!synced) warnings.add('SOX 或 IXIC 缺同日收盘，暂停当日新订单。SOXX 不代替 SOX。')
      for (const key of other)
        bench[key] = ancillary[key].filter(row => row.date <= date && instant(row.knownAt) <= instant(day.asOf))
      while (nextNews < news.length && visible(news[nextNews].knownAt, day.asOf)) {
        const item = news[nextNews++]
        if (!releases.has(item.id)) {
          const {id, tone, knownAt, source} = item
          releases.set(id, {id, tone, knownAt, source})
        }
      }
      days.push({...day, gap, bar, synced, snapshot: {
        sessionDate: date, asOf: day.asOf, phase: 'post', bars: prefix.slice(), bench,
        news: [...releases.values()], quote: null
      }})
    }
    if (dates.at(-1) < ctx.sessionDate && ctx.phase === 'post')
      warnings.add('日线截止日早于请求日期，结果只覆盖已取得的收盘。')
    return days
  }

  // The direction verifier never sees the ledger. A verdict is attached only
  // to the day it becomes observable; a gap restarts the synchronized window.
  function directionReader(engines) {
    const {buildDailyBias, evaluateBias} = engines
    if (typeof buildDailyBias !== 'function' || typeof evaluateBias !== 'function') return null
    let source, previous
    return day => {
      if (!source || day.gap || !day.synced) {
        source = {data: [], peers: {SOX: [], IXIC: []}, events: []}
        previous = null
      }
      if (!day.synced) return null
      const {date, open, close, low, high, volume} = day.bar
      const i = source.data.push([date, open, close, low, high, volume]) - 1
      for (const key of ['SOX','IXIC']) source.peers[key].push(day.snapshot.bench[key].at(-1).value)
      const outcome = previous && evaluateBias(previous, i, source).horizons[0]
      const signalDate = previous?.date
      previous = buildDailyBias(source, i)
      return ['同向', '反向', '持平'].includes(outcome?.verdict) ?
        {signalDate, hit: outcome.verdict === '同向'} : null
    }
  }

  const ratio = (n, d) => d ? n / d : null
  const total = (rows, key) => rows.reduce((s, row) => s + row[key], 0)
  const average = (rows, key) => ratio(total(rows, key), rows.length)
  function statistics(trades) {
    const wins = trades.filter(t => t.netPnl > 0), losses = trades.filter(t => t.netPnl < 0)
    const validR = trades.filter(t => Number.isFinite(t.netR))
    const closed = trades.length
    let streak = 0, longestLossStreak = 0
    for (const t of trades) {
      streak = t.netPnl < 0 ? streak + 1 : 0
      longestLossStreak = Math.max(longestLossStreak, streak)
    }
    return {
      closed, small: closed < smallSample, winRate: ratio(wins.length, closed),
      avgWin: average(wins, 'netPnl'), avgLoss: average(losses, 'netPnl'),
      grossPnl: total(trades, 'grossPnl'), costs: total(trades, 'costs'), netPnl: total(trades, 'netPnl'),
      expectancy: average(trades, 'netPnl'), avgNetR: average(validR, 'netR'), rCount: validR.length,
      profitFactor: ratio(total(wins, 'netPnl'), -total(losses, 'netPnl')),
      longestLossStreak, avgHoldingDays: average(trades, 'holdingDays')
    }
  }

  function groupsFor(trades) {
    const by = (field, labels, rows = trades) => Object.fromEntries(Object.keys(labels).map(key =>
      [key, statistics(rows.filter(t => t[field] === key))]))
    return {
      regime: by('regime', regimes), pattern: by('patternId', patterns),
      side: by('side', sides), driver: by('driver', drivers),
      matrix: Object.fromEntries(Object.keys(regimes).map(key =>
        [key, by('patternId', patterns, trades.filter(t => t.regime === key))]))
    }
  }

  // For a split, only fully contained signal -> exit pairs enter the trade
  // statistics. Portfolio returns keep the live mark on both sides of the cut.
  function period(trades, rows, capital, withDirection) {
    const first = rows[0], last = rows.at(-1)
    const contained = trades.filter(t => t.signalDate >= first?.date && t.exitDate <= last?.date)
    const summary = statistics(contained)
    let peak = capital, maxDrawdown = 0
    for (const r of rows) {
      peak = Math.max(peak, r.equity)
      maxDrawdown = Math.max(maxDrawdown, 1 - r.equity / peak)
    }
    const evaluated = rows.filter(r => r.direction && r.direction.signalDate >= first.date)
    const hits = evaluated.filter(r => r.direction.hit).length
    return {
      ...summary, hasNews: rows.some(r => r.hasNews), start: first?.date ?? null, end: last?.date ?? null, days: rows.length,
      initialCapital: capital, finalEquity: last?.equity ?? capital,
      netReturn: last ? ratio(last.equity - capital, capital) : null,
      grossReturn: last ? ratio(last.grossEquity - first.priorGross, capital) : null,
      maxDrawdown, exposure: ratio(rows.filter(r => r.exposed).length, rows.length),
      unfinished: Number(!!last?.open), pending: Number(!!last?.pending),
      buyHold: first?.openPrice && last?.closePrice ? last.closePrice / first.openPrice - 1 : null,
      direction: withDirection ? {hits, count: evaluated.length, rate: ratio(hits, evaluated.length)} : null,
      sensitivity: [0, 1, 2].map(multiple => {
        const netPnl = summary.grossPnl - multiple * summary.costs
        return {multiple, netPnl, expectancy: ratio(netPnl, summary.closed)}
      }),
      groups: groupsFor(contained)
    }
  }

  function run(ctx, engines, options) {
    const p = parameters(options)
    const stages = ['regime','strength','patterns']
    const missing = stages.filter(name => typeof engines?.[name]?.compute !== 'function')
    if (typeof engines?.opportunities?.reduce !== 'function') missing.push('opportunities')
    if (missing.length) throw Error('缺少上游模块 ' + missing.join('、') + '。无法生成策略收益。')
    const warnings = new Set()
    const days = prepare(ctx, warnings)
    const readDirection = directionReader(engines)
    if (!readDirection) warnings.add('未加载原始方向规则与 outcomes.js，T+1 参照不可用。')
    const events = [], orders = [], equity = [], trades = [], decisions = []
    const unavailable = {regime: 0, strength: 0, patterns: 0}
    let book = {byId: {}, seen: {}}, pending = null, position = null
    let balance = p.initialCapital, grossBalance = balance, peak = balance
    let completed = 0, newsCount = 0, boundary = null, openPosition = null
    const fee = p.feeBps / 10000, slip = p.slippageBps / 10000

    function record(event) {
      const next = engines.opportunities.reduce(book, event)
      if (next === book) return false
      book = next
      events.push(event)
      return true
    }
    function report(setupId, type, at, reason, details = {}) {
      record({eventId: 'paper:' + type + ':' + setupId, setupId, type, at, payload: {reason, ...details}})
    }
    function cancel(order, day, reason, at = day.openAt) {
      const expired = day.date > order.expiresOn
      if (expired) reason = '超过最后有效日'
      orders.push({setupId: order.setupId, date: day.date, signalDate: order.signalDate, reason})
      report(order.setupId, expired ? 'EXPIRED' : 'INVALIDATED', at, reason)
    }

    // Entry is priced from open alone. Both the quote and the slipped fill
    // must still be inside the original stop and target.
    function enter(order, day) {
      const {stop, target, side, setupId} = order
      if (day.gap || !day.bar) return cancel(order, day, '次日缺行、停牌或价格不完整')
      if (day.date > order.expiresOn) return cancel(order, day, '过期')
      const k = side === 'long' ? 1 : -1
      const rawEntry = day.bar.open, entryPrice = rawEntry * (1 + k * slip)
      const perShare = (entryPrice - stop) * k
      if (![stop, target, entryPrice].every(positive) || perShare <= 0 || (rawEntry - stop) * k <= 0 ||
          (target - entryPrice) * k <= 0 || (target - rawEntry) * k <= 0)
        return cancel(order, day, '开盘或滑点后已越过止损或目标')
      const qty = Math.floor(Math.min(balance * p.riskFraction / perShare,
        balance * p.maxPositionFraction / entryPrice, balance / (entryPrice * (1 + fee))))
      if (!Number.isSafeInteger(qty) || qty < p.minShares) return cancel(order, day, '风险预算或仓位不足')
      const entryFee = qty * entryPrice * fee
      report(setupId, 'FILLED', day.openAt, '次日开盘', {qty, price: entryPrice, fees: entryFee, mode: 'paper'})
      position = {...order, entryDate: day.date, qty, rawEntry, entryPrice, entryFee, k, holdingDays: 0,
        entrySlippage: qty * Math.abs(entryPrice - rawEntry), risk: qty * perShare}
    }
    function valuation(pos, day, rawExit, closing) {
      const {qty, k, entryPrice, entryFee, entrySlippage, risk} = pos
      const exitPrice = rawExit * (closing ? 1 - k * slip : 1)
      const exitFee = closing ? qty * exitPrice * fee : 0
      const exitSlippage = qty * Math.abs(exitPrice - rawExit)
      const nights = (Date.parse(day.date) - Date.parse(pos.entryDate)) / dayMs
      const borrow = k < 0 ? qty * entryPrice * p.borrowRate * nights / 365 : 0
      const grossPnl = k * (rawExit - pos.rawEntry) * qty
      const costs = entryFee + exitFee + borrow + entrySlippage + exitSlippage
      const netPnl = grossPnl - costs
      return {exitPrice, exitFee, exitSlippage, borrow, grossPnl, costs, netPnl, netR: ratio(netPnl, risk)}
    }
    function manage(day) {
      if (!position || !day.bar) return
      const {stop, target, k, setupId, qty} = position
      const {open, low, high, close} = day.bar
      position.holdingDays++
      let reason, rawExit
      if (k * (open - stop) <= 0) { reason = '跳空止损'; rawExit = open }
      else if (k * (open - target) >= 0) { reason = '跳空达标'; rawExit = target }
      else if (k > 0 ? low <= stop : high >= stop) { reason = '止损'; rawExit = stop }
      else if (k > 0 ? high >= target : low <= target) { reason = '目标'; rawExit = target }
      else if (position.holdingDays >= p.maxHoldDays) { reason = '持有到期'; rawExit = close }
      else return
      const result = valuation(position, day, rawExit, true)
      report(setupId, 'EXITED', reason.startsWith('跳空') ? day.openAt : day.asOf, reason,
        {qty, price: result.exitPrice, fees: result.exitFee + result.borrow, mode: 'paper'})
      trades.push({...position, exitDate: day.date, rawExit, exitReason: reason, ...result})
      balance += result.netPnl
      grossBalance += result.grossPnl
      position = null
    }

    function decide(day, ready) {
      const {snapshot, date, asOf} = day
      const activeSetups = Object.values(book.byId).filter(r => r.status === 'candidate' || r.status === 'triggered')
        .map(r => r.setup)
      const config = {events: events.slice(), activeSetups}
      const inputs = {opportunities: envelope(snapshot, {book})}
      for (const name of stages) {
        const result = engines[name].compute({...snapshot, config, inputs: {...inputs}})
        const invalid = !result?.data || result.stale || result.sessionDate != null && result.sessionDate !== date ||
          result.phase != null && result.phase !== 'post' || result.asOf != null && !visible(result.asOf, asOf)
        inputs[name] = invalid ? envelope(snapshot, null) : result
        if (inputs[name].status === 'unavailable') unavailable[name]++
      }
      decisions.push({date, asOf, source: day.bar.source, synced: day.synced,
        regime: inputs.regime.data?.state ?? 'unknown', driver: inputs.strength.data?.driver ?? 'unknown',
        priorSetups: activeSetups.map(s => s.setupId), newsCount: snapshot.news.length,
        status: Object.fromEntries(stages.map(name => [name, inputs[name].status]))})
      if (inputs.patterns.status === 'unavailable') return
      const signals = []
      for (const e of list(inputs.patterns.data?.events)) {
        if (!['CANDIDATE','TRIGGERED','INVALIDATED','EXPIRED'].includes(e.type) ||
            !visible(e.at, asOf) || instant(e.at) !== instant(asOf)) {
          warnings.add('已跳过非当日收盘或类型不符的形态事件。')
          continue
        }
        if (record(e) && e.type === 'TRIGGERED') signals.push(e)
      }
      // All events at this close are reduced before selecting an order.
      // An invalidation later in the same batch must win over a trigger.
      const candidates = signals.filter(e => book.byId[e.setupId]?.status === 'triggered').map(e => {
        const s = book.byId[e.setupId].setup
        return {...s, signalDate: date, signalReason: e.payload.reason,
          regime: e.payload.regime ?? inputs.regime.data?.state ?? 'unknown',
          driver: e.payload.driver ?? inputs.strength.data?.driver ?? 'unknown'}
      }).sort((a, b) => a.setupId < b.setupId ? -1 : a.setupId > b.setupId ? 1 : 0)
      const conflict = new Set(candidates.map(t => t.side)).size > 1
      for (const order of candidates) {
        let reason
        if (!ready) reason = '预热期'
        else if (!day.synced) reason = '缺少同步基准'
        else if (position) reason = order.side === position.side ? '已有持仓，不加仓' : '已有持仓，不反手'
        else if (conflict) reason = '同日多空冲突'
        else if (pending) reason = '同向仅保留首个编号'
        else if (order.patternId.includes('news_reversal') && !snapshot.news.length) reason = '缺少带时间戳的事件'
        if (reason) cancel(order, day, reason, asOf)
        else pending = order
      }
    }

    for (const day of days) {
      const ready = completed >= p.warmup
      const priorGross = equity.at(-1)?.grossEquity ?? grossBalance
      if (pending) { enter(pending, day); pending = null }
      const exposed = !!position
      manage(day)
      const direction = readDirection?.(day) ?? null
      if (day.bar) {
        decide(day, ready)
        completed++
      }
      const closePrice = day.bar?.close ?? null
      const mark = closePrice ?? equity.at(-1)?.mark ?? null
      const floating = position && valuation(position, day, mark, false)
      const value = balance + (floating?.netPnl ?? 0)
      peak = Math.max(peak, value)
      // Save the training mark now. Never reconstruct it from an eventual exit.
      openPosition = position && {...position, mark, ...floating, exitPrice: null}
      if (p.splitDate && day.date < p.splitDate) boundary = {openPosition, pending}
      const known = day.snapshot?.news.length ?? newsCount
      equity.push({
        hasNews: known > newsCount,
        date: day.date, equity: value, grossEquity: grossBalance + (floating?.grossPnl ?? 0),
        drawdown: 1 - value / peak, ready, exposed, open: position?.setupId ?? null,
        pending: pending?.setupId ?? null, mark, openPrice: day.bar?.open ?? null, closePrice, priorGross, direction
      })
      newsCount = known
    }

    const rows = equity.filter(r => r.ready)
    const {groups, ...metrics} = period(trades, rows, p.initialCapital, !!readDirection)
    const split = p.splitDate
    if (split) {
      const train = rows.filter(r => r.date < split), test = rows.filter(r => r.date >= split)
      metrics.train = period(trades, train, p.initialCapital, !!readDirection)
      metrics.test = period(trades, test, metrics.train.finalEquity, !!readDirection)
      metrics.crossing = trades.filter(t => t.signalDate < split && t.exitDate >= split).length
      if (!train.length || !test.length) warnings.add('切分后有空区间，无法比较训练期和样本外。')
    }
    if (!rows.length) warnings.add('样本不足以完成预热。')
    if (metrics.small) warnings.add('已平仓不足 30 笔，样本均值可能受个别交易影响。')
    if (!newsCount) warnings.add('缺少带时间戳的事件，两种新闻反转形态均缺乏样本。')
    const diagnostics = {events, orders, decisions, options: p, pending, openPosition, boundary, unavailable, newsCount,
      first: days[0].date, last: days.at(-1).date, warnings: [...warnings]}
    return {metrics, trades, equity, groups, diagnostics}
  }

  const exportColumns = {
    setupId: '候选编号', ruleVersion: '规则版本', patternId: '形态', side: '方向', regime: '触发环境', driver: '驱动',
    createdAt: '候选UTC', signalDate: '信号日', signalReason: '信号依据', expiresOn: '最后有效日',
    trigger: '触发价', stop: '原始止损', target: '目标', entryDate: '成交日', qty: '股数',
    rawEntry: '开盘', entryPrice: '成交价', exitDate: '退出日', rawExit: '退出基准价', exitPrice: '退出价',
    exitReason: '退出原因', holdingDays: '持有交易日', risk: '原始美元风险', grossPnl: '毛损益',
    entryFee: '开仓费', exitFee: '平仓费', entrySlippage: '入场滑点', exitSlippage: '退出滑点',
    borrow: '借券费', costs: '总成本', netPnl: '净损益', netR: '净R'
  }
  function tradeCsv(trades) {
    const quote = value => {
      let s = String(value ?? '').replace(/[\r\n\t]+/g, ' ')
      if (typeof value === 'string' && /^\s*[=+@−＋－＝＠-]/u.test(s)) s = "'" + s
      return '"' + s.replaceAll('"', '""') + '"'
    }
    const lines = [Object.values(exportColumns), ...trades.map(t => Object.keys(exportColumns).map(k => t[k]))]
    return '\uFEFF' + lines.map(row => row.map(quote).join(',')).join('\r\n') + '\r\n'
  }

  // View helpers. Text nodes are also used for every engine-provided label.
  const number = (n, digits = 2) => Number.isFinite(n) ? n.toLocaleString('en-US',
    {minimumFractionDigits: digits, maximumFractionDigits: digits}) : '—'
  const money = n => Number.isFinite(n) ? (n < 0 ? '−' : '') + '$' + number(Math.abs(n)) : '—'
  const pct = n => Number.isFinite(n) ? number(n * 100) + '%' : '—'
  const color = n => n > 0 ? 'bt-positive' : n < 0 ? 'bt-negative' : ''
  const label = (dict, key) => Object.hasOwn(dict, key) ? dict[key] : key
  function el(tag, cls, text) {
    const node = document.createElement(tag)
    if (cls) node.className = cls
    if (text != null) node.textContent = text
    return node
  }
  function box(cls, ...items) {
    const node = el('div', cls)
    node.append(...items)
    return node
  }
  function button(text, onClick, cls = '') {
    const node = el('button', cls, text)
    node.type = 'button'
    node.addEventListener('click', onClick)
    return node
  }
  function detail(title, ...children) {
    const node = el('details')
    node.append(el('summary', '', title), ...children)
    return node
  }
  function stat(title, value, cls = '') {
    return box('bt-stat', el('span', '', title), el('b', cls, value))
  }
  function table(head, values) {
    const node = el('table')
    const row = (parent, cells, header) => {
      const tr = parent.insertRow()
      cells.forEach((value, i) => {
        const cell = el(header || !i ? 'th' : 'td')
        if (header || !i) cell.scope = header ? 'col' : 'row'
        cell.append(value ?? '—')
        tr.append(cell)
      })
    }
    row(node.createTHead(), head, true)
    const body = node.createTBody()
    for (const cells of values) row(body, cells, false)
    const wrap = box('bt-scroll', node)
    wrap.tabIndex = 0
    wrap.setAttribute('aria-label', head.join('、'))
    return wrap
  }
  function download(content, filename, type) {
    const url = URL.createObjectURL(new Blob([content], {type}))
    const link = el('a')
    link.href = url
    link.download = filename
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  // Use the same x coordinate for the two series and the keyboard cursor.
  function chart(rows, split, priceOnly = false) {
    const wrap = box('bt-chart')
    if (!rows.length) return el('p', '', '暂无可绘制的收盘序列。')
    const readout = el('output', 'bt-read')
    const range = el('input')
    range.type = 'range'
    range.min = '0'
    range.max = String(rows.length - 1)
    range.value = range.max
    range.setAttribute('aria-label', '逐日查看，使用左右方向键')
    const W = 900, H = priceOnly ? 157 : 227
    function svg(tag, attrs) {
      const node = document.createElementNS('http://www.w3.org/2000/svg', tag)
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v)
      return node
    }
    const graph = svg('svg', {viewBox: '0 0 ' + W + ' ' + H, preserveAspectRatio: 'none', 'aria-hidden': 'true'})
    const x = i => (rows.length === 1 ? W / 2 : W * i / (rows.length - 1))
    const line = (x1, y1, x2, y2, cls) => svg('line', {x1, y1, x2, y2, class: cls})
    for (const v of [12, 77, 142]) graph.append(line(0, v, W, v, 'bt-grid'))
    const values = rows.map(r => priceOnly ? r.close : r.equity)
    const min = Math.min(...values), max = Math.max(...values)
    const depth = Math.max(...rows.map(r => r.drawdown || 0)) || 1
    const y = i => max === min ? 77 : 142 - 130 * (values[i] - min) / (max - min)
    function path(points, cls, floor) {
      const d = rows.map((r, i) => (i ? 'L' : 'M') + x(i).toFixed(2) + ' ' + points(i).toFixed(2)).join(' ')
      graph.append(svg('path', {d: d + ' L900 ' + floor + ' L0 ' + floor + ' Z', class: cls + '-area'}))
      graph.append(svg('path', {d, class: cls}))
    }
    path(y, 'bt-line', 150)
    if (!priceOnly) {
      graph.append(line(0, 163, W, 163, 'bt-grid'))
      path(i => 163 + rows[i].drawdown / depth * 57, 'bt-dd', 163)
    }
    const cut = split ? rows.findIndex(r => r.date >= split) : -1
    if (cut > 0) graph.append(line(x(cut), 0, x(cut), H, 'bt-split'))
    const cursor = line(W, 0, W, H, 'bt-cursor')
    const dot = svg('circle', {r: 4, class: 'bt-dot'})
    graph.append(cursor, dot)
    function select(i) {
      const r = rows[i]
      range.value = i
      readout.textContent = r.date + '　' + (priceOnly ? '收盘 ' + money(r.close) :
        '净值 ' + money(r.equity) + '　回撤 ' + pct(r.drawdown)) + (split ? r.date < split ? '　训练期' : '　样本外' : '')
      range.setAttribute('aria-valuetext', readout.textContent)
      cursor.setAttribute('x1', x(i))
      cursor.setAttribute('x2', x(i))
      dot.setAttribute('cx', x(i))
      dot.setAttribute('cy', y(i))
    }
    range.addEventListener('input', () => select(+range.value))
    const pick = e => {
      const rect = graph.getBoundingClientRect()
      select(Math.min(rows.length - 1, Math.max(0, Math.round((e.clientX - rect.left) / rect.width * (rows.length - 1)))))
    }
    graph.addEventListener('pointermove', pick)
    graph.addEventListener('pointerdown', pick)
    select(rows.length - 1)
    wrap.append(box('bt-lineup', el('h3', '', priceOnly ? 'NVDA 常规收盘' : '净值与回撤'), readout),
      graph, range, box('bt-lineup bt-muted', el('span', '', rows[0].date), el('span', '', '低 ' + money(min) + ' · 高 ' + money(max)),
        el('span', '', rows.at(-1).date)))
    return wrap
  }

  function reference(metrics) {
    const d = metrics.direction
    return box('bt-reference',
      stat('买入持有 · 首日开盘至末日收盘', pct(metrics.buyHold)),
      stat('原始方向 T+1 · 收盘至收盘', d ? pct(d.rate) + '  (' + d.hits + '/' + d.count + ')' : '不可用'),
      el('p', '', '两项参照均未扣费。方向验证只统计有明确多空且次日已收盘的判断，持平计未命中。与撮合胜率分开。'))
  }

  function performance(m) {
    return box('bt-panel',
      box('bt-stats', stat('已平仓', m.closed + ' 笔'), stat('每笔净期望', money(m.expectancy), color(m.expectancy)),
        stat('平均净 R', number(m.avgNetR), color(m.avgNetR)), stat('胜率', pct(m.winRate)),
        stat('净收益率', pct(m.netReturn), color(m.netReturn)), stat('最大回撤', pct(m.maxDrawdown))),
      box('bt-stats bt-minor',
        stat('平均盈利', money(m.avgWin)), stat('平均亏损', money(m.avgLoss)),
        stat('利润因子', m.profitFactor == null && m.closed ? '无亏损样本' : number(m.profitFactor)),
        stat('最长连亏', m.closed ? m.longestLossStreak + ' 笔' : '—'),
        stat('平均持仓', m.closed ? number(m.avgHoldingDays, 1) + ' 日' : '—'), stat('市场暴露', pct(m.exposure))),
      reference(m))
  }

  function breakdown(m, groups) {
    const rows = []
    for (const [key, title] of Object.entries(patterns)) {
      const cells = Object.values(groups.matrix).map(row => {
        const g = row[key]
        if (!g.closed) return '—'
        return box('bt-cell ' + color(g.expectancy), el('b', '', money(g.expectancy)),
          el('small', '', g.closed + ' 笔' + (g.small ? ' · 小样本' : '')))
      })
      rows.push([title, ...cells])
    }
    const panel = box('bt-panel', el('h3', '', '环境 × 形态'),
      el('p', 'bt-muted', '单元格为每笔平均净美元和已平仓笔数。按触发日分组，少于 30 笔标为小样本。空格表示没有已平仓交易。'),
      table(['形态', ...Object.values(regimes)], rows))
    if (!m.hasNews) panel.append(el('p', 'bt-warn', '本段缺乏带时间戳的事件，两种新闻反转形态缺乏样本。'))
    const switcher = box('bt-switch')
    const mountTable = box('')
    for (const [title, key, dict] of [['形态','pattern',patterns], ['环境','regime',regimes], ['多空','side',sides], ['驱动','driver',drivers]]) {
      const tab = button(title, () => {
        for (const b of switcher.children) b.setAttribute('aria-pressed', String(b === tab))
        mountTable.replaceChildren(table(['按' + title, '平仓', '胜率', '净期望', '平均净 R', '净损益'],
          Object.entries(dict).map(([id, name]) => {
            const g = groups[key][id]
            return [name, g.closed + (g.closed && g.small ? ' *' : ''), pct(g.winRate), money(g.expectancy), number(g.avgNetR), money(g.netPnl)]
          })))
      })
      switcher.append(tab)
    }
    switcher.firstChild.click()
    panel.append(box('bt-lineup bt-group', el('h3', '', '分组统计'), switcher), mountTable)
    return panel
  }

  function replay(trades, diagnostics, name) {
    const panel = box('bt-panel')
    const save = button('导出逐笔 CSV', () => download(tradeCsv(trades), 'nvda-trades.csv', 'text/csv;charset=utf-8'))
    save.disabled = !trades.length
    panel.append(box('bt-lineup', el('h3', '', '逐笔回放 · ' + name), save))
    if (trades.length) {
      const select = el('select')
      select.setAttribute('aria-label', '选择已平仓交易')
      trades.forEach((t, i) => {
        const item = el('option', '', (i + 1) + ' · ' + t.signalDate + '　' + label(patterns, t.patternId) + '　' + money(t.netPnl))
        select.append(item)
      })
      const view = box('')
      const back = button('上一笔', () => show(select.selectedIndex - 1))
      const next = button('下一笔', () => show(select.selectedIndex + 1))
      function show(i) {
        select.selectedIndex = i
        back.disabled = i === 0
        next.disabled = i === trades.length - 1
        const t = trades[i]
        view.replaceChildren(
          box('bt-trip',
            stat(t.signalDate + '  收盘确认', label(regimes, t.regime) + ' · ' + label(drivers, t.driver)),
            stat(t.entryDate + '  ' + label(sides, t.side) + ' ' + t.qty + ' 股', money(t.entryPrice)),
            stat(t.exitDate + '  ' + t.exitReason, money(t.exitPrice))),
          el('p', '', t.signalReason + '　止损 ' + money(t.stop) + '　目标 ' + money(t.target) + '　原始风险 ' + money(t.risk)),
          table(['毛损益', '开仓费', '平仓费', '入场滑点', '退出滑点', '借券', '净损益', '净 R'],
            [[money(t.grossPnl), ...[t.entryFee, t.exitFee, t.entrySlippage, t.exitSlippage, t.borrow].map(v => number(v, 4)),
              money(t.netPnl), number(t.netR)]]),
          el('p', 'bt-muted', t.setupId + ' · 规则 ' + t.ruleVersion + ' · 持仓 ' + t.holdingDays + ' 日'))
      }
      select.addEventListener('change', () => show(select.selectedIndex))
      panel.append(box('bt-controls', back, select, next), view)
      show(0)
    } else panel.append(el('p', '', '没有已平仓交易，无法估算净期望。'))
    const {openPosition: pos, pending, events} = diagnostics
    if (pos) panel.append(el('p', 'bt-warn', '未平仓 · ' + pos.entryDate + ' ' + label(sides, pos.side) + ' ' + pos.qty +
      ' 股，成交 ' + money(pos.entryPrice) + '，末次盯市价 ' + money(pos.mark) + '，浮动净损益 ' + money(pos.netPnl)))
    if (pending) panel.append(el('p', 'bt-warn', '待成交 · ' + pending.signalDate + ' ' + label(patterns, pending.patternId)))
    const counts = type => events.filter(e => e.type === type).length
    const types = {CANDIDATE: '候选', TRIGGERED: '触发', INVALIDATED: '失效 / 取消', EXPIRED: '到期', FILLED: '成交', EXITED: '退出'}
    const audit = detail('模拟事件 · ' + counts('CANDIDATE') + ' 候选 / ' + counts('TRIGGERED') + ' 触发 / ' +
      counts('INVALIDATED') + ' 失效或取消 / ' + counts('EXPIRED') + ' 到期',
      table(['时间 (UTC)', '动作', '原因或形态', '候选编号'], events.map(e =>
        [e.at, label(types, e.type), e.payload.reason ?? label(patterns, e.payload.setup?.patternId), e.setupId])))
    audit.open = !trades.length && !!events.length
    panel.append(audit)
    return panel
  }

  function findings(m, groups) {
    if (!m.closed) return '本段没有完整的平仓样本，无法判断哪些信号扣费后仍有正期望。'
    const positive = []
    for (const [state, row] of Object.entries(groups.matrix)) {
      for (const [key, g] of Object.entries(row)) {
        if (g.expectancy > 0)
          positive.push(label(regimes, state) + ' · ' + label(patterns, key) + ' ' + money(g.expectancy) + '（' + g.closed + ' 笔）')
      }
    }
    if (!positive.length) return '本段没有环境与形态组合取得正的每笔平均净收益。'
    return '每笔净均值为正的组合有 ' + positive.join('、') + '。小样本仅作研究线索。'
  }

  function renderResult(result) {
    const {metrics: all, diagnostics: d, equity, trades, groups} = result
    const panel = box('bt-results')
    const heading = box('bt-lineup', el('h3', '', '冻结结果'), button('下载全区间审计 JSON',
      () => download(JSON.stringify(result, null, 2), 'nvda-backtest.json', 'application/json')))
    const periods = [['全区间', all], ['训练期', all.train], ['样本外', all.test]].filter(([, m]) => m)
    const tabs = box('bt-switch')
    const section = box('bt-results')
    const tip = el('p', 'bt-muted')
    for (const [name, m] of periods) {
      const tab = button(name, () => {
        for (const b of tabs.children) b.setAttribute('aria-pressed', String(b === tab))
        tip.textContent = m.days ? m.start + ' — ' + m.end + ' · ' + m.days + ' 日 · 期末未平仓 ' +
          m.unfinished + ' · 待成交 ' + m.pending : '该区间没有可评价的日线。'
        const view = equity.filter(r => r.date >= m.start && r.date <= m.end)
        let peak = m.initialCapital
        const rows = view.map(r => {
          peak = Math.max(peak, r.equity)
          return {...r, drawdown: 1 - r.equity / peak}
        })
        const cost = box('bt-panel', el('h3', '', '成本敏感性 · 仅平仓'),
          table(['成本倍数', '总损益', '每笔均值'], m.sensitivity.map(s =>
            [s.multiple + '×', money(s.netPnl), money(s.expectancy)])),
          el('p', 'bt-muted', '保持相同成交、股数和退出日，按倍数扣减滑点、费用和借券成本。0× 为毛损益。'))
        const details = box('bt-chart-panel', chart(rows, d.options.splitDate),
          el('p', 'bt-muted', '青线为扣费后盯市净值，红线为自前高回撤，虚线为切分日。毛收益率 ' +
            pct(m.grossReturn) + ' · 期末净值 ' + money(m.finalEquity)))
        const buckets = m.groups ?? groups
        const contained = trades.filter(t => t.signalDate >= m.start && t.exitDate <= m.end)
        const audit = m === all ? d : {
          events: d.events.filter(e => e.at.slice(0, 10) >= m.start && e.at.slice(0, 10) <= m.end),
          ...(m === all.train ? d.boundary : {openPosition: d.openPosition, pending: d.pending})
        }
        section.replaceChildren(performance(m), box('bt-plot-grid', details, cost),
          el('p', m.small ? 'bt-warn' : '', findings(m, buckets)), breakdown(m, buckets), replay(contained, audit, name))
      })
      tabs.append(tab)
    }
    tabs.firstChild.click()
    panel.append(heading, box('bt-lineup', tabs, tip))
    if (all.train) panel.append(el('p', 'bt-muted', '两段共用冻结参数，净值连续盯市。跨界交易仅计全区间，分段交易统计要求信号和退出同属该段。'))
    panel.append(section)
    const un = d.unavailable
    panel.append(detail('数据范围与限制', el('p', '', '样本 ' + d.first + ' — ' + d.last + '，预热 ' + d.options.warmup +
      ' 日。环境 / 强弱 / 形态不可用天数分别为 ' + [un.regime, un.strength, un.patterns].join(' / ') + '。'),
      ...d.warnings.map(w => el('p', '', w))))
    return panel
  }

  const fields = [
    ['initialCapital', '初始资金 ($)', 1, 0.01, 1e12], ['riskFraction', '单笔风险 (%)', 100, 0, 100],
    ['maxPositionFraction', '仓位上限 (%)', 100, 0, 100], ['maxHoldDays', '最长持有 (日)', 1, 1, null, 1],
    ['splitDate', '样本外首日'], ['minShares', '最少股数', 1, 1, null, 1],
    ['warmup', '预热 (日)', 1, 0, null, 1], ['feeBps', '单边费用 (bp)', 1, 0, 9999],
    ['slippageBps', '单边滑点 (bp)', 1, 0, 9999], ['borrowRate', '年借券费 (%)', 100, 0, 1000]
  ]
  function formFor(initial, onRun, onEdit) {
    const form = el('form', 'bt-panel bt-form')
    form.noValidate = true
    const main = box('bt-fields'), extra = box('bt-fields')
    const more = detail('费用与执行假设', extra, el('p', '',
      '多空同费率，1 bp 为万分之一。双边按不利方向滑点，空头按入场名义金额计隔夜借券费。整数股，单仓无杠杆。'),
      el('p', '', '收盘确认，次日开盘若已过期或越过止损、目标则取消。跳空止损按开盘，日内双碰先止损，持有期含入场日。'),
      el('p', '', '同向竞争取候选编号排序首个，多空冲突放弃，持仓时不加仓、不反手。缺价不撮合。'))
    for (const [i, [key, title, factor, min, max, step]] of fields.entries()) {
      const input = el('input')
      input.type = factor ? 'number' : 'date'
      input.name = key
      input.required = true
      if (factor) {
        input.min = min
        if (max != null) input.max = max
        input.step = step ?? 'any'
        input.value = Number((initial[key] * factor).toPrecision(12))
      } else input.value = initial[key] ?? ''
      const label = el('label', '', title)
      label.append(input)
      ;(i < 5 ? main : extra).append(label)
    }
    const submit = el('button', 'bt-run', '冻结参数并运行')
    submit.type = 'submit'
    form.append(main, box('bt-actions', more, submit))
    form.addEventListener('input', onEdit)
    form.addEventListener('submit', event => {
      event.preventDefault()
      const options = {}
      for (const [key, title, factor] of fields) {
        const input = form.elements.namedItem(key)
        if (!input.validity.valid) {
          if (extra.contains(input)) more.open = true
          input.focus()
          onRun(null, '请检查「' + title + '」的取值。')
          return
        }
        options[key] = factor ? input.valueAsNumber / factor : input.value
      }
      onRun(options)
    })
    return form
  }

  function mount(root, ctx = {}) {
    const frame = box('nvda-backtest bt-workspace')
    root.replaceChildren(frame)
    const cleanup = () => { if (frame.parentNode === root) frame.remove() }
    const status = el('p', 'bt-muted')
    status.setAttribute('role', 'status')
    const output = box('')
    const supplied = ctx.inputs?.backtest ?? compute(ctx)
    const cached = supplied.data && !tooLate(ctx, supplied.data) &&
      (!supplied.asOf || !ctx.asOf || visible(supplied.asOf, ctx.asOf)) ? supplied.data : null
    const config = ctx.config ?? {}
    const modules = config.backtestEngines ?? globalThis.NVDAResearch
    const engines = {regime: modules.regime, strength: modules.strength, patterns: modules.patterns,
      opportunities: modules.opportunities,
      buildDailyBias: modules.buildDailyBias ?? (typeof buildDailyBias === 'function' ? buildDailyBias : null),
      evaluateBias: modules.evaluateBias ?? (typeof evaluateBias === 'function' ? evaluateBias : null)}
    const missing = ['regime','strength','patterns'].filter(key => !engines[key]?.compute)
    if (!engines.opportunities?.reduce) missing.push('opportunities')
    const report = (text, error = false) => {
      status.className = error ? 'bt-warn' : 'bt-muted'
      status.textContent = text
    }
    let bars = []
    const warnings = new Set()
    try { bars = prepare(ctx, warnings).filter(d => d.bar) }
    catch (error) {
      if (!cached) {
        frame.append(el('p', 'bt-warn', error.message), el('p', '', '请提供已收盘日线及同日 SOX、IXIC 后重试。'))
        return cleanup
      }
    }
    const prior = cached?.diagnostics?.options
    const initial = {...defaults, warmup: 20, ...config.backtestOptions, ...prior}
    initial.splitDate ??= bars[Math.floor(bars.length * 0.7)]?.date
    const intro = box('bt-lineup', el('h2', '', '回测参数'),
      el('span', 'bt-muted', bars.length ? bars[0].date + ' — ' + bars.at(-1).date + ' · ' + bars.length + ' 日 · 美东' : '已保存结果'))
    const explanation = el('p', 'bt-muted',
      '仅有交易日期时，假设常规日线在美东收盘时可知。历史快照可能经过修订。参数在本次运行内固定，查看结果后调参会污染样本外检验。')
    function onRun(options, error) {
      if (!frame.parentNode) return
      try {
        if (error) throw Error(error)
        if (!bars.some(d => d.date === options.splitDate) || options.splitDate <= bars[options.warmup]?.date ||
            bars.length <= options.warmup)
          throw Error('样本外首日须为样本内的有效交易日，预热后至少保留一个训练日。')
        const result = run(ctx, engines, options)
        output.replaceChildren(renderResult(result))
        report('回测完成 · 预热 ' + options.warmup + ' 日 · 单边费用 ' + options.feeBps + ' bp · 滑点 ' +
          options.slippageBps + ' bp · 借券年费 ' + pct(options.borrowRate))
      } catch (err) { report('未完成回测 · ' + err.message, true) }
    }
    frame.append(intro)
    if (bars.length) frame.append(formFor(initial, onRun, () => {
      if (output.querySelector('.bt-results')) output.replaceChildren()
      report('参数有改动，请重新运行。此前查看过的样本外结果只供探索。')
    }))
    frame.append(explanation, status, output)
    if (cached) {
      try {
        output.append(renderResult(cached))
        report('显示传入的冻结结果 · 截至 ' + cached.diagnostics.last)
      } catch { report('传入结果字段不完整，请重新运行。', true) }
    } else {
      const info = [...list(supplied.reasons), ...list(supplied.warnings), ...warnings]
      if (supplied.data) info.push('传入结果晚于当前可见数据，已隐藏。')
      if (missing.length) info.unshift('未接入 ' + missing.join('、') + '，策略收益暂不可用。')
      report(info.join(' '), !!missing.length || !!warnings.size)
      const tape = box('bt-panel', chart(bars.map(day => day.bar), null, true),
        el('p', 'bt-muted', '此图为输入日线。收盘价与下面的方向核对均独立于模拟交易。'))
      if (directionReader(engines)) {
        const referenceView = box('')
        const check = button('核对全段原始方向', () => {
          const reader = directionReader(engines)
          const observations = prepare(ctx, new Set()).map(reader).filter(Boolean)
          const hits = observations.filter(v => v.hit).length
          referenceView.replaceChildren(reference({buyHold: bars.at(-1).bar.close / bars[0].bar.open - 1,
            direction: {hits, count: observations.length, rate: ratio(hits, observations.length)}}))
        })
        tape.append(check, referenceView)
      }
      output.append(tape)
    }
    return cleanup
  }

  const api = Object.freeze({compute, mount, run, fromDaily, tradeCsv})
  ;(globalThis.NVDAResearch ??= {})['backtest'] = api
  if (typeof module === 'object' && module.exports) module.exports = api
})()
