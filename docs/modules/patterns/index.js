;(function () {
  'use strict'

  const params = Object.freeze({
    version: 'patterns-1.0', lifetime: 3, reward: 2, buffer: 0.0025,
    fast: 5, slow: 10, touch: 0.015, dry: 0.85,
    box: 5, width: 0.055, impulse: 0.02, retrace: 0.3,
    normalVolume: 1, expansion: 1.5, quoteMinutes: 15
  })
  const list = x => Array.isArray(x) ? x : []
  const filled = x => typeof x === 'string' && x.trim().length > 0 && !/[\uD800-\uDFFF]/u.test(x)
  const finite = Number.isFinite
  const positive = x => finite(x) && x > 0
  const iso = ms => new Date(ms).toISOString()
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York' })
  const hour = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', hour: '2-digit' })
  function time(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?Z$/.test(s)) return NaN
    const ms = Date.parse(s)
    return finite(ms) && iso(ms).slice(0, 10) === s.slice(0, 10) ? ms : NaN
  }

  // Standalone classic script. Keep the exceptions in sync with scripts/refresh.py
  // and TidalMarket.lastClose. Do not extrapolate beyond their exchange calendar.
  const CLOSED = new Set(`2021-01-01 2021-01-18 2021-02-15 2021-04-02 2021-05-31 2021-07-05 2021-09-06 2021-11-25 2021-12-24
2022-01-17 2022-02-21 2022-04-15 2022-05-30 2022-06-20 2022-07-04 2022-09-05 2022-11-24 2022-12-26
2023-01-02 2023-01-16 2023-02-20 2023-04-07 2023-05-29 2023-06-19 2023-07-04 2023-09-04 2023-11-23 2023-12-25
2024-01-01 2024-01-15 2024-02-19 2024-03-29 2024-05-27 2024-06-19 2024-07-04 2024-09-02 2024-11-28 2024-12-25
2025-01-01 2025-01-09 2025-01-20 2025-02-17 2025-04-18 2025-05-26 2025-06-19 2025-07-04 2025-09-01 2025-11-27 2025-12-25
2026-01-01 2026-01-19 2026-02-16 2026-04-03 2026-05-25 2026-06-19 2026-07-03 2026-09-07 2026-11-26 2026-12-25
2027-01-01 2027-01-18 2027-02-15 2027-03-26 2027-05-31 2027-06-18 2027-07-05 2027-09-06 2027-11-25 2027-12-24
2028-01-17 2028-02-21 2028-04-14 2028-05-29 2028-06-19 2028-07-04 2028-09-04 2028-11-23 2028-12-25`.split(/\s+/))
  const SHORT = new Set(`2021-11-26 2022-11-25 2023-07-03 2023-11-24 2024-07-03 2024-11-29 2024-12-24
2025-07-03 2025-11-28 2025-12-24 2026-11-27 2026-12-24 2027-11-26 2028-07-03 2028-11-24`.split(/\s+/))
  const sessions = [], index = new Map()
  for (let t = Date.UTC(2021, 0, 1); t < Date.UTC(2029, 0, 1); t += 86400000) {
    const d = iso(t).slice(0, 10)
    if (new Date(t).getUTCDay() % 6 && !CLOSED.has(d)) {
      index.set(d, sessions.length)
      sessions.push(d)
    }
  }
  function exchangeTime(d, localHour) {
    if (!index.has(d)) return NaN
    const noon = Date.parse(d + 'T12:00:00Z')
    return noon + (localHour - Number(hour.format(noon))) * 3600000
  }
  const closeMS = d => exchangeTime(d, SHORT.has(d) ? 13 : 16)
  const shift = (d, n) => index.has(d) && Number.isInteger(n) ? sessions[index.get(d) + n] ?? null : null
  const calendar = Object.freeze({ shift, closeAt: d => index.has(d) ? iso(closeMS(d)) : null })

  const price = x => finite(x) ? '$' + x.toFixed(2) : '—'
  const percent = x => finite(x) ? (x * 100).toFixed(2) + '%' : '—'
  const multiple = x => finite(x) ? x.toFixed(2) + '×' : '—'
  const cents = n => Math.round(n * 100) / 100
  const sum = (a, key) => a.reduce((s, b) => s + b[key], 0)
  const avg = (a, key) => sum(a, key) / a.length
  const sign = side => side === 'long' ? 1 : -1
  const alignmentText = { long: '偏多', short: '偏空', neutral: '中性', unknown: '待核实' }
  const policyText = { allow: '允许', watch: '仅观察', block: '禁止' }
  const regimeText = { trend_up: '上升趋势', trend_down: '下降趋势', range: '震荡', panic: '恐慌' }
  const driverText = { stock: '个股', sector: '板块', market: '大盘', mixed: '混合' }
  function validPlan(s) {
    const k = sign(s.side)
    return [s.trigger, s.stop, s.target].every(positive) &&
      k * (s.trigger - s.stop) > 0 && k * (s.target - s.trigger) > 0
  }
  function plan(side, boundary, edge) {
    const k = sign(side), trigger = cents(boundary), stop = cents(edge * (1 - k * params.buffer))
    return { trigger, stop, target: cents(trigger + params.reward * (trigger - stop)) }
  }

  // Only examine the requested exchange sessions. A later revision cannot
  // overwrite a row that was visible to this snapshot.
  function readBars(ctx, end, now, warn) {
    const bars = new Map(), duplicates = new Set()
    const start = index.get(end) - params.slow - params.lifetime - 1
    for (const b of list(ctx.bars)) {
      const d = b?.date
      if (!index.has(d) || d > end || index.get(d) < start) continue
      const assumed = b.knownAt == null || b.knownAt === d
      const close = closeMS(d), seen = assumed ? close : time(b.knownAt)
      if (seen > now) continue
      if (!(seen >= close) || !filled(b.source) || b.stale || /\bIEX\b/i.test(b.source) ||
          ![b.open, b.high, b.low, b.close, b.volume].every(positive) ||
          b.high < Math.max(b.open, b.close) || b.low > Math.min(b.open, b.close)) {
        warn(d + ' 日线来源、时点或量价无效，不能用于确认。')
        continue
      }
      if (assumed) warn('研究假设：仅有日期的常规日线按美东交易所收盘时刻可知，含提前收盘。')
      if (bars.has(d)) duplicates.add(d)
      bars.set(d, { ...b, knownAt: iso(seen) })
    }
    for (const d of duplicates) {
      bars.delete(d)
      warn(d + ' 有重复日线，暂停使用。')
    }
    return bars
  }
  function windowAt(bars, d, n, cutoff) {
    const rows = []
    for (let i = 1 - n; i <= 0; i++) {
      const b = bars.get(shift(d, i))
      if (b && time(b.knownAt) <= cutoff) rows.push(b)
    }
    return rows
  }

  function inputsAt(ctx, now, issue) {
    function input(name, label) {
      const v = ctx.inputs?.[name]
      if (!v?.data || v.status !== 'ok' || v.stale || v.sessionDate !== ctx.sessionDate ||
          v.phase !== ctx.phase || !(time(v.asOf) <= now) || day.format(time(v.asOf)) !== ctx.sessionDate ||
          (ctx.phase === 'post' && time(v.asOf) < closeMS(ctx.sessionDate))) {
        issue(label + '缺失、过期或交易时点不符，暂停确认。')
        return null
      }
      return v.data
    }
    const env = input('regime', '市场环境'), strength = input('strength', '相对强弱')
    const regime = Object.hasOwn(regimeText, env?.state) ? env.state : 'unknown'
    const driver = Object.hasOwn(driverText, strength?.driver) ? strength.driver : 'unknown'
    const alignment = Object.hasOwn(alignmentText, strength?.alignment) ? strength.alignment : 'unknown'
    const excess = strength?.windows?.['1']?.stockExcess
    if (env && (regime === 'unknown' || !env.policy)) issue('市场状态或环境策略未知，暂不确认。')
    if (strength && (driver === 'unknown' || alignment === 'unknown' || !finite(excess))) {
      issue('驱动、强弱方向或单日对 SOX 超额收益不完整。')
    }
    return { regime, driver, alignment, policy: env?.policy, excess,
      complete: regime !== 'unknown' && driver !== 'unknown' && alignment !== 'unknown' && finite(excess) }
  }

  // Assign an event to the first FULL reaction session. Intraday extrema have
  // no timestamps, so a disclosure after the open cannot explain them yet.
  function newsAt(news, d, cutoff, now) {
    const from = exchangeTime(shift(d, -1), 9.5), to = exchangeTime(d, 9.5)
    const unique = new Map(), conflicts = new Set()
    for (const item of list(news)) {
      const at = time(item?.knownAt)
      if (!(at <= cutoff) || !filled(item.id) || !filled(item.source) || item.stale || item.cached) continue
      const id = item.id.trim(), prev = unique.get(id)
      if (prev && prev.tone !== item.tone) conflicts.add(id)
      if (!prev || at < time(prev.knownAt) || (at === time(prev.knownAt) && item.source < prev.source)) {
        unique.set(id, { id, tone: item.tone, source: item.source, knownAt: iso(at) })
      }
    }
    const visible = [...unique.values()].filter(e => time(e.knownAt) > from && time(e.knownAt) <= to)
    const clear = visible.filter(e => ['positive', 'negative'].includes(e.tone))
    // New contradictions can disqualify frozen evidence, never establish it.
    const revised = list(news).some(e => {
      const at = time(e?.knownAt)
      return at > cutoff && at <= now && filled(e.id) && filled(e.source) && !e.cached && !e.stale &&
        clear.some(first => first.id === e.id.trim() && first.tone !== e.tone)
    })
    const conflict = revised || visible.some(e => conflicts.has(e.id) || e.tone === 'mixed') || new Set(clear.map(e => e.tone)).size > 1
    clear.sort((a, b) => time(a.knownAt) - time(b.knownAt) || (a.id < b.id ? -1 : 1))
    return { event: conflict ? null : clear[0], conflict }
  }

  function check(label, actual, need, pass, gap) {
    return { label, actual, need, pass: !!pass, gap: pass ? '已满足' : gap }
  }
  const high = rows => Math.max(...rows.map(b => b.high))
  const low = rows => Math.min(...rows.map(b => b.low))
  const width = rows => high(rows) / low(rows) - 1

  function trend(rows, side) {
    const long = side === 'long', k = sign(side)
    const prior = rows.slice(0, -1), b = rows.at(-1), prev = prior.at(-1).close
    const fast = avg(prior.slice(-params.fast), 'close'), slow = avg(prior, 'close')
    const distance = Math.abs((long ? b.low : b.high) / fast - 1)
    const ratio = b.volume / avg(prior, 'volume')
    const tests = [
      check('前收 / 快线 / 慢线', [prev, fast, slow].map(price).join(' / '), long ? '前收 > MA5 > MA10' : '前收 < MA5 < MA10',
        k * (prev - fast) > 0 && k * (fast - slow) > 0, long ? '上升趋势未成立' : '下降趋势未成立'),
      check(long ? '低点距支撑' : '高点距阻力', percent(distance), '距前 MA5 ≤ ' + percent(params.touch),
        distance <= params.touch, '还差 ' + percent(distance - params.touch)),
      check(long ? '回踩收盘' : '反弹收盘', price(b.close), long ? '低于前收，守住支撑带' : '高于前收，未站稳阻力',
        k * (b.close - prev) < 0 && (long ? b.close >= fast * (1 - params.touch) : b.close <= fast), long ? '未回踩或跌离支撑' : '未反弹或已突破阻力'),
      check('调整量比', multiple(ratio), '≤ ' + multiple(params.dry), ratio <= params.dry, '需缩量 ' + multiple(ratio - params.dry))
    ]
    return { tests, ...plan(side, prev, long ? b.low : b.high), base: prior }
  }

  function platform(rows, side) {
    const box = rows.slice(-params.box), before = rows.slice(-2 * params.box, -params.box)
    const w = width(box), last = width(before), long = side === 'long'
    const tests = [
      check('平台振幅', percent(w), '≤ ' + percent(params.width), w <= params.width, '超出 ' + ((w - params.width) * 100).toFixed(2) + ' 个百分点'),
      check('区间收敛', percent(w), '不宽于前段 ' + percent(last), w <= last, '需收窄 ' + ((w - last) * 100).toFixed(2) + ' 个百分点'),
      check('平台下沿 / 上沿', price(low(box)) + ' / ' + price(high(box)), '上下沿可区分', high(box) > low(box), '区间为零')
    ]
    return { tests, ...plan(side, long ? high(box) : low(box), long ? low(box) : high(box)), base: box }
  }

  // Compare the reaction with the actual SOX index on the two corresponding
  // closes. SOXX is not a substitute. The confirmation uses strength at D+n.
  function reactionExcess(s, rows, cutoff) {
    const pair = rows.slice(-2)
    const values = []
    for (const b of pair) {
      const points = list(s.ctx.bench?.SOX).filter(p => {
        if (p?.date !== b.date) return false
        const close = closeMS(b.date), assumed = p.knownAt == null || p.knownAt === b.date
        const at = assumed ? close : time(p.knownAt)
        if (assumed) s.warnings.add('研究假设：仅有日期的 SOX 指数按交易所收盘时刻可知。')
        return at >= close && at <= cutoff && filled(p.source) && !p.stale && positive(p.value)
      })
      if (points.length !== 1) return null
      values.push(points[0].value)
    }
    return pair[1].close / pair[0].close - values[1] / values[0]
  }

  function reversal(rows, side, evidence) {
    const b = rows.at(-1), prev = rows.at(-2).close, long = side === 'long'
    const { event, conflict, excess } = evidence
    const expected = long ? 'negative' : 'positive', tone = long ? '利空' : '利好'
    const move = long ? 1 - b.low / prev : b.high / prev - 1
    const retreat = (long ? b.close - b.low : b.high - b.close) / (b.high - b.low || 1)
    const tests = [
      check('已知事件', event ? (event.tone === 'positive' ? '利好' : '利空') + ' · ' + event.source : '—',
        '开盘前明确' + tone, event?.tone === expected, conflict ? '消息证据冲突' : '缺已核实的' + tone),
      check(long ? '下探幅度' : '冲高幅度', percent(move), '≥ ' + percent(params.impulse), move >= params.impulse - 1e-12,
        '还差 ' + percent(params.impulse - move)),
      check(long ? '离开日低' : '离开日高', percent(retreat), '≥ 日内振幅的 ' + percent(params.retrace),
        retreat >= params.retrace, long ? '下探后尚未企稳' : '冲高后回落不足')
    ]
    if (tests[0].pass) {
      tests.push(check('事件日相对 SOX', percent(excess), long ? '< 0' : '> 0', finite(excess) && sign(side) * excess < 0,
        finite(excess) ? (long ? '未出现相对弱势' : '未出现相对强势') : '缺事件日或前一日 SOX'))
    }
    return { tests, event, ...plan(side, long ? b.high : b.low, long ? b.low : b.high), base: rows.slice(0, -1) }
  }

  // Named, separately callable recognizers share mirrored long/short math.
  const rules = [
    ['pullback_long', '上升趋势回踩收复', 'long', trend, params.normalVolume],
    ['breakout_long', '平台放量突破', 'long', platform, params.expansion],
    ['bad_news_reversal_long', '利空消化反转', 'long', reversal, params.normalVolume],
    ['rally_short', '下跌趋势反弹受阻', 'short', trend, params.normalVolume],
    ['breakdown_short', '平台放量跌破', 'short', platform, params.expansion],
    ['good_news_reversal_short', '利好兑现反转', 'short', reversal, params.normalVolume]
  ].map(([id, name, side, detect, volume]) => ({
    id, name, side, detect, volume, needed: detect === platform ? 2 * params.box : params.slow + 1
  }))

  function snapshot(ctx) {
    const { asOf, sessionDate: date, phase } = ctx
    const now = time(asOf), closed = phase === 'post', end = closed ? date : shift(date, -1)
    const issues = new Set(), warnings = new Set()
    const issue = msg => issues.add(msg)
    const valid = finite(now) && index.has(date) && day.format(now) === date &&
      ['pre', 'intra', 'post'].includes(phase) && (!closed || now >= closeMS(date))
    if (!valid) issue('美东交易日、时段或 UTC 时点无效，或尚未收盘。日历覆盖 2021–2028 年。')
    const bars = valid ? readBars(ctx, end, now, msg => warnings.add(msg)) : new Map()
    const today = bars.get(end)
    if (valid && !today) issue('缺少 ' + end + ' 已核验的常规日线，暂停量价确认。')
    const env = valid ? inputsAt(ctx, now, issue) : { alignment: 'unknown' }
    let quote = null
    const q = ctx.quote
    if (valid && !closed && q) {
      const t = time(q.knownAt)
      const accepted = phase === 'intra' ? ['regular', 'intra', '盘中'] : ['pre', '盘前']
      if (t <= now && now - t < params.quoteMinutes * 60000 && day.format(t) === date &&
          accepted.includes(q.session) && positive(q.price) && q.stale === false && filled(q.source)) quote = q
      else warnings.add('报价过期、来源或时段不符，忽略盘中距离。')
    }
    return { ctx, date, now, valid, closed, end, bars, today, env, quote, issues, warnings, issue }
  }

  // Read only the decisions available before this scan. No execution / fills here.
  function priorDecisions(s, supplied) {
    const { ctx, now, date } = s
    const active = new Map(), done = new Set(), triggered = new Map(), seen = new Set(), retired = new Set()
    const sameDay = new Set(), disputed = new Set(), extra = []
    const fields = ['patternId', 'side', 'createdAt', 'trigger', 'stop', 'target', 'expiresOn', 'ruleVersion', 'regime', 'driver']
    function add(setup) {
      if (!filled(setup?.setupId) || !(time(setup.createdAt) <= now) || !rules.some(r => r.id === setup.patternId)) return
      const previous = active.get(setup.setupId)
      if (previous && fields.some(k => previous[k] !== setup[k])) {
        disputed.add(previous.patternId)
        s.issue('相同候选 ID 的冻结信息冲突，以先前记录跟踪，暂停触发。')
      } else active.set(setup.setupId, setup)
      if (time(setup.triggeredAt) <= now) triggered.set(setup.setupId, setup.triggeredAt)
    }
    function observe(e) {
      if (!(time(e?.at) <= now)) return
      seen.add(e.eventId)
      if (e.type === 'CANDIDATE') add(e.payload?.setup)
      if (e.type === 'TRIGGERED') triggered.set(e.setupId, e.at)
      if (['FILLED', 'EXITED', 'INVALIDATED', 'EXPIRED'].includes(e.type)) {
        done.add(e.setupId)
        if (day.format(time(e.at)) === date) retired.add(e.setupId)
      }
    }
    const upstream = ctx.inputs?.opportunities
    if (upstream?.data?.book && time(upstream.asOf) <= now) {
      for (const row of Object.values(upstream.data.book.byId || {})) {
        if (!row?.setup) continue
        add(row.setup)
        for (const e of list(row.events)) observe(e)
        if (row.status === 'triggered' && !triggered.has(row.setup.setupId)) triggered.set(row.setup.setupId, upstream.asOf)
        if (['filled', 'exited', 'invalidated', 'expired'].includes(row.status)) done.add(row.setup.setupId)
      }
    }
    for (const e of list(ctx.config?.events)) observe(e)
    for (const setup of list(ctx.config?.activeSetups)) add(setup)
    if (supplied) {
      for (const e of list(supplied.data?.events)) observe(e)
      for (const setup of list(supplied.data?.setups)) add(setup)
    }
    const current = new Map(), ended = new Map()
    for (const [id, setup] of active) {
      const at = triggered.get(id)
      if (at && day.format(time(at)) === date) sameDay.add(setup.side)
      if (done.has(id)) {
        if (retired.has(id) || day.format(time(setup.createdAt)) === date) ended.set(setup.patternId, setup)
      } else {
        const copy = { ...setup }
        if (at) copy.triggeredAt = at
        else delete copy.triggeredAt
        if (current.has(setup.patternId)) {
          disputed.add(setup.patternId)
          s.issue('同一形态有多个活动记录，继续检查失效与到期，暂停触发。')
          extra.push(copy)
        } else current.set(setup.patternId, copy)
      }
    }
    return { current, ended, seen, sameDay, done, disputed, extra }
  }

  // Keep the wire setup self-contained. The ID binds the original volume sum
  // and the source identity. Revised evidence cannot silently replace either.
  function identify(rule, date, found) {
    const event = found.event
    const key = [params.version, rule.id, date, sum(found.base, 'volume')]
    if (event) key.push(event.id, event.source, event.tone, event.knownAt)
    return key.map(v => encodeURIComponent(v)).join(':')
  }
  function freeze(rule, s, d, found) {
    const { trigger, stop, target } = found
    return {
      setupId: identify(rule, d, found), patternId: rule.id, side: rule.side,
      createdAt: s.ctx.asOf, trigger, stop, target, expiresOn: shift(d, params.lifetime),
      ruleVersion: params.version, regime: s.env.regime, driver: s.env.driver
    }
  }
  function inspectBase(rule, s, d, active) {
    const cutoff = active ? time(active.createdAt) : s.now
    const rows = windowAt(s.bars, d, rule.needed, cutoff)
    if (rows.length !== rule.needed) {
      const gap = '缺 ' + (rule.needed - rows.length) + ' 个交易日'
      s.issue('量价窗口缺行或当时尚不可知，暂停相关形态。')
      return { tests: [check('连续日线', rows.length + ' 日', rule.needed + ' 日', false, gap)] }
    }
    const news = rule.detect === reversal ? newsAt(s.ctx.news, d, cutoff, s.now) : null
    if (news?.event) {
      news.excess = reactionExcess(s, rows, cutoff)
      if (!finite(news.excess)) s.issue('事件日与前一交易日 SOX 未对齐，暂停相关反转。')
    }
    const found = rule.detect(rows, rule.side, news)
    if (news && !found.tests[0].pass) {
      if (news.conflict) s.issue('事件语义冲突，暂停相关反转。')
      else if (!news.event || active) s.issue('缺少可核实的事件 ID、来源、语义或时间，仅限制相关反转。')
    }
    if (active && (active.setupId !== identify(rule, d, found) ||
        active.trigger !== found.trigger || active.stop !== found.stop || active.target !== found.target ||
        active.expiresOn !== shift(d, params.lifetime))) {
      found.tests.push(check('冻结依据', '不一致', '候选日原始量价和事件', false, '核对候选价位、期限、均量与事件'))
      s.issue('候选依据缺失或已修订，不重设基准。')
    }
    return found
  }

  function tracking(rule, s, a, d) {
    const long = rule.side === 'long'
    if (!validPlan(a) || a.side !== rule.side) return { type: 'INVALIDATED', reason: '价位顺序错误或风险为零' }
    if (!index.has(a.expiresOn) || a.expiresOn <= d || !index.has(d)) {
      return { type: 'INVALIDATED', reason: '候选日或有效期无效' }
    }
    let gap = false
    for (let i = index.get(d) + 1; i <= Math.min(index.get(s.end), index.get(a.expiresOn)); i++) {
      const b = s.bars.get(sessions[i])
      if (!b) gap = true
      else if (long ? b.low <= a.stop : b.high >= a.stop) {
        return { type: 'INVALIDATED', reason: b.date + (long ? ' 最低价 ' + price(b.low) : ' 最高价 ' + price(b.high)) +
          ' 触及失效位 ' + price(a.stop) }
      }
    }
    if (s.date > a.expiresOn) return { type: 'EXPIRED', reason: '已过最后有效交易日 ' + a.expiresOn }
    if (gap) s.issue('跟踪期间日线缺行，无法排除已失效，暂停触发。')
    return { gap }
  }

  function confirmations(rule, s, row, base, ready) {
    const a = row.setup, long = rule.side === 'long', k = sign(rule.side)
    const { today, env, quote } = s
    const b = ready && s.closed ? today : null
    const reference = b?.close ?? quote?.price ?? today?.close
    const crossed = b && k * (b.close - a.trigger) > 0
    const vol = base && avg(base, 'volume'), ratio = b && vol ? b.volume / vol : null
    const needed = base && Math.ceil(sum(base, 'volume') * rule.volume / base.length)
    const enough = b && vol && b.volume >= needed
    const distance = k * (a.trigger - reference)
    const priceGap = !b ? '等待完整收盘' : distance === 0 ? '收盘须越过边界' :
      '还差 ' + price(distance) + ' ' + (long ? '上破' : '下破')
    row.distance = finite(distance) ? distance : null
    row.quoted = !!quote
    row.confirm = [
      check('收盘确认', b ? price(b.close) : '待收盘', (long ? '> ' : '< ') + price(a.trigger), crossed, priceGap),
      check('确认量比', finite(ratio) ? multiple(ratio) + ' · ' + b.volume.toLocaleString('zh-CN') + ' 股' : '—',
        '≥ ' + multiple(rule.volume), enough, finite(ratio) ?
          '成交量还差 ' + (needed - b.volume).toLocaleString('zh-CN') + ' 股' : '待完整成交量'),
      check('强弱方向', alignmentText[env.alignment], alignmentText[rule.side], env.alignment === rule.side,
        '等待强弱转为' + alignmentText[rule.side]),
      check('单日相对 SOX', percent(env.excess), long ? '> 0' : '< 0', k * env.excess > 0,
        finite(env.excess) ? (long ? '需跑赢费半' : '需跑输费半') : '缺单日超额收益')
    ]
    if (base) row.volume = vol
    row.raw = crossed && enough
  }

  function candidate(rule, s, prior) {
    const { id, name, side } = rule
    const active = prior.current.get(id), ended = prior.ended.get(id)
    const a = active || ended
    const d = a ? day.format(time(a.createdAt)) : s.end
    const value = s.env.policy?.[id]
    const policy = Object.hasOwn(policyText, value) ? value : null
    if (s.env.policy && !Object.hasOwn(policyText, policy)) s.issue(name + '缺少有效环境策略。')
    const row = { id, name, side, policy, date: d, tests: [], confirm: [], state: 'none' }
    if (!s.valid || !d) return { ...row, state: 'missing', reason: '待核对交易日与时段' }
    const base = inspectBase(rule, s, d, a)
    row.tests = base.tests
    row.news = base.event
    const structure = base.tests.every(t => t.pass)
    const allowed = policy === 'allow' && s.env.complete
    const hasPolicy = Object.hasOwn(policyText, policy)
    const checks = [
      check('环境策略', policyText[policy] || '—', '允许', policy === 'allow', hasPolicy ? '环境' + policyText[policy] : '缺环境策略'),
      check('上游数据', s.env.complete ? '完整' : '待补齐', '同日环境与强弱', s.env.complete, '缺环境或强弱数据')
    ]
    row.tests = [...base.tests, ...checks]
    if (ended && !active) return { ...row, setup: a, state: 'ended', reason: '本日已结束跟踪' }
    if (a) {
      row.setup = a
      const lifecycle = tracking(rule, s, a, d)
      if (lifecycle.type) return { ...row, state: 'ended', ...lifecycle }
      row.state = a.triggeredAt ? 'triggered' : 'candidate'
      const ready = s.date > d && !lifecycle.gap && s.closed
      confirmations(rule, s, row, base.base, ready)
      if (prior.disputed.has(id)) return { ...row, reason: '活动候选记录冲突，暂停触发', raw: false }
      if (a.triggeredAt) return { ...row, reason: '已触发，等待成交登记', raw: false }
      if (lifecycle.gap) return { ...row, raw: false, reason: '跟踪日线缺行' }
      if (a.ruleVersion !== params.version) {
        s.issue('规则版本不符，只跟踪失效与到期。')
        return { ...row, raw: false, reason: '核对规则版本' }
      }
      row.raw = !!(row.raw && structure && allowed)
      row.reason = row.tests.concat(row.confirm).find(t => !t.pass)?.gap || '量价与强弱均确认'
      if (row.raw && row.confirm.every(t => t.pass)) row.type = 'TRIGGERED'
      return row
    }
    const failed = row.tests.find(t => !t.pass)
    if (!base.base) return { ...row, state: 'missing', reason: failed.gap }
    if (!structure) return { ...row, reason: failed.gap }
    const draft = freeze(rule, s, d, base)
    if (!validPlan(draft) || !draft.expiresOn) {
      s.issue('价格风险无效或交易日历不足，不能建立候选。')
      return { ...row, reason: '价位顺序、风险或有效期无效' }
    }
    row.projected = draft
    if (!allowed || !s.closed || prior.done.has(draft.setupId)) {
      const blocked = policy === 'block'
      return { ...row, state: blocked ? 'blocked' : 'watch', reason: (blocked ? '' : '观察候选，') + (failed?.gap || '等待正式收盘') }
    }
    row.state = 'candidate'
    row.type = 'CANDIDATE'
    row.setup = draft
    row.reason = '等待下一交易日收盘'
    confirmations(rule, s, row, base.base, false)
    return row
  }

  function resolve(rows, s, prior) {
    const sides = new Set(prior.sameDay)
    for (const row of rows) if (row.raw) sides.add(row.side)
    if (sides.size < 2) return
    for (const row of rows.filter(r => r.raw)) {
      row.type = null
      row.reason = '同日多空量价冲突，暂停触发'
      row.confirm.push(check('方向冲突', '多空同时满足量价', '方向唯一', false, row.reason))
    }
    s.issue('相反方向的量价信号同时出现，不新增触发。')
  }

  function evaluate(ctx, focus) {
    const s = snapshot(ctx), prior = priorDecisions(s)
    // A single-rule call also checks live opponents, so it cannot bypass the
    // same-day direction veto. Unrelated detectors need not run.
    const selected = focus ? rules.filter(r => r === focus || (r.side !== focus.side && prior.current.has(r.id))) : rules
    const rows = selected.map(rule => candidate(rule, s, prior))
    resolve(rows, s, prior)
    const events = [], setups = []
    // More than one active record for a pattern is unexpected. Quarantine
    // duplicates without losing stop/expiry checks for any individual ID.
    const extra = prior.extra.map(setup => {
      const rule = rules.find(r => r.id === setup.patternId)
      return candidate(rule, s, { ...prior, current: new Map([[rule.id, setup]]) })
    })
    for (const row of rows.concat(extra)) {
      const { type, setup, reason } = row
      if (!setup) continue
      if (type) {
        const { setupId } = setup
        const eventId = setupId + ':' + type
        const payload = type === 'CANDIDATE' ? { setup } : { reason }
        if (type === 'TRIGGERED') {
          Object.assign(payload, { regime: s.env.regime, driver: s.env.driver })
          row.setup = { ...setup, triggeredAt: ctx.asOf }
          row.state = 'triggered'
          row.reason = '收盘已确认，等待成交登记'
        }
        if (!prior.seen.has(eventId)) events.push({ eventId, setupId, type, at: ctx.asOf, payload })
      }
      if (row.state === 'candidate' || row.state === 'triggered') setups.push(row.setup)
    }
    if (!s.valid) setups.push(...prior.current.values(), ...prior.extra)
    const status = !s.valid || !s.today ? 'unavailable' : s.issues.size ? 'partial' : 'ok'
    const reasons = rows.map(r => r.name + ' · ' + r.reason)
    const result = { version: 1, asOf: ctx.asOf, sessionDate: ctx.sessionDate, phase: ctx.phase, status,
      data: { setups, events }, reasons, warnings: [...s.issues, ...s.warnings] }
    return { result, rows, s }
  }

  const compute = (ctx = {}) => evaluate(ctx).result
  const recognizers = Object.freeze(Object.fromEntries(rules.map(rule =>
    [rule.id, (ctx = {}) => evaluate(ctx, rule).rows.find(row => row.id === rule.id)])))

  // The supplied result owns the visible state. Rebuild only the evidence from
  // its frozen sessions, even after the result was serialized by the host.
  function viewModel(ctx) {
    const result = ctx.inputs?.patterns
    if (!result) return evaluate(ctx)
    const s = snapshot(ctx)
    if (!s.valid || result.sessionDate !== s.date || result.phase !== ctx.phase || !(time(result.asOf) <= s.now)) {
      s.valid = false
      s.issue('形态结果的日期或时段不符，等待重新计算。')
      return { s, rows: rules.map(r => candidate(r, s, { current: new Map(), ended: new Map() })),
        result: { status: 'unavailable', warnings: [...s.issues] } }
    }
    const prior = priorDecisions(s, result)
    const rows = rules.map((rule, i) => {
      const setup = list(result.data?.setups).find(a => a.patternId === rule.id)
      const row = candidate(rule, s, prior)
      const reason = result.reasons?.[i]
      if (typeof reason === 'string' && reason.startsWith(rule.name + ' · ')) row.reason = reason.slice(rule.name.length + 3)
      if (setup) {
        row.setup = prior.current.get(rule.id) || setup
        row.state = row.setup.triggeredAt ? 'triggered' : 'candidate'
      } else if (row.state === 'candidate' || row.state === 'triggered') {
        row.state = 'none'
        row.setup = null
        row.reason = '本次结果未列入候选'
      }
      return row
    })
    resolve(rows, s, prior)
    return { result, rows, s }
  }

  const states = {
    candidate: '候选', triggered: '已触发', watch: '观察', blocked: '禁止',
    none: '未形成', missing: '缺数据', ended: '已结束'
  }
  const phaseText = { pre: '盘前', intra: '盘中', post: '盘后' }
  const icons = [
    '2,21 10,17 17,6 25,12 32,12 42,2',
    '2,16 9,9 16,15 23,10 30,14 36,5 42,2',
    '2,7 10,10 18,21 25,17 33,6 42,4'
  ]
  function hint(row) {
    const reason = row.reason
    if (row.state === 'candidate' && finite(row.distance) && reason.includes('等待')) {
      if (row.distance > 0) return '距触发位 ' + price(row.distance) + '，' + reason
      if (row.quoted) return '报价已达边界，' + reason
    }
    if (row.state === 'none') {
      const first = row.tests.find(t => !t.pass)
      if (first && /^(超出|还差|需收窄|需缩量)/.test(reason)) return first.label + ' · ' + first.actual + '，要求 ' + first.need
    }
    return reason
  }
  function checks(row) { return row.tests.concat(row.confirm) }
  function score(row) {
    const tests = checks(row)
    return (row.state === 'candidate' ? 2 : row.state === 'watch' ? 1 : 0) +
      tests.filter(t => t.pass).length / (tests.length || 1)
  }
  function mount(root, ctx = {}) {
    const view = viewModel(ctx)
    const { s, result } = view
    // A policy change suspends confirmation without deleting the frozen plan.
    const rows = view.rows.map(row => {
      if (row.state !== 'candidate' || row.policy === 'allow' && s.env.complete) return row
      return { ...row, state: row.policy === 'block' ? 'blocked' : 'watch' }
    })
    const doc = root.ownerDocument
    const el = (tag, cls, content) => {
      const node = doc.createElement(tag)
      if (cls) node.className = cls
      if (content != null) node.textContent = content
      return node
    }
    const box = cls => el('div', cls)
    const text = (str, cls) => el('span', cls, str)
    const stat = (name, value, cls) => {
      const card = box('pt-stat')
      card.append(text(name), el('b', cls, value))
      return card
    }
    const wrap = el('section', 'nvda-patterns pt-scan')
    wrap.setAttribute('aria-label', '六大交易形态')
    const head = box('pt-head')
    const title = box('pt-title')
    title.append(el('h2', '', '六大交易形态'), text((s.date || '未选择日期') + ' · ' + (phaseText[ctx.phase] || '时段待核') + ' ET'))
    const stats = box('pt-stats')
    const count = state => rows.filter(r => r.state === state).length
    const alignment = s.env.alignment
    stats.append(stat(s.quote ? '参考报价' : '常规收盘', price(s.quote?.price ?? s.today?.close)),
      stat('强弱方向', alignmentText[alignment], 'pt-' + alignment),
      stat('有效候选', count('candidate')), stat('已触发待成交', count('triggered'), count('triggered') ? 'pt-accent' : ''))
    head.append(title, stats)
    wrap.append(head)

    const lead = box('pt-lead')
    const best = rows.filter(r => !['ended', 'missing', 'blocked'].includes(r.state))
      .sort((a, b) => score(b) - score(a))[0]
    const hit = rows.filter(r => r.state === 'triggered')
    if (hit.length) lead.append(el('strong', '', '已触发'), text(hit.map(r => r.name).join('、') + '。等待成交登记，继续检查失效位与到期日。'))
    else if (best && result.status !== 'unavailable') {
      lead.append(el('strong', '', '最接近'), text(best.name + ' · ' + hint(best)))
    } else lead.append(el('strong', '', '暂无触发'), text(result.warnings?.[0] || '未找到可继续跟踪的形态。'))
    wrap.append(lead)
    if (s.quote) wrap.append(el('p', 'pt-foot', s.quote.source + ' · ' + s.quote.knownAt + ' · 独立报价，仅估算距离。'))
    const notices = list(result.warnings)
    if (notices.length) {
      const info = el('details', 'pt-notices')
      info.append(el('summary', '', (result.status === 'ok' ? '数据说明' : '数据缺口与假设') + '（' + notices.length + '）'))
      for (const note of notices) info.append(el('p', '', note))
      wrap.append(info)
    }

    const panel = box('pt-panel'), tools = box('pt-tools'), buttons = box('pt-buttons')
    buttons.setAttribute('role', 'group')
    buttons.setAttribute('aria-label', '按方向筛选')
    let side = 'all'
    const status = el('select', 'pt-select')
    status.setAttribute('aria-label', '按形态状态筛选')
    for (const [value, label] of Object.entries({ all: '全部状态', ...states })) {
      const opt = el('option', '', label)
      opt.value = value
      status.append(opt)
    }
    const tally = text('', 'pt-count')
    tally.setAttribute('role', 'status')
    const heading = box('pt-grid pt-columns')
    for (const label of ['交易形态', '状态', '已满足条件', '判定依据', '触发 / 失效', '']) heading.append(text(label))
    const table = box('pt-table')
    const empty = el('p', 'pt-empty', '该筛选下没有形态。可切换方向或选择全部状态。')
    function filter() {
      for (const b of buttons.children) b.setAttribute('aria-pressed', String(b.value === side))
      let visible = 0
      rows.forEach((r, i) => {
        const show = (side === 'all' || side === r.side) && (status.value === 'all' || status.value === r.state)
        table.children[i].hidden = !show
        if (show) visible++
      })
      tally.textContent = visible + ' / ' + rows.length + ' 项'
      empty.hidden = visible > 0
    }
    for (const [value, name] of [['all', '全部'], ['long', '做多'], ['short', '做空']]) {
      const b = el('button', '', name)
      b.value = value
      b.type = 'button'
      b.addEventListener('click', () => { side = value; filter() })
      buttons.append(b)
    }
    status.addEventListener('change', filter)
    tools.append(buttons, status, tally)
    panel.append(tools, heading, table, empty)

    function glyph(i) {
      const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg')
      svg.setAttribute('viewBox', '0 0 44 24')
      svg.setAttribute('aria-hidden', 'true')
      const line = doc.createElementNS(svg.namespaceURI, 'polyline')
      line.setAttribute('points', icons[i % 3])
      if (i >= 3) line.setAttribute('transform', 'translate(0 24) scale(1 -1)')
      svg.append(line)
      return svg
    }
    function expanded(row) {
      const details = box('pt-detail')
      const a = row.setup || row.projected
      if (a) {
        const risk = Math.abs(a.trigger - a.stop)
        const metrics = box('pt-plan')
        metrics.append(stat('触发位', price(a.trigger)), stat('失效位', price(a.stop)), stat('计划目标', price(a.target)),
          stat('初始风险 / 股', validPlan(a) ? price(risk) : '无效'),
          stat('计划盈亏比', validPlan(a) ? (Math.abs(a.target - a.trigger) / risk).toFixed(2) + ' : 1' : '无效'),
          stat('最后有效日', a.expiresOn))
        details.append(metrics)
        const basis = (row.setup ? '冻结于 ' : '观察测算，尚未冻结 · ') + row.date +
          (row.volume ? ' · 基准均量 ' + row.volume.toLocaleString('zh-CN', { maximumFractionDigits: 1 }) + ' 股' : '')
        details.append(el('p', '', basis + ' · ' + (a.side === 'long' ? '最低价 ≤ ' : '最高价 ≥ ') + price(a.stop) +
          ' 即失效，优先于触发。'))
        if (finite(time(row.setup?.triggeredAt)) && day.format(time(row.setup.triggeredAt)) !== s.date) {
          details.append(el('p', '', '下方条件为本次复核，原触发状态保留至成交、失效或到期。'))
        }
        if (row.setup) details.append(el('p', '', '候选环境 ' + (regimeText[a.regime] || '待核') + ' · 驱动 ' +
          (driverText[a.driver] || '待核') + (row.setup.triggeredAt ? ' · 已触发于 ' + row.setup.triggeredAt : '')))
      } else details.append(el('p', '', '尚无冻结价位。形成候选后显示触发位、失效位、目标和风险。'))
      if (row.news) details.append(el('p', '', '事件 ' + row.news.id + ' · ' + row.news.source + ' · 已知于 ' + row.news.knownAt))
      const grid = box('pt-tests')
      const labels = ['检查项', '实测', '门槛', '差距']
      const bar = box('pt-test pt-labels')
      for (const label of labels) bar.append(text(label))
      grid.append(bar)
      for (const t of checks(row)) {
        const line = box('pt-test')
        ;[t.label, t.actual, t.need, t.gap].forEach((v, i) => {
          const cell = text(v, i === 3 ? t.pass ? 'pt-accent' : 'pt-wait' : '')
          cell.dataset.label = labels[i]
          line.append(cell)
        })
        grid.append(line)
      }
      details.append(grid)
      return details
    }
    rows.forEach((row, i) => {
      const node = el('details', 'pt-row'), main = el('summary', 'pt-grid')
      const identity = text('', 'pt-identity pt-' + row.side)
      const words = text('')
      words.append(el('b', '', row.name), el('small', '', (row.side === 'long' ? '做多' : '做空') +
        ' · ' + (policyText[row.policy] || '策略待核')))
      identity.append(glyph(i), words)
      const tests = checks(row), n = tests.filter(t => t.pass).length
      const progress = text('', 'pt-progress')
      const track = el('meter')
      track.min = 0
      track.max = tests.length || 1
      track.value = n
      track.setAttribute('aria-label', '已满足条件')
      progress.append(track, text(tests.length ? n + ' / ' + tests.length : '—'))
      const a = row.setup
      const edges = text(a ? price(a.trigger) + ' / ' + price(a.stop) : '未冻结', 'pt-edges')
      main.append(identity, text(states[row.state], 'pt-state pt-' + row.state), progress, text(hint(row), 'pt-why'), edges,
        text('›', 'pt-chevron'))
      node.append(main, expanded(row))
      table.append(node)
    })
    wrap.append(panel, el('p', 'pt-foot', '仅按常规收盘确认 · 盘中报价只用于估算距离 · 触发后最早下一可交易时点成交 · 研究规则 ' + params.version))
    filter()
    root.replaceChildren(wrap)
    return () => { if (wrap.parentNode === root) wrap.remove() }
  }

  const api = Object.freeze({ compute, mount, recognizers, params, calendar })
  ;(globalThis.NVDAResearch ??= {})['patterns'] = api
  if (typeof module === 'object' && module.exports) module.exports = api
})()
