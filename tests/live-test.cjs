const vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs')
const read=name=>fs.readFileSync(path.join(__dirname,'../docs/assets',name+'.js'),'utf8')
const inputs=['data','finance','fields','model','macro','import','outcomes','bias','market-adapter','live'].map(read)
vm.runInNewContext(inputs.join('\n')+String.raw`
const LIVE=true
function replace(){rememberClose()}
desk.n={financial:{iso:'2027-02-22T21:20:00Z',title:'NVIDIA Announces Financial Results for Fourth Quarter and Fiscal 2027',url:'https://investor.nvidia.com/'}}
assert.match(financialBox(),/FY27 Q4/)
assert.match(financialBox(),/尚未提取/)
assert.doesNotMatch(financialBox()+deskCards(null),/NaN|undefined|FY27 Q3/)
desk.n.financial.facts={revenueM:100,yoyPct:-2}
assert.doesNotMatch(financialBox()+deskCards(null),/NaN|undefined|FY27 Q3/)
desk.n.financial.title='<img src=x onerror=alert(1)>'
assert.doesNotMatch(financialBox(),/<img/)
const input=demoDailyCsv().trim().split('\r\n')
synced=customSeries(input.slice(0,-1).join('\n'))
S={...defaults,page:'journal',bi:39,bFilter:0}
const before=biasNow().date
rememberClose()
synced=customSeries([input[0],...input.slice(2)].join('\n'))
restoreClose()
assert.equal(S.bi,38)
assert.equal(biasNow().date,before)
assert.equal(S.bPage,2)
assert.equal(TidalMarket.lastClose(Date.parse('2026-12-24T17:59:00Z')),'2026-12-23')
assert.equal(TidalMarket.lastClose(Date.parse('2026-12-24T18:00:00Z')),'2026-12-24')
assert.throws(()=>parseDailyCsv(demoDailyCsv(),'2025-05-28'))
console.log('Financial disclosures without numbers, source escaping, early close and rolling date verified.')
`,{assert,history:{},console,URL})
