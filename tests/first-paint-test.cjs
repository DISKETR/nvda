'use strict'
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {resolve} = require('node:path')
const {runInNewContext} = require('node:vm')
const {buildHome} = require('../scripts/nvda_sessions/home.cjs')
const read = file => readFileSync(resolve(__dirname, '../docs', file), 'utf8')
const csv = read('data/daily.csv')
const page = read('index.html')
const rows = csv.trimEnd().split(/\r?\n/)
const day = rows.at(-1).split(',')[0]
const prev = rows.at(-2).split(',')[0]
const older = rows.slice(0,-1).join('\n')
const html = buildHome(page, csv, day)
assert.match(html, /id="publicChart" class="plot"><svg /)
assert.match(html, /class="biasTitle"/)
assert.ok(html.includes(day+' ET'))
assert.doesNotMatch(html, /正在核验收盘数据|Tidal Macro|NaN|undefined/)
assert.throws(()=>buildHome(page, csv, prev), /dates differ/)
assert.throws(()=>buildHome(page, '</template><script>alert(1)</script>', day))
const seed = html.match(/<template id="publishedCloses">([\s\S]+?)<\/template>/)[1]
assert.equal(seed, csv)
const scripts = ['data','finance','fields','model','macro','import','bias','market-adapter','live']
runInNewContext(scripts.map(k=>read('assets/'+k+'.js')).join('\n')+`
  const LIVE=true
  function replace(){rememberClose()}
  S.page='live'
  seedDesk('malformed')
  assert.equal(synced,null)
  seedDesk(older)
  assert.ok(synced.raw.public)
  assert.equal(liveLast().date,prev)
  assert.match(closeNotice(),/仅供历史回看/)
  assert.equal(acceptCloses(seed),true)
  assert.equal(liveLast().date,day)
  const existing=synced
  assert.equal(acceptCloses(seed),false)
  assert.throws(()=>acceptCloses(older))
  assert.throws(()=>acceptCloses('invalid'))
  assert.equal(synced,existing)
  assert.equal(custom,null)
`,{history:{},URL,assert,seed,older,day,prev})
console.log('Verified published chart, public seed, stale notice, upgrade and rollback protection')
