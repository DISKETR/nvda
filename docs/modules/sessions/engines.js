;(function () {
  'use strict'
  const names = Object.freeze({
    regime: '市场环境', strength: '相对强弱', patterns: '交易形态',
    opportunities: '交易机会', backtest: '历史回测'
  })
  const assets = new Map()

  // Only classic, same-origin production entry points. Never load preview code.
  function asset(url, script) {
    if (assets.has(url)) return assets.get(url)
    const task = new Promise(resolve => {
      const node = document.createElement(script ? 'script' : 'link')
      if (script) node.src = url
      else { node.rel = 'stylesheet'; node.href = url }
      const finish = ok => {
        clearTimeout(timer)
        node.onload = node.onerror = null
        if (!ok) { assets.delete(url); node.remove() }
        resolve(ok)
      }
      const timer = setTimeout(() => finish(false), 12000)
      node.onload = () => finish(true)
      node.onerror = () => finish(false)
      document.head.append(node)
    })
    assets.set(url, task)
    return task
  }

  async function loadEngines(base, requested = Object.keys(names)) {
    const folder = new URL('modules/', base)
    if (folder.origin !== location.origin) throw Error('模块目录须与研究页同源。')
    const engines = {}
    await Promise.all(Object.keys(names).filter(k => requested.includes(k)).map(async key => {
      const path = new URL(key + '/', folder)
      const registry = () => globalThis.NVDAResearch?.[key]
      if (!registry() && !await asset(path + 'index.js', true)) return
      const engine = registry()
      if (!engine?.compute || !engine?.mount || !await asset(path + 'style.css', false)) return
      engines[key] = engine
    }))
    return engines
  }

  // The live page uses module 04's existing 'public' dataset and manual stream.
  // The preview has no storage scope, including when restoring a synthetic case.
  async function analyze(ctx, engines, {persist = false, readOnly = false, datasetId = 'public'} = {}) {
    const inputs = {sessions: ctx.inputs?.sessions}
    const engineWarnings = []
    const local = !ctx.config?.synthetic && typeof window !== 'undefined'
    const readHistory = local && (persist || readOnly)
    const config = {...ctx.config, events: [], activeSetups: [], engineWarnings, datasetId,
      mode: 'manual', readHistory, recordEvents: local && !readOnly && persist === true}
    const next = {...ctx, inputs, config}
    const {asOf, sessionDate, phase} = ctx
    const ledger = engines.opportunities
    const unavailable = reason => ({
      version: 1, asOf, sessionDate, phase, status: 'unavailable', data: null,
      reasons: [reason], warnings: [reason]
    })
    function compute(key, context = next) {
      if (!engines[key]) return unavailable(names[key] + '待接入')
      try {
        const result = engines[key].compute({...context, inputs: {...context.inputs}})
        if (result.version === 1 && result.asOf === asOf && result.sessionDate === sessionDate &&
            result.phase === phase && ['ok', 'partial', 'unavailable'].includes(result.status)) return result
      } catch { /* Isolate faulty modules and do not expose error contents. */ }
      const message = names[key] + '计算失败或时点不符。'
      engineWarnings.push(message)
      return unavailable(message)
    }
    function blockWrites(message) {
      config.recordEvents = false
      engineWarnings.push(message)
    }

    inputs.regime = compute('regime')
    inputs.strength = compute('strength')
    if (ledger && readHistory) {
      try {
        const history = await ledger.readEvents(datasetId)
        // Preserve sub-millisecond order on adapter-validated UTC strings.
        const instant = t => t.slice(0, 19) + t.slice(20, -1).padEnd(9, '0')
        config.events = history.filter(e => instant(e.at) <= instant(asOf))
        if (config.events.length !== history.length) blockWrites('本地存在晚于截止时点的记录，暂停追加。')
      } catch {
        const message = '本地记录读取失败，保留原文，暂停形态与机会更新。'
        blockWrites(message)
        inputs.opportunities = inputs.patterns = unavailable(message)
      }
    }
    if (ledger && !inputs.opportunities) {
      // Ask 04 for the pre-decision book. This also catches missed expiries.
      inputs.opportunities = compute('opportunities')
      const before = inputs.opportunities.data?.book
      if (!before?.byId || inputs.opportunities.data.rejected) {
        const message = '机会历史未通过复核，暂停形态与机会更新。'
        blockWrites(message)
        inputs.opportunities = inputs.patterns = unavailable(message)
      } else {
        config.activeSetups = Object.values(before.byId)
          .filter(r => r.status === 'candidate' || r.status === 'triggered')
          .map(r => r.setup)
      }
    }
    if (!inputs.patterns) {
      inputs.patterns = compute('patterns')
      delete inputs.opportunities
      inputs.opportunities = compute('opportunities')
      const accepted = inputs.opportunities.data
      if (ledger && config.recordEvents && accepted) {
        // Append only the newly accepted decisions, including automatic expiry.
        // The adapter validates IDs and transition order again under its lock.
        const previous = new Set(config.events.map(e => e.eventId))
        const stream = accepted.events ?? Object.values(accepted.book?.byId ?? {}).flatMap(r => r?.events)
        const fresh = Array.isArray(stream) ? stream.filter(e => !previous.has(e?.eventId)) : []
        const valid = Array.isArray(stream) && fresh.every(e => e?.eventId && e.at === asOf &&
          ['CANDIDATE', 'TRIGGERED', 'INVALIDATED', 'EXPIRED'].includes(e.type))
        if (accepted.rejected || !valid) blockWrites('部分机会事件未通过校验，本批未写入。')
        else if (fresh.length) {
          try {
            const saved = await ledger.appendEvents(datasetId, fresh)
            if (saved.length !== previous.size + fresh.length) {
              blockWrites('其他标签页的记录已有变化，请刷新后继续。')
            }
          } catch { blockWrites('本地记录未能追加，暂时只显示本次计算。请核对存储权限并刷新。') }
        }
      }
    }
    if (engines.backtest) {
      // Only the result wrapper runs here. Module 05 owns the explicit Run button.
      inputs.backtest = compute('backtest', simulation(next, engines))
    } else inputs.backtest = unavailable('历史回测待接入')
    return next
  }

  function simulation(ctx, engines) {
    const {regime, strength, patterns, opportunities} = engines
    const {backtestOptions, backtestResult} = ctx.config
    // No live events, setups or ledger adapters are exposed to the simulation.
    const backtestEngines = {
      regime, strength, patterns,
      opportunities: opportunities && {reduce: opportunities.reduce, replay: opportunities.replay}
    }
    return {...ctx, quote: null, inputs: {backtest: ctx.inputs.backtest},
      config: {backtestOptions, backtestResult, backtestEngines}}
  }

  const mounted = new WeakMap()
  function mountEngines(roots, ctx, engines) {
    const cleanups = []
    for (const [key, name] of Object.entries(names)) {
      const root = roots[key]
      if (!root) continue
      mounted.get(root)?.()
      let release
      const result = ctx.inputs[key]
      try {
        if (!engines[key]?.mount) root.textContent = name + '待接入'
        else if (result?.status === 'unavailable' && !result.data && key !== 'backtest') {
          root.textContent = result.reasons[0] || name + '暂不可用。'
        } else if (key === 'opportunities' && !ctx.config.recordEvents) {
          // The full opportunities UI auto-saves on mount. Do not call it here.
          const s = result?.data?.summary
          const stored = ctx.config.readHistory
          const note = ctx.config.engineWarnings?.at(-1) || (stored
            ? '暂无可核验的新时段，暂停追加。' : '只读预览 · 不写入本地记录。')
          const count = stored ? '已核验本地历史 ' + ctx.config.events.length + ' 条事件。' : ''
          root.textContent = note + count + (s && ctx.phase ?
            '候选 ' + s.candidates + ' 项，已触发 ' + s.triggered + ' 项，已成交 ' + s.filled + ' 项。' : '')
        } else release = engines[key].mount(root, key === 'backtest' ? simulation(ctx, engines) : ctx)
      } catch { root.textContent = name + '显示失败，请刷新重试。' }
      const cleanup = () => {
        if (mounted.get(root) !== cleanup) return
        mounted.delete(root)
        try { release?.() } catch { /* Still dispose other modules. */ }
        root.replaceChildren()
      }
      mounted.set(root, cleanup)
      cleanups.push(cleanup)
    }
    return () => cleanups.forEach(dispose => dispose())
  }

  const api = {loadEngines, analyze, mountEngines}
  if (globalThis.NVDAResearch?.sessions) Object.assign(globalThis.NVDAResearch.sessions, api)
  if (typeof module === 'object' && module.exports) module.exports = api
})()
