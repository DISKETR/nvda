// node work/outcomes-test.cjs
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const assert = require('node:assert/strict')
const read = f => fs.readFileSync(path.join(__dirname,'../docs/assets', f), 'utf8')
const {evaluateBias, biasCsv, DATA, PEERS} = vm.runInNewContext(
  read('data.js') + '\n' + read('outcomes.js') + '\n;({evaluateBias,biasCsv,DATA,PEERS})'
)

const data = [
  ['2025-05-16', 90, 100, 10, 205], // decision day must not count toward adverse excursion
  ['2025-05-19', 99, 98, 94, 101], // close exactly at 98 is not a breach
  ['2025-05-20', 98, 97, 96, 104],
  ['2025-05-21', 98, 100, 96, 103],
  ['2025-05-22', 102, 105, 102, 110],
  ['2025-05-23', 102, 106, 102, 110],
  ['2025-05-27', 110, 40, 23, 129] // outside T+5; must not affect the original bias
]
const peers = { SOX: [200, 202, 204, 206, 206, 204, 200], IXIC: [50, 49, 51, 49, 51, 49, 50] }
const src = {data, peers}
const long = { i: 0, dir: 1, stop: 98, date: data[0][0], name: '偏多', action: '等回踩' }
const short = { i: 0, dir: -1, stop: 105 }
const ctx = (b, cut) => evaluateBias(b, cut, src)
assert.throws(() => ctx({...long, i: 1}, 0), /研判日期/)
assert.throws(() => ctx({...long, i: -1}, 3), /研判日期/)
assert.throws(() => ctx({...long, i: 0.5}, 3), /研判日期/)

const at0 = ctx(long, 0)
assert.equal(at0.observed, 0)
assert.equal(at0.mae, null)
assert.equal(at0.breached, null)
for (const h of at0.horizons) {
  assert.equal(h.done, false)
  assert.equal(h.verdict, '未到期')
  for (const key of ['date','ret','sox','ixic','exSOX','exIXIC']) assert.equal(h[key], null)
}
const at1 = ctx(long, 1)
assert.equal(at1.mae, -6)
assert.equal(at1.maeDate, data[1][0])
assert.equal(at1.breached, null)
assert.equal(at1.horizons[0].date, data[1][0])
assert.equal(at1.horizons[0].ret, -2)
assert.equal(at1.horizons[0].exSOX, -3)
assert.equal(at1.horizons[0].exIXIC, 0)
assert.equal(at1.horizons[0].verdict, '反向')
assert.equal(ctx(long, 2).breached, true)
assert.equal(ctx(long, 2).breachDate, data[2][0])
assert.equal(ctx(long, 3).horizons[1].verdict, '持平')
const full = ctx(long)
assert.equal(full.observed, 5)
assert.equal(full.horizons[2].verdict, '同向')
assert.equal(full.horizons[2].ret, 6)
assert.equal(full.horizons[2].exSOX, 4)
assert.equal(full.horizons[2].exIXIC, 8)
assert.equal(full.breached, true)
assert.equal(full.mae, -6)
assert.match(full.reason, /触发/)
assert.deepEqual(ctx(long, 5), full)
assert.equal(ctx({...long, stop: 95}).breached, false)
assert.equal(ctx({...long, stop: null}).breached, null)
assert.equal(ctx(short, 4).breached, null)
assert.equal(ctx(short).breachDate, data[5][0])
assert.equal(ctx(short).mae, -10)
assert.equal(ctx(short).maeDate, data[4][0])
assert.equal(ctx(short).horizons[0].verdict, '同向')
assert.equal(ctx(short).horizons[2].verdict, '反向')
assert.equal(ctx({...short, stop: 106}).breached, false)
for (const dir of [0, null]) {
  const result = ctx({...long, dir})
  assert.equal(result.mae, null)
  assert.equal(result.breached, null)
  assert.equal(result.horizons[2].ret, 6)
  assert.equal(result.horizons[2].verdict, '不判定')
}
const missing = structuredClone(src)
missing.peers.SOX[5] = null
missing.data[1][3] = null
missing.data[2][2] = null
const result = evaluateBias(long, 5, missing)
assert.equal(result.horizons[2].exSOX, null)
assert.equal(result.horizons[2].exIXIC, 8)
assert.equal(result.mae, null)
assert.equal(result.breached, null)

// Compare each as-of result to a physical cut and detect attempts to read any later row.
for (let cut = 0; cut <= 6; cut++) {
  const forbidFuture = a => new Proxy(a, {
    get(o, key) {
      if (/^\d+$/.test(key)) assert.ok(+key <= cut, 'future input accessed')
      return o[key]
    }
  })
  const clipped = { data: data.slice(0, cut + 1), peers: { SOX: peers.SOX.slice(0, cut + 1), IXIC: peers.IXIC.slice(0, cut + 1) } }
  const protectedSrc = { data: forbidFuture(data), peers: { SOX: forbidFuture(peers.SOX), IXIC: forbidFuture(peers.IXIC) } }
  assert.deepEqual(evaluateBias(long, cut, protectedSrc), evaluateBias(long, undefined, clipped))
  assert.equal(biasCsv([long,short], cut, protectedSrc), biasCsv([long,short], undefined, clipped))
}
const csv = biasCsv([long, {...short, i: 5}], 1, src)
assert.ok(csv.startsWith('\uFEFF'))
assert.ok(csv.includes('等回踩'))
assert.ok(!csv.includes(data[2][0]))
assert.equal(csv.split('\r\n').length, 3)
assert.ok(biasCsv([{...long, action: '=1+1'}], 2, src).includes("'=1+1"))
const q = DATA.findIndex(r => r[0] === '2025-05-28')
const real = evaluateBias({ i: q, dir: 1, stop: 134.81 })
assert.equal(real.observed, 1)
assert.equal(real.mae, 0)
assert.equal(real.maeDate, null)
assert.equal(real.horizons[0].ret.toFixed(2), '3.25')
assert.equal(real.horizons[0].sox.toFixed(2), '0.54')
assert.equal(real.horizons[0].exSOX.toFixed(2), '2.71')
assert.equal(real.horizons[1].done, false)
assert.equal(real.horizons[2].done, false)
for (let i = 0; i < DATA.length; i++) {
  const b = {i, dir: i % 2 ? 1 : -1, stop: DATA[i][2]}
  for (let cut = i; cut <= Math.min(i + 6, DATA.length - 1); cut++) {
    const actual = evaluateBias(b, cut)
    assert.equal(actual.observed, Math.min(5, cut - i))
    assert.ok(actual.mae == null || actual.mae <= 0)
    for (const h of actual.horizons) {
      assert.equal(h.done, cut >= i + h.n)
      if (h.done) {
        assert.equal(h.date, DATA[i + h.n][0])
        assert.ok(Math.abs(h.sox - 100*(PEERS.SOX[i + h.n] / PEERS.SOX[i] - 1)) < 1e-10)
      }
    }
  }
}
console.log('Outcomes OK: as-of, missing data, strict stop, MAE, CSV, all ' + DATA.length + ' available sessions.')
