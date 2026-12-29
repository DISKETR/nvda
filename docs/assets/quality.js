// A paired, equal-notional experiment, separate from direction and entry rules.
// Use a single set of complete five-session paths for every comparison.
function qualityWindow(data,i){
 const bars=data.slice(i+1,i+6)
 const valid=p=>Number.isFinite(p)&&p>0
 if(!valid(data[i][2])||bars.length!==5||
    bars.some((r,j)=>!r||r[0]<=data[i+j][0]||![r[1],r[2],r[3],r[4]].every(valid)||
     r[3]>Math.min(r[1],r[2])||r[4]<Math.max(r[1],r[2])))return null
 return bars
}
function qualityCohort(series,raw,cut,context){
 const {cases}=horizonReview(series,raw,cut)
 const rows=[]
 const signals=series.slice(20,cut+1).filter(b=>b.dir===1||b.dir===-1)
 const excluded=signals.filter(b=>b.i+5>cut).length
 for(const {b,outcome} of cases.complete){
  const bars=qualityWindow(raw.data,b.i)
  if(!bars||!Number.isFinite(b.stop)||b.stop<=0)continue
  const origin=raw.data[b.i][2],side=b.dir
  const info=context?.(raw,b.i)
  const market=info?.date===b.date&&Object.hasOwn(marketNames,info.state)?info.state:'unknown'
  const entry=bars[0][1]
  const gain=p=>100*side*(p-entry)/entry
  const through=bars.findIndex(r=>r[0]===outcome.breachDate)
  let mae=0,early=null
  const path=bars.map(([date,open,close,low,high],j)=>{
   // At the open following a failed close the gap is observable, the rest
   // of that session's range is not part of the early exit.
   if(through>=0&&j===through+1){
    early={date,price:open,ret:gain(open),mae:Math.min(mae,gain(open))}
   }
   mae=Math.min(mae,gain(side>0?low:high))
   const hold={date,price:close,ret:gain(close),mae}
   const exit=early||hold
   return {n:j+1,hit:side*(close-origin)>0,flat:close===origin,hold,exit,
    breach:through>=0&&through<=j?outcome.breachDate:null,early:!!early,delta:exit.ret-hold.ret}
  })
  rows.push({b,market,origin,entry,opened:bars[0][0],gap:(entry-b.stop)*side<0,path})
 }
 return {rows,excluded,incomplete:signals.length-excluded-rows.length}
}

function qualityStats(trades){
 const mean=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:null
 const values=trades.map(t=>t.ret).sort((a,b)=>a-b)
 const n=values.length,mid=Math.floor(n/2)
 const wins=values.filter(v=>v>0),losses=values.filter(v=>v<0)
 const win=mean(wins),loss=mean(losses),mae=trades.map(t=>t.mae)
 return {mean:mean(values),median:n?(values[mid]+values[n-1-mid])/2:null,
  wins:wins.length,winRate:n?100*wins.length/n:null,win,loss,ratio:win!=null&&loss!=null?win/-loss:null,
  mae:mean(mae),worst:n?Math.min(...mae):null}
}
function qualitySeries(rows,side){
 const samples=rows.filter(r=>r.b.dir===side),total=samples.length
 const points=Array.from({length:5},(_,j)=>{
  const a=samples.map(r=>r.path[j]),hits=a.filter(t=>t.hit).length
  const hold=qualityStats(a.map(t=>t.hold)),exit=qualityStats(a.map(t=>t.exit))
  const early=a.filter(t=>t.early)
  return {n:j+1,total,hits,hitRate:total?100*hits/total:null,hold,exit,early:early.length,
   better:early.filter(t=>t.delta>0).length,worse:early.filter(t=>t.delta<0).length,
   diff:total?exit.mean-hold.mean:null}
 })
 return {side,total,points}
}

// One row per origin. Only trusted percentages and prices occupy numeric cells.
function qualityCsv(rows,asOf,n){
 const num=v=>v==null?'':v.toFixed(6)
 const cols=['研判日','截止日','市场环境','方向','原参与提示','研判收盘价','固定失效位','假设入场日','次日开盘价','开盘已越线','所选周期',
 '截至所选周期首次失效日','提前退出','比较方案退出日','比较方案退出价','持有至所选周期(%)','比较方案收益(%)','差额(百分点)']
 const values=[cols.concat([1,2,3,4,5].flatMap(k=>['日期','收盘价','方向','持有收益(%)','持有最大浮亏(%)','失效退出方案收益(%)','失效退出方案最大浮亏(%)'].map(s=>'T+'+k+' '+s)))]
 for(const r of rows){
  const t=r.path[n-1]
  values.push([r.b.date,asOf,marketNames[r.market],marketSide(r.b.dir),r.b.action,r.origin,r.b.stop,r.opened,r.entry,r.gap?'是':'否','T+'+n,
   t.breach,t.early?'是':'否',t.exit.date,t.exit.price,num(t.hold.ret),num(t.exit.ret),num(t.delta),
   ...r.path.flatMap(d=>[d.hold.date,d.hold.price,d.flat?'持平':d.hit?'同向':'反向',num(d.hold.ret),num(d.hold.mae),num(d.exit.ret),num(d.exit.mae)])])
 }
 const quote=v=>'"'+String(v??'').replaceAll('"','""')+'"'
 return '\uFEFF'+values.map(row=>row.map(quote).join(',')).join('\r\n')+'\r\n'
}

// Benchmark the fixed-horizon return on every comparable date, including
// signal days and neutral days. No stop is assigned to a benchmark origin.
function qualityBaseline(raw,cut,state,context){
 if(state==='unknown')return null
 const sums=[0,0,0,0,0]
 let count=0
 for(let i=20;i+5<=cut;i++){
  if(state!=='all'){
   const ctx=context?.(raw,i)
   if(ctx?.date!==raw.data[i][0]||ctx.state!==state)continue
  }
  const bars=qualityWindow(raw.data,i)
  if(!bars)continue
  const entry=bars[0][1]
  count++
  bars.forEach((r,k)=>{sums[k]+=100*(r[2]-entry)/entry})
 }
 return count?{count,means:sums.map(sum=>sum/count)}:null
}
