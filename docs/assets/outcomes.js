// Review only. Neither this function nor its results are inputs to the daily bias.
// A "day" is one synchronized regular-session row, not a calendar day.
// Rates are percentages; benchmark differences are percentage points.
function evaluateBias(bias, asOf, source) {
  const data = source ? source.data : DATA
  const peers = source ? (source.peers || {}) : PEERS
  if (asOf === undefined) asOf = data.length - 1
  const {i, dir: side, stop} = bias
  if (!Number.isInteger(i) || !Number.isInteger(asOf) || i < 0 || i >= data.length || i > asOf) {
    throw new RangeError('研判日期不在可见行情范围内')
  }
  const directional = side === 1 || side === -1
  const valid = x => Number.isFinite(x) && x > 0
  const base = data[i][2]
  const observed = Math.min(5, data.length - 1 - i, asOf - i)
  const gain = (a, b) => valid(a) && valid(b) ? 100 * (b - a) / a : null
  const excess = (r, b) => r == null || b == null ? null : r - b

  const horizons = [1, 3, 5].map(n => {
    if (n > observed) {
      return { n, done: false, date: null, ret: null, sox: null, ixic: null,
               exSOX: null, exIXIC: null, verdict: '未到期' }
    }
    const j = i + n
    const ret = gain(base, data[j][2])
    const sox = gain(peers.SOX?.[i], peers.SOX?.[j])
    const ixic = gain(peers.IXIC?.[i], peers.IXIC?.[j])
    const verdict = ret == null ? '缺数据' : !directional ? '不判定' :
      ret === 0 ? '持平' : ret * side > 0 ? '同向' : '反向'
    return { n, done: true, date: data[j][0], ret, sox, ixic,
             exSOX: excess(ret, sox), exIXIC: excess(ret, ixic), verdict }
  })

  // A wick can set MAE. Only a strictly worse close can invalidate the thesis.
  // Keep measuring the *original* horizon after an invalidation, not a trade P&L.
  const testStop = directional && valid(stop)
  let mae = directional && observed && valid(base) ? 0 : null
  let maeDate = null, breachDate = null, missingClose = false
  for (let j = i + 1; directional && j <= i + observed; j++) {
    const [date, , close, low, high] = data[j]
    const adverse = gain(base, side > 0 ? low : high)
    if (adverse == null) {
      mae = null
      maeDate = null
    } else if (mae != null && side * adverse < mae) {
      mae = side * adverse
      maeDate = date
    }
    if (!valid(close)) missingClose = true
    else if (testStop && !breachDate && (close - stop) * side < 0) breachDate = date
  }
  const breached = breachDate ? true : testStop && observed === 5 && !missingClose ? false : null

  const end = horizons[2]
  let reason
  if (!directional) reason = side === 0 ? '原判断为中性，仅记录实际表现。' : '当时证据不足，暂不判断多空对错。'
  else if (observed < 5) reason = '五日观察期尚未结束，暂不归因。'
  else if (end.ret == null) reason = '缺少收盘数据，无法验证五日方向。'
  else if (end.ret === 0) reason = '第五日收盘与基准持平，未出现方向变化。'
  else if (end.sox == null || end.ixic == null) reason = '指数数据不完整，暂不比较个股与市场表现。'
  else {
    const sameSector = end.ret * end.sox > 0
    const sameMarket = end.ret * end.ixic > 0
    const clue = sameSector && sameMarket ? '个股、费半与纳指同向' :
      sameSector ? '个股随费半同向变动，与纳指表现有别' :
      sameMarket ? '个股与纳指同向，但费半未跟随' : '费半与纳指均未跟随个股方向'
    reason = '五日内' + clue + '，仅作归因线索。'
    if (breached && end.verdict === '同向') reason = '期间曾触发失效条件，期末方向仍一致。' + reason
  }
  return {horizons, mae, maeDate, breached, breachDate, reason, observed}
}

