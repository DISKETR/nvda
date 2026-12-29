// Post-close diagnostics only. The original signal, stop and five-day cohort
// are frozen before any labels or comparison rates are computed.
const marketNames={trend_up:'上涨趋势',trend_down:'下跌趋势',range:'震荡',panic:'恐慌',unknown:'未分类'}
const marketSide=side=>side===1?'偏多':'偏空'
const marketPaths={hits:'期末同向',breached:'期间收盘失效',regained:'曾失效，期末同向',intact:'未失效，期末同向'}

function environmentReview(series,raw,cut,n,context){
 if(![1,3,5].includes(n))throw new RangeError('验证周期无效')
 const {cases,excluded}=horizonReview(series,raw,cut)
 const complete=new Map(cases.complete.map(item=>[item.b.i,item.outcome]))
 const groups={}
 for(const state of Object.keys(marketNames)){
  for(const side of [1,-1]){
   const key=state+'_'+side
   groups[key]={key,state,side,base:{total:0,hits:0},rows:[],hits:[],breached:[],regained:[],intact:[],episodes:new Set()}
  }
 }
 const labels=new Map()
 let known=0,latest,latestKnown
 // Compare with *all* matched starts (including neutral and signal dates).
 // Call the same as-of reader used by the daily page at each origin only.
 for(let i=20;i+5<=cut;i++){
  const b=series[i],o=complete.get(i)
  const windows=(o||evaluateBias(b,cut,raw)).horizons
  if(!windows.every(h=>h.done&&Number.isFinite(h.ret)))continue
  const h=windows.find(h=>h.n===n)
  const ctx=context(raw,i)
  const state=ctx?.date===b.date&&Object.hasOwn(marketNames,ctx.state)?ctx.state:'unknown'
  if(state!=='unknown'){
   for(const side of [1,-1]){
    const base=groups[state+'_'+side].base
    base.total++
    if(h.ret*side>0)base.hits++
   }
  }
  if(!o)continue
  const g=groups[state+'_'+b.dir]
  latest=g.key
  if(state!=='unknown'){
   known++
   latestKnown=g.key
   if(ctx.since)g.episodes.add(ctx.since)
  }
  // A later stop cannot invalidate an earlier checkpoint. An unverified stop
  // is never counted as an intact result.
  const breached=o.breachDate?o.breachDate<=h.date:o.breached
  const same=h.verdict==='同向'
  labels.set(i,{state,since:state==='unknown'?'':ctx.since||'',breached,verdict:h.verdict})
  g.rows.push(b)
  if(same)g.hits.push(b)
  if(breached){
   g.breached.push(b)
   if(same)g.regained.push(b)
  }else if(same&&breached===false)g.intact.push(b)
 }
 return {groups,n,labels,known,total:complete.size,excluded,initial:latestKnown||latest}
}

