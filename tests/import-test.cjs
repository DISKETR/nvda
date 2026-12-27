const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const source = ['data.js', 'import.js'].map(f => fs.readFileSync(path.join(__dirname,'../docs/assets', f), 'utf8')).join('\n')
let now = '2025-05-29T20:00:00Z'
class Clock extends Date {
  constructor(...args) { super(...(args.length ? args : [now])) }
}
const app = vm.runInNewContext(source + '\n;({ parseDailyCsv, demoDailyCsv, DATA, PEERS })', { Date: Clock, URL })
const csv = app.demoDailyCsv()
const parse = app.parseDailyCsv
const rows = csv.trim().split('\r\n')
const parsed = parse(csv)
assert.equal(csv.charCodeAt(0), 0xfeff)
assert.equal(rows.length, 61)
assert.deepEqual(parsed.data, app.DATA.slice(-60))
assert.deepEqual(parse(rows.join('\n')).data, parsed.data)
assert.deepEqual(parse(rows.join('\r')).data, parsed.data)
for (const key of ['NVDA', 'SOX', 'IXIC']) assert.deepEqual(parsed.peers[key], app.PEERS[key].slice(-60))
assert.equal(parsed.events.length, 0)
function replace(i, ...items) {
  const fields = rows[i].split(',')
  for (const [col, val] of items) fields[col] = val
  return rows.map((r, j) => i === j ? fields.join(',') : r).join('\n')
}
for (const event of ['risk', 'positive', 'mixed', 'pending']) {
  const e = parse(replace(2, [8, event], [9, '"https://example.com/a,b"'])).events[0]
  assert.equal(e.event, event)
  assert.equal(e.source, 'https://example.com/a,b')
  assert.equal(e.date, parsed.data[1][0])
}
for (const args of [
  [[0, '2025-02-30']], [[0, '2025-03-09']], [[0, parsed.data[0][0]]], [[0, '2025-04-16']],
  [[1, '=100']], [[1, '@SUM(...)']], [[2, '0.01']], [[3, '5000']], [[4, '-8']], [[4, '2e6']],
  [[5, '3.14']], [[5, '0']], [[5, '1,000']], [[6, 'Infinity']], [[6, '0x66']], [[7, 'NaN']],
  [[8, 'bull']], [[8, 'mixed']], [[9, 'https://example.com/']], [[8, 'risk'], [9, 'http://example.com']],
  [[8, 'risk'], [9, 'javascript:alert(1)']], [[8, 'pending'], [9, 'https://x.com/<html>']],
  [[8, 'pending'], [9, 'https://user:password@example.com']], [[8, 'pending'], [9, '"https://example.com']],
  [[7, '1\uFFFD2']]
]) assert.throws(() => parse(replace(2, ...args)), /第 3 行/)
assert.throws(() => parse(rows.slice(0, 21).join('\n')), /第 22 行/)
assert.equal(parse(rows.slice(0, 22).join('\n')).data.length, 21)
assert.throws(() => parse(csv.replace('ixic', 'IXIC')), /第 1 行/)
assert.throws(() => parse(csv + Array(1500).fill(rows[1]).join('\n')), /1502/)
now = '2025-05-29T19:59:59Z'
assert.throws(() => parse(csv), /第 61 行/)
now = '2025-05-28T20:00:00Z'
assert.throws(() => parse(csv), /第 61 行/)
console.log('CSV imports verified, including 60 aligned rows, column order, event sources, and ET cutoff.')
