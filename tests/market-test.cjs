// Deterministic checks using made-up fixtures. No credentials or network.
const assert=require('node:assert/strict')
const {TidalMarket,loadTidalMarket}=require('../docs/assets/market-adapter.js')
const now=Date.parse('2026-12-24T18:20:00Z')
const stamp='2026-12-24T18:17:00Z'
const ticker={
  nvda:['NVDA','USD'],soxx:['SOXX','USD'],nasdaq:['^IXIC','点'],vix:['^VIX','点'],amd:['AMD','USD']
}
function market(){
  const series=Object.fromEntries(Object.entries(ticker).map(([key,[symbol,unit]])=>[key,{
    source:'Yahoo Finance · '+symbol,frequency:'日线',unit,
    url:'https://finance.yahoo.com/quote/'+encodeURIComponent(symbol)+'/',
    points:[['2026-12-21',100],['2026-12-22',102],['2026-12-23',101],['2026-12-24',104]],
    asOf:'2026-12-24T18:00:01Z',retrievedAt:stamp
  }]))
  series.us10y={source:'美国财政部',unit:'%',frequency:'交易日',
    url:'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve',
    asOf:'2026-12-23',retrievedAt:stamp,points:[['2026-12-22',4.8],['2026-12-23',4.9]]}
  return {asOf:stamp,series,errors:{}}
}
function quote(){
  return {symbol:'NVDA',source:'alpaca',feed:'iex',currency:'USD',isMock:false,venueCode:'V',price:105,previousClose:100,
    baselineDate:'2026-12-23',change:5,changePercent:5,eventTime:'2026-12-24T18:15:00Z',receivedAt:'2026-12-24T18:16:00Z',
    tradingDate:'2026-12-24',session:'post',isStale:false,isCached:false}
}
function board(){return {version:2,rows:{NVDA:{generatedAt:stamp,quote:quote()}}}}
function history(){
  const time='2026-12-23T05:00:00Z'
  return {symbol:'NVDA',generatedAt:stamp,version:1,windows:{'1Y':{
    symbol:'NVDA',source:'alpaca',feed:'iex',sessionFilter:'provider_bar',adjustment:'raw',range:'1Y',timeframe:'1Day',
    isPartial:false,isCached:false,historyIntegrityPending:false,refreshError:null,coverageStatus:'provider',
    historyAffectedTradingDates:[],historyPendingTradingDates:[],asOf:stamp,fetchedThrough:stamp,requestedEnd:stamp,
    requestedStart:'2025-12-23T05:00:00Z',dailyObservedAfterNyDay:{[time]:'2026-12-24T05:00:05Z'},
    bars:[{time,open:100,high:104,low:99,close:103,volume:500}]
  }}}
}
function parse(edit=()=>{}){
  const x={market:market(),board:board(),history:history()}
  edit(x)
  return TidalMarket.parse(x,now)
}

