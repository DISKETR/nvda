// Tidal Macro's public publications only. IEX trades, IEX provider candles
// and regular US daily closes are distinct series. Never turn a close into OHLCV.
const TidalMarket=(()=>{
  const repo='DISKETR/tidal-macro'
  const root='https://raw.githubusercontent.com/'+repo+'/'
  const sources=Object.freeze({
    market:'https://disketr.github.io/tidal-macro/store/market.json',
    board:root+'public-iex-v1/directory-v2.json',
    detail:root+'public-iex-v1/NVDA.json',
    history:root+'public-history-v1/NVDA.json'
  })
  const symbols=['NVDA','AMD','TSM','MU']
  const instruments={NVDA:'nvda',SOXX:'soxx',IXIC:'nasdaq',VIX:'vix',US10:'us10y',AMD:'amd',TSM:'tsm',MU:'mu'}
  const treasury='https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve'
  const clock=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hourCycle:'h23',hour:'2-digit',minute:'2-digit'})
  const ny=t=>clock.format(t)
  const day=t=>ny(t).slice(0,10)
  const stamp=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?Z$/.test(v)&&dateOK(v.slice(0,10))?Date.parse(v):NaN
  const dateOK=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v
  const price=v=>Number.isFinite(v)&&v>0&&v<1e9
  const age=(now,t)=>Math.max(0,Math.floor((now-t)/60000))
  const msDay=86400000
  const valid=b=>{if(!b)throw Error('公开行情字段或时间校验失败')}
  // Same exchange closures and early closes as tidal-macro/ui/stockResearch/usTradingDates.js.
  // Extend before 2029. Beyond the verified calendar, never publish a fresh session.
  const closures=new Set('2021-01-01 2021-01-18 2021-02-15 2021-04-02 2021-05-31 2021-07-05 2021-09-06 2021-11-25 2021-12-24 2022-01-17 2022-02-21 2022-04-15 2022-05-30 2022-06-20 2022-07-04 2022-09-05 2022-11-24 2022-12-26 2023-01-02 2023-01-16 2023-02-20 2023-04-07 2023-05-29 2023-06-19 2023-07-04 2023-09-04 2023-11-23 2023-12-25 2024-01-01 2024-01-15 2024-02-19 2024-03-29 2024-05-27 2024-06-19 2024-07-04 2024-09-02 2024-11-28 2024-12-25 2025-01-01 2025-01-09 2025-01-20 2025-02-17 2025-04-18 2025-05-26 2025-06-19 2025-07-04 2025-09-01 2025-11-27 2025-12-25 2026-01-01 2026-01-19 2026-02-16 2026-04-03 2026-05-25 2026-06-19 2026-07-03 2026-09-07 2026-11-26 2026-12-25 2027-01-01 2027-01-18 2027-02-15 2027-03-26 2027-05-31 2027-06-18 2027-07-05 2027-09-06 2027-11-25 2027-12-24 2028-01-17 2028-02-21 2028-04-14 2028-05-29 2028-06-19 2028-07-04 2028-09-04 2028-11-23 2028-12-25'.split(' '))
  const early=new Set('2021-11-26 2022-11-25 2023-07-03 2023-11-24 2024-07-03 2024-11-29 2024-12-24 2025-07-03 2025-11-28 2025-12-24 2026-11-27 2026-12-24 2027-11-26 2028-07-03 2028-11-24'.split(' '))
  const closeTime=d=>early.has(d)?'13:00':'16:00'
  const dates=[]
  for(let i=Date.parse('2021-01-01');i<Date.parse('2029-01-01');i+=msDay){
    const date=new Date(i),d=date.toISOString().slice(0,10)
    if(date.getUTCDay()%6&&!closures.has(d))dates.push(d)
  }
  const sessions=new Set(dates)
  function lastClose(now){
    const local=ny(now),d=local.slice(0,10)
    if(d<'2021-01-01'||d>'2028-12-31')return null
    return dates.filter(k=>k<d||k===d&&local.slice(-5)>=closeTime(d)).at(-1)||null
  }
  function readSeries(m,symbol,end,now){
    const id=instruments[symbol],s=m.series[id],bond=symbol==='US10'
    const ticker=['IXIC','VIX'].includes(symbol)?'^'+symbol:symbol
    const source=bond?'美国财政部':'Yahoo Finance · '+ticker
    const url=bond?treasury:'https://finance.yahoo.com/quote/'+encodeURIComponent(ticker)+'/'
    const unit=bond?'%':ticker.startsWith('^')?'点':'USD'
    valid(s&&s.source===source&&s.url===url&&s.unit===unit&&s.frequency===(bond?'交易日':'日线'))
    valid(!s.derived&&!s.cached&&!m.errors?.[id]&&Array.isArray(s.points)&&s.points.length>0&&s.points.length<10000)
    valid(stamp(s.retrievedAt)<=stamp(m.asOf)&&stamp(m.asOf)<=now)
    const tail=s.points.at(-1)?.[0]
    valid(dateOK(tail))
    if(bond)valid(s.asOf===tail&&tail<=day(stamp(s.retrievedAt)))
    else valid(stamp(s.asOf)<=stamp(s.retrievedAt)&&day(stamp(s.asOf))===tail&&sessions.has(tail))
    const confirmed=bond||ny(stamp(s.asOf)).slice(-5)>=closeTime(tail)
    const points=[]
    let prior=''
    for(const pair of s.points){
      valid(Array.isArray(pair)&&pair.length===2)
      const [d,v]=pair
      valid(dateOK(d)&&d>prior&&(bond?Number.isFinite(v)&&Math.abs(v)<100:price(v)))
      prior=d
      if(d>end||!bond&&!sessions.has(d)||d===tail&&!confirmed)continue
      if(s.failedYears?.includes(d.slice(0,4))||bond&&m.errors?.['treas'+d.slice(0,4)])continue
      points.push([d,v])
    }
    const date=points.at(-1)?.[0]
    valid(date)
    return {points,proof:{source,url,date,asOf:s.asOf,retrievedAt:s.retrievedAt,stale:date!==end||now-stamp(s.retrievedAt)>2*msDay,settled:confirmed}}
  }
  function aligned(b){
    const refs=['NVDA','SOXX','IXIC'].map(key=>new Map(b[key]))
    let rows=[]
    const end=[...refs].map(x=>[...x.keys()].at(-1))
    if(end.some(d=>!d))return []
    const until=end.sort()[0]
    for(const date of dates){
      if(date>until)break
      const [nvda,soxx,ixic]=refs.map(x=>x.get(date))
      if(!nvda||!soxx||!ixic){rows=[];continue}
      const prev=rows.at(-1)
      if(prev&&[nvda/prev.nvda,soxx/prev.soxx,ixic/prev.ixic].some(r=>r>=1.5||r<=1/1.5))rows=[]
      rows.push({date,nvda,soxx,ixic})
    }
    return rows
  }
  function dailyQuote(symbol,benchmarks,proof,now){
    const values=benchmarks[symbol],p=proof[symbol]
    if(!p||!values.length)return null
    const [date,price]=values.at(-1),prior=values.at(-2)
    const prev=prior&&dates[dates.indexOf(date)-1]===prior[0]&&price/prior[1]<1.5&&prior[1]/price<1.5?prior[1]:null
    // An intraday snapshot can include yesterday's close, but its timestamp is not yesterday's trade time.
    const time=p.settled&&day(stamp(p.asOf))===date?p.asOf:null
    return {symbol,price,date,prev,time,session:'常规收盘',source:'Yahoo Finance',url:p.url,ageMinutes:time?age(now,stamp(time)):null,
      change:prev===null?null:price-prev,pct:prev===null?null:100*(price/prev-1),stale:p.stale}
  }
  const sessionLabel={regular:'盘中',pre:'盘前',post:'盘后',closed:'休市',unknown:'时段待核'}
  function iex(symbol,row,now,end,url){
    if(!row||row.quote===null)return null
    const q=row.quote
    valid(q?.symbol===symbol&&q.source==='alpaca'&&q.feed==='iex'&&q.currency==='USD'&&q.isMock===false)
    valid(!('venueCode' in q)||q.venueCode==='V')
    valid(!('quoteRevision' in q)&&!('quoteIntegrity' in q)||Number.isSafeInteger(q.quoteRevision)&&q.quoteRevision>0&&q.quoteIntegrity==='verified')
    valid(!('tradeUpdate' in q)||q.tradeUpdate==='corrected')
    const trade=stamp(q.eventTime),seen=stamp(q.receivedAt),gen=stamp(row.generatedAt)
    valid(trade<=seen&&seen<=gen&&gen<=now&&sessions.has(q.tradingDate)&&day(trade)===q.tradingDate)
    valid(Object.hasOwn(sessionLabel,q.session)&&typeof q.isCached==='boolean'&&typeof q.isStale==='boolean'&&price(q.price))
    const prev=q.previousClose
    if(prev===null)valid(q.baselineDate===null&&q.change===null&&q.changePercent===null)
    else valid(price(prev)&&q.baselineDate===dates[dates.indexOf(q.tradingDate)-1]&&Number.isFinite(q.change)&&Number.isFinite(q.changePercent)&&
      Math.abs(q.price-prev-q.change)<1e-5&&Math.abs((q.price/prev-1)*100-q.changePercent)<1e-5)
    return {symbol,price:q.price,prev,change:q.change,pct:q.changePercent,date:q.tradingDate,time:q.eventTime,session:sessionLabel[q.session],
      ageMinutes:age(now,trade),stale:q.isCached||q.isStale||q.tradingDate<end||now-trade>=15*60000,source:'Alpaca · IEX',url}
  }
  function candles(input,now){
    const gen=stamp(input.generatedAt),h=input.windows?.['1Y']
    valid(input.version===1&&input.symbol==='NVDA'&&gen<=now)
    if(h===null)return []
    valid(h?.symbol==='NVDA'&&h.source==='alpaca'&&h.feed==='iex'&&h.adjustment==='raw'&&h.timeframe==='1Day'&&h.range==='1Y'&&h.sessionFilter==='provider_bar')
    valid(h.isPartial===false&&h.isCached===false&&h.historyIntegrityPending===false&&h.refreshError===null&&h.coverageStatus==='provider')
    valid(Array.isArray(h.historyAffectedTradingDates)&&Array.isArray(h.historyPendingTradingDates)&&Array.isArray(h.bars)&&h.bars.length<=720)
    const seen=stamp(h.asOf),through=stamp(h.fetchedThrough)
    valid(seen<=gen&&through<=stamp(h.requestedEnd)&&stamp(h.requestedEnd)<=gen)
    const blocked=new Set([...h.historyAffectedTradingDates,...h.historyPendingTradingDates])
    for(const w of Object.values(input.windows))for(const d of w?.historyAffectedTradingDates||[])blocked.add(d)
    const limit=day(Math.min(seen,through)),bars=[]
    let prior=''
    for(const b of h.bars){
      const when=stamp(b.time),d=day(when),proof=stamp(h.dailyObservedAfterNyDay?.[b.time])
      valid(ny(when).endsWith('00:00')&&when%60000===0&&sessions.has(d)&&d>prior&&when>=stamp(h.requestedStart))
      valid([b.open,b.high,b.low,b.close].every(price)&&b.high>=Math.max(b.open,b.close)&&b.low<=Math.min(b.open,b.close))
      valid(Number.isSafeInteger(b.volume)&&b.volume>=0)
      prior=d
      if(blocked.has(d)||d>=limit||!(proof<=seen&&day(proof)>d))continue
      if(Object.hasOwn(input.affectedAt||{},d)&&!(proof>stamp(input.affectedAt[d])))continue
      bars.push([d,b.open,b.close,b.low,b.high,b.volume])
    }
    return bars
  }

  function parse({market,board,detail,history}={},now=Date.now()){
    const expectedDate=lastClose(now),issues=[],proof={},benchmarks={}
    const good=market&&market.series&&stamp(market.asOf)<=now
    if(!expectedDate)issues.push('交易日历不覆盖当前日期，暂停收盘研判。')
    if(!good)issues.push('潮汐收盘数据暂不可用。')
    for(const symbol of Object.keys(instruments)){
      benchmarks[symbol]=[]
      if(!good||!expectedDate)continue
      try{
        const r=readSeries(market,symbol,expectedDate,now)
        benchmarks[symbol]=r.points
        proof[symbol]=r.proof
      }catch{
        if(!['AMD','TSM','MU'].includes(symbol))issues.push(symbol+' 日线未通过来源、时间或缓存检查。')
      }
    }
    const common=aligned(benchmarks)
    const stale=!expectedDate||['NVDA','SOXX','IXIC'].some(k=>!proof[k]||proof[k].stale)
    if(good&&expectedDate&&stale)issues.push('部分行情未更新至目标收盘日，仅供历史对照。')
    const choices=symbols.map(symbol=>{
      const daily=dailyQuote(symbol,benchmarks,proof,now)
      const candidates=[]
      if(board?.version===2&&board.rows?.[symbol])candidates.push([board.rows[symbol],sources.board])
      if(symbol==='NVDA'&&detail?.version===1&&detail.symbol===symbol)candidates.push([detail,sources.detail])
      // An explicit null at the newest generation is a withdrawal, not a reason
      // to display a trade from an older mirror.
      candidates.sort((a,b)=>stamp(b[0].generatedAt)-stamp(a[0].generatedAt))
      const best=candidates[0]
      let trade=null
      try{
        if(best&&!candidates.some(([r])=>r.quote===null&&stamp(r.generatedAt)>=stamp(best[0].generatedAt))){
          trade=iex(symbol,best[0],now,expectedDate,best[1])
        }
      }catch{}
      if(!trade||daily&&daily.date>trade.date)return daily
      return trade
    })
    const quote=choices[0],peers=choices.slice(1).filter(Boolean)
    let bars=[]
    try{if(history)bars=candles(history,now)}catch{}
    if(!bars.length)issues.push('IEX 日 K 暂不可用。')
    if(!quote)issues.push('NVDA 报价未通过核验。')
    return {asOf:good?market.asOf:null,expectedDate,quote,peers,bars,benchmarks,proof,common,stale,issues,sources}
  }
  // This transport is a compact same-origin copy of previously validated public data.
  // Validate it again in the browser. No URLs or labels are accepted from the copy.
  const shape=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k))
  function verifyBackup(input,now=Date.now()){
    valid(shape(input,['version','source','quotes','candles'])&&input.version===1&&input.source===repo)
    const quotes={},end=lastClose(now),bars=[]
    if(input.quotes!==null){
      valid(shape(input.quotes,symbols))
      for(const symbol of symbols){
        const row=input.quotes[symbol]
        valid(shape(row,['at','trade'])&&stamp(row.at)<=now)
        const t=row.trade
        if(t===null){quotes[symbol]=null;continue}
        valid(shape(t,['price','prev','base','date','time','seen','session','stale']))
        valid(typeof t.session==='string'&&typeof t.stale==='boolean')
        const change=t.prev===null?null:t.price-t.prev
        const q=iex(symbol,{generatedAt:row.at,quote:{
          symbol,source:'alpaca',feed:'iex',currency:'USD',isMock:false,price:t.price,previousClose:t.prev,
          baselineDate:t.base,change,changePercent:t.prev===null?null:change/t.prev*100,
          eventTime:t.time,receivedAt:t.seen,tradingDate:t.date,session:t.session,isStale:t.stale,isCached:false
        }},now,end,sources.board)
        quotes[symbol]={...q,source:'Alpaca · IEX（备份）',backup:true,publishedAt:row.at}
      }
    }
    const c=input.candles
    if(c!==null){
      valid(stamp(c.at)<=now)
      if(c.rows===null)valid(shape(c,['at','rows']))
      else{
        valid(shape(c,['at','asOf','through','rows'])&&stamp(c.asOf)<=stamp(c.at)&&stamp(c.through)<=stamp(c.at))
        valid(Array.isArray(c.rows)&&c.rows.length<=60)
        const until=day(Math.min(stamp(c.asOf),stamp(c.through)))
        let prior=''
        for(const bar of c.rows){
          valid(Array.isArray(bar)&&bar.length===7)
          const [d,o,last,lo,hi,v,observed]=bar
          valid(sessions.has(d)&&d>prior&&d<until&&stamp(observed)<=stamp(c.asOf)&&day(stamp(observed))>d)
          valid([o,last,lo,hi].every(price)&&lo<=Math.min(o,last)&&hi>=Math.max(o,last)&&Number.isSafeInteger(v)&&v>=0)
          bars.push([d,o,last,lo,hi,v])
          prior=d
        }
      }
    }
    return {quotes,bars}
  }
  // A later network error must not bring a withdrawn quote or history back.
  // Keep only publication clocks, never prices, across subsequent refreshes.
  const stops=new Map()
  function remember(key,at,now){
    const t=stamp(at)
    if(t<=now)stops.set(key,Math.max(stops.get(key)||0,t))
  }
  function withBackup(result,q,h,copy,now){
    const {board,detail}=q
    for(const symbol of symbols){
      const direct=board?.rows?.[symbol]
      if(board?.version===2&&direct?.quote===null)remember(symbol,direct.generatedAt,now)
    }
    if(detail?.version===1&&detail.symbol==='NVDA'&&detail.quote===null)remember('NVDA',detail.generatedAt,now)
    if(h?.version===1&&h.symbol==='NVDA'&&(h.windows?.['1Y']===null||h.affectedAt||h.windows?.['1Y']?.historyAffectedTradingDates?.length))remember('history',h.generatedAt,now)
    if(board?.rows?.NVDA?.quote===null||detail?.quote===null)result.issues.push('原站已撤销 NVDA 的 IEX 报价。')
    if(h?.windows?.['1Y']===null)result.issues.push('原站已撤销 IEX 日 K。')
    if(!copy)return result
    let checked
    try{checked=verifyBackup(copy,now)}catch{return result}
    const restored=[]
    for(const symbol of symbols){
      if(board||symbol==='NVDA'&&detail)continue
      const row=copy.quotes?.[symbol]
      if(!row)continue
      if(row.trade===null){
        remember(symbol,row.at,now)
        result.issues.push(symbol+' 的 IEX 备份报价已撤销。')
        continue
      }
      const t=checked.quotes[symbol],stop=stops.get(symbol)||0
      if(stamp(row.at)<=stop||stamp(row.trade.seen)<=stop)continue
      const prior=symbol==='NVDA'?result.quote:result.peers.find(x=>x.symbol===symbol)
      if(prior&&prior.date>t.date)continue
      if(symbol==='NVDA'){
        result.quote=t
        result.issues=result.issues.filter(x=>x!=='NVDA 报价未通过核验。')
      }else{
        result.peers=result.peers.filter(x=>x.symbol!==symbol)
        result.peers.push(t)
      }
      restored.push(symbol)
    }
    if(restored.length)result.issues.push(restored.join('、')+' 为潮汐 IEX 公开备份，时间以原始成交为准。')
    const c=copy.candles
    if(!h&&c){
      if(c.rows===null){
        remember('history',c.at,now)
        result.issues.push('原站已撤销 IEX 日 K 备份。')
      }else if(checked.bars.length&&stamp(c.at)>(stops.get('history')||0)){
        result.bars=checked.bars
        result.historyBackupAt=c.at
        result.issues=result.issues.filter(x=>x!=='IEX 日 K 暂不可用。')
        result.issues.push('潮汐 IEX 日 K 采用公开备份，截至 '+result.bars.at(-1)[0]+'。')
      }
    }
    return result
  }

  async function fetchJSON(fetcher,url,signal,api=false){
    const controller=new AbortController()
    const stop=()=>controller.abort()
    if(signal?.aborted)stop()
    signal?.addEventListener('abort',stop,{once:true})
    const timer=setTimeout(stop,url===sources.market?15000:api?4300:6500)
    try{
      const response=await fetcher(url,{signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer',
        cache:'no-cache',redirect:'error',headers:api?{Accept:'application/vnd.github.raw+json'}:{}})
      if(!response.ok||Number(response.headers?.get('content-length'))>12582912)return null
      return await response.json()
    }catch{return null}
    finally{clearTimeout(timer);signal?.removeEventListener('abort',stop)}
  }
  async function load({signal,fetchImpl=globalThis.fetch,now}={}){
    const stampNow=now??Date.now()
    const get=(url,api=false)=>fetchJSON(fetchImpl,url,signal,api)
    const raw=(name,minutes)=>get(sources[name]+'?v='+Math.floor(stampNow/(60000*minutes)))
    // The multi-asset close snapshot is much larger than a single quote.
    // Retry transport failures once. Do not retry records rejected by parse().
    const market=get(sources.market).then(data=>data||signal?.aborted?data:get(sources.market))
    const quotes=raw('board',1).then(async board=>{
      const row=board?.rows?.NVDA
      const detail=(!row||board.version!==2)&&!signal?.aborted?await get(sources.detail):null
      return {board,detail}
    })
    const history=raw('history',15).then(h=>h||signal?.aborted?h:get('https://api.github.com/repos/'+repo+'/contents/NVDA.json?ref=public-history-v1',true))
    const [m,q,h]=await Promise.all([market,quotes,history])
    const copy=(!h||!q.board)&&!signal?.aborted?await get('data/iex.json'):null
    if(signal?.aborted)throw signal.reason||new Error('已取消加载')
    const clock=now??Date.now()
    return withBackup(parse({market:m,...q,history:h},clock),q,h,copy,clock)
  }
  return Object.freeze({load,parse,sources,lastClose,verifyBackup})
})()
function loadTidalMarket(options){return TidalMarket.load(options)}
if(typeof module==='object'&&module.exports)module.exports={TidalMarket,loadTidalMarket}

