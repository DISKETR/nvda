// D close snapshot. This layer must never call the outcome evaluator.
// buildDailyBias only uses rows through i. An undated publication waits until the next close.
const earningsNotice=(y,n)=>'https://investor.nvidia.com/news/press-release-details/'+y+'/NVIDIA-Sets-Conference-Call-for-'+n+'-Quarter-Financial-Results/default.aspx'
const EARNINGS_SCHEDULE={
 '2024-08-28':['2024-07-31',earningsNotice(2024,'Second')],
 '2024-11-20':['2024-10-30',earningsNotice(2024,'Third')],
 '2025-02-26':['2025-01-29',earningsNotice(2025,'Fourth')],
 '2025-05-28':['2025-04-30',NV+'nvidia-sets-conference-call-for-first-quarter-financial-results-6910262']
}
const HIST={data:DATA,peers:PEERS,archive:true}
const BENCH_URL=t=>'https://finance.yahoo.com/quote/'+t+'/history/'
const signedRate=n=>n==null?'—':signed(n)+'%'
const dailyTone=n=>n>0?'up':n<0?'down':'muted'
const availableAt=(e,date)=>e.date<date||e.date===date&&/^\d\d:\d\d$/.test(e.time)&&e.time<='16:00'
const deltaPct=(n,b)=>(n/b-1)*100
const biasMean=(a,n)=>avg(a.slice(-n))
function macroBefore(key,date){
 const series=Object.entries(MACRO[key]).filter(([dt])=>dt<date)
 if(series.length<2)return null
 const [d,v]=series.at(-1)
 return {d,v,diff:v-series.at(-2)[1]}
}
function eventAt(src,i){
 const date=src.data[i][0]
 const events=src.archive?EVENTS.filter(e=>availableAt(e,date)):src.events.filter(e=>e.date<=date)
 const recent=events.filter(e=>i<5||!src.archive&&e.date>src.data[i-5][0]||src.archive&&!availableAt(e,src.data[i-5][0]))
 const important=recent.filter(e=>!src.archive||e.level==='高')
 let risk,positive,mixed,pending
 for(let e of important){
  const kind=src.archive?({'利空':'risk','利多':'positive','分歧':'mixed'})[e.tone]:e.event
  if(kind==='risk')risk=true
  if(kind==='positive')positive=true
  if(kind==='mixed')mixed=true
  if(kind==='pending')pending=true
 }
 let gate=pending?'pending':(risk&&positive||mixed)?'mixed':risk?'risk':positive?'positive':''
 // Only a scheduled release, never the not-yet-public result.
 const scheduled=!!src.archive&&!!EARNINGS_SCHEDULE[date]&&EARNINGS_SCHEDULE[date][0]<date
 return {events,important,gate,scheduled}
}
function buildDailyBias(src,i){
 const {data,peers,archive}=src
 const [date,o,c,low,high,vol]=data[i]
 const base={i,date,o,c,low,high,vol,dir:null,name:'证据不足',action:'等待数据',stop:null}
 if(i<20)return {...base,why:'需先积累 20 个完整交易日，才能比较成交量和前期区间。'}
 const win=data.slice(i-20,i+1), prior=win.slice(0,-1)
 const returns=(a,n=1)=>deltaPct(a[i],a[i-n])
 const prices=win.map(r=>r[2]),ma5=+biasMean(prices,5).toFixed(2),ma20=+biasMean(prices,20).toFixed(2)
 const hi=Math.max(...prior.map(r=>r[4])),lo=Math.min(...prior.map(r=>r[3]))
 const upper=Math.max(hi,high),lower=Math.min(lo,low)
 const previous=prior.at(-1)[2],ratio=vol/avg(prior.map(r=>r[5]))
 const move=deltaPct(c,previous),s=returns(peers.SOX),x=returns(peers.IXIC)
 const s5=returns(peers.SOX,5),x5=returns(peers.IXIC,5)
 const exSOX=move-s,exIX=move-x
 if(![c,o,ma5,ma20,s,x,s5,x5,ratio,move].every(Number.isFinite))return {...base,why:'缺少同日基准或量价记录，暂缓判断。'}
 const {events,important,gate,scheduled}=eventAt(src,i)
 const vix=archive?macroBefore('vix',date):null,us10=archive?macroBefore('us10',date):null
 const tight=!!(vix&&us10&&vix.diff>0&&us10.diff>0)
 const q=archive?Q.filter(q=>q.published<date):[],latest=q.at(-1)
 const fundamental=latest&&q.length>=5?Math.sign(latest.rev-q.at(-5).rev):0
 const marginChange=latest?+(latest.gm-q.at(-2).gm).toFixed(1):null
 const valuation=archive?pe[i]:null
 const percentile=archive?rank(i):null
 const env=s5>0&&x5>0?1:s5<0&&x5<0?-1:0
 const trend=c>ma5&&ma5>ma20?1:c<ma5&&ma5<ma20?-1:0
 const rel=exSOX>0&&exIX>0?1:exSOX<0&&exIX<0?-1:0
 const breakout=c>hi?1:c<lo?-1:0
 const aligned=trend!==0&&trend===rel&&move*trend>0
 const raw=aligned?trend:0
 const blocked=scheduled||gate==='pending'||gate==='risk'&&raw===1||gate==='positive'&&raw===-1
 const side=gate==='pending'?null:blocked||env===-raw&&raw!==0?0:raw
 const adverse=side>0&&tight
 const strong=!!side&&breakout===side&&ratio>=1&&side===env&&side*(c-o)>0&&!adverse&&gate!=='mixed'&&archive&&side===fundamental&&marginChange*side>=0
 const name=side==null?'证据不足':side===0?'中性':(strong?'强烈':'')+(side>0?'偏多':'偏空')
 // Freeze the invalidation edge on D. Do not let it follow future moving averages.
 const stop=!side?null:breakout===1?hi:breakout===-1?lo:ma5
 const barrier=side>0?upper:lower
 const room=side?Math.abs(barrier-c):null,danger=side?Math.abs(c-stop):null
 const space=danger>0?room/danger:null
 const failedClose=!!side&&(c-o)*side<0
 const prevRange=breakout>0?'前 20 日高点':breakout<0?'前 20 日低点':'当日 MA5'
 let why,action,reason
 if(scheduled){why='盘后将公布财报，旧交易区间可能被重新定价。';action='等待财报落地';reason='收盘时尚无财报结果，下一交易日重新检查相对强弱。'}
 else if(gate==='pending'){why='存在尚待核实的重大事件，暂停方向判断。';action='等待核实';reason='核实首发文件后重新评估，未核实信息不作方向依据。'}
 else if(blocked){why='重大事件与价格方向相反，沿用原趋势的条件尚不成立。';action='等待事件消化';reason='需要新的价格和板块强弱证据来化解分歧。'}
 else if(!side){
  why=!trend?'收盘与两条均线尚未形成一致趋势。':rel!==trend?'个股相对两项指数的表现没有确认均线趋势。':move*trend<=0?'当日涨跌与短期趋势相反。':'两项指数近五日的方向均与个股相反。'
  action='暂时观望';reason='等待收盘、均线次序和相对两项指数的强弱同向。'
 }else{
  const pos=side>0
  why=(breakout===1?'收盘突破前 20 日高点':breakout===-1?'收盘跌破前 20 日低点':pos?'收盘高于两条均线':'收盘低于两条均线')+'，当日'+(pos?'跑赢':'跑输')+'费半 '+fmt(Math.abs(exSOX))+' 个百分点。'
  if(failedClose||gate==='mixed'||adverse){
   action=pos?'等待回调确认':'等待反弹确认'
   reason=(failedClose?(pos?'收盘低于开盘':'收盘高于开盘'):gate==='mixed'?'重大披露有多空分歧':'前一观察日 VIX 与十年期收益率同升')+'，观察'+prevRange+' $'+fmt(stop)+(pos?' 能否守住。':' 能否压制反弹。')
  }else if(space!=null&&space<1){
   action='可见空间有限';reason='距离区间边界小于到失效位的距离，等待新的价格结构。'
  }else if(ratio<1||!breakout){
   action=pos?'等待放量突破':'等待放量跌破';reason='等待成交量达到此前 20 日均量，且收盘'+(pos?'越过':'跌破')+'当前区间边界。'
  }else{action=pos?'跟踪多头延续':'跟踪空头延续';reason='量价和相对强弱同向，下一交易日复核区间能否维持。'}
 }
 const invalid=side?'收盘'+(side>0?'跌破':'高于')+' $'+fmt(stop):'方向待确认'
 const fBias=latest?(fundamental*marginChange<0?'分歧':fundamental>0?'偏多':fundamental<0?'偏空':'中性'):'未导入'
 const eBias=scheduled?'待披露':({risk:'偏空',positive:'偏多',pending:'待核实',mixed:'分歧'})[gate]||'无新增'
 const categories=[fBias,env===1?'偏多':env===-1?'偏空':'分歧',raw>0?'偏多':raw<0?'偏空':'中性',eBias]
 return {...base,dir:side,name,action,stop,why,reason,invalid,prevRange,move,ma5,ma20,ratio,exSOX,exIX,s,x,s5,x5,hi,lo,upper,lower,previous,env,trend,rel,breakout,room,danger,space,raw,events,important,scheduled,blocked,gate,latest,fundamental,marginChange,valuation,percentile,vix,us10,tight,categories,archive}
}
const dailySet=src=>src.data.map((r,i)=>buildDailyBias(src,i))
const archiveDays=dailySet(HIST)
const lastBias=archiveDays.at(-1)
const biasVersion='收盘规则 1.0'
function customSeries(text,latestClose){
 const raw=parseDailyCsv(text,latestClose)
 const biases=dailySet(raw)
 return {raw,biases,text}
}
let custom=null
try{let file=getStore('dailyCSV',null);if(file)custom=customSeries(file)}catch{}
const useLocal=()=>S.localData&&!!custom
let synced=null
const usePublic=()=>typeof LIVE!=='undefined'&&LIVE&&!useLocal()&&!!synced
const seriesForPage=()=>useLocal()?custom.biases:usePublic()?synced.biases:archiveDays
const sourceForPage=()=>useLocal()?custom.raw:usePublic()?synced.raw:HIST
const biasIndex=()=>Number.isInteger(S.bi)&&S.bi>=20&&S.bi<seriesForPage().length?S.bi:seriesForPage().length-1
const biasNow=()=>seriesForPage()[biasIndex()]
const biasTag=s=>label(s,s.includes('多')?'up':s.includes('空')?'down':/分歧|待|不足/.test(s)?'gold':'muted')
function biasChange(b,history){
 const p=history[b.i-1]
 if(!p||p.i<20)return '首个可比样本'
 if(p.name!==b.name)return '昨日'+p.name+' → 今日'+b.name
 return '维持'+b.name+' · '+(p.action===b.action?'条件不变':'参与条件改变')
}
function biasChangeReason(b,history){
 const p=history[b.i-1]
 if(!p||p.i<20)return b.why
 if(p.scheduled)return '上一交易日收盘时财报尚未公布。盘后披露后，今天已有完整交易时段可用于验证。'
 if(b.scheduled||b.gate!==p.gate||p.trend!==b.trend)return b.why
 return '相对费半的单日表现从 '+signed(p.exSOX)+' 变为 '+signed(b.exSOX)+' 个百分点，量比从 '+fmt(p.ratio)+'× 变为 '+fmt(b.ratio)+'×。'
}
function biasMark(b){return b.dir>0?'trending-up':b.dir<0?'trending-down':'minus'}
function updateShortThesis(){
 const b=lastBias
 THESIS[0]=['短期','1–5 个交易日',b.name,'财报后的突破能否守住？',b.why,'收盘低于开盘，H20 限制继续影响收入指引。','收盘保持在此前 20 日高点上方，相对板块优势延续。','盘中回吐、出口限制和利率上行均可能削弱表现。',b.invalid+' 即撤销本次短线判断。','下一交易日收盘 · T+1 / 3 / 5 分别核查','t']
}
updateShortThesis()