const marketCache=new WeakMap()
function marketSelection(){
 const raw=synced.raw,series=synced.biases,cut=reviewCut(series),n=S.marketDays||5
 let view=marketCache.get(raw)
 if(!view||view.cut!==cut||view.n!==n){
  const read=(source,i)=>globalThis.NVDAContext?.get(source,i)
  view={cut,...environmentReview(series,raw,cut,n,read)}
  marketCache.set(raw,view)
 }
 const group=view.groups[S.marketGroup]?.rows.length?view.groups[S.marketGroup]:view.groups[view.initial]
 const path=Object.hasOwn(marketPaths,S.marketPath)&&group?.[S.marketPath].length?S.marketPath:''
 const rows=group?group[path||'rows'].slice().reverse():[]
 return {view,group,path,rows}
}
function marketDescription(group){
 return marketNames[group.state]+' · '+marketSide(group.side)
}
function marketHeader({view,group,path}){
 const {n,total,known,excluded}=view
 const tabs=[1,3,5].map(d=>`<button type="button" data-do="marketDays:${d}" aria-pressed="${n===d}" class="${n===d?'on':''}">T+${d}</button>`).join('')
 const cell=g=>{
  const count=g.rows.length,hits=g.hits.length,active=group===g
  if(!count)return '<span class="market-empty" aria-label="无样本">—</span>'
  const pct=reviewRate({hits,total:count})
  return `<button type="button" data-do="marketGroup:${g.key}" class="period-cell" aria-pressed="${active}" aria-label="${marketDescription(g)}，T+${n} 同向 ${hits} 次，共 ${count} 次，其中 ${g.intact.length} 次同向且未失效">
  <strong>${pct}</strong><small>${hits} / ${count}</small><span>其中未失效 ${g.intact.length} 次</span></button>`
 }
 const body=Object.entries(marketNames).map(([state,name])=>`<div class="market-row"><b>${name}</b>${cell(view.groups[state+'_1'])}${cell(view.groups[state+'_-1'])}</div>`).join('')
 const coverage=total?`${total} 条满 5 日，${known} 条已分类`:'暂无满 5 日的方向判断'
 const grid=`<section class="panel market-grid">
 ${title('分环境同向率',coverage,`<div class="seg" aria-label="核对周期">${tabs}</div>`)}
 <div class="market-row market-head"><span>研判日环境</span><b class="up">偏多</b><b class="down">偏空</b></div>
 ${body}
 <small>各周期使用同一批研判日。横线表示暂无满 5 日的样本。${excluded?'另有 '+excluded+' 条未满 5 日。':''}点选数字查看记录。</small>
 </section>`
 const detail=group?marketDetail(group,n,path):'<section class="panel">'+title('暂无可核对样本')+'<small>需要有方向判断，且之后已收满 5 个交易日。</small></section>'
 return `<div class="review-pair market-review">${grid+detail}</div>`
}
function marketDetail(group,n,path){
 const {side,state,rows,hits,base,episodes}=group
 const rate=reviewRate({hits:hits.length,total:rows.length})
 const move=side===1?'上涨':'下跌'
 const sub=rows.length+' 条判断'+(episodes.size?' · 来自 '+episodes.size+' 段行情':'')
 const comparison=base.total?`<div><small>同环境 NVDA ${move}率</small><strong>${reviewRate(base)}</strong><span>${base.hits} / ${base.total}</span></div>`:'<div><small>环境对照</small><strong>—</strong><span>无法分类</span></div>'
 const paths=Object.entries(marketPaths).map(([key,name])=>{
  const count=group[key].length
  return `<button type="button" class="review-path" data-do="marketPath:${key}" aria-pressed="${path===key}" ${count?'':'disabled'}><span>${name}</span><strong>${count}</strong>${arrow}</button>`
 }).join('')
 return `<section class="panel review-paths market-detail">
 ${title(marketDescription(group),sub,more('marketPath:all','查看本组'))}
 <div class="market-compare"><div><small>T+${n} 信号同向率</small><strong>${rate}</strong><span>${hits.length} / ${rows.length}</span></div>${comparison}</div>
 ${paths}
 <small>${state==='unknown'?'环境未确认，单独保留这些判断。':'对照包含该环境下所有满 5 日的起点，含中性和信号日。'}失效核对至 T+${n}，各项可重叠。样本少，窗口重叠，优势尚未证实。</small>
 </section>`
}
function changeMarket(action,v){
 const patch={bi:null,bPage:0,marketPath:''}
 if(action==='marketDays')patch.marketDays=+v
 if(action==='marketGroup')patch.marketGroup=v
 if(action==='marketPath'&&v!==S.marketPath&&Object.hasOwn(marketPaths,v))patch.marketPath=v
 change(patch)
 if(action==='marketPath')$('reviewList')?.scrollIntoView({block:'start'})
}
function marketCsv(items,cut){
 const {view}=marketSelection()
 return biasCsv(items,cut,synced.raw,{
  columns:['研判日市场环境','本段行情起始日','所选周期','所选周期方向验证','截至所选周期收盘失效'],
  values:b=>{
   const label=view.labels.get(b.i)
   return [marketNames[label.state],label.since,'T+'+view.n,label.verdict,
    label.breached===null?'缺数据':label.breached?'已触发':'未触发']
  }
 })
}
