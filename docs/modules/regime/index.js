;(function () {
  'use strict'

  // Fixed research thresholds. The classification deliberately ignores the ticker,
  // its quote, the news feed and any previously mounted result.
  const rules = Object.freeze({
    version: '1.0.0', fast: 20, slow: 50, step: 5, sessions: 252,
    fastSlope: 0.0015, slowSlope: 0.0005, momentum: 0.005, confirm: 2,
    strongReturn: 0.04, strongSpread: 0.01,
    baseline: 40, quantile: 0.75, drop: 0.05, loss: 0.01, lossDays: 2,
    surge: 1.5, shockVol: 0.30, calmDrop: 0.03, calmRatio: 1.1, calmVol: 0.24, calmDays: 2
  })
  const warmup = Math.max(rules.slow + rules.step, rules.baseline + 2 * rules.step)
  const states = { trend_up: '上涨趋势', trend_down: '下跌趋势', range: '震荡', panic: '恐慌', unknown: '数据不足' }
  const patterns = {
    pullback_long: '回调做多', breakout_long: '突破做多', bad_news_reversal_long: '利空反转做多',
    rally_short: '反弹做空', breakdown_short: '跌破做空', good_news_reversal_short: '利好反转做空'
  }
  const ids = Object.keys(patterns)
  const decisions = { allow: '放行', watch: '观察', block: '限制' }
  const number = n => Number.isFinite(n) ? n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'
  const pct = (n, signed = false) => Number.isFinite(n) ? (signed && n > 0 ? '+' : '') + (n * 100).toFixed(2) + '%' : '—'

  // Same exception list as assets/market-adapter.js. Its public lastClose()
  // does not expose a session list, and this script can run on its own.
  const closed = new Set([
    '2021-01-01 2021-01-18 2021-02-15 2021-04-02 2021-05-31 2021-07-05 2021-09-06 2021-11-25 2021-12-24',
    '2022-01-17 2022-02-21 2022-04-15 2022-05-30 2022-06-20 2022-07-04 2022-09-05 2022-11-24 2022-12-26',
    '2023-01-02 2023-01-16 2023-02-20 2023-04-07 2023-05-29 2023-06-19 2023-07-04 2023-09-04 2023-11-23 2023-12-25',
    '2024-01-01 2024-01-15 2024-02-19 2024-03-29 2024-05-27 2024-06-19 2024-07-04 2024-09-02 2024-11-28 2024-12-25',
    '2025-01-01 2025-01-09 2025-01-20 2025-02-17 2025-04-18 2025-05-26 2025-06-19 2025-07-04 2025-09-01 2025-11-27 2025-12-25',
    '2026-01-01 2026-01-19 2026-02-16 2026-04-03 2026-05-25 2026-06-19 2026-07-03 2026-09-07 2026-11-26 2026-12-25',
    '2027-01-01 2027-01-18 2027-02-15 2027-03-26 2027-05-31 2027-06-18 2027-07-05 2027-09-06 2027-11-25 2027-12-24',
    '2028-01-17 2028-02-21 2028-04-14 2028-05-29 2028-06-19 2028-07-04 2028-09-04 2028-11-23 2028-12-25'
  ].join(' ').split(' '))
  const early = new Set('2021-11-26 2022-11-25 2023-07-03 2023-11-24 2024-07-03 2024-11-29 2024-12-24 2025-07-03 2025-11-28 2025-12-24 2026-11-27 2026-12-24 2027-11-26 2028-07-03 2028-11-24'.split(' '))
  const calendar = []
  for (let t = Date.UTC(2021, 0); t < Date.UTC(2029, 0); t += 86400000) {
    const d = new Date(t), date = d.toISOString().slice(0, 10)
    if (d.getUTCDay() % 6 && !closed.has(date)) calendar.push(date)
  }
  const ordinal = new Map(calendar.map((date, i) => [date, i]))
  const ny = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    hourCycle: 'h23', hour: '2-digit', minute: '2-digit'
  })
  // One calendar-day window per close. Reject an explicitly early observation
  // or a correction published on a later NY date instead of rewriting a prefix.
  const windows = new Map(calendar.map(date => {
    const noon = Date.parse(date + 'T12:00:00Z')
    const midnight = noon - Number(ny.format(noon).slice(-5, -3)) * 3600000
    return [date, { close: midnight + (early.has(date) ? 13 : 16) * 3600000, end: midnight + 86400000 }]
  }))
  const blank = {
    close: null, change: null, ma20: null, ma50: null, slope20: null, slope50: null,
    return20: null, spread: null, drawdown5: null, drawdown20: null, lossDays: null,
    rv5: null, volBaseline: null, shockLine: null, calmLine: null, shock: null, calm: null, candidate: null
  }
  function validDate(d) {
    return typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) &&
      Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d
  }
  function stamp(iso) {
    return typeof iso === 'string' && /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?Z$/.test(iso) &&
      validDate(iso.slice(0, 10)) ? Date.parse(iso) : NaN
  }
  function cutoff(sessionDate, phase, now) {
    if (!validDate(sessionDate) || !Number.isFinite(now) || !['pre', 'intra', 'post'].includes(phase)) return null
    const local = ny.format(now), today = local.slice(0, 10)
    if ([sessionDate, today].some(d => d < '2021-01-01' || d > '2028-12-31')) return null
    const isClosed = local.slice(-5) >= (early.has(today) ? '13:00' : '16:00')
    const expected = calendar.findLast(d => d < sessionDate || (d === sessionDate && phase === 'post'))
    const available = calendar.findLast(d => d < today || (d === today && isClosed))
    if (!expected || !available || expected > available) return null
    return { date: expected, stale: expected < available }
  }

  // Filter time and date before touching prices. An undated publication of a
  // macro observation cannot be inferred from its observation date.
  function readSeries(rows, key, end, now) {
    const values = new Map(), duplicates = new Set()
    let rejected = 0, assumed = 0
    for (const row of Array.isArray(rows) ? rows : []) {
      const date = row?.date
      if (date > end) continue
      const core = key === 'IXIC' || key === 'SOX'
      const window = windows.get(date)
      const implicit = row?.knownAt == null && core
      const at = implicit ? window?.close : stamp(row?.knownAt)
      if (at > now) continue
      if (!window || !Number.isFinite(at) || (core && (at < window.close || at >= window.end)) ||
          !Number.isFinite(row.value) || (key !== 'US10' && row.value <= 0) ||
          row.stale === true || /\bIEX\b/i.test(row.source || '') || (key === 'SOX' && /\bSOXX\b/i.test(row.source || ''))) {
        rejected++
        continue
      }
      if (values.has(date) || duplicates.has(date)) {
        duplicates.add(date)
        values.delete(date)
        rejected++
        continue
      }
      if (implicit) assumed++
      values.set(date, row)
    }
    const last = calendar.findLast(d => values.has(d))
    const row = values.get(last)
    const info = {
      date: last ?? null, value: row?.value ?? null, count: values.size, rejected, assumed,
      source: typeof row?.source === 'string' ? row.source : null,
      lag: last ? ordinal.get(end) - ordinal.get(last) : null
    }
    return { values, info }
  }

  const mean = a => a.reduce((sum, x) => sum + x, 0) / a.length
  const ratio = (a, b) => a / b - 1
  function indicators(prices, volatility) {
    const r = rules, close = prices.at(-1)
    const ma = (n, lag = 0) => mean(prices.slice(-n - lag, lag ? -lag : undefined))
    const ma20 = prices.length >= r.fast ? ma(r.fast) : null
    const ma50 = prices.length >= r.slow ? ma(r.slow) : null
    const change = prices.length > 1 ? ratio(close, prices.at(-2)) : null
    const basic = { close, ma20, ma50, change }
    if (prices.length <= r.step) return basic
    const daily = prices.slice(-r.step).map((price, i) => ratio(price, prices.at(i - r.step - 1)))
    const rv5 = Math.sqrt(mean(daily.map(x => x * x)) * r.sessions)
    volatility.push(rv5)
    if (prices.length < warmup) return basic
    // Only prior windows ending at or before t-step, disjoint from today's returns.
    const past = volatility.slice(-r.baseline - r.step, -r.step).sort((a, b) => a - b)
    const volBaseline = past[Math.ceil(r.quantile * past.length) - 1]
    const drawdown5 = ratio(close, Math.max(...prices.slice(-r.step - 1)))
    const drawdown20 = ratio(close, Math.max(...prices.slice(-r.fast - 1)))
    const lossDays = daily.filter(x => x <= -r.loss).length
    const shockLine = Math.max(r.shockVol, r.surge * volBaseline)
    const calmLine = Math.max(r.calmVol, r.calmRatio * volBaseline)
    const shock = drawdown5 <= -r.drop && lossDays >= r.lossDays && rv5 >= shockLine
    const calm = drawdown5 > -r.calmDrop && rv5 < calmLine
    const slope20 = ratio(ma20, ma(r.fast, r.step)), slope50 = ratio(ma50, ma(r.slow, r.step))
    const return20 = ratio(close, prices.at(-r.fast - 1)), spread = ratio(ma20, ma50)
    const direction = Math.sign(close - ma20)
    const trend = direction * spread > 0 && direction * slope20 >= r.fastSlope &&
      direction * slope50 >= r.slowSlope && direction * return20 >= r.momentum
    const candidate = trend ? (direction > 0 ? 'trend_up' : 'trend_down') : 'range'
    return { ...basic, slope20, slope50, return20, spread, drawdown5, drawdown20, lossDays,
      rv5, volBaseline, shockLine, calmLine, shock, calm, candidate }
  }

  function transition(m, previous) {
    if (!m.candidate) return { state: 'unknown', streak: 0, cooling: 0 }
    const r = rules
    if (m.shock) return { state: 'panic', streak: 0, cooling: 0 }
    if (previous.state === 'panic') {
      const cooling = m.calm ? previous.cooling + 1 : 0
      return { state: cooling >= r.calmDays ? 'range' : 'panic', streak: 0, cooling }
    }
    const streak = m.candidate === previous.candidate ? previous.streak + 1 : 1
    const confirmed = streak >= r.confirm || (previous.state === 'unknown' && m.candidate === 'range')
    return { state: confirmed ? m.candidate : previous.state, streak, cooling: 0 }
  }

  function replay(ixic, end) {
    const start = calendar.findIndex(d => ixic.has(d)), last = ordinal.get(end)
    const prices = [], volatility = [], history = []
    const counts = Object.fromEntries(Object.keys(states).map(key => [key, 0]))
    let switches = 0, gap = null
    let current = { state: 'unknown', days: 0, since: null }, previous = current
    for (let i = start === -1 ? last : start; i <= last; i++) {
      const date = calendar[i], row = ixic.get(date)
      if (!row) {
        prices.length = volatility.length = 0
        gap = date
      } else prices.push(row.value)
      const m = row ? indicators(prices, volatility) : { close: null, ma20: null, ma50: null, change: null }
      previous = current
      const next = transition(m, previous)
      const same = next.state === previous.state, known = next.state !== 'unknown'
      const days = known ? (same ? previous.days + 1 : 1) : 0
      const since = known ? (same ? previous.since : date) : null
      current = { ...m, ...next, date, since, days }
      if (start === -1) break
      if (!same && known && previous.state !== 'unknown') switches++
      counts[next.state]++
      history.push({ date, state: next.state, close: m.close, ma20: m.ma20, ma50: m.ma50, change: m.change })
    }
    return {
      current, previous, gap, samples: prices.length, history: history.slice(-20),
      distribution: { from: calendar[start] ?? null, to: end, total: history.length, counts, switches }
    }
  }

  // Each decision is only an environment filter. An allow still needs a signal
  // from the downstream pattern module and a subsequent executable session.
  function policyFor(m, lock) {
    const policy = {}, policyReasons = {}
    function set(i, decision, reason) {
      policy[ids[i]] = decision
      policyReasons[ids[i]] = reason
    }
    if (lock) {
      ids.forEach((id, i) => set(i, 'block', lock))
    } else if (m.state === 'panic') {
      set(0, 'block', '快速回撤仍有延续风险，暂停接回调。')
      set(1, 'block', '高波动下的反抽可能形成假突破。')
      set(2, 'watch', '先等波动降温，利空消化不能单独确认底部。')
      set(3, 'watch', '只跟踪反弹衰竭，等恐慌解除。')
      set(4, 'block', '急跌后反弹风险高，避免追空。')
      set(5, 'watch', '等利好失效与风险降温共同确认。')
    } else if (m.state === 'range') {
      const stable = m.candidate === 'range' && !m.cooling && m.rv5 < m.shockLine
      set(0, 'watch', '缺少稳定上行趋势，先看区间支撑。')
      set(1, 'block', '尚未确认走出区间上沿。')
      set(2, stable ? 'allow' : 'watch', stable ? '区间内可复核利空消化与企稳。' : '环境未稳定，等利空消化再复核。')
      set(3, 'watch', '缺少稳定下行趋势，先看区间阻力。')
      set(4, 'block', '尚未确认跌出区间下沿。')
      set(5, stable ? 'allow' : 'watch', stable ? '区间内可复核利好兑现与转弱。' : '环境未稳定，等利好兑现再复核。')
    } else {
      const up = m.state === 'trend_up', side = up ? 0 : 3, opposite = up ? 3 : 0
      const supported = m.state === m.candidate && m.confirmed && m.rv5 < m.shockLine
      const caution = !m.confirmed ? '费半未同向确认。' : m.state !== m.candidate ? '原有趋势条件松动。' : '短期波动偏高。'
      set(side, supported ? 'allow' : 'watch', supported ? (up ? '费半支持上行趋势，复核回调支撑。' : '费半支持下行趋势，复核反弹阻力。') : caution)
      set(side + 1, supported && m.strong ? 'allow' : 'watch', !supported ? caution :
        m.strong ? '趋势较强，可复核顺势延续。' : '动量或均线间距未达强趋势门槛。')
      set(side + 2, 'watch', up ? '等利空消化后重回上行方向。' : '等利好兑现后重回下行方向。')
      set(opposite, 'block', up ? '反弹做空与上行方向相反。' : '回调做多与下行方向相反。')
      set(opposite + 1, 'block', up ? '下破尚无大盘下行支持。' : '上破尚无大盘上行支持。')
      set(opposite + 2, 'watch', '逆势反转需等大盘方向松动。')
    }
    return { policy, policyReasons }
  }

  function explain(m, previous) {
    const r = rules, label = states[m.state]
    const shift = previous.state === m.state ? '维持' + label : states[previous.state] + ' → ' + label
    if (m.state === 'unknown') {
      const waiting = m.samples >= warmup
      return [
        waiting ? '首次出现' + states[m.candidate] + '条件，等待下一次收盘确认。' :
          'IXIC 连续收盘 ' + m.samples + ' / ' + warmup + ' 日，尚不足以判断方向。',
        '证据不足，不能将缺测解释为震荡。',
        waiting ? '观察下一交易日的均线和方向。' : '补齐连续 ' + warmup + ' 日 IXIC 和同期费半收盘。'
      ]
    }
    const delta = '纳指当日 ' + pct(m.change, true)
    if (m.state === 'panic') {
      const risk = '近 5 日有 ' + m.lossDays + ' 日跌幅达 ' + pct(r.loss) + '，回撤 ' + pct(m.drawdown5) + '，年化波动 ' + pct(m.rv5) + '。'
      return [
        shift + '。' + (m.shock ? risk : '降温连续 ' + m.cooling + ' / ' + r.calmDays + ' 日。' + risk),
        m.change > 0 ? delta + '，已有反弹。' : m.sox5 > 0 ? '费半近 5 日仍上涨 ' + pct(m.sox5) + '。' : '尚无明确反弹，留意快速回补。',
        '连续 ' + r.calmDays + ' 日回撤小于 ' + pct(r.calmDrop) + ' 且波动低于当日降温线，先转震荡。'
      ]
    }
    if (m.state === 'range') {
      const pending = m.candidate !== 'range'
      const position = m.close > m.ma20 && m.ma20 < m.ma50 ? '收盘高于 MA20，但 MA20 仍低于 MA50。' :
        m.close < m.ma20 && m.ma20 > m.ma50 ? '收盘低于 MA20，但 MA20 仍高于 MA50。' :
        '双均线斜率与 20 日动量未同时达标。'
      const reason = previous.state === 'panic' ? '已连续降温，恢复观察。' : pending ?
        states[m.candidate] + '待确认（' + m.streak + '/' + r.confirm + '）。' : position
      const counter = pending ? '均线已出现' + states[m.candidate] + '排列。' :
        Math.abs(m.return20) >= r.momentum ? '纳指 20 日' + (m.return20 > 0 ? '累涨 ' : '累跌 ') + pct(Math.abs(m.return20)) + '，留意' + (m.return20 > 0 ? '上破' : '下破') + '。' :
        Math.abs(m.sox5) >= r.momentum ? '费半 5 日变动 ' + pct(m.sox5, true) + '，板块已有方向。' : '价格仍在盘整，暂无明确单边证据。'
      return [shift + '。' + delta + '，' + reason, counter,
        '连续 ' + r.confirm + ' 日满足同向趋势条件，或触发恐慌。']
    }
    const up = m.state === 'trend_up', aligned = m.candidate === m.state
    const reason = aligned ? '收盘' + (up ? '高于' : '低于') + '两条均线，均线同步' + (up ? '上行' : '下行') + '。' :
      states[m.candidate] + '条件仅出现 ' + m.streak + ' 日。'
    const counter = !aligned ? '收盘、均线或动量已偏离原趋势。' :
      m.sox5 == null ? '费半数据不足，无法交叉确认。' :
      !m.confirmed ? '费半 5 日变动 ' + pct(m.sox5, true) + '，未确认大盘方向。' :
      m.rv5 >= m.shockLine ? '短期波动已升至 ' + pct(m.rv5) + '。' :
      m.change * (up ? 1 : -1) < 0 ? delta + '，短线逆势。' :
      '暂未见明确反向证据，收盘距 MA20 ' + pct(ratio(m.close, m.ma20), true) + '。'
    return [shift + '。' + delta + '，' + reason, counter,
      '连续 ' + r.confirm + ' 日指向同一新环境，或立即触发恐慌。']
  }

  function compute(ctx = {}) {
    const { sessionDate = null, phase = null, asOf = null, bench } = ctx || {}
    const now = stamp(asOf), target = cutoff(sessionDate, phase, now)
    const warnings = [], sources = {}, series = {}
    const output = { version: 1, asOf, sessionDate, phase, status: 'unavailable', warnings }
    const meta = { ...blank, sox5: null, ruleVersion: rules.version, date: target?.date ?? null, sources }
    if (!target) {
      const problem = '请核对美东交易日、时段与 UTC 截止时刻。日历覆盖 2021–2028 年，盘后须已收盘。'
      const { policy, policyReasons } = policyFor({}, '收盘时间未核实。')
      const metrics = { ...meta, history: [], samples: 0, days: 0, policyReasons,
        counter: '无法核对收盘。', release: '提供可核实的收盘日期与时刻。' }
      return { ...output, reasons: [problem], warnings: [problem],
        data: { state: 'unknown', previousState: 'unknown', since: null, metrics, policy } }
    }
    const end = target.date
    for (const key of ['IXIC', 'SOX', 'VIX', 'US10', 'AMD', 'TSM', 'MU']) {
      const { values, info } = readSeries(bench?.[key], key, end, now)
      series[key] = values
      sources[key] = info
      if (info.rejected) warnings.push(key + ' 已排除 ' + info.rejected + ' 条时间异常、过期或无效记录。')
    }
    const { current, previous, gap, samples, history, distribution } = replay(series.IXIC, end)
    const { state, since, ...rest } = current
    const paired = calendar.slice(Math.max(0, ordinal.get(end) - rules.step), ordinal.get(end) + 1)
      .filter(d => series.SOX.has(d) && series.IXIC.has(d))
    const sox5 = paired.length === rules.step + 1 ? ratio(series.SOX.get(end).value, series.SOX.get(paired[0]).value) : null
    const direction = state === 'trend_up' ? 1 : state === 'trend_down' ? -1 : 0
    const confirmed = sox5 != null && sox5 * direction > 0
    const strong = confirmed && state === current.candidate && current.return20 * direction >= rules.strongReturn &&
      current.spread * direction >= rules.strongSpread
    const strength = direction ? (strong ? '强' : '偏弱') : null
    const m = { ...meta, ...rest, state, history, samples, distribution, paired: paired.length,
      sox5, confirmed, strong, strength }
    if (phase !== 'post') {
      warnings.push((phase === 'pre' ? '盘前' : '盘中') + '沿用 ' + end + ' 收盘判断，未使用当日最终日线。')
      if (stamp(ctx.quote?.knownAt) <= now && ctx.quote.stale) warnings.push('独立报价已过期，不参与大盘判断。')
    }
    if (gap && sources.IXIC.count) warnings.push('IXIC 在 ' + gap + ' 缺少有效收盘，' +
      (samples < warmup ? '连续样本重新累计。' : '已从缺口后重新预热。'))
    if (!sources.IXIC.count) warnings.push('IXIC 尚无可用收盘，无法识别市场环境。')
    if (sox5 == null) warnings.push('SOX 与 IXIC 近 ' + (rules.step + 1) + ' 个收盘日未对齐，暂停放行。SOXX 不能替代 SOX。')
    if (target.stale) warnings.push('基准日已过期，最新收盘已完成，暂停放行。')
    const lock = state === 'unknown' ? '尚无已确认的环境。' : target.stale ? '基准日已过期。' :
      sox5 == null ? '缺少同步的费半确认。' : null
    const { policy, policyReasons } = policyFor(m, lock)
    const [reason, counter, release] = explain(m, previous)
    const reasons = [reason]
    if (sox5 != null) reasons.push('费半 5 日 ' + pct(sox5, true) + (direction ? (confirmed ? '，同向确认。' : '，未同向确认。') : '。'))
    if (sources.IXIC.assumed || sources.SOX.assumed) warnings.push('仅有日期的指数日线按美东交易所收盘时已知处理，属于研究假设。')
    const missing = ['VIX', 'US10'].filter(key => !sources[key].count)
    if (missing.length) warnings.push(missing.join('、') + ' 无可用样本，不影响核心分类。')
    const lagging = ['VIX', 'US10', 'AMD', 'TSM', 'MU'].filter(key => sources[key].lag > 0)
    if (lagging.length) warnings.push(lagging.join('、') + ' 观察日滞后，仅供对照。')
    const status = state === 'unknown' ? 'unavailable' : lock ? 'partial' : 'ok'
    return { ...output, status, reasons, data: { state, previousState: previous.state, since, policy,
      metrics: { ...m, counter, release, policyReasons } } }
  }

  // Rendering is confined to the supplied root. No markup interpolation, even
  // for precomputed inputs, source labels or diagnostic messages.
  function renderHistory(el, m) {
    const box = el('div', 'rg-history')
    const rows = m.history ?? []
    const heading = el('div', 'rg-line')
    heading.append(el('h3', '', '近 20 个交易日'), el('span', 'rg-sub', '纳斯达克综合指数 · IXIC'))
    box.append(heading)
    if (!rows.length) {
      box.append(el('p', 'rg-empty', '暂无可核对的 IXIC 收盘记录'))
      return box
    }
    const series = { close: 'IXIC', ma20: 'MA20', ma50: 'MA50' }
    const keys = Object.keys(series)
    const values = rows.flatMap(row => keys.map(key => row[key])).filter(Number.isFinite)
    if (!values.length) {
      box.append(el('p', 'rg-empty', '最近 20 个交易日没有可用收盘，已停止放行。'))
      return box
    }
    const max = Math.max(...values), min = Math.min(...values)
    const pad = (max - min) * 0.1 || Math.max(1, max * 0.001)
    const high = max + pad, low = min - pad
    const x = i => (i + 0.5) / rows.length
    const y = v => (high - v) / (high - low)
    const legend = el('div', 'rg-legend')
    const graph = el('div', 'rg-graph')
    const chart = el('div', 'rg-plot')
    for (const tick of [0, 0.5, 1]) {
      const line = el('span', 'rg-tick', Math.round(high - tick * (high - low)).toLocaleString('en-US'))
      line.style.top = tick * 100 + '%'
      chart.append(line)
    }
    const svg = (name, attrs) => {
      const node = chart.ownerDocument.createElementNS('http://www.w3.org/2000/svg', name)
      for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value)
      return node
    }
    const plot = svg('svg', { viewBox: '0 0 600 140', preserveAspectRatio: 'none', 'aria-hidden': 'true' })
    for (const key of keys) {
      if (!rows.some(row => Number.isFinite(row[key]))) continue
      legend.append(el('span', 'rg-' + key, series[key] + '  ' + number(m[key])))
      let d = '', drawing = false
      rows.forEach((row, i) => {
        if (!Number.isFinite(row[key])) { drawing = false; return }
        d += (drawing ? 'L' : 'M') + x(i) * 600 + ',' + y(row[key]) * 140
        drawing = true
      })
      plot.append(svg('path', { d, class: 'rg-' + key, 'vector-effect': 'non-scaling-stroke' }))
    }
    const cursor = el('span', 'rg-cursor'), dot = el('i')
    cursor.append(dot)
    chart.append(plot, cursor)
    const band = el('div', 'rg-band')
    band.setAttribute('role', 'group')
    band.setAttribute('aria-label', '环境状态带，使用左右方向键逐日查看')
    const readout = el('div', 'rg-readout')
    readout.setAttribute('aria-live', 'polite')
    const controls = el('div', 'rg-line rg-controls')
    const back = el('button', '', '‹'), forward = el('button', '', '›')
    back.type = forward.type = 'button'
    back.setAttribute('aria-label', '前一交易日')
    forward.setAttribute('aria-label', '后一交易日')
    controls.append(back, readout, forward)
    let selected = rows.length - 1
    back.addEventListener('click', () => inspect(selected - 1))
    forward.addEventListener('click', () => inspect(selected + 1))
    const glyphs = { trend_up: '↗', trend_down: '↘', range: '–', panic: '!', unknown: '?' }
    const describe = row => row.date + ' · ' + states[row.state] + ' · IXIC ' + number(row.close) + ' ' + pct(row.change, true)
    function inspect(i) {
      const row = rows[i]
      selected = i
      back.disabled = i === 0
      forward.disabled = i === rows.length - 1
      cursor.style.left = x(i) * 100 + '%'
      dot.hidden = !Number.isFinite(row.close)
      if (!dot.hidden) dot.style.top = y(row.close) * 100 + '%'
      for (const [j, button] of [...band.children].entries()) {
        button.tabIndex = j === i ? 0 : -1
        button.setAttribute('aria-pressed', String(j === i))
      }
      const state = el('b', '', states[row.state])
      state.dataset.state = row.state
      readout.replaceChildren(el('span', '', row.date), state, el('span', '', number(row.close)), el('span', '', pct(row.change, true)))
    }
    rows.forEach((row, i) => {
      const button = el('button', '', glyphs[row.state])
      button.type = 'button'
      button.dataset.state = row.state
      button.setAttribute('aria-label', describe(row))
      button.title = describe(row)
      button.addEventListener('click', () => inspect(i))
      button.addEventListener('focus', () => inspect(i))
      button.addEventListener('keydown', event => {
        const pos = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: rows.length - 1 }[event.key]
        if (!Number.isInteger(pos)) return
        event.preventDefault()
        band.children[Math.min(rows.length - 1, Math.max(0, pos))].focus()
      })
      band.append(button)
    })
    const labels = el('div', 'rg-line rg-axis')
    labels.append(el('span', '', rows[0].date.slice(5)), el('span', '', '点选状态查看当日收盘'), el('span', '', rows.at(-1).date.slice(5)))
    inspect(rows.length - 1)
    graph.append(chart, band, labels)
    box.append(legend, graph, controls)
    return box
  }

  function details(el, result) {
    const m = result.data.metrics, r = rules
    const drawer = el('details', 'rg-details')
    const summary = el('summary')
    summary.append(el('b', '', '判定阈值与数据来源'), el('span', 'rg-sub', '规则 v' + m.ruleVersion))
    drawer.append(summary)
    const checks = [
      ['趋势排列', number(m.close) + ' / ' + number(m.ma20) + ' / ' + number(m.ma50), '收盘、MA20、MA50 依次递减为上行，递增为下行'],
      ['均线 5 日变化', pct(m.slope20, true) + ' / ' + pct(m.slope50, true), '同向至少 ' + pct(r.fastSlope) + ' / ' + pct(r.slowSlope)],
      ['20 日涨跌', pct(m.return20, true), '同向至少 ' + pct(r.momentum) + '，趋势连续确认 ' + r.confirm + ' 日'],
      ['趋势候选', (states[m.candidate] ?? '—') + ' · 连续 ' + (m.streak ?? 0) + ' 日', '恐慌及解除当日重置计数，其他候选连续 ' + r.confirm + ' 日切换'],
      ['趋势强度', pct(m.spread, true) + ' 均线间距', '20 日涨跌同向达 ' + pct(r.strongReturn) + '，间距达 ' + pct(r.strongSpread) + ' 且费半确认'],
      ['费半 5 日涨跌', pct(m.sox5, true) + ' · 对齐 ' + (m.paired ?? 0) + ' / ' + (r.step + 1), '全部收盘同步，方向与趋势一致才确认'],
      ['5 日 / 20 日回撤', pct(m.drawdown5) + ' / ' + pct(m.drawdown20), '恐慌要求 5 日回撤幅度 ≥ ' + pct(r.drop)],
      ['5 日内明显下跌', (m.lossDays ?? '—') + ' 日', '单日跌幅 ≥ ' + pct(r.loss) + '，至少 ' + r.lossDays + ' 日'],
      ['5 日年化波动', pct(m.rv5), '恐慌线 ' + pct(m.shockLine) + '，取 ' + pct(r.shockVol) + ' 和基准 × ' + r.surge + ' 的较高值'],
      ['历史波动基准', pct(m.volBaseline), '截至 5 日前，最近 ' + r.baseline + ' 个 5 日波动的 P' + r.quantile * 100],
      ['降温进度', (m.cooling ?? 0) + ' / ' + r.calmDays + ' 日', '回撤幅度 < ' + pct(r.calmDrop) + ' 且波动 < ' + pct(m.calmLine) + '（' + pct(r.calmVol) + ' 与基准 × ' + r.calmRatio + ' 取高）']
    ]
    const grid = el('dl', 'rg-checks')
    for (const [name, value, note] of checks) {
      const row = el('div')
      row.append(el('dt', '', name), el('dd', '', value), el('dd', 'rg-sub', note))
      grid.append(row)
    }
    drawer.append(grid, el('p', 'rg-sub', '趋势条件须同时满足。恐慌优先，须同时满足回撤、下跌天数与波动要求。波动按日收益平方均值开根后年化。'))
    if (m.sources) {
      const list = el('div', 'rg-sources')
      for (const [key, info] of Object.entries(m.sources)) {
        const row = el('div')
        const formatted = key === 'US10' ? pct(info.value) : number(info.value)
        row.append(el('b', '', key), el('span', '', formatted), el('span', '', info.date ?? '未提供'),
          el('span', '', info.count + ' 样本'), el('span', '', info.lag == null ? '—' : '滞后 ' + info.lag + ' 日'),
          el('span', 'rg-sub', info.source || '—'))
        list.append(row)
      }
      drawer.append(el('h3', '', '可用数据'), list)
    }
    drawer.append(el('p', 'rg-sub', '滞后按美东交易日计算。VIX、US10 和列出的同业只供对照，有限同业不代表市场广度。截止 ' + (result.asOf ?? '未提供') + '。'))
    for (const warning of result.warnings) drawer.append(el('p', 'rg-sub', warning))
    return drawer
  }

  function renderPolicy(el, data) {
    const panel = el('div', 'rg-policy')
    const heading = el('div', 'rg-line')
    const allowed = ids.filter(id => data.policy[id] === 'allow').length
    heading.append(el('h3', '', '形态过滤'), el('span', 'rg-sub', '放行 ' + allowed + ' / 6 · 仍需核验形态与事件'))
    const grid = el('div', 'rg-grid')
    for (const i of [0, 3, 1, 4, 2, 5]) {
      const id = ids[i], decision = data.policy[id]
      const row = el('div', 'rg-rule')
      const tag = el('span', 'rg-tag', decisions[decision])
      tag.dataset.policy = decision
      row.append(tag, el('b', '', patterns[id]), el('span', 'rg-sub', data.metrics.policyReasons?.[id] ?? '依据待核实'))
      grid.append(row)
    }
    panel.append(heading, grid)
    return panel
  }

  function mount(root, ctx = {}) {
    const el = (tag, cls, text) => {
      const node = root.ownerDocument.createElement(tag)
      if (cls) node.className = cls
      if (text != null) node.textContent = String(text)
      return node
    }
    const result = ctx?.inputs?.regime ?? compute(ctx)
    const panel = el('section', 'nvda-regime rg-card')
    panel.setAttribute('aria-label', '市场环境')
    const data = result.data, m = data?.metrics
    if (!m || !Object.hasOwn(states, data.state) || !ids.every(id => Object.hasOwn(decisions, data.policy?.[id]))) {
      panel.append(el('p', 'rg-notice', '环境结果不完整，暂停放行新信号。'))
    } else {
      const header = el('div', 'rg-line rg-head')
      const title = el('h2', '', '市场环境')
      const phase = { post: '收盘', pre: '盘前', intra: '盘中' }[result.phase]
      const date = m.date ? m.date + ' ET' : '基准日待核'
      const badge = el('span', 'rg-badge', result.status === 'ok' ? '已确认' : result.status === 'partial' ? '确认受限' : '暂不可用')
      badge.dataset.status = result.status
      title.append(badge)
      header.append(title, el('span', 'rg-sub', (phase || '待核') + ' · 基准 ' + date))
      panel.append(header)
      const urgent = result.warnings.filter(w => /盘前|盘中|过期|未对齐|重新累计|尚无可用收盘/.test(w))
      if (urgent.length) panel.append(el('p', 'rg-notice', urgent.join(' ')))
      const overview = el('div', 'rg-overview'), summary = el('div', 'rg-summary')
      const lead = el('div', 'rg-lead')
      const name = el('strong', '', states[data.state])
      name.dataset.state = data.state
      lead.append(name)
      if (m.days) lead.append(el('span', '', (m.strength ? m.strength + ' · ' : '') + '持续 ' + m.days + ' 日'))
      const comparison = el('p', 'rg-sub', '上一交易日 ' + states[data.previousState] + (data.since ? '　·　自 ' + data.since + ' 起' : ''))
      const allowed = ids.filter(id => data.policy[id] === 'allow').map(id => patterns[id])
      const focus = allowed.length ? '可复核　' + allowed.join('、') : '暂无形态通过环境过滤'
      summary.append(lead, comparison, el('p', 'rg-focus', focus), el('p', 'rg-reason', result.reasons.join(' ')))
      for (const [label, text] of [['最强反证', m.counter], [data.state === 'unknown' ? '所需数据' : '解除条件', m.release]]) {
        const row = el('div', 'rg-fact')
        row.append(el('b', '', label), el('span', '', text))
        summary.append(row)
      }
      overview.append(summary, renderHistory(el, m))
      panel.append(overview, renderPolicy(el, data))
      const foot = el('div', 'rg-line rg-foot')
      foot.append(el('span', '', 'IXIC 连续 ' + m.samples + ' 日 · SOX 同步 ' + (m.paired ?? 0) + ' / ' + (rules.step + 1)),
        el('span', '', '仅限研究 · 最早于下一可交易时点生效'))
      panel.append(details(el, result), foot)
    }
    root.replaceChildren(panel)
    return () => panel.remove()
  }

  const api = Object.freeze({ compute, mount })
  ;(globalThis.NVDAResearch ??= {})['regime'] = api
  if (typeof module === 'object' && module.exports) module.exports = api
})()
