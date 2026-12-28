// Explicit boot script shared by the page and its read-only preview.
;(function (api) {
  'use strict'
  const base = new URL('../../',document.currentScript.src).href
  const root = document.getElementById('workspace')
  const refresh = document.getElementById('refresh')
  const status = document.getElementById('status')
  const scenario = document.getElementById('scenario')
  const preview = !!scenario
  const tabs = [...document.querySelectorAll('.tabs a')]
  const settings = {}
  if (document.body.dataset.schedule) {
    const [pre,intra,minutes] = document.body.dataset.schedule.split(',')
    settings.schedule = {pre,intra,postMinutes:Number(minutes)}
  }
  const storageKey = 'tidal-nvda:v1:sessions:' + new URL(base).pathname
  const stamp = () => new Date().toISOString()
  const et = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',
    hourCycle:'h23',month:'2-digit',day:'2-digit',year:'numeric'})
  const key = s => [s.sessionDate,s.phase,s.ruleVersion,s.fingerprint].join('/')
  let context, engines = {}, unmount, active, lastChecked = 0, timer, selected
  let published = [], local = [], renderId = 0
  function draw(focus = false) {
    const current = tabs.find(a => a.hash === location.hash) || tabs[0]
    selected = current.hash.slice(1)
    for (const a of tabs) {
      if (a === current) a.setAttribute('aria-current','page')
      else a.removeAttribute('aria-current')
    }
    const id = ++renderId
    if (!context) return
    unmount?.()
    root.replaceChildren()
    if (selected === 'backtest' && !engines.backtest) {
      root.textContent = '正在载入回测模块…'
      api.loadEngines(base,['backtest']).then(modules => {
        if (id !== renderId) return
        Object.assign(engines,modules)
        // Let the newly loaded module prepare its empty result and Run button.
        const input = {...context,inputs:{...context.inputs,backtest:undefined}}
        unmount = api.mountEngines({backtest:root},input,engines)
      }).catch(() => { if (id === renderId) root.textContent = '历史回测待接入' })
    } else {
      unmount = selected === 'sessions' ? api.mount(root,context) :
        api.mountEngines({[selected]:root},context,engines)
    }
    if (focus) root.focus({preventScroll:true})
  }
  function decode(data, asOf) {
    if (data?.version !== 1 || Object.keys(data).length !== 2 || !api.validate(data.snapshots) ||
        data.snapshots.some(s => Date.parse(s.asOf) > Date.parse(asOf))) throw Error('archive')
    return data.snapshots
  }
  async function historyAt(asOf, signal) {
    try {
      const response = await fetch(new URL('data/sessions.json',base),{credentials:'omit',
        redirect:'error',cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(9000)])})
      if (response.status === 404 && !published.length) return ''
      if (!response.ok || Number(response.headers.get('Content-Length')) > 16777216) throw Error('archive')
      const raw = await response.text()
      if (raw.length > 16777216) throw Error('archive')
      const next = decode(JSON.parse(raw),asOf)
      if (!published.every((s,i) => s.checksum === next[i]?.checksum)) throw Error('history')
      signal.throwIfAborted()
      published = next
      return ''
    } catch { return '公开历史未能核验，保留已有快照。' }
  }
  function archive(ctx, snapshot, warning) {
    const warnings = [warning]
    if (!preview) {
      try {
        const raw = localStorage.getItem(storageKey)
        if (raw !== null) local = decode(JSON.parse(raw),ctx.asOf)
        if (snapshot) {
          const next = api.append(local,snapshot)
          if (next !== local) {
            local = next
            localStorage.setItem(storageKey, JSON.stringify({version:1,snapshots:next}))
          }
        }
      } catch { warnings.push('此浏览器的快照无法读取或写入，原记录保持不变。') }
    } else if (snapshot) local = api.append(local,snapshot)
    // Prefer the verified published revision for an identical input. Local
    // records never leave this browser or enter the publication path.
    const combined = new Map([...local,...published].map(s => [key(s),s]))
    const history = [...combined.values()].sort((a,b) => Date.parse(a.asOf)-Date.parse(b.asOf))
    return {...ctx.config,history,publicKeys:published.map(key),historyWarning:warnings.filter(Boolean).join(' ')}
  }

  async function check(manual = false) {
    if (active || (!manual && document.hidden)) return
    const controller = new AbortController()
    const {signal} = controller
    active = controller
    refresh.disabled = true
    status.textContent = '正在核对公开数据…'
    const mode = scenario?.value || 'live'
    const asOf = stamp()
    try {
      const p = api.plan(asOf,settings)
      const config = {...settings,priorNews:context?.config.synthetic ? [] : context?.news}
      const options = {base,signal,asOf,sessionDate:p.sessionDate,phase:p.phase,config}
      // These four contribute to the shared analysis. The fifth engine
      // loads only on its own tab, and owns the explicit Run button.
      const loading = api.loadEngines(base,['regime','strength','patterns','opportunities'])
      let ctx, warning
      if (mode !== 'live') ctx = api.sample(mode)
      else {
        const prior = historyAt(asOf,signal)
        // A small local CSV can render before an unavailable external source
        // times out. This provisional view never writes snapshots or events.
        let csv
        try {
          const response = await fetch(new URL('data/daily.csv',base),{cache:'no-cache',credentials:'omit',
            redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(12000)])})
          if (response.ok && Number(response.headers.get('Content-Length')) <= 200000) csv = await response.text()
        } catch { /* loadContext retries once */ }
        signal.throwIfAborted()
        if (!context && csv) {
          context = api.buildContext({...options,csv})
          draw()
        }
        ;[ctx,warning] = await Promise.all([api.loadContext({...options,csv}),prior])
      }
      const loaded = await loading
      if (engines.backtest) loaded.backtest = engines.backtest
      signal.throwIfAborted()
      if (mode === 'live') {
        const end = api.plan(stamp(),settings)
        if (end.sessionDate !== p.sessionDate || end.phase !== p.phase) {
          status.textContent = '已跨阶段，按当前时段重新核对…'
          setTimeout(() => check(true),0)
          return
        }
      }
      const result = api.compute(ctx)
      if (!ctx.config.synthetic) ctx.config = archive(ctx,result.data.snapshot,warning)
      ctx.inputs = {sessions:result}
      const fresh = result.data.snapshot?.anchor.date === p.lastClose && p.trading
      const next = await api.analyze(ctx,loaded,{persist:!preview && fresh,readOnly:!preview && !fresh})
      signal.throwIfAborted()
      context = next
      engines = loaded
      // Do not destroy an open entry form or a completed simulation on a timer.
      if (manual || !['opportunities','backtest'].includes(selected) || !lastChecked) draw()
      lastChecked = Date.now()
      status.textContent = (ctx.config.synthetic ? '合成测试 · ' : '') + '已核对 ' +
        et.format(new Date(ctx.asOf)) + ' ET' + (result.status === 'unavailable' ? ' · 暂无当期判断' : '') +
        (!manual && ['opportunities','backtest'].includes(selected) ? ' · 刷新以重载当前表单' : '')
    } catch {
      if (!signal.aborted) status.textContent = '核对失败，保留已有记录。请稍后刷新。'
    } finally {
      if (active === controller) { active = null; refresh.disabled = false }
    }
  }
  function verify(force = false) {
    if (active || document.hidden || preview && scenario.value !== 'live') return
    const now = Date.now()
    const plan = context?.inputs.sessions?.data?.plan
    const changed = !plan || plan.phase !== api.plan(stamp(),settings).phase ||
      (plan.nextAt && Date.parse(plan.nextAt) <= now)
    if (force || changed || now - lastChecked >= 300000) check()
  }
  function stop() {
    clearInterval(timer)
    renderId++
    active?.abort()
    active = null
    unmount?.()
  }
  function start() {
    clearInterval(timer)
    timer = setInterval(verify,30000)
    check(true)
  }
  refresh.addEventListener('click',() => check(true))
  scenario?.addEventListener('change',() => {
    stop()
    context = null
    local = []
    root.replaceChildren()
    start()
  })
  window.addEventListener('hashchange',() => draw(true))
  document.addEventListener('visibilitychange',() => verify(true))
  window.addEventListener('focus',() => verify(true))
  window.addEventListener('pagehide',stop)
  window.addEventListener('pageshow',event => { if (event.persisted) start() })
  start()
})(globalThis.NVDAResearch.sessions)