assert.equal(TidalMarket.lastClose(Date.parse('2026-12-24T17:59:59Z')),'2026-12-23')
assert.equal(TidalMarket.lastClose(Date.parse('2026-12-24T18:00:00Z')),'2026-12-24')
assert.equal(TidalMarket.lastClose(Date.parse('2026-12-27T20:00:00Z')),'2026-12-24')
assert.equal(TidalMarket.lastClose(Date.parse('2026-07-02T19:59:59Z')),'2026-07-01')
assert.equal(TidalMarket.lastClose(Date.parse('2026-07-03T20:00:00Z')),'2026-07-02')
assert.equal(TidalMarket.lastClose(Date.parse('2029-03-02T20:00:00Z')),null)
const good=parse()
assert.equal(good.stale,false)
assert.equal(good.quote.price,105)
assert.equal(good.quote.session,'盘后')
assert.equal(good.quote.ageMinutes,5)
assert.equal(good.quote.stale,false)
assert.equal(good.peers[0].source,'Yahoo Finance')
assert.deepEqual(good.bars,[['2026-12-23',100,103,99,104,500]])
assert.deepEqual(good.common.at(-1),{date:'2026-12-24',nvda:104,soxx:104,ixic:104})
assert.deepEqual(good.benchmarks.US10.at(-1),['2026-12-23',4.9])
assert.equal(good.common.length,4)
assert.deepEqual(good.issues,[])
const partial=parse(x=>{x.market.series.nvda.asOf='2026-12-24T17:59:59Z';delete x.board})
assert.equal(partial.common.at(-1).date,'2026-12-23')
assert.equal(partial.stale,true)
assert.equal(partial.quote.price,101)
assert.equal(partial.quote.time,null)
const failed=parse(x=>{x.market.errors.treas2026='unavailable';x.market.errors.nasdaq='missing'})
assert.equal(failed.common.length,0)
assert.equal(failed.benchmarks.US10.length,0)
assert.equal(failed.stale,true)
for(const values of [{cached:true},{source:'unknown'},{url:'https://example.org/'},{retrievedAt:'2027-01-01T10:00:00Z'},
  {points:[['2026-12-24',101],['2026-12-24',104]]},{asOf:'2026-12-23T21:00:00Z'}]){
  assert.equal(parse(x=>Object.assign(x.market.series.nvda,values)).common.length,0)
}
assert.equal(parse(x=>x.market.series.soxx.points.splice(2,1)).common.length,1)
assert.equal(parse(x=>x.market.series.nasdaq.points.at(-1)[1]=220).common.length,1)
for(const patch of [{venueCode:'X'},{isMock:true},{symbol:'SPY'},{price:106},{quoteIntegrity:'pending'},
  {feed:'sip'},{eventTime:'2026-12-24T18:16:01Z'},{currency:'EUR'},{changePercent:1}]){
  assert.equal(parse(x=>Object.assign(x.board.rows.NVDA.quote,patch)).quote.source,'Yahoo Finance')
}
const withdrawal=parse(x=>{
  x.detail={version:1,symbol:'NVDA',...x.board.rows.NVDA};x.board.rows.NVDA.quote=null
})
assert.equal(withdrawal.quote.price,104)
assert.equal(withdrawal.quote.source,'Yahoo Finance')
for(const patch of [{historyAffectedTradingDates:['2026-12-23']},{historyPendingTradingDates:['2026-12-23']},
  {dailyObservedAfterNyDay:{}},{historyIntegrityPending:true},{isPartial:true},{isCached:true},{symbol:'AMD'},
  {adjustment:'split'},{source:'other'},{fetchedThrough:'2027-01-01T12:00:00Z'}]){
  assert.equal(parse(x=>Object.assign(x.history.windows['1Y'],patch)).bars.length,0)
}
assert.equal(parse(x=>{x.history.windows['1Y'].bars[0].high=99}).bars.length,0)
assert.equal(parse(x=>{x.history.affectedAt={'2026-12-23':stamp}}).bars.length,0)
assert.equal(parse(x=>{x.history.windows['1Y']=null}).bars.length,0)
assert.equal(TidalMarket.parse({},now).quote,null)
;(async()=>{
  let calls=[]
  const actual=await loadTidalMarket({now,fetchImpl:async(url,opt)=>{
    assert.equal(opt.credentials,'omit')
    calls.push(url)
    if(url===TidalMarket.sources.market)return {ok:true,json:market}
    if(url===TidalMarket.sources.detail)return {ok:true,json:()=>({version:1,symbol:'NVDA',generatedAt:stamp,quote:quote()})}
    if(url.startsWith('https://api.github.com/'))return {ok:true,json:history}
    return {ok:false}
  }})
  assert.equal(calls.length,6)
  assert(calls.includes("data/iex.json"))
  assert.equal(actual.quote.price,105)
  assert.equal(actual.bars.length,1)
  assert.equal(actual.common.length,4)
  const down=await loadTidalMarket({now,fetchImpl:async(url)=>url===TidalMarket.sources.market?{ok:true,json:market}:Promise.reject(Error('offline'))})
  assert.equal(down.quote.price,104)
  assert.equal(down.bars.length,0)
  assert.equal(down.stale,false)
  const {extract}=require('../scripts/prepare-iex.cjs')
  const rawBoard=board(),rawHistory=history()
  for(const symbol of ['AMD','TSM','MU'])rawBoard.rows[symbol]={generatedAt:stamp,quote:{...quote(),symbol}}
  rawBoard.rows.NVDA.quote.privateNote='never output'
  rawHistory.windows['1Y'].bars[0].extra='never output'
  const backup=extract(rawBoard,rawHistory,now)
  assert(!JSON.stringify(backup).includes('never output'))
  assert.equal(Object.keys(backup.quotes).length,4)
  assert.equal(backup.candles.rows.length,1)
  assert.throws(()=>TidalMarket.verifyBackup({...backup,extra:'bad'},now))
  const recover=(copy,boardData=null,historyData=null,t=now)=>loadTidalMarket({now:t,fetchImpl:async(url)=>{
    const data=url===TidalMarket.sources.market?market():url==='data/iex.json'?copy:
      url.startsWith(TidalMarket.sources.board)?boardData:url.startsWith(TidalMarket.sources.history)?historyData:null
    return data?{ok:true,json:()=>data}:{ok:false}
  }})
  const restored=await recover(backup,null,null,now+3600000)
  assert.equal(restored.quote.price,105)
  assert.equal(restored.quote.backup,true)
  assert.equal(restored.quote.stale,true)
  assert.equal(restored.quote.time,quote().eventTime)
  assert.equal(restored.peers.length,3)
  assert.deepEqual(restored.bars,good.bars)
  const bad=structuredClone(backup)
  bad.candles.rows[0][3]=999
  assert.equal((await recover(bad)).bars.length,0)
  const badQuote=structuredClone(backup)
  badQuote.quotes.NVDA.trade.seen='2027-01-01T00:00:00Z'
  assert.throws(()=>TidalMarket.verifyBackup(badQuote,now))
  const omitted=structuredClone(backup)
  omitted.quotes.NVDA.trade=null
  omitted.candles={at:stamp,rows:null}
  const direct=await recover(omitted,rawBoard,rawHistory)
  assert.equal(direct.quote.source,'Alpaca · IEX')
  assert.deepEqual(direct.bars,good.bars)
  const gone=structuredClone(rawBoard),goneBars=structuredClone(rawHistory)
  gone.rows.NVDA.quote=null
  goneBars.windows['1Y']=null
  const denied=await recover(backup,gone,goneBars)
  assert.equal(denied.quote.source,'Yahoo Finance')
  assert.equal(denied.bars.length,0)
  assert(denied.issues.join(' ').includes('撤销'))
  const later=await recover(backup)
  assert.equal(later.quote.source,'Yahoo Finance')
  assert.equal(later.bars.length,0)
  const withdrawalBackup=extract(gone,goneBars,now)
  assert.deepEqual(withdrawalBackup,omitted)

  let attempts=0
  const retried=await loadTidalMarket({now,fetchImpl:async url=>{
    if(url!==TidalMarket.sources.market)return {ok:false}
    if(++attempts===1)throw Error('interrupted first load')
    return {ok:true,json:market}
  }})
  assert.equal(attempts,2)
  assert.equal(retried.common.length,4)
  const controller=new AbortController()
  controller.abort()
  await assert.rejects(loadTidalMarket({now,signal:controller.signal,fetchImpl:async()=>({ok:false})}))
  console.log('Market checks passed: sessions, partial days, feed integrity, withdrawals, chronology, gaps, fallbacks and abort.')
})().catch(e=>{console.error(e);process.exitCode=1})