// One row per session, with each outcome kept separate from the original bias.
// Unknown numeric observations are empty, never zero. No user notes are exported.
function biasCsv(biases, asOf, source, extra) {
  const data = source ? source.data : DATA
  if (asOf === undefined) asOf = data.length - 1
  if (!Number.isInteger(asOf) || asOf < 0 || !data.length) throw new RangeError('验证截止日无效')
  const cut = Math.min(asOf, data.length - 1)
  const labels = ['日期', 'NVDA涨跌(%)', '费半涨跌(%)', '纳指涨跌(%)', '相对费半(pp)', '相对纳指(pp)', '方向验证']
  const rows = [['研判日', '验证截止日', '收盘价(USD)', '方向', '参与条件', '失效价(USD)', '已观察天数',
    ...[1, 3, 5].flatMap(n => labels.map(x => 'T+' + n + ' ' + x)),
    '期内最大不利偏移(%)', '最大不利日期', '收盘失效', '首次观察到失效日期', '复盘线索', '研判主因', '参与条件说明', '失效条件', '经营基本面', '市场定价', '交易行为', '事件驱动', '数据集', '规则版本']]
  if (extra) rows[0].push(...extra.columns)
  const rate = n => n == null ? '' : n.toFixed(4)
  const safeText = s => {
    const value = String(s ?? '').replace(/[\t\r\n]+/g, ' ')
    return /^\s*[=@+−＋－＝＠-]/u.test(value) ? "'" + value : value
  }
  for (const b of biases) {
    if (b.i > cut) continue
    const o = evaluateBias(b, cut, source)
    const status = o.breached ? '已触发' : o.breached === false ? '未触发' :
      (Math.abs(b.dir) !== 1 || !Number.isFinite(b.stop) || b.stop <= 0) ? '不适用' : o.observed < 5 ? '观察中' : '缺数据'
    const direction = b.dir === 1 ? '偏多' : b.dir === -1 ? '偏空' : b.dir === 0 ? '中性' : '证据不足'
    rows.push([safeText(b.date || data[b.i][0]), data[cut][0], data[b.i][2], safeText(b.name || direction), safeText(b.action),
      status === '不适用' ? null : b.stop, o.observed,
      ...o.horizons.flatMap(h => [h.date, rate(h.ret), rate(h.sox), rate(h.ixic), rate(h.exSOX), rate(h.exIXIC), h.verdict]),
      rate(o.mae), o.maeDate, status, o.breachDate, o.reason, safeText(b.why), safeText(b.reason), safeText(b.invalid),
      ...[0,1,2,3].map(j=>source?.public&&(j===0||j===3)?'未纳入':safeText(b.categories?.[j])), b.archive ? '内置历史样本' : source?.public ? '公开日线' : '本地日线', typeof biasVersion==='string'?biasVersion:''])
    if (extra) rows.at(-1).push(...extra.values(b).map(safeText))
  }
  const quote = x => '"' + String(x ?? '').replaceAll('"', '""') + '"'
  return '\uFEFF' + rows.map(r => r.map(quote).join(',')).join('\r\n') + '\r\n'
}

// The same signal dates must be observable at all three horizons before
// comparing them. Keep the original per-horizon counts as a separate view.
function horizonReview(history, source, cut, side=0) {
  if (!Number.isInteger(cut) || cut < 0 || cut >= history.length || cut >= source.data.length)
    throw new RangeError('验证截止日无效')
  const sample = history.slice(20, cut + 1)
    .filter(b => (b.dir === 1 || b.dir === -1) && (!side || b.dir === side))
    .map(b => ({b, outcome:evaluateBias(b, cut, source)}))
  const complete = sample.filter(({outcome:o}) => o.horizons.every(h => h.done && Number.isFinite(h.ret)))
  const rates = rows => [1,3,5].map((n,j) => {
    const valid = rows.map(r => r.outcome.horizons[j]).filter(h => h.done && Number.isFinite(h.ret))
    return {n, total:valid.length, hits:valid.filter(h => h.verdict==='同向').length,
      up:valid.filter(h => h.ret>0).length}
  })
  const transition = (start,end) => complete.filter(({outcome:o}) =>
    o.horizons[0].verdict===start && o.horizons[2].verdict===end)
  const breached = complete.filter(({outcome:o}) => o.breached===true)
  const cases = {
    complete,
    faded:transition('同向','反向'),
    reversed:transition('反向','同向'),
    breached,
    regained:breached.filter(({outcome:o}) => o.horizons[2].verdict==='同向'),
    intact:complete.filter(({outcome:o}) => o.breached===false && o.horizons[2].verdict==='同向')
  }
  const levels = new Map()
  for (const {b,outcome:o} of complete) {
    if (o.breached===null) continue
    const group = levels.get(b.prevRange) || {level:b.prevRange,count:0,breached:0,regained:0}
    group.count++
    if (o.breached) {
      group.breached++
      if (o.horizons[2].verdict==='同向') group.regained++
    }
    levels.set(b.prevRange,group)
  }
  return {matched:rates(complete), available:rates(sample), cases, levels:[...levels.values()], excluded:sample.length-complete.length}
}
