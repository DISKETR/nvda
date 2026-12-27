// The imported time series is a complete, separate dataset. Do not fill missing
// rows or events with observations from the built-in historical snapshot.
function parseDailyCsv(text,latestClose=null) {
  const header = 'date,open,high,low,close,volume,sox,ixic,event,source'
  const fail = (line, reason) => { throw new Error('第 ' + line + ' 行，' + reason) }
  if (typeof text !== 'string') fail(1, '请选择 UTF-8 编码的 CSV 文件。')
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/)
  if (lines.at(-1) === '') lines.pop()

  // One record per physical line. Accept ordinary CSV quotes (including commas
  // in a quoted source URL), but never evaluate cell contents as expressions.
  function readLine(raw, line) {
    if (/[\x00-\x1F\x7F-\x9F\uFEFF\uFFFD\u2028\u2029]/.test(raw))
      fail(line, '存在控制字符或解码错误，请用 UTF-8 保存。')
    const fields = []
    let pos = 0
    for (;;) {
      let field = ''
      if (raw[pos] === '"') {
        pos++
        for (;;) {
          const end = raw.indexOf('"', pos)
          if (end < 0) fail(line, '引号未闭合，每个交易日只能占一行。')
          field += raw.slice(pos, end)
          pos = end + 1
          if (raw[pos] !== '"') break
          field += '"'
          pos++
        }
        if (pos < raw.length && raw[pos] !== ',') fail(line, '引号后只能接逗号或行尾。')
      } else {
        let end = raw.indexOf(',', pos)
        if (end === -1) end = raw.length
        field = raw.slice(pos, end)
        if (field.includes('"')) fail(line, '引号位置不正确。')
        pos = end
      }
      field = field.trim()
      if (/^[=+@-]/.test(field)) fail(line, '请移除公式及带符号的值。')
      fields.push(field)
      if (pos === raw.length) break
      if (fields.length >= 10) fail(line, '列数超过 10，数值不能使用千分位，含逗号的链接请用双引号包住。')
      pos++
    }
    if (fields.length !== 10) fail(line, '需要 10 列。没有事件时请保留行末的两个逗号。')
    return fields
  }
  const names = header.split(',')
  if (!lines.length || readLine(lines[0], 1).some((x, i) => x !== names[i]))
    fail(1, '表头或列序不正确，请使用 ' + header)
  if (lines.length > 1501) fail(1502, '一次最多导入 1500 个交易日。')

  // Use the New York wall clock, including DST. Short sessions are treated
  // conservatively: allow the latest row only after 16:00 ET.
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', hourCycle: 'h23'
  }).formatToParts(new Date())
  const et = Object.fromEntries(parts.map(({ type, value }) => [type, value]))
  const today = [et.year, et.month, et.day].join('-')
  const data = [], events = [], peers = { NVDA: [], SOX: [], IXIC: [] }
  let previous
  for (let row = 1; row < lines.length; row++) {
    const line = row + 1
    const values = readLine(lines[row], line)
    const [date, , , , , , , , event, source] = values
    const ms = Date.parse(date + 'T00:00:00Z')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(ms) ||
        new Date(ms).toISOString().slice(0, 10) !== date)
      fail(line, 'date 必须是有效日期，格式为 YYYY-MM-DD。')
    if ([0, 6].includes(new Date(ms).getUTCDay())) fail(line, '日期是周末，请仅提供交易日。')
    if (date > today || (latestClose ? date > latestClose : date === today && Number(et.hour) < 16))
      fail(line, '请仅导入纽约时间 16:00 已收盘的日线。')
    if (previous !== undefined && ms <= previous) fail(line, '日期重复或乱序，请按交易日从早到晚排列。')
    if (previous !== undefined && ms - previous > 5 * 86400000)
      fail(line, '与上一行相隔超过 5 个自然日，请检查漏掉的交易日。')
    previous = ms

    const [open, high, low, close, volume, sox, ixic] = values.slice(1, 8).map((v, j) => {
      const number = Number(v)
      if (!/^\d+(?:\.\d+)?$/.test(v) || !(number > 0 && number <= Number.MAX_SAFE_INTEGER))
        fail(line, names[j + 1] + ' 必须填写正数，不含单位、千分位或科学记数法。')
      if (j === 4 && (!/^\d+$/.test(v) || !Number.isSafeInteger(number)))
        fail(line, 'volume 必须是正整数，单位为股。')
      return number
    })
    if (low > Math.min(open, close) || high < Math.max(open, close))
      fail(line, '最高价和最低价必须覆盖开盘价与收盘价。')
    if (event) {
      if (!['risk', 'positive', 'mixed', 'pending'].includes(event))
        fail(line, 'event 仅支持 risk、positive、mixed、pending 或空白。')
      let url
      try { url = new URL(source) } catch { /* checked below */ }
      if (!url || !/^https:\/\/[^/]/i.test(source) || url.protocol !== 'https:' ||
          /[\s<>"'\x60\\]/.test(source) || url.username || url.password)
        fail(line, '填写 event 时必须提供有效的 HTTPS 来源链接，不能含登录信息或空格。')
      events.push({ date, event, source: url.href })
    } else if (source) {
      fail(line, '没有事件时 source 也应留空。')
    }
    data.push([date, open, close, low, high, volume])
    peers.NVDA.push(close)
    peers.SOX.push(sox)
    peers.IXIC.push(ixic)
  }
  if (data.length < 21) fail(lines.length + 1, '数据不足，请至少提供 21 个完整交易日。')
  return { data, peers, events }
}

function demoDailyCsv() {
  const header = 'date,open,high,low,close,volume,sox,ixic,event,source'
  const start = Math.max(0, DATA.length - 60)
  const rows = DATA.slice(start).map(([date, open, close, low, high, volume], j) =>
    [date, open, high, low, close, volume, PEERS.SOX[start + j], PEERS.IXIC[start + j], '', ''].join(','))
  return '\uFEFF' + [header, ...rows].join('\r\n') + '\r\n'
}
