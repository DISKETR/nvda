// 合成测试，仅供 preview.html 主动选用。每次生成独立样本，预写的信号与行情无计算关系。
const backtestExample = () => {
  const source = '合成测试'
  // 美东冬令时，日期、开、高、低、收。首笔的确认日放量，下一日同时越过两条边界。
  const tape = [
    ['01-05',  98, 100,  97,  99], ['01-06',  99, 102,  98, 101],
    ['01-07', 102, 107,  96, 100], ['01-08', 100, 102,  99, 101],
    ['01-09', 101, 104, 100, 103], ['01-12',  96,  97,  94,  96],
    ['01-13',  96,  98,  95,  97], ['01-14',  97,  98,  93,  94],
    ['01-15',  94,  96,  90,  91], ['01-16',  91,  92,  85,  87],
    ['01-20',  87,  87,  84,  86], ['01-21',  86,  90,  85,  88],
    ['01-22',  89,  92,  84,  85], ['01-23',  79,  83,  78,  81],
    ['01-26',  81,  84,  80,  83], ['01-27',  83,  87,  82,  85],
    ['01-28',  86,  92,  85,  90], ['01-29',  91,  95,  90,  94],
    ['01-30',  94,  96,  92,  95], ['02-02',  95,  96,  93,  94],
    ['02-03',  94,  98,  93,  97], ['02-04',  98, 102,  97, 101],
    ['02-05', 101, 105, 100, 104], ['02-06', 104, 107, 103, 105],
    ['02-09', 105, 106, 101, 102], ['02-10', 101, 104,  97,  99],
    ['02-11', 111, 113, 109, 110], ['02-12', 110, 112, 109, 111],
    ['02-13', 111, 114, 110, 113], ['02-17', 114, 118, 113, 117],
    ['02-18', 117, 123, 116, 121], ['02-19', 121, 123, 119, 120],
    ['02-20', 120, 121, 117, 118], ['02-23', 117, 119, 112, 113],
    ['02-24', 113, 114, 108, 110], ['02-25', 110, 110, 107, 109],
    ['02-26', 109, 112, 108, 111], ['02-27', 112, 117, 111, 116]
  ]
  const bars = tape.map(([day, open, high, low, close], i) => {
    const date = '2026-' + day
    return {date, open, high, low, close, volume: i === 1 ? 2400000 : 1000000,
      knownAt: date + 'T21:00:00Z', source}
  })
  const series = base => bars.map(({date, knownAt}, i) => ({date, knownAt, source, value: base + i}))
  const ctx = {
    sessionDate: bars.at(-1).date, phase: 'post', asOf: bars.at(-1).knownAt,
    bars, bench: {SOX: series(4000), IXIC: series(16000)}, news: [], quote: null, inputs: {}, config: {}
  }
  const options = {
    initialCapital: 1000, riskFraction: 0.01, maxPositionFraction: 0.15, minShares: 1,
    feeBps: 2, slippageBps: 5, borrowRate: 0.035, maxHoldDays: 5, warmup: 0, splitDate: '2026-02-02'
  }

  // 候选日下标、形态、触发、止损、目标、确认时环境与驱动。确认日固定在候选下一行。
  const plans = [
    [ 0, 'breakout_long',   100,  97, 106, 'trend_up',   'stock'],  // 双碰
    [ 3, 'pullback_long',   102,  98, 110, 'trend_up',   'sector'], // 入场前失效
    [ 6, 'breakdown_short',  95, 100,  86, 'trend_down', 'market'],
    [10, 'pullback_long',    87,  82,  97, 'range',      'mixed'],  // 持仓跳空
    [14, 'breakout_long',    84,  79,  94, 'trend_up',   'sector'],
    [19, 'pullback_long',    96,  92, 104, 'trend_up',   'stock'],
    [23, 'rally_short',     103, 108,  93, 'range',      'market'], // 空头跳空
    [27, 'breakout_long',   112, 107, 122, 'trend_up',   'stock'],
    [31, 'breakdown_short', 119, 124, 109, 'trend_down', 'sector'],
    [35, 'pullback_long',   110, 106, 118, 'trend_up',   'mixed']   // 末日持仓
  ]
  const days = new Map(bars.map(b => [b.date, {state: 'range', driver: 'mixed', setups: [], events: []}]))
  const fixtures = new Map()
  for (const [i, patternId, trigger, stop, target, regime, driver] of plans) {
    const setupId = 'example-' + bars[i].date
    const setup = {setupId, patternId, side: patternId.split('_').at(-1), createdAt: bars[i].knownAt,
      trigger, stop, target, expiresOn: bars[i + 2].date, ruleVersion: source, regime: 'range', driver: 'mixed'}
    const candidate = {setupId, eventId: setupId + '-a', type: 'CANDIDATE', at: setup.createdAt, payload: {setup}}
    const signal = {setupId, eventId: setupId + '-b', type: 'TRIGGERED', at: bars[i + 1].knownAt,
      payload: {reason: '合成测试 · 收盘确认', regime, driver}}
    days.set(bars[i].date, {state: 'range', driver: 'mixed', setups: [setup], events: [candidate]})
    days.set(bars[i + 1].date, {state: regime, driver, setups: [{...setup, triggeredAt: signal.at}], events: [signal]})
    fixtures.set(setupId, {
      CANDIDATE: {setup, status: 'candidate'}, TRIGGERED: {setup, status: 'triggered'},
      INVALIDATED: {setup, status: 'invalidated'}, EXPIRED: {setup, status: 'expired'},
      FILLED: {setup, status: 'filled'}, EXITED: {setup, status: 'exited'}
    })
  }

  const output = ({sessionDate, asOf, phase}, data) =>
    ({version: 1, sessionDate, asOf, phase, status: 'ok', data, reasons: [source], warnings: []})
  const engines = {
    regime: {compute(c) {
      const {state} = days.get(c.sessionDate)
      return output(c, {state, previousState: null, since: c.sessionDate, metrics: {}, policy: {
        pullback_long: 'allow', breakout_long: 'allow', bad_news_reversal_long: 'watch',
        rally_short: 'allow', breakdown_short: 'allow', good_news_reversal_short: 'watch'
      }})
    }},
    strength: {compute(c) {
      const {driver} = days.get(c.sessionDate)
      const windows = Object.fromEntries([1, 3, 5, 20].map(n =>
        [n, {nvda: null, sox: null, ixic: null, stockExcess: null, sectorExcess: null}]))
      return output(c, {driver, alignment: 'neutral', windows})
    }},
    patterns: {compute(c) {
      const {setups, events} = days.get(c.sessionDate)
      return output(c, {setups, events})
    }},
    // 预览仅记录固定剧本产生的回执，不定义或检验迁移规则。
    opportunities: {reduce(book, event) {
      const {setupId, eventId, type} = event
      const events = [...(book.byId[setupId]?.events ?? []), event]
      const receipt = {...fixtures.get(setupId)[type], events}
      return {byId: {...book.byId, [setupId]: receipt}, seen: {...book.seen, [eventId]: true}}
    }}
  }
  return {ctx, engines, options}
}
