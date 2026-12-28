;(function () {
  'use strict'

  const periods = [1, 3, 5, 20]
  const core = ['NVDA', 'SOX', 'IXIC']
  const peers = ['SOXX', 'AMD', 'TSM', 'MU']
  const lookback = 60
  const assumption = '研究假设 · 只有交易日期的收盘价按美东交易所收盘时可知，最早于下一可交易时点成交。'
  const defaults = Object.freeze({noise: 0.005, dominance: 1.25})
  const labels = {market: '跟随大盘', sector: '板块领动', mixed: '分歧', unknown: '数据不足'}
  const sides = {long: '相对偏强', short: '相对偏弱', neutral: '相对中性', unknown: '方向待定'}
  const components = {market: 'ixic', sector: 'sectorExcess', stock: 'stockExcess'}
  const names = {market: '大盘', sector: '板块超额', stock: '个股超额'}
  const ny = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  })
  const byPeriod = fn => Object.fromEntries(periods.map(n => [n, fn(n)]))
  const empty = () => ({nvda: null, sox: null, ixic: null, stockExcess: null, sectorExcess: null})
  const finite = Number.isFinite
  const fixed = v => Math.abs(v * 100).toFixed(2)
  const signed = v => !finite(v) ? '—' : (fixed(v) === '0.00' ? '' : v > 0 ? '+' : '−') + fixed(v)
  const pct = v => finite(v) ? signed(v) + '%' : '—'
  const relative = v => !finite(v) ? '无法比较' : fixed(v) === '0.00' ? '基本持平' :
    (v > 0 ? '跑赢 ' : '跑输 ') + fixed(v) + ' 个百分点'
  const validDate = d => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) &&
    finite(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d
  // Canonical UTC strings retain ordering even for fractional seconds finer than milliseconds.
  function utc(t) {
    if (typeof t !== 'string' || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?Z$/.test(t) ||
        !validDate(t.slice(0, 10))) return null
    return t.slice(0, 19) + '.' + t.slice(20, -1).padEnd(9, '0') + 'Z'
  }

  function options(ctx) {
    const {noise, dominance} = ctx.config?.strength || {}
    return {
      noise: finite(noise) && noise >= 0 ? noise : defaults.noise,
      dominance: finite(dominance) && dominance >= 1 ? dominance : defaults.dominance
    }
  }

  // Reuse the exchange calendar, including early closes. Only deterministic
  // date -> previous session mappings are memoized, never prices or ctx.
  const previous = new Map()
  function prior(market, d) {
    if (!d) return null
    // 06:00 UTC is always before the New York open on date d.
    if (!previous.has(d)) previous.set(d, market.lastClose(Date.parse(d + 'T06:00:00Z')))
    return previous.get(d)
  }
  function calendar(ctx) {
    const market = typeof TidalMarket !== 'undefined' ? TidalMarket :
      typeof require === 'function' && typeof module === 'object' ? require('../../assets/market-adapter.js').TidalMarket : null
    if (!market?.lastClose) return {error: '缺少交易日历，请先加载 market-adapter.js。'}
    const {asOf, phase, sessionDate} = ctx
    const cutoff = utc(asOf)
    if (!cutoff || !validDate(sessionDate) || !['pre', 'intra', 'post'].includes(phase))
      return {error: '查看时刻、交易日期或交易阶段无效，停止收盘比较。'}
    const last = market.lastClose(Date.parse(asOf))
    const limit = phase === 'post' ? market.lastClose(Date.parse(sessionDate + 'T23:00:00Z')) : prior(market, sessionDate)
    if (!last || !limit) return {error: '查看日期超出可核交易日历，无法确认完整收盘。'}
    return {market, cutoff, expected: last < limit ? last : limit}
  }

  function series(rows, key, clock) {
    const map = new Map()
    let bad = false, last = ''
    for (const row of Array.isArray(rows) ? rows : []) {
      const date = row?.date
      if (typeof date !== 'string' || date > clock.expected) continue
      const known = utc(row.knownAt)
      if (known && known > clock.cutoff) continue
      if (!validDate(date) || (row.knownAt != null && !known)) { bad = true; continue }
      if (date < last) return {map: new Map(), bad: true}
      last = date
      // An explicit pre-close stamp cannot certify the final bar. The
      // adapter distinguishes shortened sessions from ordinary afternoons.
      const seen = known && ny.format(Date.parse(known))
      if (seen && seen < date + ' 16:00' && clock.market.lastClose(Date.parse(known)) !== date) {
        map.set(date, null)
        bad = true
        continue
      }
      const value = key === 'NVDA' ? row.close : row.value
      if (map.has(date) || !finite(value) || value <= 0 || value > Number.MAX_SAFE_INTEGER ||
          /(?:^|[^a-z])iex(?:[^a-z]|$)/i.test(String(row.source) + ' ' + String(row.feed))) {
        map.set(date, null)
        bad = true
      } else {
        map.set(date, {value, seen, stale: row.stale === true})
      }
    }
    return {map, bad}
  }

  function frame(ctx, detailed) {
    const clock = calendar(ctx)
    const f = {end: null, expected: clock.expected || null, stale: false, starts: byPeriod(() => null),
      dates: [], series: {}, warnings: [], gaps: {}, rules: options(ctx)}
    if (clock.error) { f.warnings.push(clock.error); return f }
    for (const k of detailed ? core.concat(peers) : core) {
      const {map, bad} = series(k === 'NVDA' ? ctx.bars : ctx.bench?.[k], k, clock)
      f.series[k] = map
      if (bad && core.includes(k)) f.warnings.push(k + ' 含无效、重复、乱序或 IEX 记录，已排除受影响数据。')
    }
    const all = d => core.every(k => f.series[k].get(d))
    // Choose one end for every window. Never compress a series to its intersection.
    const candidates = [...f.series.NVDA.keys()].reverse()
    f.end = candidates.find(d => all(d) && clock.market.lastClose(Date.parse(d + 'T23:00:00Z')) === d) || null
    const missing = core.filter(k => !f.series[k].get(f.expected))
    if (!f.end) {
      f.warnings.push('未找到共同交易日。' + f.expected + ' 缺少 ' + missing.join('、') + ' 有效收盘。')
      return f
    }

    // dates[0] is D, dates[n] is D-n, including a slot for every missing close.
    let d = f.end
    const length = detailed ? lookback + 7 : 21
    while (d && f.dates.length < length) {
      f.dates.push(d)
      d = prior(clock.market, d)
    }
    const dated = core.filter(k => f.dates.slice(0, 21).some(day => f.series[k].get(day)?.stale))
    f.stale = f.end !== f.expected || dated.length > 0
    if (f.stale) f.warnings.push('数据过期，仅供历史回看。' + (missing.length ?
      f.expected + ' 缺少 ' + missing.join('、') + ' 收盘。' : '') + (dated.length ? dated.join('、') + ' 标记为过期。' : ''))
    f.starts = byPeriod(n => f.dates[n] || null)
    for (const n of periods) {
      const gap = f.dates.slice(0, n + 1).find(date => !all(date))
      if (gap) f.gaps[n] = gap + ' 缺少 ' + core.filter(k => !f.series[k].get(gap)).join('、') + ' 收盘'
      else if (!f.starts[n]) f.gaps[n] = '交易日历覆盖不足'
    }
    for (const msg of new Set(Object.values(f.gaps))) {
      f.warnings.push(msg + '，' + periods.filter(n => f.gaps[n] === msg).join(' / ') + ' 日窗口停用。')
    }
    if (f.dates.slice(0, 21).some(date => core.some(k => f.series[k].get(date)?.seen === null)))
      f.warnings.push(assumption)
    return f
  }

  function change(f, k, start, end) {
    const v = f.series[k].get(end).value / f.series[k].get(start).value - 1
    return finite(v) ? v : null
  }
  function returns(f, n) {
    if (!f.starts[n] || f.gaps[n]) return empty()
    const [nvda, sox, ixic] = core.map(k => change(f, k, f.starts[n], f.end))
    if (![nvda, sox, ixic].every(finite)) return empty()
    return {nvda, sox, ixic, stockExcess: nvda - sox, sectorExcess: sox - ixic}
  }
  function balanced(w) {
    return [w?.nvda, w?.sox, w?.ixic, w?.sectorExcess, w?.stockExcess].every(finite) &&
      Math.abs(w.sectorExcess - (w.sox - w.ixic)) < 1e-10 &&
      Math.abs(w.stockExcess - (w.nvda - w.sox)) < 1e-10 &&
      Math.abs(w.ixic + w.sectorExcess + w.stockExcess - w.nvda) < 1e-10
  }
  function describe(driver, w) {
    return driver === 'stock' ? (w?.stockExcess > 0 ? '个股独强' : '个股独弱') : labels[driver] || labels.unknown
  }

  function classify(windows, rules) {
    const w = windows[5], reasons = []
    if (!balanced(w)) return {driver: 'unknown', alignment: 'unknown', reasons: ['5 日窗口不完整，无法判定相对强弱。']}
    const sign = v => finite(v) && Math.abs(v) > rules.noise + 1e-12 ? Math.sign(v) : 0
    const [first, second] = Object.keys(components).sort((a, b) => Math.abs(w[components[b]]) - Math.abs(w[components[a]]))
    const key = components[first], direction = sign(w[key]), spread = sign(w.stockExcess)
    const opposite = field => sign(w[field]) && [1, 3].every(n => sign(windows[n][field]) === -sign(w[field]))
    const dominant = direction && Math.abs(w[key]) > rules.dominance * Math.abs(w[components[second]]) + 1e-12
    const same = sign(w.nvda) === direction && (first === 'stock' ?
      sign(w.nvda - w.ixic) === direction : sign(w.sox) === direction)
    let driver = dominant && same ? first : 'mixed'
    let alignment = spread > 0 ? 'long' : spread < 0 ? 'short' : 'neutral'

    const prefix = w.nvda > 0 && spread < 0 ? '上涨跑输' : w.nvda < 0 && spread > 0 ? '下跌抗跌' : '近 5 日'
    reasons.push(prefix + '，NVDA ' + pct(w.nvda) + '，SOX ' + pct(w.sox) + '，相对费半' + relative(w.stockExcess) + '。')
    if (!direction) reasons.push('三项变动都在噪声范围内，暂无明显主导项。')
    else if (!dominant) reasons.push(names[first] + '与' + names[second] + '量级接近，无法确认单一主导项。')
    else if (!same) reasons.push(names[first] + '幅度最大，但方向未获其他收益确认。')
    else reasons.push(names[first] + '幅度最大，与 NVDA 涨跌方向一致。')

    if (opposite('stockExcess')) {
      driver = 'mixed'
      alignment = 'neutral'
      reasons.push('反证来自 1 日和 3 日窗口，两期相对费半的方向均与 5 日相反，强弱降为中性。')
    } else if (driver !== 'mixed' && opposite(key)) {
      driver = 'mixed'
      reasons.push('反证来自 1 日和 3 日窗口，两期的' + names[first] + '均已反向，主导项改列分歧。')
    } else if (!spread) {
      reasons.push('若 5 日个股超额突破噪声范围，再判断相对强弱。')
    } else {
      const flipped = [1, 3, 20].filter(n => sign(windows[n].stockExcess) === -spread)
      reasons.push(flipped.length ? '反证来自 ' + flipped.join(' / ') + ' 日窗口，相对费半的方向与 5 日相反。' :
        '若 1 日和 3 日超额同时逆转，撤销 5 日相对方向。')
    }
    if (w.nvda < 0 && spread > 0) reasons.push('跌幅较小仍是负收益，抗跌不代表绝对做多。')
    return {driver, alignment, reasons}
  }

  function summarize(ctx, f) {
    const windows = byPeriod(n => returns(f, n))
    const {driver, alignment, reasons} = classify(windows, f.rules)
    const covered = periods.filter(n => balanced(windows[n])).length
    const status = !covered ? 'unavailable' : covered < periods.length || f.stale ? 'partial' : 'ok'
    return {version: 1, asOf: ctx.asOf ?? null, sessionDate: ctx.sessionDate ?? null, phase: ctx.phase ?? null,
      status, data: {driver, alignment, windows}, reasons, warnings: f.warnings}
  }
  function compute(ctx = {}) {
    return summarize(ctx, frame(ctx, false))
  }

  function factors(f, i) {
    const [y, x, m] = core.map(k => change(f, k, f.dates[i + 1], f.dates[i]))
    return [m, x, y].every(finite) ? [m, x - m, y] : null
  }
  function regression(f) {
    const risk = {available: false, lookback, count: 0, from: f.dates[lookback + 6] || null,
      to: f.dates[6] || null, residual: null, betaMarket: null, betaSector: null, alpha: null, fitted: null}
    const stop = reason => ({...risk, reason})
    const evaluation = returns(f, 5)
    if (!balanced(evaluation)) return stop('缺少完整的 5 日评估区间。')
    // Training uses D-66 ... D-6. D-5 belongs exclusively to the evaluation period.
    const training = f.dates.slice(6).map(d => core.every(k => {
      const row = f.series[k].get(d)
      return row && !row.stale && (!row.seen || row.seen < f.starts[5] + ' 09:30')
    }))
    const samples = []
    for (let i = 0; i < lookback; i++) {
      const sample = training[i] && training[i + 1] && factors(f, i + 6)
      if (sample) samples.push(sample)
    }
    risk.count = samples.length
    if (risk.count !== lookback) return stop('样本不足，存在缺行、过期、异常或评估起点开盘前尚未知的记录。')

    // OLS with intercept, centered sums for X = IXIC and Z = SOX − IXIC.
    const means = [0, 1, 2].map(j => samples.reduce((s, row) => s + row[j], 0) / lookback)
    const sum = (a, b) => samples.reduce((s, row) => s + (row[a] - means[a]) * (row[b] - means[b]), 0)
    const xx = sum(0, 0), zz = sum(1, 1), xz = sum(0, 1), xy = sum(0, 2), zy = sum(1, 2)
    if (Math.min(xx, zz, sum(2, 2)) / lookback <= 1e-12) return stop('训练期日收益方差为零或过小。')
    if (Math.abs(xz) / Math.sqrt(xx * zz) >= 0.98) return stop('两个因子严重共线，相关系数绝对值达到 0.98。')
    const det = xx * zz - xz * xz
    const betaMarket = (xy * zz - zy * xz) / det, betaSector = (zy * xx - xy * xz) / det
    const alpha = means[2] - betaMarket * means[0] - betaSector * means[1]
    let growth = 1
    for (let i = 4; i >= 0; i--) {
      const day = factors(f, i)
      if (!day) return stop('评估期日收益异常。')
      const [x, z] = day
      const multiplier = 1 + alpha + betaMarket * x + betaSector * z
      growth *= multiplier
      if (!(multiplier > 0) || !finite(growth)) return stop('拟合收益超出可复合范围。')
    }
    const fitted = growth - 1, residual = evaluation.nvda - fitted
    return {...risk, available: true, reason: '', betaMarket, betaSector, alpha, fitted, residual}
  }

  function reference(f, k) {
    const rows = f.dates.slice(0, 6).map(d => f.series[k].get(d))
    const count = rows.filter(Boolean).length
    return {count, value: count === 6 ? change(f, k, f.starts[5], f.end) : null,
      stale: rows.some(r => r?.stale), assumed: rows.some(r => r?.seen === null)}
  }
  // Supplemental view data stays outside the shared v1 result.
  function inspect(ctx = {}) {
    const f = frame(ctx, true)
    const lines = byPeriod(n => {
      if (!f.starts[n] || f.gaps[n]) return []
      const path = f.dates.slice(0, n + 1).reverse().map(date => ({
        date, values: core.map(k => 100 * (f.series[k].get(date).value / f.series[k].get(f.starts[n]).value))
      }))
      return path.every(p => p.values.every(finite)) ? path : []
    })
    const refs = Object.fromEntries(peers.map(k => [k, reference(f, k)]))
    const assumed = f.dates.some(d => core.some(k => f.series[k].get(d)?.seen === null)) ||
      peers.some(k => refs[k].assumed)
    return {end: f.end, expected: f.expected, starts: f.starts, stale: f.stale, rules: f.rules, gaps: f.gaps,
      lines, risk: regression(f), refs, assumed}
  }

  // UI. All content, including upstream messages, goes through textContent.
  function add(parent, tag, cls, text) {
    const node = parent.ownerDocument.createElement(tag)
    if (cls) node.className = cls
    if (text != null) node.textContent = text
    parent.append(node)
    return node
  }
  const tone = v => !finite(v) || fixed(v) === '0.00' ? '' : v > 0 ? 'st-up' : 'st-down'
  const dateText = d => d || '—'
  function heading(parent, title, note) {
    const head = add(parent, 'div', 'st-heading')
    add(head, 'h3', '', title)
    if (note) add(head, 'small', '', note)
    return head
  }

  function tables(parent, windows, view) {
    const wrap = add(parent, 'div', 'st-pair')
    function table(title, note, headers) {
      const section = add(wrap, 'section', 'st-box')
      heading(section, title, note)
      const node = add(section, 'table')
      node.setAttribute('aria-label', title)
      const head = add(add(node, 'thead'), 'tr')
      for (const h of headers) {
        const [first, second] = h.split('|')
        const th = add(head, 'th', '', first)
        th.scope = 'col'
        if (second) add(th, 'span', '', second)
      }
      return add(node, 'tbody')
    }
    const totals = table('收益拆解', '两项超额均为百分点', ['周期', 'IXIC', 'SOX|−IXIC', 'NVDA|−SOX', 'NVDA| 合计', '核对'])
    const rows = periods.map(n => {
      const w = windows[n], row = add(totals, 'tr')
      const name = add(row, 'th', '', n + ' 日')
      name.scope = 'row'
      add(name, 'small', '', view.starts[n]?.slice(5) || '—')
      for (const [key, format] of [['ixic', pct], ['sectorExcess', signed], ['stockExcess', signed], ['nvda', pct]])
        add(row, 'td', tone(w[key]), format(w[key]))
      const valid = balanced(w)
      const verify = add(row, 'td', valid ? 'st-ok' : 'st-note', valid ? '✓' : finite(w.nvda) ? '异常' : '—')
      verify.setAttribute('aria-label', valid ? '三项之和已核对' : '无法核对')
      return row
    })
    add(totals.parentNode.parentNode, 'p', 'st-foot', '大盘收益 + 板块超额 + 个股超额 = NVDA 收益。按未舍入值核对，周期下方为起点月日。')

    const matrix = table('相对强弱矩阵', '正负号表示方向', ['标的', ...periods.map(n => n + ' 日')])
    matrix.parentNode.className = 'st-heat'
    for (const [title, get, format] of [
      ['NVDA', w => w.nvda, pct], ['SOX', w => w.sox, pct], ['IXIC', w => w.ixic, pct],
      ['对费半', w => w.stockExcess, signed], ['对纳指', w => balanced(w) ? w.nvda - w.ixic : null, signed]
    ]) {
      const row = add(matrix, 'tr')
      add(row, 'th', '', title).scope = 'row'
      for (const n of periods) {
        const value = get(windows[n])
        const cell = add(row, 'td', tone(value), format(value))
        if (finite(value)) cell.style.setProperty('--st-fill', Math.min(29, 6 + Math.abs(value) * 300) + '%')
      }
    }
    add(matrix.parentNode.parentNode, 'p', 'st-foot', '末两行为 NVDA 超额，单位为百分点。颜色越深，幅度越大。')
    return n => periods.forEach((v, i) => {
      rows[i].classList.toggle('st-selected', n === v)
      matrix.parentNode.rows[0].cells[i + 1].classList.toggle('st-selected', n === v)
    })
  }

  function plot(parent, points, message) {
    parent.replaceChildren()
    if (!points.length) {
      add(parent, 'p', 'st-empty', message || '缺少同步收盘，无法绘制本期走势。')
      return
    }
    const legend = add(parent, 'div', 'st-legend')
    const values = core.map((k, i) => {
      const label = add(legend, 'span', 'st-s' + i, k + ' ')
      return add(label, 'b')
    })
    const cursorDate = add(legend, 'span', 'st-when')
    const canvas = add(parent, 'div', 'st-canvas')
    const chart = add(canvas, 'div', 'st-plot')
    const numbers = points.flatMap(p => p.values)
    const lo = Math.min(...numbers), hi = Math.max(...numbers)
    const range = Math.max(0.2, hi - lo)
    const step = Math.pow(10, Math.floor(Math.log10(range / 4)))
    const unit = [1, 2, 2.5, 5, 10].find(u => u * step >= range / 4) * step
    const bottom = Math.floor(lo / unit) * unit - (hi === lo ? unit : 0)
    const top = Math.ceil(hi / unit) * unit + (hi === lo ? unit : 0)
    const x = i => 100 * i / (points.length - 1)
    const y = v => 100 * (top - v) / (top - bottom)
    for (let value = bottom; value <= top + unit / 2; value += unit) {
      const grid = add(chart, 'div', Math.abs(value - 100) < 1e-8 ? 'st-grid st-baseline' : 'st-grid')
      grid.style.top = y(value) + '%'
      add(grid, 'span', '', String(+value.toFixed(3)))
    }
    const ticks = Math.min(3, points.length - 1)
    for (let t = 0; t <= ticks; t++) {
      const i = Math.round(t * (points.length - 1) / ticks)
      const label = add(chart, 'span', 'st-tick', points[i].date.slice(5))
      label.style.left = x(i) + '%'
      if (t === 0 || t === ticks) label.style.transform = t ? 'translateX(-100%)' : 'none'
    }
    const svg = chart.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox', '0 0 100 100')
    svg.setAttribute('preserveAspectRatio', 'none')
    svg.setAttribute('aria-hidden', 'true')
    chart.append(svg)
    for (const j of [2, 1, 0]) {
      const line = svg.ownerDocument.createElementNS(svg.namespaceURI, 'polyline')
      line.setAttribute('class', 'st-s' + j)
      line.setAttribute('points', points.map((p, i) => x(i) + ',' + y(p.values[j])).join(' '))
      svg.append(line)
    }
    const cursor = add(chart, 'div', 'st-cursor')
    const markers = core.map((_, i) => add(cursor, 'span', 'st-s' + i))
    chart.tabIndex = 0
    chart.setAttribute('role', 'slider')
    chart.setAttribute('aria-label', '逐日查看归一化收盘，用左右方向键切换日期')
    chart.setAttribute('aria-valuemin', '0')
    chart.setAttribute('aria-valuemax', points.length - 1)
    let index
    function show(i) {
      index = Math.max(0, Math.min(points.length - 1, i))
      const point = points[index]
      cursorDate.textContent = point.date
      cursor.style.left = x(index) + '%'
      point.values.forEach((v, j) => {
        values[j].textContent = v.toFixed(2)
        markers[j].style.top = y(v) + '%'
      })
      chart.setAttribute('aria-valuenow', index)
      chart.setAttribute('aria-valuetext', point.date + '，' + core.map((k, i) => k + ' ' + values[i].textContent).join('，'))
    }
    const pointAt = event => {
      const rect = chart.getBoundingClientRect()
      if (rect.width) show(Math.round((event.clientX - rect.left) / rect.width * (points.length - 1)))
    }
    chart.onpointerdown = pointAt
    chart.onpointermove = pointAt
    chart.onpointerleave = event => { if (event.pointerType === 'mouse') show(points.length - 1) }
    chart.onkeydown = event => {
      const next = {ArrowLeft: index - 1, ArrowRight: index + 1, ArrowDown: index - 1,
        ArrowUp: index + 1, Home: 0, End: points.length - 1}[event.key]
      if (finite(next)) { event.preventDefault(); show(next) }
    }
    show(points.length - 1)
  }

  function references(parent, view) {
    const section = add(parent, 'section', 'st-box st-refs')
    heading(section, '同业参照', '5 日收益 · 收盘覆盖')
    const group = add(section, 'div', 'st-peers')
    for (const k of peers) {
      const r = view.refs[k]
      const item = add(group, 'div')
      add(item, 'b', '', k === 'SOXX' ? 'SOXX ETF' : k)
      add(item, 'strong', tone(r.value), pct(r.value))
      add(item, 'small', '', (r.stale ? '过期 · ' : '') + r.count + ' / 6 日')
    }
    add(section, 'p', 'st-foot', '仅作同窗对照，缺日不计收益。SOXX 是 ETF，不能补 SOX。基准成分可能与 NVDA 及同业重叠，无法作为独立证据。')
  }

  function details(parent, view) {
    const {risk: r, rules} = view
    const box = add(parent, 'div', 'st-box st-notes')
    function fold(label, note) {
      const node = add(box, 'details')
      const summary = add(node, 'summary', '', label)
      add(summary, 'span', '', note)
      return node
    }
    const risk = fold('风险调整验证', r.available ? '5 日残差 ' + signed(r.residual) + ' 个百分点' : '已停用')
    add(risk, 'p', '', '训练区间 ' + dateText(r.from) + ' 至 ' + dateText(r.to) + '，可用 ' + r.count +
      ' / ' + lookback + ' 个日收益。训练末日早于 5 日起点，且只用起点开盘前已知的收盘。')
    if (r.available) {
      add(risk, 'p', '', '日截距 ' + (r.alpha * 100).toFixed(3) + '%，大盘 β ' + r.betaMarket.toFixed(3) +
        '，板块 β ' + r.betaSector.toFixed(3) + '。5 日拟合收益 ' + pct(r.fitted) + '，实际减拟合为 ' + signed(r.residual) + ' 个百分点。')
    } else add(risk, 'p', 'st-note', r.reason)
    add(risk, 'p', '', '以 IXIC 和 SOX−IXIC 的日收益做含截距线性回归，再复合评估期逐日拟合值。样本少于 60、方差接近零或因子相关系数绝对值 ≥ 0.98 时停用。成分重叠和敏感度变化会影响残差，结果不参与主表判别。')
    const rule = fold('判别规则与反证', '主窗口 5 日')
    add(rule, 'p', '', '1 / 3 日看边际变化，20 日只作背景。各期绝对变动须超过 ' + +(rules.noise * 100).toFixed(4) +
      ' 个百分点。5 日 NVDA−SOX 的正负表示相对强弱，阈值内为中性。')
    add(rule, 'p', '', '主导项的绝对值须大于次项的 ' + rules.dominance + ' 倍，且与 NVDA 同向。大盘或板块主导时 SOX 也须同向，个股主导时还须相对纳指同向。其余归为分歧。')
    add(rule, 'p', '', '若 1 日和 3 日主导项同时反向，改列分歧。若两期个股超额都反向，同时降至相对中性。同步上涨不能确认领涨，抗跌也不代表做多。各项仅描述收益差异，不推断原因。')
    add(rule, 'p', '', '只使用已完成的常规日线。仅有日期时，假设美东交易所收盘时可知，最早于下一可交易时点成交。')
  }

  function mount(root, ctx = {}) {
    const supplied = ctx.inputs?.strength
    const result = supplied ?? compute(ctx)
    const view = inspect(ctx)
    const page = root.ownerDocument.createElement('section')
    page.className = 'nvda-strength'
    page.setAttribute('aria-label', '板块相对强弱')
    root.replaceChildren(page)
    const cleanup = () => { if (page.parentNode === root) page.remove() }
    if (result?.version !== 1 || !result.data?.windows || (supplied &&
      ['asOf', 'sessionDate', 'phase'].some(k => result[k] !== (ctx[k] ?? null)))) {
      add(page, 'p', 'st-note', '上游结果版本、时点或数据结构不匹配，暂停展示。')
      return cleanup
    }
    const {driver, alignment} = result.data
    const windows = byPeriod(n => result.data.windows[n] || empty())
    const w = windows[5]
    // The v1 envelope has no raw paths. Never pair an upstream return with
    // a different chart or risk sample after a context refresh.
    const mismatch = supplied && periods.some(n => {
      const w = windows[n], last = view.lines[n].at(-1)
      return balanced(w) && (!last || [w.nvda, w.sox, w.ixic].some((v, i) => Math.abs(last.values[i] / 100 - 1 - v) > 1e-10))
    })
    if (mismatch) {
      view.end = null
      view.starts = byPeriod(() => null)
      view.gaps = {}
    }
    const header = add(page, 'div', 'st-title')
    add(header, 'h2', '', '板块相对强弱')
    const dates = add(header, 'div', 'st-dates')
    dates.setAttribute('aria-live', 'polite')
    const start = add(dates, 'span')
    add(dates, 'span', '', '最新共同交易日 ' + dateText(view.end) + ' ET')
    const badge = mismatch ? '日期待核' : view.stale ? '数据过期' : result.status === 'ok' ? '收盘已同步' :
      result.status === 'partial' ? '部分缺失' : '数据不足'
    add(header, 'b', mismatch || view.stale || result.status !== 'ok' ? 'st-flag st-note' : 'st-flag st-ok', badge)

    const messages = Array.isArray(result.warnings) ? result.warnings : []
    for (const msg of messages) {
      if (typeof msg === 'string' && msg !== assumption) add(page, 'p', 'st-alert', msg)
    }
    if (mismatch) add(page, 'p', 'st-alert', '上游收益缺少对应原始日线，仅展示上游判断与数值。')
    const hero = add(page, 'div', 'st-hero st-box')
    const summary = add(hero, 'div', 'st-summary')
    const verdict = add(summary, 'div', 'st-verdict')
    add(verdict, 'h3', '', describe(driver, w))
    add(verdict, 'span', 'st-flag ' + (alignment === 'long' ? 'st-up' : alignment === 'short' ? 'st-down' : ''), sides[alignment] || sides.unknown)
    add(summary, 'small', '', '5 日个股超额 · NVDA − SOX')
    const metric = add(summary, 'div', 'st-metric')
    add(metric, 'strong', tone(w.stockExcess), signed(w.stockExcess))
    add(metric, 'span', '', '个百分点')
    if (Array.isArray(result.reasons)) {
      for (const msg of result.reasons) if (typeof msg === 'string')
        add(summary, 'p', /^(反证|若 )/.test(msg) ? 'st-counter' : '', msg)
    }

    const chart = add(hero, 'section', 'st-trend')
    const bar = heading(chart, '归一化走势')
    add(bar.firstChild, 'small', '', '起点 = 100')
    const controls = add(bar, 'div', 'st-switch')
    controls.setAttribute('role', 'group')
    controls.setAttribute('aria-label', '比较周期')
    const plotArea = add(chart, 'div')
    const readout = add(chart, 'p', 'st-readout')
    readout.setAttribute('aria-live', 'polite')
    const selectRow = tables(page, windows, view)
    const buttons = periods.map(n => {
      const button = add(controls, 'button', '', n + ' 日')
      button.type = 'button'
      button.onclick = () => select(n)
      return button
    })
    function select(n) {
      periods.forEach((k, i) => buttons[i].setAttribute('aria-pressed', String(n === k)))
      start.textContent = n + ' 日比较起点 ' + dateText(view.starts[n])
      selectRow(n)
      const current = windows[n]
      plot(plotArea, !mismatch && balanced(current) ? view.lines[n] : [], view.gaps[n])
      readout.textContent = balanced(current) ? n + ' 日相对费半' + relative(current.stockExcess) +
        '，相对纳指' + relative(current.nvda - current.ixic) + '。' : n + ' 日数据不足，未缩短窗口。'
    }
    select(5)
    if (!mismatch) {
      references(page, view)
      details(page, view)
    }
    if (view.assumed || messages.includes(assumption)) add(page, 'small', 'st-assume', assumption)
    return cleanup
  }

  const api = Object.freeze({compute, mount, inspect, defaults})
  ;(globalThis.NVDAResearch ??= {})['strength'] = api
  if (typeof module === 'object' && module.exports) module.exports = api
})()
