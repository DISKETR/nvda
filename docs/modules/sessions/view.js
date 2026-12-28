;(function () {
  'use strict'
  function render(root, ctx, result, tools) {
    const {names,phases,clock,direction,money,et,diff,explanation,plan,validate,key,eventLabel,digest,time} = tools
    const doc = root.ownerDocument
    const el = (parent, tag, cls, text) => {
      const e = doc.createElement(tag)
      if (cls) e.className = cls
      if (text != null) e.textContent = text
      parent.append(e)
      return e
    }
    const master = doc.createElement('div')
    master.className = 'nvda-sessions'
    root.replaceChildren(master)
    const {snapshot:current,plan:p} = result.data || {}
    const config = ctx.config || {}
    const saved = validate(config.history) ? config.history.filter(s => time(s.asOf) <= time(result.asOf)) : []
    const history = saved.slice()
    // When an input reverts to an earlier fingerprint (e.g. an expired
    // trade), show the actual current state without storing a duplicate.
    const repeated = current && saved.some(s => key(s) === key(current))
    const recheck = repeated && key(saved.at(-1)) !== key(current)
    if (current && (!repeated || recheck)) history.push(current)
    const dates = [...new Set([p?.sessionDate,...history.map(s => s.sessionDate)].filter(Boolean))].sort().reverse()
    const tour = config.synthetic ? '合成测试' : '公开数据'
    const visual = d => d === 1 ? 'up' : d === -1 ? 'down' : d === 0 ? 'flat' : 'waiting'
    const pct = n => (n > 0 ? '+' : '') + (100*n).toFixed(2)
    const meta = (parent,name,value,cls='') => {
      const cell = el(parent,'div','stat')
      el(cell,'span','sub',name)
      el(cell,'strong',cls,value)
    }
    const stamp = s => s ? et(s).slice(5) : '—'
    const relative = s => {
      const lag = Math.floor((time(s.asOf) - time(s.plannedAt))/60000)
      return lag === 0 ? '计划分钟内' : lag < 0 ? '提前 ' + -lag + ' 分' : '迟到 ' + lag + ' 分'
    }
    const heading = el(master,'div','row heading')
    const h = el(heading,'div')
    el(h,'h1','', '三时段研判')
    el(h,'p','sub', tour + ' · 美东时间（ET） · 相同证据只计一次')
    const controls = el(heading,'div','controls')
    const next = el(controls,'div','next')
    el(next,'span','sub','下次计划')
    el(next,'b','',p?.nextAt ? stamp(p.nextAt) : '日历待更新')
    const date = el(controls,'select')
    date.setAttribute('aria-label','查看交易日期')
    for (const d of dates) el(date,'option','',d).value = d
    if (!dates.length) el(date,'option','','日历不可用')
    date.disabled = dates.length < 2
    if (!current) el(master,'p','notice',result.reasons.join(' ') + (saved.length ? ' 以下仅供历史回看，可切换日期查看已存记录。' : ''))
    if (config.historyWarning) el(master,'p','notice',config.historyWarning)

    // The selector changes the view only. It never re-runs a historical phase.
    const body = el(master,'div','timeview')
    let controller
    function draw(selected, revision) {
      controller?.abort()
      controller = new AbortController()
      const listen = (node,type,callback) => node.addEventListener(type,callback,{signal:controller.signal})
      body.replaceChildren()
      const day = date.value
      const today = day === p?.sessionDate
      const group = history.filter(s => s.sessionDate === day)
      const selectedDay = today ? p : group.length && plan(group.at(-1).asOf,config)
      const chosen = selected || group.at(-1)?.phase
      const rail = el(body,'div','rail')
      rail.setAttribute('role','group')
      rail.setAttribute('aria-label','比较盘前、盘中和盘后')
      for (const phase of phases) {
        const entries = group.filter(s => s.phase === phase)
        const last = entries.at(-1)
        const planned = last?.plannedAt || selectedDay?.targets?.[phase]
        const card = el(rail,'button','phase')
        card.type = 'button'
        card.disabled = !last
        card.dataset.phase = phase
        card.setAttribute('aria-pressed',String(!!last && phase === chosen))
        const head = el(card,'span','phase-top')
        el(head,'span','node')
        el(head,'b','',names[phase])
        el(head,'span','phase-time',clock(planned))
        const verdict = el(card,'span','verdict')
        el(verdict,'strong',last ? visual(last.direction) : '',
          last ? direction(last.direction) : !selectedDay?.trading ? '暂停' :
            time(planned) > time(result.asOf) ? '未到时' : '缺快照')
        if (last) {
          el(verdict,'span','sub',last.confirmed ? '收盘确认' : last.direction != null ? '临时倾向' : '参考 ' + direction(last.anchor.dir))
          const summary = last.quote ? 'IEX ' + money(last.quote.price) : phase === 'post' ?
            (last.confirmed ? '收盘 ' + money(last.anchor.close) : '等待日线') : '无有效报价'
          el(card,'span','sub',summary + ' · ' + last.events.length + ' 条事件')
          el(card,'span','capture',clock(last.asOf) + (recheck && last === current ?
            ' 本次核对' : ' 采集 · 第 ' + entries.length + ' 版'))
          listen(card,'click',() => {
            draw(phase)
            body.querySelector('[aria-pressed="true"]')?.focus({preventScroll:true})
          })
        } else el(card,'span','sub',!selectedDay?.trading ? '无可用交易时段' :
          ({pre:'等待最新事件',intra:'核对 IEX 独立成交',post:'核对量价、费半和纳指'})[phase])
      }
      const versions = group.filter(s => s.phase === chosen)
      const s = versions[revision] || versions.at(-1)
      if (!s) return
      const i = history.indexOf(s), prev = history[i-1]
      const change = diff(prev,s)
      const pair = el(body,'div','detail-grid')
      const detail = el(pair,'section','panel')
      const header = el(detail,'div','row')
      el(header,'h2','',names[s.phase] + ' · 判断依据')
      const select = el(header,'select')
      select.setAttribute('aria-label','查看本阶段修订记录')
      versions.forEach((v,j) => {
        const label = recheck && v === current ? '本次核对' : '第 ' + (j+1) + ' 版'
        const option = el(select,'option','',label + ' · ' + clock(v.asOf))
        option.value = j
        option.selected = s === v
      })
      select.disabled = versions.length === 1
      listen(select,'change',() => {
        draw(chosen,Number(select.value))
        body.querySelector('select')?.focus({preventScroll:true})
      })
      const transition = el(detail,'div','transition')
      if (prev) {
        el(transition,'span','sub',(prev.sessionDate !== s.sessionDate ? prev.sessionDate.slice(5) + ' ' : '') +
          names[prev.phase] + ' ' + change.from)
        el(transition,'span','arr','→')
      }
      el(transition,'strong',visual(s.direction),change.to)
      if (s.direction !== null) el(transition,'span','sub',s.confirmed ? '收盘规则 1.0' : '临时倾向')
      el(detail,'p','main-reason',change.reason)
      if (change.invalid) el(detail,'p','notice',change.invalid)
      const marks = el(detail,'div','facts')
      function addChanges(label,items,cls) {
        if (!items.length) return
        const group = el(marks,'div','fact-row')
        el(group,'b',cls,label)
        const ul = el(group,'ul')
        for (const value of items) el(ul,'li','',value)
      }
      addChanges(prev ? '新增' : '起点', change.added, 'up')
      addChanges('移出',change.removed,'down')
      if (!change.added.length && !change.removed.length) el(marks,'p','sub','与上次证据相同，未获得独立验证。')
      if (s.quote) {
        const move = s.phase === 'intra' && s.reason !== 'lag' ?
          '，较前收 ' + pct(s.quote.price / s.anchor.close - 1) + '%' : ''
        el(detail,'p','sub',(config.synthetic ? '合成测试 · IEX' : 'Alpaca · IEX') + (s.quote.backup ? '（备份）' : '') +
          ' 单一场所成交 ' + money(s.quote.price) + ' · ' + clock(s.quote.time) + move + '，不替代常规收盘。')
      }
      if (!s.events.length) el(detail,'p','sub','暂无可核实的新事件，不能据此认定没有消息。')
      if (s.phase !== 'post') el(detail,'p','sub',(s.quote ? '' : '缺少有效' + names[s.phase] + '价。') +
        '分钟线、VWAP 和实时量不可用。')
      const timings = el(detail,'div','timings')
      meta(timings,'计划',clock(s.plannedAt))
      meta(timings,'采集 · ' + relative(s),clock(s.asOf))
      meta(timings,'数据可用至',stamp(s.dataAt))
      const a = s.anchor
      const closing = el(pair,'section','panel')
      const row = el(closing,'div','row')
      el(row,'h2','','最近核实的收盘')
      el(row,'span','sub',a.date)
      const price = el(closing,'div','transition')
      el(price,'strong','',money(a.close))
      el(price,'span',visual(Math.sign(a.move)),pct(a.move) + '%')
      el(price,'span','tag ' + visual(a.dir),direction(a.dir))
      el(closing,'p','main-reason',explanation(a))
      const grid = el(closing,'div','metrics')
      meta(grid,'MA5 / MA20',a.ma5.toFixed(2) + ' / ' + a.ma20.toFixed(2))
      meta(grid,'全日量 · 股',a.volume.toLocaleString('en-US'))
      meta(grid,'SOX · 点',a.sox.toFixed(2))
      meta(grid,'IXIC · 点',a.ixic.toFixed(2))
      meta(grid,'相对费半 · 百分点',pct(a.exSOX),visual(Math.sign(a.exSOX)))
      meta(grid,'相对纳指 · 百分点',pct(a.exIX),visual(Math.sign(a.exIX)))
      el(closing,'p','sub',a.dir ? '失效条件 · 常规收盘' + (a.dir > 0 ? '跌破 ' : '高于 ') + money(a.stop) :
        '尚未确立方向，暂无失效位。')
      el(closing,'p','sub',(config.synthetic ? '合成测试' : 'Yahoo Finance') + ' · 日线按交易所收盘时已知处理。')
      if (s.events.length) {
        const events = el(body,'details','disclosure')
        el(events,'summary','','事件依据 · ' + s.events.length + ' 条')
        for (const e of s.events) {
          const item = (ctx.news || []).find(x => digest(x.id) === e.id && x.tone === e.tone &&
            x.source === e.source && (x.topic ?? 'other') === e.topic &&
            time(x.publishedAt ?? x.knownAt) === time(e.publishedAt) && time(x.knownAt) <= time(s.asOf))
          el(events,'p','',eventLabel(e) + ' · 可用 ' + stamp(e.knownAt) + (item?.title ? '　' + item.title : ''))
        }
      }
      el(body,'p','sub origin',tour + ' · ' + s.ruleVersion + ' · ' + s.fingerprint +
        ' · ' + (config.publicKeys?.includes(key(s)) ? '发布快照' : config.synthetic ? '模拟采集' : '浏览器核对'))
    }
    date.addEventListener('change',() => draw())
    draw()
    const context = el(master,'div','context')
    const inputs = ctx.inputs || {}
    const states = {trend_up:'上升趋势',trend_down:'下降趋势',range:'震荡',panic:'恐慌',unknown:'待确认'}
    const drivers = {stock:'个股',sector:'板块',market:'市场',mixed:'混合',unknown:'待确认'}
    const metrics = [
      ['市场环境',states[inputs.regime?.data?.state]],
      ['强弱驱动',drivers[inputs.strength?.data?.driver]],
      ['有效形态',inputs.patterns?.data?.setups?.length != null ? inputs.patterns.data.setups.length + ' 项' : null]
    ]
    el(context,'span','sub','最新独立观察 · 不参与方向投票')
    for (const [label,value] of metrics) meta(context,label,value || '待接入')
    const warnings = [...new Set([...result.warnings,...(config.engineWarnings || [])])]
    const sources = el(master,'details','disclosure')
    el(sources,'summary','','来源、缺口与判断规则 · ' + warnings.length + ' 项提示')
    const ul = el(sources,'ul')
    for (const warning of warnings) el(ul,'li','',warning)
    el(sources,'p','','盘前不推算涨跌。盘中仅当 15 分钟内的 IEX 成交较已确认前收变动至少 1%、有同向新增事件且与收盘方向无冲突时，才给出临时倾向。盘后只用同步日线。')
    el(sources,'p','','最近核实的收盘始终独立列出。移出表示当前证据窗口已不包含该项，可能是报价过期、来源缺失或进入下一交易日。')
    return () => { controller?.abort(); master.remove() }
  }
  if (typeof module === 'object' && module.exports) module.exports = {render}
  else globalThis.NVDAResearch.sessions.render = render
})()
