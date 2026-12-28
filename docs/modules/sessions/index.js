;(function (root) {
  'use strict'
  const node = typeof module === 'object' && module.exports
  const market = () => node ? require('../../assets/market-adapter.js').TidalMarket : TidalMarket
  const ruleVersion = 'close-1.0/sessions-1'
  const phases = ['pre', 'intra', 'post']
  const names = {pre:'盘前', intra:'盘中', post:'盘后'}
  const minute = 60000
  const iso = ms => new Date(ms).toISOString()
  const validDate = d => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) &&
    Number.isFinite(Date.parse(d)) && iso(d).slice(0,10) === d
  const time = s => typeof s === 'string' && /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?Z$/.test(s) &&
    validDate(s.slice(0,10)) ? Date.parse(s) : NaN
  const calendar = new Intl.DateTimeFormat('sv-SE', {
    timeZone:'America/New_York', year:'numeric', month:'2-digit', day:'2-digit',
    hour:'2-digit', minute:'2-digit', hourCycle:'h23'
  })
  const et = at => calendar.format(new Date(at))
  const clock = at => at ? et(at).slice(-5) : '—'
  const inRange = date => validDate(date) && date >= '2021-01-01' && date <= '2028-12-31'
  const lastClose = asOf => Number.isFinite(time(asOf)) ? market().lastClose(time(asOf)) : null
  const closeCache = new Map()

  // Query the existing exchange calendar, including special closures. Determine
  // the New York offset on the actual date, never from the browser's timezone.
  function closeAt(date) {
    if (!inRange(date)) return null
    if (!closeCache.has(date)) {
      const noon = Date.parse(date + 'T12:00:00Z')
      const localNoon = noon + (12 - Number(et(noon).slice(-5,-3))) * 60 * minute
      const early = localNoon + 60 * minute, regular = localNoon + 240 * minute
      const result = market().lastClose(early) === date ? early :
        market().lastClose(regular) === date ? regular : null
      closeCache.set(date, result ? iso(result) : null)
    }
    return closeCache.get(date)
  }
  const previous = date => lastClose(date + 'T12:00:00Z')
  function wall(date, hhmm) {
    const noon = Date.parse(date + 'T12:00:00Z')
    const [h,m] = hhmm.split(':').map(Number)
    return iso(noon + ((h - Number(et(noon).slice(-5,-3))) * 60 + m) * minute)
  }
  function scheduleFor(date, schedule = {}) {
    const {pre='09:10', intra='12:00', postMinutes=45} = schedule
    const hhmm = s => typeof s === 'string' && /^\d\d:[0-5]\d$/.test(s)
    if (!hhmm(pre) || pre < '04:00' || pre >= '09:30' || !hhmm(intra) ||
        intra < '09:30' || intra >= '13:00' || !Number.isInteger(postMinutes) ||
        postMinutes < 0 || postMinutes > 420) throw RangeError('计划时间超出对应交易阶段')
    return {pre:wall(date,pre), intra:wall(date,intra), post:iso(time(closeAt(date)) + postMinutes*minute)}
  }
  function plan(asOf, config = {}) {
    const now = time(asOf)
    const date = Number.isFinite(now) ? et(now).slice(0,10) : ''
    const inactive = {sessionDate:null, trading:false, phase:null, plannedAt:null, targets:{},
      nextAt:null, openAt:null, closeAt:null, lastClose:null}
    if (!inRange(date)) return inactive
    const end = closeAt(date), openAt = end && wall(date,'09:30')
    const phase = !end ? null : now < time(openAt) ? 'pre' : now < time(end) ? 'intra' : 'post'
    const targets = end ? scheduleFor(date,config.schedule) : {}
    let nextAt = Object.values(targets).find(t => time(t) > now) || null
    for (let i=1; !nextAt && i<=8; i++) {
      const day = iso(Date.parse(date) + i*86400000).slice(0,10)
      if (closeAt(day)) nextAt = scheduleFor(day,config.schedule).pre
    }
    return {...inactive, sessionDate:date, trading:!!end, phase, plannedAt:targets[phase] || null,
      targets, nextAt, openAt, closeAt:end, lastClose:lastClose(asOf)}
  }

  const list = value => Array.isArray(value) ? value : []
  const positive = n => Number.isFinite(n) && n > 0 && n < 1e9
  const volume = v => Number.isSafeInteger(v) && v > 0
  const known = (row, now) => row && !row.stale && time(row.knownAt) <= now
  const dayBefore = new Map()
  function prior(date) {
    if (!dayBefore.has(date)) dayBefore.set(date, previous(date))
    return dayBefore.get(date)
  }
  // The last 21 *consecutive* settlements are all buildDailyBias can see.
  // Never zip unrelated row numbers or silently bridge holes in a benchmark.
  function settlement(ctx, limit, now) {
    const rows = {}
    for (const [key,series] of [['NVDA',ctx.bars],['SOX',ctx.bench?.SOX],['IXIC',ctx.bench?.IXIC]]) {
      const byDay = new Map()
      for (const row of list(series)) {
        if (!row || row.date > limit || !known(row,now)) continue
        const end = time(closeAt(row.date))
        if (!(end <= time(row.knownAt) && end <= now)) continue
        byDay.set(row.date, byDay.has(row.date) ? null : row)
      }
      rows[key] = byDay
    }
    const bars = [], bench = {SOX:[], IXIC:[]}
    // Find the newest complete triplet, then stop at the first hole.
    let date = limit
    while (date && rows.NVDA.size && bars.length < 21) {
      const b = rows.NVDA.get(date)
      if (b && [b.open,b.high,b.low,b.close].every(positive) && volume(b.volume) &&
          b.low <= Math.min(b.open,b.close) && b.high >= Math.max(b.open,b.close) &&
          positive(rows.SOX.get(date)?.value) && positive(rows.IXIC.get(date)?.value)) {
        bars.unshift(b)
        for (const key of Object.keys(bench)) bench[key].unshift(rows[key].get(date))
      } else if (bars.length || date < ctx.bars[0]?.date) break
      date = prior(date)
    }
    if (bars.length !== 21) return null
    const model = (node ? require('./public.js') : api).bias(bars,bench)
    const last = bars.at(-1), sox = bench.SOX.at(-1), ixic = bench.IXIC.at(-1)
    if (![-1,0,1].includes(model?.dir)) return null
    const window = bars.map((b,i) => [b.date,b.open,b.high,b.low,b.close,b.volume,bench.SOX[i].value,bench.IXIC[i].value])
    return {date:last.date, knownAt:iso(Math.max(time(last.knownAt),time(sox.knownAt),time(ixic.knownAt))),
      close:last.close, volume:last.volume, sox:sox.value, ixic:ixic.value, dir:model.dir, stop:model.stop,
      ma5:model.ma5, ma20:model.ma20, ratio:model.ratio, exSOX:model.exSOX/100, exIX:model.exIX/100,
      move:model.move/100, trend:model.trend, rel:model.rel, windowId:digest(window)}
  }

  // Stable change detector for public inputs, not a signature or identity token.
  function digest(object) {
    const s = JSON.stringify(object)
    let a=2166136261, b=5381
    for (let i=0; i<s.length; i++) {
      a = Math.imul(a ^ s.charCodeAt(i),16777619)
      b = Math.imul(b,33) ^ s.charCodeAt(i)
    }
    return [a,b].map(x => (x>>>0).toString(16).padStart(8,'0')).join('')
  }
  const sources = ['nvidia','blog','media','wire','policy','micron','sk','arm','other']
  const tones = ['positive','negative','mixed','unknown']
  // Archive classified mechanisms, never raw headlines, HTML or source URLs.
  const topics = {guidance:'业绩指引',results:'财报',orders:'订单',shipping:'交付',exports:'出口许可',
    antitrust:'反垄断',deployment:'客户部署',capacity:'供应产能',credit:'信用评级',legislation:'立法',
    receivables:'应收账款',equipment:'设备融资',terms:'商业条款',usage:'芯片使用',financing:'客户融资',
    shipment:'出货',enforcement:'执法',compliance:'合规',management:'管理层',merger:'并购',
    production:'上游供给',review:'监管审查',disclosure:'信息披露',business:'合同',supplier:'供应商',
    'supplier-results':'供应商财报',mixed:'多项影响',other:'事件'}
  function evidence(items, start, now) {
    const events = new Map()
    for (const item of list(items)) {
      if (!known(item,now) || item.cached || typeof item.id !== 'string' || !item.id ||
          !tones.includes(item.tone) || !item.source) continue
      const pub = time(Object.hasOwn(item,'publishedAt') ? item.publishedAt : item.knownAt)
      if (!(pub > start && pub <= time(item.knownAt))) continue
      const id = digest(item.id)
      if (!events.has(id)) events.set(id, {id,tone:item.tone,
        source:sources.includes(item.source) ? item.source : 'other',
        topic:typeof item.topic === 'string' && Object.hasOwn(topics,item.topic) ? item.topic : 'other',
        publishedAt:iso(pub),knownAt:iso(item.knownAt)})
    }
    return [...events.values()].sort((a,b) => a.id < b.id ? -1 : 1)
  }
  function quoteFor(q, p, now) {
    const trade = time(q?.time ?? q?.knownAt)
    const sessions = p.phase === 'pre' ? ['pre','盘前'] : ['regular','盘中','intra']
    if (!['pre','intra'].includes(p.phase) || !known(q,now) || q.stale !== false ||
        !positive(q.price) || !/^(Alpaca · )?IEX(（备份）)?$/.test(q.source) ||
        !sessions.includes(q.session) || !(trade <= time(q.knownAt)) ||
        now-trade >= 15*minute || et(trade).slice(0,10) !== p.sessionDate ||
        (p.phase === 'pre' ? trade >= time(p.openAt) || clock(trade) < '04:00' : trade < time(p.openAt))) return null
    return {price:q.price, time:iso(trade), knownAt:iso(q.knownAt), backup:q.source.includes('备份')}
  }
  function decision(phase, anchor, expected, quote, events) {
    if (anchor.date !== expected) return {direction:null,confirmed:false,reason:'lag'}
    if (phase === 'post') return {direction:anchor.dir,confirmed:true,reason:'closed'}
    const pending = reason => ({direction:null,confirmed:false,reason})
    if (phase === 'pre') return pending('pre')
    if (!quote) return pending('quote')
    const move = quote.price / anchor.close - 1
    const tones = new Set(events.map(e => e.tone))
    if (tones.has('mixed') || (tones.has('positive') && tones.has('negative'))) return pending('mixed')
    const sign = tones.has('positive') ? 1 : tones.has('negative') ? -1 : 0
    if (!sign || sign*move < 0.01-1e-12) return pending('weak')
    if (anchor.dir === -sign) return pending('conflict')
    return {direction:sign,confirmed:false,reason:'aligned'}
  }
  function freeze(x) {
    if (x && typeof x === 'object') {
      for (const value of Object.values(x)) freeze(value)
      Object.freeze(x)
    }
    return x
  }
  const latestData = (anchor,quote,events) => iso(Math.max(time(anchor.knownAt), time(quote?.knownAt)||0,
    ...events.map(e => time(e.knownAt))))
  function fingerprint(s) {
    // A source poll alone is not a revision of an already observed headline.
    const quote = s.quote && [s.quote.price,s.quote.time,s.quote.backup]
    return digest([s.anchor,quote,s.events.map(e => [e.id,e.source,e.topic,e.tone,e.publishedAt]),s.reason])
  }
  const key = s => [s.sessionDate,s.phase,s.ruleVersion,s.fingerprint].join('/')
  const desc = {
    lag:'同步日线尚未到齐，上一收盘仅供对照。等待同日 NVDA 量价、SOX 和 IXIC。',
    closed:'同日 NVDA 量价、SOX 和 IXIC 已核齐，按原收盘规则确认。',
    pre:'仅列上次收盘后的新增消息。开盘前保留收盘方向作参照，等待常规交易。',
    quote:'缺少时段匹配且未过期的 IEX 成交，暂不形成盘中倾向。',
    mixed:'新增消息存在分歧，暂缓判断。',
    weak:'尚无同向事件与至少 1% 的盘中价格变动相互印证。',
    conflict:'盘中成交与消息同向，但与收盘方向冲突，等完整日线核对。',
    aligned:'IEX 盘中变动达到 1%，与新增事件同向。仅为临时倾向，仍须收盘核验。'
  }
  function explanation(a) {
    if (!a.dir) return !a.trend ? '收盘价与 5 日、20 日均线未形成一致趋势。' :
      a.rel !== a.trend ? '相对费半和纳指的表现未同时确认趋势。' :
      a.move*a.trend <= 0 ? '当日涨跌与均线趋势相反。' : '两项指数的 5 日方向同时逆于个股。'
    return (a.dir > 0 ? '收盘站上两条均线，涨幅同时领先' : '收盘跌破两条均线，表现同时落后于') + '费半和纳指。'
  }
  function compute(ctx = {}) {
    const {asOf,sessionDate,phase,config={}} = ctx
    const warnings = [...list(config.warnings).filter(s => typeof s === 'string')]
    const result = (status,data,...reasons) => ({version:1,asOf,sessionDate,phase,status,data,reasons,warnings})
    if (!node && typeof TidalMarket === 'undefined') {
      return result('unavailable',{snapshot:null},'交易日历组件未加载。')
    }
    let p
    try { p = plan(asOf,config) } catch { return result('unavailable',{snapshot:null},'计划时间配置无效。') }
    const empty = {plan:p,snapshot:null}
    if (!p.sessionDate) return result('unavailable',empty,'交易日历越界或时间无效，暂停更新。')
    if (!p.trading) return result('unavailable',empty,'美股休市，今天不生成阶段快照。')
    if (sessionDate !== p.sessionDate || phase !== p.phase) {
      return result('unavailable',empty,'采集时间已跨日或跨阶段，不补写先前快照。')
    }
    const now = time(asOf)
    if (!node && (!api.bias || typeof buildDailyBias !== 'function')) {
      return result('unavailable',empty,'收盘模型未加载。')
    }
    const anchor = settlement(ctx,p.lastClose,now)
    if (!anchor) return result('unavailable',empty,'缺少连续 21 个交易日的同步量价和两项指数，无法计算收盘方向。')
    const start = time(closeAt(prior(sessionDate)))
    const events = evidence(ctx.news,start,now)
    const quote = quoteFor(ctx.quote,p,now)
    const verdict = decision(phase,anchor,p.lastClose,quote,events)
    if (phase !== 'post') {
      if (!quote) warnings.push(names[phase] + ' IEX 报价缺失、过期或时段不符。')
      warnings.push('缺少分钟线、VWAP 与实时成交量，无法验证盘中量价。')
    }
    if (!events.length) warnings.push('上次收盘后未取得可核实的新消息，新闻覆盖可能有缺口。')
    if (anchor.date !== p.lastClose) warnings.push('应有收盘日 ' + p.lastClose + '，当前仅核实至 ' + anchor.date + '。')
    const snapshot = {version:1,ruleVersion,sessionDate,phase,plannedAt:p.plannedAt,asOf:iso(asOf),
      dataAt:latestData(anchor,quote,events),anchor,quote,events,...verdict}
    snapshot.fingerprint = fingerprint(snapshot)
    snapshot.checksum = digest(snapshot)
    return result(verdict.confirmed ? 'ok' : 'partial', {plan:p,snapshot:freeze(snapshot)},
      desc[verdict.reason],explanation(anchor))
  }

  // The same allowlist guards persisted browser data and the publication artifact.
  const shape = (obj, fields) => obj && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj).length === fields.split(' ').length && fields.split(' ').every(k => Object.hasOwn(obj,k))
  const hash = value => typeof value === 'string' && /^[a-f0-9]{16}$/.test(value)
  const sign = v => [-1,0,1].includes(v)
  function validSnapshot(s) {
    if (!shape(s,'version ruleVersion sessionDate phase plannedAt asOf dataAt anchor quote events direction confirmed reason fingerprint checksum') ||
        s.version !== 1 || s.ruleVersion !== ruleVersion || !phases.includes(s.phase) ||
        !hash(s.fingerprint) || !hash(s.checksum)) return false
    const {checksum,...body} = s
    if (digest(body) !== checksum) return false
    const p = plan(s.asOf), now = time(s.asOf)
    if (!p.trading || p.phase !== s.phase || p.sessionDate !== s.sessionDate ||
        !Number.isFinite(time(s.plannedAt)) || time(s.plannedAt)%minute ||
        et(s.plannedAt).slice(0,10) !== s.sessionDate || plan(s.plannedAt).phase !== s.phase) return false
    const {anchor:a,quote:q,events} = s
    if (!shape(a,'date knownAt close volume sox ixic dir stop ma5 ma20 ratio exSOX exIX move trend rel windowId') ||
        !hash(a.windowId) || ![a.close,a.sox,a.ixic,a.ma5,a.ma20,a.ratio].every(positive) ||
        ![a.exSOX,a.exIX,a.move].every(Number.isFinite) || ![a.dir,a.trend,a.rel].every(sign) ||
        !(a.dir ? positive(a.stop) : a.stop === null) || !volume(a.volume) ||
        a.date > p.lastClose || !(time(closeAt(a.date)) <= time(a.knownAt) && time(a.knownAt) <= now)) return false
    if (q !== null && (!shape(q,'price time knownAt backup') || typeof q.backup !== 'boolean' ||
        !quoteFor({...q,source:'IEX',session:p.phase,stale:false},p,now))) return false
    const start = time(closeAt(prior(s.sessionDate)))
    if (!Array.isArray(events) || events.length > 360 || !events.every((e,i) =>
      shape(e,'id tone source topic publishedAt knownAt') && hash(e.id) && (!i || e.id > events[i-1].id) &&
      sources.includes(e.source) && typeof e.topic === 'string' && Object.hasOwn(topics,e.topic) && tones.includes(e.tone) &&
      start < time(e.publishedAt) && time(e.publishedAt) <= time(e.knownAt) && time(e.knownAt) <= now)) return false
    const expected = decision(s.phase,a,p.lastClose,q,events)
    return Object.keys(expected).every(k => s[k] === expected[k]) &&
      s.dataAt === latestData(a,q,events) && fingerprint(s) === s.fingerprint
  }
  function validate(history) {
    const seen = new Set()
    return Array.isArray(history) && history.every((s,i) => {
      if (!validSnapshot(s) || seen.has(key(s)) || (i && time(s.asOf) < time(history[i-1].asOf))) return false
      seen.add(key(s))
      return true
    })
  }
  function append(history, snapshot) {
    if (!validate(history)) throw Error('历史快照未通过核验，拒绝覆盖。')
    if (snapshot === null) return history
    if (!validSnapshot(snapshot)) throw Error('新快照字段或时间不合规。')
    if (history.some(s => key(s) === key(snapshot))) return history
    if (history.length && time(snapshot.asOf) < time(history.at(-1).asOf)) throw Error('拒绝倒序补写。')
    return freeze(JSON.parse(JSON.stringify([...history,snapshot])))
  }

  const money = n => Number.isFinite(n) ? '$' + n.toFixed(2) : '—'
  const directions = {'1':'偏多','-1':'偏空','0':'中性'}
  const direction = d => directions[d] || '待确认'
  const toneNames = {positive:'利多',negative:'利空',mixed:'分歧',unknown:'待核实'}
  const publishers = {nvidia:'英伟达公告',blog:'英伟达博客',wire:'聚合报道',media:'雅虎财经',
    policy:'联邦公报',micron:'美光',sk:'SK 海力士',arm:'Arm',other:'其他来源'}
  const eventLabel = e => publishers[e.source] + ' · ' + topics[e.topic] + ' ' + toneNames[e.tone] + ' · ' + et(e.publishedAt).slice(5)
  function diff(before, after) {
    const added = [], removed = []
    if (!after) return null
    if (before?.anchor.windowId !== after.anchor.windowId) {
      const summary = a => a.date + ' 收盘 ' + money(a.close) + ' · ' + direction(a.dir)
      added.push(summary(after.anchor))
      if (before) removed.push(summary(before.anchor))
    }
    const q = s => s && s.quote ? 'IEX ' + money(s.quote.price) + ' · ' + clock(s.quote.time) : null
    if (q(before) !== q(after)) {
      if (q(after)) added.push(q(after))
      if (q(before)) removed.push(q(before))
    }
    const contains = (items,item) => items.some(e => e.id === item.id && e.tone === item.tone &&
      e.source === item.source && e.topic === item.topic && e.publishedAt === item.publishedAt)
    for (const event of after.events) {
      if (before && contains(before.events,event)) continue
      const late = before && time(event.publishedAt) <= time(before.asOf) && time(event.knownAt) > time(before.asOf)
      added.push((late ? '晚到 · ' : '') + eventLabel(event) + ' 首发 · ' + et(event.knownAt).slice(5) + ' 可用')
    }
    removed.push(...(before?.events || []).filter(e => !contains(after.events,e)).map(eventLabel))
    return {from:before ? direction(before.direction) : null,to:direction(after.direction),
      added,removed,reason:desc[after.reason],invalid:before?.anchor.dir && after.confirmed &&
        (after.anchor.close - before.anchor.stop)*before.anchor.dir < 0 ?
        '收盘越过原失效位 ' + money(before.anchor.stop) + '，旧判断失效。' : null}
  }

  // Repeated mounting replaces only this root's view and its event handlers.
  const mounts = new WeakMap()
  function mount(container, ctx) {
    mounts.get(container)?.()
    const result = ctx.inputs?.sessions ?? compute(ctx)
    const build = node ? require('./view.js').render : api.render
    let clean
    if (build) clean = build(container,ctx,result,{names,phases,clock,direction,money,et,diff,
      explanation,plan,validate,key,eventLabel,digest,time})
    else {
      container.textContent = ['时间线组件未加载。',...result.reasons].join(' ')
      clean = () => container.replaceChildren()
    }
    const dispose = () => {
      if (mounts.get(container) !== dispose) return
      mounts.delete(container)
      clean()
    }
    mounts.set(container,dispose)
    return dispose
  }
  const api = {compute,mount,plan,closeAt,lastClose,validate,append,diff}
  ;(root.NVDAResearch ??= {})['sessions'] = api
  if (node) module.exports = api
})(globalThis)
