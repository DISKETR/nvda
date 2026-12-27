'use strict'
// Node 22 on GitHub-hosted Ubuntu. Read only the two public branches.
// Do not persist raw bodies, use repository credentials or follow redirects.
const path=require('node:path')
const fs=require('node:fs/promises')
const {promisify}=require('node:util')
const run=promisify(require('node:child_process').execFile)
const {TidalMarket}=require('../docs/assets/market-adapter.js')
const symbols=['NVDA','AMD','TSM','MU']
const output=path.resolve(__dirname,'../docs/data/iex.json')
const api='https://api.github.com/repos/DISKETR/tidal-macro/contents/'
const check=b=>{if(!b)throw Error('Publication validation failed')}
async function read(name){
  const url=TidalMarket.sources[name]
  const fallback=api+(name==='board'?'directory-v2.json?ref=public-iex-v1':'NVDA.json?ref=public-history-v1')
  for(const address of [url,fallback,url+'?v='+Math.floor(Date.now()/(name==='board'?60000:900000)),fallback]){
    try{
      const {stdout}=await run('curl',['-q','--fail','--silent','--max-time','12','--proto','=https',
        '--header','Accept: application/vnd.github.raw+json',address],{timeout:13500,maxBuffer:2**21})
      const value=JSON.parse(stdout)
      if(value&&typeof value==='object')return value
    }catch{}
  }
  return null
}
function extract(board,history,now=Date.now()){
  const parsed=TidalMarket.parse({board,history},now)
  const prices=[parsed.quote,...parsed.peers].filter(Boolean)
  let quotes=null,candles=null
  if(board?.version===2){
    quotes={}
    for(const symbol of symbols){
      const row=board.rows?.[symbol]
      check(row&&typeof row.generatedAt==='string')
      const q=prices.find(x=>x.symbol===symbol)
      if(row.quote===null){quotes[symbol]={at:row.generatedAt,trade:null};continue}
      check(q&&q.source==='Alpaca · IEX')
      quotes[symbol]={at:row.generatedAt,trade:{
        price:q.price,prev:q.prev,base:row.quote.baselineDate,date:q.date,time:q.time,
        seen:row.quote.receivedAt,session:row.quote.session,stale:row.quote.isCached||row.quote.isStale
      }}
    }
  }
  if(history?.version===1&&history.symbol==='NVDA'){
    const h=history.windows?.['1Y']
    if(h===null)candles={at:history.generatedAt,rows:null}
    else{
      check(h?.bars&&Array.isArray(h.bars))
      const observed=new Map(h.bars.map(b=>[b.time.slice(0,10),h.dailyObservedAfterNyDay?.[b.time]]))
      // The client only needs recent daily bars; omit other windows and all upstream metadata.
      const rows=parsed.bars.slice(-60).map(row=>[...row,observed.get(row[0])])
      candles={at:history.generatedAt,asOf:h.asOf,through:h.fetchedThrough,rows}
    }
  }
  check(quotes||candles)
  const data={version:1,source:'DISKETR/tidal-macro',quotes,candles}
  TidalMarket.verifyBackup(data,now)
  return data
}
async function main(){
  const [board,history]=await Promise.all([read('board'),read('history')])
  const backup=extract(board,history)
  // A transport failure is not a withdrawal. Keep the last sanitized
  // channel only on a missing response, never in place of explicit nulls.
  let old
  try{
    const prior=JSON.parse(await fs.readFile(output,'utf8'))
    TidalMarket.verifyBackup(prior)
    old=prior
  }catch{}
  if(old&&(!history||!board)){
    if(!history)backup.candles=old.candles
    if(!board)backup.quotes=old.quotes
    console.warn('::warning::A public branch was unavailable, preserving its last verified channel and original timestamps.')
  }
  TidalMarket.verifyBackup(backup)
  const temp=output+'.tmp'
  await fs.mkdir(path.dirname(output),{recursive:true})
  await fs.writeFile(temp,JSON.stringify(backup)+'\n')
  await fs.rename(temp,output)
  if(!backup.quotes||!backup.candles)console.warn('::warning::One IEX source unavailable. Published verified channel only.')
  console.log('IEX summary: %d quotes, %d NVDA daily bars',
    Object.values(backup.quotes||{}).filter(r=>r.trade).length,backup.candles?.rows?.length||0)
}
if(require.main===module)main().catch(()=>{console.error('IEX summary unavailable or invalid.');process.exitCode=1})
module.exports={extract}
