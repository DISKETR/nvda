;(function () {
  'use strict'

  // The ledger works with plain JSON only. No clock, storage or market feed is read here.
  const patterns = {
    pullback_long: '回调做多', breakout_long: '突破做多', bad_news_reversal_long: '利空反转做多',
    rally_short: '反弹做空', breakdown_short: '跌破做空', good_news_reversal_short: '利好反转做空'
  }
  const transitions = {
    CANDIDATE: [null], TRIGGERED: ['candidate'], FILLED: ['triggered'], EXITED: ['filled'],
    INVALIDATED: ['candidate', 'triggered'], EXPIRED: ['candidate', 'triggered']
  }
  const modes = { manual: '手工登记', paper: '纸上模拟' }
  // The pure engine has no script dependencies. Mirror TidalMarket's exceptions
  // for checking the first tradable session following a close signal.
  const holidays = new Set([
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
  const eastern = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit'
  })
  const et = at => eastern.format(Date.parse(at))
  const day = at => et(at).slice(0, 10)
  const validDay = d => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) &&
    Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d
  const utc = t => typeof t === 'string' && /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?Z$/.test(t) &&
    validDay(t.slice(0, 10))
  // Compare fractions without losing sub-millisecond ordering.
  const instant = t => t.slice(0, 19) + t.slice(20, -1).padEnd(9, '0')
  const compare = (a, b) => instant(a) < instant(b) ? -1 : instant(a) > instant(b) ? 1 : 0
  const isText = s => typeof s === 'string' && !!s.trim() && s.length <= 1024 && !/[\p{Cc}\p{Cs}]/u.test(s)
  const id = s => isText(s) && s === s.trim() && !Object.hasOwn(Object.prototype, s) && s !== 'prototype'
  const modeOK = m => typeof m === 'string' && Object.hasOwn(modes, m)
  const amount = n => Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER
  const price = n => amount(n) && n > 0
  const object = o => o !== null && typeof o === 'object' && !Array.isArray(o)
  function check(ok, code, message) {
    if (!ok) throw Object.assign(new Error(message), {code})
  }
  function fields(o, required, optional = []) {
    check(object(o) && required.every(k => Object.hasOwn(o, k)) &&
      Object.keys(o).every(k => required.includes(k) || optional.includes(k)), 'FIELDS', '字段缺失或含未允许的字段。')
  }
  function verifySetup(s, event) {
    fields(s, ['setupId','patternId','side','createdAt','trigger','stop','target','expiresOn','ruleVersion','regime','driver'])
    check(s.setupId === event.setupId, 'SETUP_ID', '候选编号与事件不一致。')
    check(typeof s.patternId === 'string' && Object.hasOwn(patterns, s.patternId) &&
      s.side === s.patternId.split('_').at(-1), 'PATTERN', '形态与方向不匹配。')
    check(utc(s.createdAt) && compare(s.createdAt, event.at) <= 0 && validDay(s.expiresOn) &&
      day(event.at) <= s.expiresOn, 'DATES', '候选创建时间或有效期不正确。')
    check([s.regime, s.driver].every(isText) && (isText(s.ruleVersion) ||
      Number.isSafeInteger(s.ruleVersion) && s.ruleVersion > 0), 'SNAPSHOT', '缺少环境、相对强弱或规则版本。')
    const {trigger, stop, target} = s
    check([trigger, stop, target].every(price) && (s.side === 'long'
      ? stop < trigger && trigger < target : stop > trigger && trigger > target), 'PLAN', '触发价、止损或目标与方向不符。')
  }
  function verify(event) {
    fields(event, ['eventId','setupId','type','at','payload'])
    const {eventId, setupId, type, at, payload: p} = event
    check(id(eventId) && id(setupId), 'ID', '事件或机会编号无效。')
    check(utc(at), 'TIME', '事件时间须为带 Z 的有效 UTC 时间。')
    check(typeof type === 'string' && Object.hasOwn(transitions, type), 'TYPE', '未知事件类型。')
    if (type === 'CANDIDATE') {
      fields(p, ['setup'])
      verifySetup(p.setup, event)
    } else {
      if (type === 'FILLED' || type === 'EXITED') {
        fields(p, ['reason','price','qty','fees','mode'], ['orderId'])
        check(price(p.price), 'PRICE', '价格必须为正数。')
        check(Number.isSafeInteger(p.qty) && p.qty > 0, 'QTY', '股数必须为正整数。')
        check(amount(p.fees), 'FEES', '费用必须为非负数。')
        check(modeOK(p.mode), 'MODE', '登记模式无效。')
        check(!Object.hasOwn(p, 'orderId') || id(p.orderId), 'ORDER_ID', '订单编号无效。')
      } else {
        fields(p, ['reason'], ['regime','driver','price'])
        for (const key of ['regime', 'driver']) {
          check(!Object.hasOwn(p, key) || isText(p[key]), 'SNAPSHOT', '环境或相对强弱格式错误。')
        }
        check(!Object.hasOwn(p, 'price') || price(p.price), 'PRICE', '参考价格无效。')
      }
      check(isText(p.reason), 'REASON', '请填写事件原因。')
    }
  }
  // Only verified fields are primitives or plain records, so ordering keys is sufficient.
  function canonical(key, value) {
    if (key === 'at' || key === 'createdAt') return instant(value)
    if (!object(value)) return value
    return Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]]))
  }
  function snapshot(event) {
    const payload = {...event.payload}
    if (event.type === 'CANDIDATE') payload.setup = Object.freeze({...payload.setup})
    return Object.freeze({...event, payload: Object.freeze(payload)})
  }
  const rounded = n => Number(n.toFixed(10))
  function metrics(setup, events, asOf) {
    const entry = events.find(e => e.type === 'FILLED')
    const exit = events.find(e => e.type === 'EXITED')
    const a = entry?.payload, b = exit?.payload
    const initialRisk = a ? rounded(Math.abs(a.price - setup.stop) * a.qty) : null
    const fees = a ? rounded(a.fees + (b?.fees ?? 0)) : null
    const grossPnl = b ? rounded((setup.side === 'long' ? 1 : -1) * (b.price - a.price) * a.qty) : null
    const netPnl = b ? rounded(grossPnl - fees) : null
    const end = exit?.at ?? asOf
    return {
      mode: a?.mode ?? null, qty: a?.qty ?? null, entry: a?.price ?? null, exit: b?.price ?? null,
      entryDelta: a ? rounded(a.price - setup.trigger) : null, exitDelta: b ? rounded(b.price - setup.target) : null,
      initialRisk, fees, grossPnl, netPnl, netR: b && initialRisk ? netPnl / initialRisk : null,
      holdingMs: entry && end ? Date.parse(end) - Date.parse(entry.at) : null
    }
  }
  // Mutate private indexes only after every check. reduce copies the indexes once per
  // call, while replay owns its indexes and can build a long book in one pass.
  function apply(book, event) {
    verify(event)
    const {eventId, setupId, type, at, payload} = event
    const key = JSON.stringify(event, canonical)
    if (Object.hasOwn(book.seen, eventId)) {
      check(book.seen[eventId] === key, 'CONFLICT', '相同事件编号的内容冲突。')
      return false
    }
    check(!book.lastAt || compare(at, book.lastAt) >= 0, 'ORDER', '事件时间早于上一条记录。')
    const prior = book.byId[setupId]
    check(transitions[type].includes(prior?.status ?? null), 'TRANSITION',
      prior?.status === 'filled' ? '已有持仓，仅可登记全额退出。' : '当前状态不允许此操作，请核对机会编号和事件顺序。')
    if (prior && type !== 'EXITED') {
      const late = day(at) > prior.setup.expiresOn
      check(type === 'EXPIRED' ? late : !late, 'EXPIRY', late ? '机会已过期。' : '最后有效日尚未结束。')
    }
    if (type === 'FILLED') {
      const trigger = et(prior.events.at(-1).at)
      const triggerDay = trigger.slice(0, 10)
      const close = early.has(triggerDay) ? '13:00:00' : '16:00:00'
      if (trigger.slice(11) >= close) {
        const date = day(at)
        const open = payload.mode === 'paper' ? '09:30:00' : '04:00:00'
        check(date > triggerDay && new Date(date).getUTCDay() % 6 && !holidays.has(date) &&
          et(at).slice(11) >= open, 'CLOSE', '收盘确认的信号最早在下一可交易时段成交。')
      }
    }
    if (type === 'EXITED') {
      const opened = prior.events.at(-1).payload
      check(payload.orderId === opened.orderId, 'ORDER_ID', '退出订单编号与成交不一致。')
      check(payload.mode === opened.mode, 'MODE', '不能跨模式退出。')
      check(payload.qty === opened.qty, 'QTY', '退出股数必须与成交一致。')
    }
    const saved = snapshot(event)
    const setup = prior?.setup ?? saved.payload.setup
    const events = Object.freeze([...(prior?.events ?? []), saved])
    book.byId[setupId] = Object.freeze({setup, status: type.toLowerCase(), events,
      metrics: Object.freeze(metrics(setup, events))})
    book.seen[eventId] = key
    book.lastAt = at
    return true
  }
  const empty = () => ({byId: {}, seen: {}})
  function reduce(book, event) {
    check(object(book?.byId) && object(book.seen), 'BOOK', '账本格式无效。')
    const next = {...book, byId: {...book.byId}, seen: {...book.seen}}
    return apply(next, event) ? next : book
  }
  function replay(events) {
    check(Array.isArray(events), 'EVENTS', '需要事件数组。')
    const book = empty()
    for (const e of events) apply(book, e)
    return book
  }

  const ratio = (a, b) => b ? a / b : null
  function summarize(rows) {
    const triggered = rows.filter(r => r.events.some(e => e.type === 'TRIGGERED')).length
    const open = rows.filter(r => r.status === 'filled')
    const closed = rows.filter(r => r.status === 'exited')
    const wins = closed.filter(r => r.metrics.netPnl > 0).length
    const filled = open.length + closed.length
    const unfilled = new Map()
    for (const r of rows) {
      if (r.metrics.mode) continue
      const reason = r.status === 'candidate' ? '条件未触发' :
        r.status === 'triggered' ? '已触发，未登记成交' : r.events.at(-1).payload.reason
      unfilled.set(reason, (unfilled.get(reason) ?? 0) + 1)
    }
    return {
      candidates: rows.length, triggered, filled,
      triggerRate: ratio(triggered, rows.length), fillRate: ratio(filled, triggered),
      unfilledReasons: Array.from(unfilled, ([reason, count]) => ({reason, count})),
      open: open.length, openRisk: rounded(open.reduce((sum, r) => sum + r.metrics.initialRisk, 0)),
      closed: closed.length, wins, winRate: ratio(wins, closed.length),
      netPnl: closed.length ? rounded(closed.reduce((sum, r) => sum + r.metrics.netPnl, 0)) : null
    }
  }
  function reference(ctx, warnings) {
    const {quote, asOf, sessionDate, phase} = ctx
    if (quote) {
      if (quote.stale === false && utc(quote.knownAt) && compare(quote.knownAt, asOf) <= 0 &&
        day(quote.knownAt) === sessionDate && price(quote.price) && isText(quote.source) && isText(quote.session)) {
        return {price: quote.price, at: quote.knownAt, source: quote.source + ' · ' + quote.session}
      }
      warnings.push('报价过期、跨日或尚不可知，未用于持仓风险。')
    }
    if (phase === 'post' && Array.isArray(ctx.bars)) {
      const bar = ctx.bars.at(-1)
      if (bar?.date === sessionDate && utc(bar.knownAt) && compare(bar.knownAt, asOf) <= 0 &&
        isText(bar.source) && !/IEX/i.test(bar.source) && !bar.stale && price(bar.close)) {
        return {price: bar.close, at: bar.knownAt, source: bar.source + ' · 常规收盘'}
      }
    }
    warnings.push('缺少可用的同日报价或收盘行，仅展示初始风险。')
    return null
  }
  function compute(ctx = {}) {
    const {asOf, sessionDate, phase} = ctx
    const book = empty(), events = [], reasons = [], warnings = [], risk = new Set()
    const input = ctx.inputs?.patterns
    const valid = utc(asOf) && validDay(sessionDate) && ['pre','intra','post'].includes(phase)
    let rejected = 0, available = false
    function ingest(e, signal = false) {
      try {
        if (utc(e?.at) && compare(e.at, asOf) > 0) {
          warnings.push('已忽略晚于研究时点的事件。')
          return
        }
        check(!signal || !['FILLED','EXITED'].includes(e?.type), 'SOURCE', '形态模块不能生成交易记录。')
        if (apply(book, e)) events.push(book.byId[e.setupId].events.at(-1))
      } catch (error) {
        rejected++
        const label = id(e?.eventId) ? e.eventId : '缺少编号'
        warnings.push('拒绝事件 ' + label + ' [' + (error.code || 'EVENT') + '] ' + error.message)
        if (error.code === 'TRANSITION' && e.type === 'INVALIDATED' && book.byId[e.setupId]?.status === 'filled') risk.add(e.setupId)
      }
    }
    if (!valid) reasons.push('研究日期、阶段或 UTC 截止时间无效。')
    else {
      const today = day(asOf)
      if (today !== sessionDate) warnings.push('研究时点与所选交易日不同，按美东实际日期判定过期，暂停行情提示。')
      const history = ctx.config?.events ?? []
      if (Array.isArray(history)) {
        for (const e of history) ingest(e)
      } else {
        rejected++
        warnings.push('历史日志格式错误，需要事件数组。')
      }
      if (!Array.isArray(input?.data?.events) || input.status === 'unavailable') {
        warnings.push('缺少形态事件，仅可回放已有日志。')
      } else if ((input.asOf != null && (!utc(input.asOf) || compare(input.asOf, asOf) > 0)) ||
        (input.sessionDate != null && input.sessionDate !== sessionDate)) {
        warnings.push('形态来源时间或交易日不匹配，未接收该批事件。')
      } else {
        available = true
        if (input.status === 'partial' || input.stale || input.asOf && compare(input.asOf, asOf) < 0) {
          warnings.push('形态数据不完整或较早，新增机会可能缺失。')
        }
        for (const e of input.data.events) ingest(e, true)
      }
      // A missed session must not leave a pending order executable indefinitely.
      for (const {setup, status} of Object.values(book.byId)) {
        if ((status === 'candidate' || status === 'triggered') && setup.expiresOn < today) {
          let eventId = 'auto-expire:' + setup.setupId
          let index = events.length
          while (!id(eventId) || Object.hasOwn(book.seen, eventId)) eventId = 'auto-expire:#' + index++
          ingest({eventId, setupId: setup.setupId, type: 'EXPIRED',
            at: asOf, payload: {reason: '超过最后有效日，未成交'}})
        }
      }
    }
    const records = Object.values(book.byId)
    const mark = records.some(r => r.status === 'filled') && day(asOf) === sessionDate ? reference(ctx, warnings) : null
    const rows = records.map(record => {
      const {events: log, setup, status} = record
      const open = status === 'filled'
      const ref = open && mark && compare(mark.at, log.at(-1).at) >= 0 ? mark : null
      if (open && mark && !ref) warnings.push(setup.setupId + ' 报价早于成交，无法核对止损。')
      const breached = ref && (setup.side === 'long' ? ref.price <= setup.stop : ref.price >= setup.stop)
      return {...record, metrics: open ? metrics(setup, log, asOf) : record.metrics, reference: ref,
        riskAlert: open && (risk.has(setup.setupId) || !!breached)}
    }).sort((a, b) => compare(b.events.at(-1).at, a.events.at(-1).at))
    const summary = summarize(rows)
    if (!rows.length && valid) reasons.push(available ? '截至当前时点没有候选机会。' : '尚无可回放的机会。')
    const byMode = Object.fromEntries(Object.keys(modes).map(m => [m,
      summarize(rows.filter(r => !r.metrics.mode || r.metrics.mode === m))]))
    const status = !valid || (!available && !rows.length) ? 'unavailable' : warnings.length ? 'partial' : 'ok'
    return {version: 1, asOf, sessionDate, phase, status, data: {book, events, rows, summary, byMode, rejected},
      reasons, warnings: [...new Set(warnings)]}
  }

  // Persist one versioned event stream per dataset and mode. No writable book or
  // derived statistics in the file. Rebuild before committing a single setItem.
  const prefix = 'tidal-nvda:v1:opportunities:'
  function storageKey(datasetId, mode) {
    check(id(datasetId) && modeOK(mode), 'SCOPE', '数据集编号或模式无效。')
    return prefix + mode + ':' + encodeURIComponent(datasetId)
  }
  function collect(events, mode, book = empty()) {
    check(Array.isArray(events), 'EVENTS', '日志必须是事件数组。')
    const added = []
    for (const e of events) {
      if (!apply(book, e)) continue
      check(!Object.hasOwn(e.payload, 'mode') || e.payload.mode === mode, 'MODE', '记录与当前模式不符。')
      added.push(book.byId[e.setupId].events.at(-1))
    }
    return added
  }
  function exportJSON(datasetId, events, mode = 'manual') {
    storageKey(datasetId, mode)
    return JSON.stringify({version: 1, datasetId, mode, events: collect(events, mode)})
  }
  function decode(datasetId, text, mode) {
    storageKey(datasetId, mode)
    let doc
    try { doc = JSON.parse(text) } catch { check(false, 'JSON', '无法解析 JSON。') }
    fields(doc, ['version','datasetId','mode','events'])
    check(doc.version === 1, 'VERSION', '仅支持版本 1 的事件日志。')
    check(doc.datasetId === datasetId && doc.mode === mode, 'SCOPE', '文件与当前数据集或模式不匹配。')
    return {events: collect(doc.events, mode), count: doc.events.length}
  }
  function merge(left, right, mode) {
    // Each source is already ordered and independently verified. Preserve the
    // local order at equal times and recheck all transitions after interleaving.
    return collect([...left, ...right].sort((a, b) => compare(a.at, b.at)), mode)
  }
  function preflight(datasetId, text, current = [], mode = 'manual') {
    const base = collect(current, mode)
    const incoming = decode(datasetId, text, mode)
    const events = merge(base, incoming.events, mode)
    const added = events.length - base.length
    return {events, added, duplicates: incoming.count - added}
  }
  function createAdapter(getStorage, getLocks) {
    function load(key, datasetId, mode) {
      let raw
      try { raw = getStorage().getItem(key) }
      catch { check(false, 'STORAGE', '无法读取浏览器存储，请检查站点权限。') }
      if (raw === null) return []
      try { return decode(datasetId, raw, mode).events }
      catch (error) { check(false, 'CORRUPT', '本地日志损坏，已暂停写入并保留原文。' + error.message) }
    }
    async function readEvents(datasetId, mode = 'manual') {
      return load(storageKey(datasetId, mode), datasetId, mode)
    }
    async function update(datasetId, mode, transform) {
      const key = storageKey(datasetId, mode)
      function commit() {
        const before = load(key, datasetId, mode)
        const after = transform(before)
        if (after.length !== before.length) {
          const text = exportJSON(datasetId, after, mode)
          // Web Storage is atomic on failure. Never delete the old key to free space.
          try { getStorage().setItem(key, text) }
          catch (error) {
            check(false, 'STORAGE', error.name === 'QuotaExceededError' ?
              '浏览器存储空间不足，未写入。请先导出备份。' : '无法保存，原日志未更改。')
          }
        }
        return after
      }
      const locks = getLocks()
      check(locks?.request, 'LOCK', '浏览器无法安全协调多标签写入。请使用支持 Web Locks 的 HTTPS 或本地预览。')
      return locks.request(key, commit)
    }
    function appendEvents(datasetId, events, mode = 'manual') {
      return update(datasetId, mode, before => [...before, ...collect(events, mode, replay(before))])
    }
    function importJSON(datasetId, text, mode = 'manual', expected) {
      return update(datasetId, mode, before => {
        const plan = preflight(datasetId, text, before, mode)
        check(expected === undefined || JSON.stringify(plan.events) === JSON.stringify(expected),
          'CHANGED', '日志已在其他标签更新，请重新预检。')
        return plan.events
      })
    }
    return {readEvents, appendEvents, importJSON}
  }
  const {readEvents, appendEvents, importJSON} = createAdapter(
    () => globalThis.localStorage, () => globalThis.navigator?.locks)

  // Presentation. All dynamic strings become text nodes, including imported reasons and IDs.
  const statusNames = {candidate: '观察中', triggered: '已触发', filled: '持仓中', exited: '已退出',
    invalidated: '已失效', expired: '已过期'}
  const eventNames = {CANDIDATE: '发现机会', TRIGGERED: '条件触发', FILLED: '全额成交',
    EXITED: '全额退出', EXPIRED: '到期未成交', INVALIDATED: '条件失效'}
  const money = (n, signed = false) => n == null ? '—' :
    (n < 0 ? '−' : signed && n > 0 ? '+' : '') + '$' + Math.abs(n).toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 4})
  const tone = n => n > 0 ? 'op-up' : n < 0 ? 'op-down' : ''
  const percent = n => n == null ? '—' : (n * 100).toFixed(1).replace(/\.0$/, '') + '%'
  function duration(ms) {
    if (ms == null) return '—'
    const minutes = Math.floor(ms / 60000)
    return (minutes >= 1440 ? Math.floor(minutes / 1440) + ' 天 ' : '') +
      (minutes >= 60 ? Math.floor(minutes / 60) % 24 + ' 时 ' : '') + minutes % 60 + ' 分'
  }
  function fromEastern(value) {
    const wall = value.length === 16 ? value + ':00' : value
    const candidates = [4, 5].map(h => new Date(Date.parse(wall + 'Z') + h * 3600000))
      .filter(d => Number.isFinite(+d)).map(d => d.toISOString()).filter(t => et(t).replace(' ', 'T') === wall)
    check(candidates.length === 1, 'TIME', '请填写有效、无夏令时歧义的美东时间。')
    return candidates[0]
  }
  const mounted = new WeakMap()
  function mount(root, ctx) {
    mounted.get(root)?.()
    const doc = root.ownerDocument
    const win = doc.defaultView
    const {asOf, sessionDate, phase} = ctx
    const upstream = ctx.inputs?.opportunities
    const supplied = upstream && upstream.sessionDate === sessionDate && upstream.phase === phase &&
      utc(asOf) && utc(upstream.asOf) && !compare(upstream.asOf, asOf)
    const source = supplied ? upstream : compute(ctx)
    const data = source.data ?? {}
    const raw = (data.events ?? Object.values(data.book?.byId ?? {}).flatMap(r => r.events)
      .sort((a,b) => compare(a.at, b.at))).filter(e => utc(asOf) && utc(e.at) && compare(e.at, asOf) <= 0)
    const datasetId = ctx.config?.datasetId ?? 'public'
    let mode = ctx.config?.mode ?? raw.find(e => e.type === 'FILLED')?.payload.mode ?? 'manual'
    let filter = 'all', selected, pending, disposed = false, generation = 0
    let busy = false, blocked = '', message = '', fault = '', view, log
    function el(tag, cls, ...children) {
      const node = doc.createElement(tag)
      if (cls) node.className = cls
      node.append(...children.filter(c => c != null))
      return node
    }
    function button(label, action, cls = '', pressed) {
      const b = el('button', cls, label)
      b.type = 'button'
      if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed))
      b.onclick = action
      return b
    }
    const small = text => el('small', '', text)
    const area = el('section', 'nvda-opportunities')
    area.setAttribute('aria-label', '交易机会跟踪')
    const body = el('div', 'op-body')
    const feedback = el('div', 'op-message')
    feedback.setAttribute('role', 'status')
    area.append(body)
    root.replaceChildren(area)
    function announce(text, error = false) {
      fault = error ? text : ''
      message = error ? '' : text
      feedback.className = 'op-message' + (error ? ' op-error' : '')
      feedback.textContent = text
    }
    function report(error) {
      announce((error.code ? '[' + error.code + '] ' : '') + error.message, true)
      feedback.scrollIntoView?.({block: 'nearest'})
    }
    function forMode(events) {
      const other = new Set(events.filter(e => e?.type === 'FILLED' && utc(e.at) && compare(e.at, asOf) <= 0 &&
        modeOK(e.payload?.mode) && e.payload.mode !== mode).map(e => e.setupId))
      return events.filter(e => !other.has(e?.setupId))
    }
    function display(events, useSource = false) {
      const patterns = {data: {events: []}}
      view = useSource && data.rows && events.length === data.events?.length
        ? source : compute({...ctx, inputs: {patterns}, config: {events}})
      log = view.data.events
    }
    async function refresh() {
      const token = ++generation
      blocked = ''
      pending = null
      busy = true
      try {
        storageKey(datasetId, mode)
        check(utc(asOf) && validDay(ctx.sessionDate) && ['pre','intra','post'].includes(ctx.phase),
          'CONTEXT', '缺少可核对的研究时点。')
        const base = forMode(raw)
        display(base, true)
        render()
        const local = await readEvents(datasetId, mode)
        if (disposed || token !== generation) return
        const prior = local.filter(e => compare(e.at, asOf) <= 0)
        if (prior.length !== local.length) blocked = '本地包含研究时点之后的事件，仅显示截至当前的历史，暂停追加。'
        // A previous visit may already have recorded the expiry at an earlier asOf.
        // Local fills must survive even when the caller used an older book.
        // Replay the durable prefix first. Rejected decisions never enter log.
        if (prior.length && supplied) {
          const decisions = base.filter(e => e.type !== 'EXPIRED' || !e.eventId.startsWith('auto-expire:') || compare(e.at, asOf))
          display([...prior, ...decisions])
          if (!view.data.rejected && JSON.stringify(log) === JSON.stringify(base)) display(base, true)
        } else if (prior.length) {
          // A delta-only pattern stream may need candidates from local storage.
          const history = Array.isArray(ctx.config?.events) ? forMode(ctx.config.events) : []
          view = compute({...ctx, config: {events: [...prior, ...history]}})
          log = view.data.events
        }
        if (!blocked && log.length > prior.length) {
          const saved = await appendEvents(datasetId, log, mode)
          if (disposed || token !== generation) return
          if (saved.length !== log.length) display(saved)
        }
      } catch (error) {
        if (disposed || token !== generation) return
        blocked = error.message
        if (!view) display([])
      } finally {
        if (!disposed && token === generation) {
          busy = false
          render()
        }
      }
    }
    function controls() {
      const tabs = el('div', 'op-toggle')
      for (const [key, name] of Object.entries(modes)) {
        const change = button(name, () => {
          if (busy || mode === key) return
          mode = key
          selected = null
          filter = 'all'
          announce('')
          refresh()
        }, '', mode === key)
        change.disabled = busy
        tabs.append(change)
      }
      const file = el('input')
      file.hidden = true
      file.type = 'file'
      file.accept = '.json,application/json'
      file.onchange = async () => {
        const item = file.files[0], token = generation
        if (!item) return
        try {
          const text = await item.text()
          if (disposed || token !== generation) return
          const plan = preflight(datasetId, text, log, mode)
          check(plan.events.every(e => compare(e.at, asOf) <= 0), 'FUTURE', '文件中有晚于当前研究时点的事件。')
          pending = {text, plan}
          announce('')
          render('confirm')
        } catch (error) {
          file.value = ''
          report(error)
        }
      }
      const upload = button('导入 JSON', () => file.click(), 'op-btn')
      upload.disabled = busy || !!blocked
      const download = button('导出 JSON', () => {
        try {
          const blob = new Blob([exportJSON(datasetId, log, mode)], {type: 'application/json'})
          const url = URL.createObjectURL(blob)
          const a = el('a')
          a.download = 'nvda-opportunities-' + mode + '-' + ctx.sessionDate + '.json'
          a.href = url
          a.click()
          win.setTimeout(() => URL.revokeObjectURL(url), 1000)
        } catch (error) { report(error) }
      }, 'op-btn')
      download.disabled = busy || !log.length
      return el('div', 'op-head', el('div', '', el('h2', '', '交易机会跟踪'),
        small('NVDA  ·  ' + (utc(asOf) ? et(asOf).slice(0, 16) + ' ET' : '时间待核') + '  ·  ' +
          ({pre:'盘前',intra:'盘中',post:'盘后'}[ctx.phase] || '时段待核') + '  ·  USD')),
      el('div', 'op-actions', tabs, upload, download, file))
    }
    function summary(s) {
      const bar = el('div', 'op-summary')
      for (const [label, value, hint, cls] of [
        ['累计候选', s.candidates, '未成交 ' + (s.candidates - s.filled) + ' 笔'],
        ['触发率', percent(s.triggerRate), s.triggered + ' / ' + s.candidates + ' 候选'],
        ['成交率', percent(s.fillRate), s.filled + ' / ' + s.triggered + ' 触发'],
        ['平仓胜率', percent(s.winRate), s.wins + ' 胜 / ' + s.closed + ' 已平仓'],
        ['已实现净损益', money(s.netPnl, true), '仅计已平仓 · 已扣费', tone(s.netPnl)],
        ['持仓初始风险', money(s.openRisk), s.open + ' 笔持仓 · 未扣费', s.open ? 'op-gold' : '']
      ]) bar.append(el('div', '', el('span', '', label), el('strong', cls, String(value)), small(hint)))
      return bar
    }
    const badge = r => el('span', 'op-badge op-' + r.status, statusNames[r.status])
    function table(rows, filtered, stats) {
      const tabs = el('div', 'op-tabs')
      for (const [key, label] of Object.entries({all:'全部', ...statusNames})) {
        const count = key === 'all' ? rows.length : rows.filter(r => r.status === key).length
        const b = button(label + ' ' + count, () => {
          if (busy) return
          filter = key
          pending = null
          render('filter')
        }, '', filter === key)
        if (filter === key) b.dataset.focus = 'filter'
        tabs.append(b)
      }
      const head = el('tr', '', ...['机会 / 最近更新', '状态', '触发价', '成交价', '退出价', '净损益'].map(v => el('th', '', v)))
      const tbody = el('tbody')
      for (const r of filtered) {
        const {setup: s, metrics: m} = r
        const active = selected === s.setupId
        const open = () => {
          if (busy) return
          selected = s.setupId
          pending = null
          announce('')
          render('row')
          if (area.clientWidth < 940) body.querySelector('.op-detail')?.scrollIntoView({block:'start'})
        }
        const choose = button(el('span', '', el('b', '', patterns[s.patternId]),
          small(s.setupId + ' · ' + et(r.events.at(-1).at).slice(5,16))), open, 'op-select', active)
        if (active) choose.dataset.focus = 'row'
        const td = (v, cls) => el('td', cls, v)
        const tr = el('tr', active ? 'op-active' : '', td(choose),
          td(el('div','', badge(r), r.riskAlert ? el('small','op-down','止损预警') : null)),
          td(money(s.trigger)), td(money(m.entry)), td(money(m.exit)), td(money(m.netPnl, true), tone(m.netPnl)))
        tr.onclick = e => { if (!choose.contains(e.target)) open() }
        tbody.append(tr)
      }
      const list = el('table', '', el('thead','',head), tbody)
      list.setAttribute('aria-label', '交易机会列表')
      const section = el('section', 'op-panel op-list', tabs)
      if (filtered.length) section.append(el('div', 'op-scroll', list))
      else section.append(el('div', 'op-empty', el('b', '', rows.length ? '该状态暂无机会' : '暂无交易机会'),
        small(rows.length ? '切换到全部状态查看日志。' : '可导入当前数据集的日志，或等待形态事件。')))
      if (stats.unfilledReasons.length) {
        const reasons = el('details', 'op-reasons', el('summary', '', '未成交原因 · ' + (stats.candidates - stats.filled) + ' 笔'))
        for (const {reason, count} of stats.unfilledReasons) reasons.append(el('div', '', el('span', '', reason), el('b','',count + ' 笔')))
        section.append(reasons)
      }
      return section
    }

    function registration(r) {
      const closing = r.status === 'filled'
      const label = closing ? '退出' : '成交'
      const form = el('form', 'op-form', el('h4', '', '登记全额' + label + ' · ' + modes[mode]))
      const group = el('fieldset')
      group.disabled = busy || !!blocked
      function input(name, title, type, value, cls = '') {
        const field = el('input')
        field.type = type
        field.name = name
        field.value = value
        field.required = true
        if (type === 'number') {
          field.step = name === 'qty' ? '1' : 'any'
          field.min = name === 'qty' ? '1' : '0'
          field.inputMode = name === 'qty' ? 'numeric' : 'decimal'
        }
        if (type === 'datetime-local') field.step = '1'
        if (type === 'text') field.maxLength = 1024
        group.append(el('label', cls, title, field))
        return field
      }
      input('price', label + '价 ($)', 'number', '')
      input('qty', '股数', 'number', r.metrics.qty ?? '').readOnly = closing
      input('fees', '总费用 ($)', 'number', '0')
      input('at', '实际时间 (ET)', 'datetime-local', et(asOf).replace(' ', 'T'), 'op-wide')
      input('reason', '登记原因', 'text', '', 'op-wide')
      const submit = el('button', 'op-primary op-wide', '核对' + label + '记录')
      submit.type = 'submit'
      group.append(submit)
      form.append(group)
      form.onsubmit = e => {
        e.preventDefault()
        if (busy || blocked) return
        try {
          const fields = Object.fromEntries(new FormData(form))
          const at = fromEastern(fields.at)
          check(compare(at, asOf) <= 0, 'FUTURE', '登记时间不能晚于当前研究时点。')
          const type = closing ? 'EXITED' : 'FILLED'
          const setupId = r.setup.setupId
          const payload = {mode, price: Number(fields.price), fees: Number(fields.fees), qty: Number(fields.qty),
            reason: fields.reason.trim()}
          const orderId = r.events.at(-1).payload.orderId
          if (closing && orderId) payload.orderId = orderId
          const event = {eventId: setupId + '-' + type, setupId, type, at, payload}
          reduce(view.data.book, event)
          pending = {event, label}
          announce('')
          render('confirm')
        } catch (error) { report(error) }
      }
      return form
    }
    function confirmBox() {
      const {event, plan, label} = pending
      const p = event?.payload
      const prompt = event ? event.setupId + ' · ' + et(event.at) + ' ET · ' + p.qty + ' 股 × ' +
        money(p.price) + ' · 费用 ' + money(p.fees) + ' · ' + p.reason :
        '预检通过。新增 ' + plan.added + ' 条，跳过重复 ' + plan.duplicates + ' 条，合并后共 ' + plan.events.length + ' 条。'
      const cancel = button('取消', () => { pending = null; render('row') }, 'op-btn')
      const ok = button(event ? '确认登记' + label : '确认合并', async () => {
        if (busy || blocked) return
        busy = ok.disabled = cancel.disabled = true
        const token = generation
        try {
          const saved = event ? await appendEvents(datasetId, [event], mode) :
            await importJSON(datasetId, pending.text, mode, plan.events)
          if (disposed || token !== generation) return
          display(saved)
          if (event) filter = 'all'
          announce(event ? '已保存' + label + '记录。' : '已合并日志，新增 ' + plan.added + ' 条。')
        } catch (error) {
          if (!disposed && token === generation) report(error)
        } finally {
          if (!disposed && token === generation) {
            busy = false
            pending = null
            render('row')
          }
        }
      }, 'op-primary')
      ok.dataset.focus = 'confirm'
      return el('div', 'op-confirm', el('b','', modes[mode] + ' · ' + (event ? '请核对' + label : '导入日志')),
        el('p','',prompt), small('仅保存至此浏览器。不会下单或上传任何内容。'), el('div','op-actions',cancel,ok))
    }
    function detail(r) {
      if (!r) return el('section', 'op-panel op-detail op-empty', el('b', '', '单笔详情'), small('选择一笔机会查看计划与事件时间线。'))
      const {setup: s, metrics: m} = r
      const heading = el('div', 'op-detail-title', el('div', '', el('h3', '', patterns[s.patternId]),
        small(s.setupId + '  ·  ' + (s.side === 'long' ? '多头' : '空头') + '  ·  ' + s.ruleVersion)), badge(r))
      const plan = el('div', 'op-plan')
      for (const [label, value, cls] of [['止损', s.stop, 'op-down'], ['触发', s.trigger, 'op-blue'], ['目标', s.target, 'op-up']]) {
        plan.append(el('div', cls, small(label), el('b', '', money(value))))
      }
      const section = el('section', 'op-panel op-detail', heading, plan,
        el('div','op-context', '发现时环境 ' + s.regime + '  ·  相对强弱 ' + s.driver,
          small('最后有效日 ' + s.expiresOn + ' ET')))
      if (r.riskAlert) section.append(el('p','op-risk','止损预警 · 已触及失效条件，持仓保留，请核对真实退出记录。'))
      if (r.reference) section.append(small('风险参考 ' + money(r.reference.price) + ' · ' + r.reference.source + ' · ' + et(r.reference.at) + ' ET'))
      if (m.mode) {
        const grid = el('dl','op-results')
        for (const [label, value, cls] of [
          ['成交 − 触发', money(m.entryDelta, true)], ['退出 − 目标', money(m.exitDelta, true)],
          ['初始风险', money(m.initialRisk)], ['合计费用', money(m.fees)], ['持有时间', duration(m.holdingMs)],
          ['毛损益', money(m.grossPnl, true)], ['净损益', money(m.netPnl, true), tone(m.netPnl)],
          ['净 R 倍数', m.netR == null ? '—' : m.netR.toFixed(2) + ' R', tone(m.netR)]
        ]) grid.append(el('div','',el('dt','',label),el('dd',cls,value)))
        section.append(grid)
      }
      if (pending?.event) section.append(confirmBox())
      else if (['triggered','filled'].includes(r.status) && utc(asOf)) section.append(registration(r))
      const timeline = el('ol', 'op-timeline')
      for (const {type, at, payload: p} of r.events) {
        const trade = p.mode ? modes[p.mode] + ' · ' + p.qty + ' 股 × ' + money(p.price) + ' · 费用 ' + money(p.fees) : ''
        const snapshot = [p.regime, p.driver].filter(Boolean).join(' · ')
        const note = p.reason ?? '冻结触发、止损、目标与规则版本。'
        timeline.append(el('li', 'op-' + type.toLowerCase(),
          el('div', '', el('b', '', eventNames[type]), small(et(at) + ' ET')),
          el('p','', note), trade || snapshot ? small(trade || snapshot) : null))
      }
      section.append(el('h4','', '事件时间线'), timeline)
      return section
    }
    function render(focus) {
      const {rows, summary: stats} = view.data
      const filtered = rows.filter(r => filter === 'all' || r.status === filter)
      const record = filtered.find(r => r.setup.setupId === selected) ?? filtered[0]
      selected = record?.setup.setupId
      const nodes = [controls(), feedback]
      const warnings = new Set([...(supplied ? source.warnings ?? [] : []), ...view.warnings, blocked,
        upstream && !supplied && '预计算结果与研究时点不一致，已按当前输入重新回放。'].filter(Boolean))
      if (warnings.size) nodes.push(el('div', 'op-warnings', ...Array.from(warnings, w => el('p','',w))))
      if (pending?.plan) nodes.push(confirmBox())
      nodes.push(summary(stats),
        el('div', 'op-columns', table(rows, filtered, stats), detail(record)),
        el('footer', '', el('span','', '仅保存在当前浏览器 · 不上传数据 · 请勿填写账户或个人信息'),
          small('数据集 ' + datasetId + '  ·  ' + log.length + ' 条事件' + (busy ? '  ·  正在同步' : ''))))
      body.replaceChildren(...nodes)
      announce(fault || message, !!fault)
      if (focus) body.querySelector('[data-focus="' + focus + '"]')?.focus({preventScroll: focus !== 'confirm'})
    }
    function onStorage(e) {
      if (id(datasetId) && modeOK(mode) && (e.key === null || e.key === storageKey(datasetId, mode))) {
        announce('其他标签已更新日志，已重新核对。')
        refresh()
      }
    }
    function cleanup() {
      if (disposed) return
      disposed = true
      generation++
      win.removeEventListener('storage', onStorage)
      area.remove()
      mounted.delete(root)
    }
    mounted.set(root, cleanup)
    win.addEventListener('storage', onStorage)
    refresh()
    return cleanup
  }

  const api = Object.freeze({reduce, replay, compute, mount, readEvents, appendEvents, exportJSON, preflight, importJSON, createAdapter})
  ;(globalThis.NVDAResearch ??= {})['opportunities'] = api
  if (typeof module === 'object' && module.exports) module.exports = api
})()
