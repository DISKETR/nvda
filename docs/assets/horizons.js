// Read-only views of public history. No result is fed back to the direction model.
const reviewCases={
 complete:'已满 5 日',
 faded:'T+1 同向，T+5 反向',
 reversed:'T+1 反向，T+5 同向',
 breached:'5 日内收盘触发失效',
 regained:'触发失效后，T+5 仍同向',
 intact:'全程未失效，T+5 同向'
}
function reviewCut(series){
 if(S.page!=='journal'||!S.reviewThrough||!usePublic())return series.length-1
 const index=series.findIndex(b=>b.date===S.reviewThrough)
 return index>=20?index:series.length-1
}
function reviewSet(series,cut,filter){
 return horizonReview(series,synced.raw,cut,filter===1?1:filter===2?-1:0)
}
function reviewRate(h){
 return h.total?fmt(100*h.hits/h.total,1)+'%':'—'
}
function reviewGrid(groups,filter,compact=false){
 const mode=!compact&&S.byWindow?'available':'matched'
 const head='<div class="period-row period-head"><span>方向</span><span>T+1</span><span>T+3</span><span>T+5</span></div>'
 const body=groups.map(([key,g])=>{
  const active=filter===key
  const name=['多空合计','偏多','偏空'][key]
  const values=g[mode].map(h=>{
   const pct=h.total?100*h.hits/h.total:0
   const count=h.total?h.hits+' / '+h.total:'暂无样本'
   return `<span class="period-cell"><strong>${reviewRate(h)}</strong>${compact?'':`<i><i style="width:${pct}%"></i></i>`}<small>${count}</small></span>`
  }).join('')
  const caption=`<b class="${['muted','up','down'][key]}">${name}</b>`
  const summary=g[mode].map(h=>'T+'+h.n+' 同向 '+h.hits+' 次，共 '+h.total+' 次').join('，')
  const command=compact?'verifySide:'+key:'reviewSide:'+key
  return `<button type="button" class="period-row${active?' selected':''}" aria-label="查看${name}记录，${summary}" ${compact?'':'aria-pressed="'+active+'"'} data-do="${command}">${caption+values}</button>`
 }).join('')
 return `<div class="period-grid">${head+body}</div>`
}
function dailyReview(b){
 const groups=[1,2].map(k=>[k,reviewSet(synced.biases,b.i,k)])
 const filter=b.dir===1?1:b.dir===-1?2:0
 const link=more('verifySide',filter?'核查'+b.name+'记录':'逐日核查')
 return `<div class="b-past period-mini"><div><b>历史同向率</b>${link}</div>
 ${reviewGrid(groups,filter,true)}
 <small>只比较截至所选日已满 5 日的同一批判断。窗口有重叠。</small></div>`
}
function publicReview(cut,filter){
 const series=synced.biases
 const groups=[1,2,0].map(k=>[k,reviewSet(series,cut,k)])
 const key=filter===1||filter===2?filter:0
 const current=groups.find(([k])=>k===key)[1]
 const base=current.cases.complete.length
 const label=['多空合计','偏多','偏空'][key]
 const mode=['同批起点','各自到期'].map((name,i)=>{
  const active=!!i===!!S.byWindow
  return `<button type="button" data-do="reviewMode:${i}" aria-pressed="${active}" class="${active?'on':''}">${name}</button>`
 }).join('')
 const desc=S.byWindow?'每列使用该周期已到期的记录，起点可能不同。':'三列使用相同的研判日，仅纳入已满 5 日的判断。'
 const cases=Object.keys(reviewCases).slice(1).map(k=>{
  const n=current.cases[k].length
  return `<button type="button" class="review-path" data-do="reviewCase:${k}" aria-pressed="${S.casePick===k}" ${n?'':'disabled'}><span>${reviewCases[k]}</span><strong>${n}</strong>${arrow}</button>`
 }).join('')
 const complete=base?more('reviewCase:complete',S.casePick==='complete'?'取消筛选':'查看 '+base+' 条'):''
 const levels=base?`<details class="review-levels"><summary>按失效位查看${ic('chevron-down',14)}</summary>
 ${table(['固定失效位','样本','曾失效','失效后同向'],current.levels.map(r=>[esc(r.level),r.count,r.breached,r.regained]))}
 <small>只核对收盘。触及失效位或仅盘中越线不计入失效。</small></details>`:''
 const ref=groups[2][1].matched[2]
 const exclusion=current.excluded?'另有 '+current.excluded+' 条尚未满 5 日。':''
 return `<div class="review-pair">
 <section class="panel review-horizons">
 ${title('分周期同向率','',`<div class="seg" aria-label="统计口径">${mode}</div>`)}
 ${reviewGrid(groups,filter)}
 <small>${desc}点选方向查看对应记录。${ref.total?'合计 '+ref.total+' 个五日起点，其中 '+ref.up+' 次股价上涨。':''}</small>
 </section>
 <section class="panel review-paths">
 ${title('五日复盘',label+' · 已满 5 日',complete)}
 ${cases}${levels}
 <small>${exclusion}各项可能重叠，失效后仍按原方向核对期末涨跌。</small>
 </section></div>`
}
function breachNote(b,o){
 if(!o.breached)return ''
 const i=synced.raw.data.findIndex(r=>r[0]===o.breachDate)
 if(i<=b.i||i>b.i+o.observed)return ''
 const c=synced.raw.data[i][2]
 const edge=b.dir>0?'跌破':'升破'
 const end=o.horizons[2]
 const after=end.done?'T+5 '+end.verdict+'。':'T+5 尚未到期。'
 return `<p class="breach-note">T+${i-b.i}（${bTick(o.breachDate)}）收盘 ${bMoney(c)}，首次${edge}固定失效位 ${bMoney(b.stop)}（${b.prevRange}）。${after}</p>`
}
function selectReview(filter,casePick=''){
 const rows=journalRows(seriesForPage(),filter,casePick)
 change({bFilter:filter,casePick,bPage:0,bi:rows[0]?.i})
 if(casePick)$('reviewList')?.scrollIntoView({block:'start'})
}
