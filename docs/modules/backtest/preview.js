;(function () {
  'use strict'
  const root = document.getElementById('preview')
  const source = document.getElementById('source')
  const chooser = document.getElementById('choose')
  const tabs = document.querySelectorAll('[data-view]')
  const api = NVDAResearch.backtest
  let cleanup, generation = 0

  // Python's static server lists existing sibling directories. On hosts
  // without a directory index, try the individual classic scripts directly.
  async function siblings() {
    if (location.protocol === 'file:') return
    const listing = await fetch('../').then(r => r.ok ? r.text() : '').catch(() => '')
    for (const key of ['regime','strength','patterns','opportunities']) {
      if (NVDAResearch[key]) continue
      if (listing.includes('Directory listing for') && !listing.includes('href="' + key + '/"')) continue
      await new Promise(resolve => {
        const script = document.createElement('script')
        script.src = '../' + key + '/index.js'
        script.onload = script.onerror = resolve
        document.head.append(script)
      })
    }
  }

  const ready = siblings()
  async function show(mode, file) {
    const token = ++generation
    cleanup?.()
    chooser.hidden = mode !== 'real'
    for (const b of tabs) b.setAttribute('aria-pressed', String(b.dataset.view === mode))
    if (mode === 'empty') {
      source.textContent = '无数据 · 检查缺少日线时的提示。'
      cleanup = api.mount(root, {phase: 'post', sessionDate: '2026-01-05', asOf: '2026-01-05T21:00:00Z', bars: []})
      return
    }
    if (mode === 'demo') {
      const {ctx, engines, options} = backtestExample()
      source.textContent = '合成测试 · 38 日手写剧本，仅验证撮合。首笔为双碰，末笔持仓未完结。'
      cleanup = api.mount(root, {...ctx, config: {backtestOptions: options, backtestEngines: engines}})
      return
    }
    source.textContent = '正在核验同步日线…'
    try {
      if (!file && location.protocol === 'file:') throw Error('请从 docs/data 选择 daily.csv，或通过本地 HTTP 服务打开。')
      const csv = file ? await file.text() : await fetch('../../data/daily.csv', {cache: 'no-cache'}).then(r => {
        if (!r.ok) throw Error('daily.csv 读取失败 ' + r.status)
        return r.text()
      })
      await ready
      if (token !== generation) return
      const expected = TidalMarket.lastClose(Date.now())
      const raw = parseDailyCsv(csv, expected)
      const ctx = api.fromDaily(raw)
      const stale = !expected || ctx.sessionDate !== expected
      source.textContent = (file ? '本地 CSV' : 'docs/data/daily.csv') + ' · NVDA / SOX / IXIC 同步日线。无带时间戳新闻，反转缺样。' +
        (stale ? ' 数据较早或日历待更新，仅供历史回看。' : '')
      cleanup = api.mount(root, ctx)
    } catch (error) {
      if (token === generation) source.textContent = '无法加载 · ' + error.message
    }
  }
  for (const b of tabs) b.addEventListener('click', () => show(b.dataset.view))
  chooser.querySelector('input').addEventListener('change', e => {
    if (e.target.files[0]) show('real', e.target.files[0])
    e.target.value = ''
  })
  show('real')
})()
