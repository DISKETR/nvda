// Two read-only comparisons for an already verified public close. No live quote,
// news, trading policy, position or outcome can flow into the price direction.
;(function(root){
 'use strict'
 const periods=[1,3,5,20]
 const regimes={trend_up:'上涨趋势',trend_down:'下跌趋势',range:'震荡',panic:'恐慌'}
 const memo=new WeakMap()
 const finite=Number.isFinite
 function read(raw,index,engines=root.NVDAResearch,market=typeof TidalMarket==='undefined'?null:TidalMarket,now=Date.now()){
  if(!raw?.public||!Number.isInteger(index)||index<0||!raw.data?.[index])return null
  const date=raw.data[index][0]
  // After the last close of this date, including half days. Never advance the
  // observation clock beyond the caller's time or include a later trading day.
  const end=Math.min(now,Date.parse(date+'T21:00:00Z'))
  if(!finite(end)||market?.lastClose(end)!==date)return null
  const bars=[],bench={IXIC:[],SOX:[]}
  for(let i=0;i<=index;i++){
   const [d,,close]=raw.data[i]
   if(!finite(close)||close<=0||d>date||i&&d<=bars[i-1].date)return null
   bars.push({date:d,close,source:'NVDA'})
   for(const k of ['IXIC','SOX']){
    const value=raw.peers?.[k]?.[i]
    if(!finite(value)||value<=0)return null
    bench[k].push({date:d,value,source:k})
   }
  }
  const ctx={sessionDate:date,asOf:new Date(end).toISOString(),phase:'post',bars,bench}
  const env=engines?.regime?.compute(ctx),rs=engines?.strength?.compute(ctx)
  const marketData=env?.status==='ok'&&env.data.metrics.date===date?env.data:null
  const windows={}
  if(rs?.status==='ok'||rs?.status==='partial'){
   for(const days of periods){
    const w=rs.data.windows[days]
    if(![w?.nvda,w?.sox,w?.ixic,w?.stockExcess].every(finite)||!bars[index-days])continue
    windows[days]={...w,vsIndex:w.nvda-w.ixic,from:bars[index-days].date}
   }
  }
  if(!marketData&&!Object.keys(windows).length)return null
  return {date,windows,state:marketData?.state||null,market:regimes[marketData?.state]||null,
   days:marketData?.metrics.days,since:marketData?.since,explanation:marketData?env.reasons[0]:null,
   alignment:rs?.data?.alignment??'unknown'}
 }
 function get(raw,i){
  if(!raw?.public)return null
  let cache=memo.get(raw)
  if(!cache){cache=new Map();memo.set(raw,cache)}
  if(!cache.has(i)){
   try{cache.set(i,read(raw,i))}
   catch{cache.set(i,null)}
  }
  return cache.get(i)
 }
 function lead(w){
  if(!w)return ''
  const z=v=>Math.abs(v)<.00005?0:Math.sign(v)
  const a=z(w.stockExcess),b=z(w.vsIndex)
  if(a>0&&b<0)return '强于费半，弱于纳指'
  if(a<0&&b>0)return '弱于费半，强于纳指'
  if(a>0&&b>0)return w.nvda<0?'下跌时比两项指数抗跌':'跑赢费半与纳指'
  if(a<0&&b<0)return w.nvda>0?'上涨但落后两项指数':'跑输费半与纳指'
  return a===0&&b===0?'与两项指数基本持平':'与'+(a===0?'费半':'纳指')+'基本持平'
 }
 function difference(value,ref){
  if(Math.abs(value)<.00005)return '与'+ref+'持平'
  return (value>0?'跑赢':'跑输')+ref+' '+Math.abs(value*100).toFixed(2)+' 个百分点'
 }
 function caveat(view,days){
  const w=view?.windows[days],long=view?.windows[20]
  if(!w)return ''
  if(days!==20 && long && w.stockExcess*long.stockExcess<0){
   return '拉长到 20 日，NVDA '+difference(long.stockExcess,'费半')+'，相对表现反转。'
  }
  if(w.nvda<0&&w.stockExcess>0)return '股价仍下跌，优势来自跌幅较小。'
  if(w.nvda>0&&w.stockExcess<0)return '股价上涨，但涨幅小于板块。'
  return '两个基准都含 NVDA，比较结果只能说明相对表现。'
 }
 const api={get,read,lead,difference,caveat,periods}
 if(typeof module==='object'&&module.exports)module.exports=api
 else root.NVDAContext=api
})(globalThis)
