// Loaded only by the public desk. Chart, comparison and ledger share one cutoff.
const qualityCache=new WeakMap()
const qualityFilters={all:'全部记录',early:'提前退出',better:'提前退出改善',worse:'提前退出恶化',gap:'开盘已越线',lost:'同向但亏损',slip:'较上一日收益下降',fade:'上一日盈利，本日亏损'}
const qPct=v=>v==null?'—':(v>0?'+':'')+fmt(v)+'%'
const qRate=v=>v==null?'—':fmt(v,1)+'%'
const qColor=v=>v==null||Math.abs(v)<.005?'':dailyTone(v)
const qValue=v=>`<span class="${qColor(v)}">${qPct(v)}</span>`
const qDiff=v=>v==null?'—':(v>0?'+':'')+fmt(v)
const qSide=s=>`<span class="q-side ${dailyTone(s)}"><i></i>${marketSide(s)}</span>`
function qualitySelection(){
 const series=synced.biases,raw=synced.raw,cut=reviewCut(series)
 const read=(src,i)=>globalThis.NVDAContext?.get(src,i)
 let data=qualityCache.get(raw)
 if(!data||data.cut!==cut){
  data={cut,...qualityCohort(series,raw,cut,read),bases:new Map()}
  qualityCache.set(raw,data)
 }
 const state=Object.hasOwn(marketNames,S.qMarket)?S.qMarket:'all'
 const n=[1,2,3,4,5].includes(S.qDay)?S.qDay:5
 const rows=data.rows.filter(r=>state==='all'||state===r.market)
 if(!data.bases.has(state))data.bases.set(state,qualityBaseline(raw,cut,state,read))
 const baseline=data.bases.get(state)
 const lines=[1,-1].map(side=>qualitySeries(rows,side))
 const items=rows.filter(r=>{
  if(S.qSide&&S.qSide!==r.b.dir)return false
  const d=r.path[n-1]
  switch(S.qFilter){
   case 'early':return d.early
   case 'better':return d.delta>0
   case 'worse':return d.delta<0
   case 'gap':return r.gap
   case 'lost':return d.hit&&d.hold.ret<0
   case 'slip':return n>1&&r.path[n-2].hold.ret>d.hold.ret
   case 'fade':return n>1&&r.path[n-2].hold.ret>0&&d.hold.ret<0
   default:return true
  }
 }).reverse()
 return {data,state,rows,items,n,lines,baseline}
}
function qualityMarkets(q){
 const options=Object.entries({all:'全部环境',...marketNames}).map(([key,name])=>{
  const total=key==='all'?q.data.rows.length:q.data.rows.filter(r=>r.market===key).length
  return `<option value="${key}" ${key===q.state?'selected':''}>${name} · ${total} 条</option>`
 }).join('')
 return `<label class="q-market"><small>研判日环境</small><select data-c="qMarket" aria-label="研判日环境">${options}</select></label>`
}
function qualityButtons(key,options,active,name){
 return `<div class="seg" role="group" aria-label="${name}">${options.map(([value,caption])=>
  `<button type="button" data-do="${key}:${value}" class="${active===value?'on':''}" aria-pressed="${active===value}">${caption}</button>`).join('')}</div>`
}
function qualityInsight(rows,lines,n,returns){
 const slip=returns&&n>1
 const caption=slip?'较 T+'+(n-1)+' 收益下降':'同向但模拟亏损'
 const counts=lines.map(l=>rows.filter(r=>{
  const d=r.path[n-1]
  return r.b.dir===l.side&&(slip?r.path[n-2].hold.ret>d.hold.ret:d.hit&&d.hold.ret<0)
 }).length)
 const stats=lines.map((l,k)=>l.total?`<span>${marketSide(l.side)} <b>${counts[k]}/${l.total}</b></span>`:'').join('')
 return `<button type="button" class="q-insight" data-do="qInspect:${slip?'slip':'lost'}" ${counts.some(Boolean)?'':'disabled'}><span>${caption}</span>${stats}${arrow}</button>`
}
function qualityChart({rows,lines,n}){
 const returns=S.qMetric!=='direction'
 const values=lines.map(line=>line.points.map(t=>returns?t.hold.mean:t.hitRate))
 const present=values.flat().filter(Number.isFinite)
 const ref=returns?0:50
 const lo=Math.min(ref,...present),hi=Math.max(ref,...present)
 const step=(returns?[.1,.2,.5,1,2,2.5,5,10,15,20,25,50,100]:[5,10,25])
  .find(v=>Math.ceil((ref-lo)/v)+Math.ceil((hi-ref)/v)<=5)||Math.ceil((hi-lo)/4)
 const min=ref-Math.max(1,Math.ceil((ref-lo)/step))*step
 const max=ref+Math.max(1,Math.ceil((hi-ref)/step))*step
 const y=v=>100*(max-v)/(max-min)
 const format=v=>returns?qPct(v):qRate(v)
 const ticks=Array.from({length:Math.round((max-min)/step)+1},(_,i)=>{
  const v=+(min+step*i).toFixed(3)
  return `<div class="q-gridline ${v===ref?'q-reference':''}" style="top:${y(v)}%"><span>${v}%</span></div>`
 }).join('')
 const paths=values.map((a,k)=>a[0]==null?'':`<polyline class="${dailyTone(lines[k].side)}" points="${a.map((v,j)=>(10+j*20)+','+y(v)).join(' ')}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`).join('')
 const columns=lines[0].points.map((_,j)=>{
  const marks=values.map((a,k)=>{
   const v=a[j],other=values[1-k][j]
   if(v==null)return ''
   const below=other==null?y(v)>50:v<other||v===other&&k===1
   return `<span class="q-dot ${dailyTone(lines[k].side)} ${below?'below':''}" style="top:${y(v)}%"><b>${format(v)}</b></span>`
  }).join('')
  const desc=lines.map((l,k)=>marketSide(l.side)+' '+format(values[k][j])).join('，')
  return `<button type="button" aria-label="T+${j+1}，${desc}" data-do="qDay:${j+1}" aria-pressed="${j+1===n}">${marks}<span class="q-tick">T+${j+1}</span></button>`
 }).join('')
 const tabs=qualityButtons('qMetric',[['return','平均收益'],['direction','同向率']],returns?'return':'direction','曲线指标')
 const legend=lines.map(l=>`<span>${qSide(l.side)} <small>${l.total} 条</small></span>`).join('')
 const note=returns?'按次日开盘至各日收盘计算。':'相对研判日收盘判断涨跌，持平不计同向。'
 return `<section class="panel q-curve">
 ${title('信号有效期','',tabs)}
 <div class="q-legend">${legend}<small>点选下方周期</small></div>
 <div class="q-area"><div class="q-plot">${ticks}<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${paths}</svg><div class="q-columns">${columns}</div></div></div>
 ${qualityInsight(rows,lines,n,returns)}
 <small class="q-caption">${note}各周期均用同一批满 5 日的信号。</small>
 </section>`
}
function qualitySummary({lines,n,state,baseline}){
 const t=lines.map(l=>l.points[n-1])
 const row=(name,get,cls='')=>`<div class="q-stat ${cls}"><span>${name}</span>${t.map((p,k)=>`<strong>${p.total?get(p.hold,p,k):'—'}</strong>`).join('')}</div>`
 const ref=baseline?row(`${state==='all'?'同期':'同环境'}对照 <small>${baseline.count} 日</small>`,(_,p,k)=>qPct(lines[k].side*baseline.means[n-1]),'q-base'):''
 return `<section class="panel q-stats" aria-live="polite">
 ${title('盈亏质量 '+label('T+'+n,'teal'),'','<small>持有至收盘</small>')}
 <div class="q-stat q-head"><span>次日开盘入场</span>${lines.map(l=>qSide(l.side)).join('')}</div>
 ${row('平均收益',a=>qValue(a.mean),'q-primary')}
 ${ref}
 ${row('收益中位数',a=>qValue(a.median))}
 ${row('同向率',(_,p)=>`<small>${p.hits}/${p.total}</small> ${qRate(p.hitRate)}`)}
 ${row('盈利比例',(a,p)=>`<small>${a.wins}/${p.total}</small> ${qRate(a.winRate)}`)}
 ${row('平均盈利',a=>qPct(a.win))}
 ${row('平均亏损',a=>qPct(a.loss))}
 ${row('盈亏比',a=>a.ratio==null?'—':fmt(a.ratio)+' 倍')}
 ${row('平均最大浮亏',a=>qPct(a.mae))}
 ${row('最深浮亏',a=>qPct(a.worst))}
 </section>`
}
function qualityExits({lines,n}){
 const compare=lines.map(l=>{
  const p=l.points[n-1],same=p.early-p.better-p.worse
  const segments=[[p.better,'up'],[same,'muted'],[p.worse,'down']].map(([count,cls])=>count?`<i class="${cls}" style="width:${100*count/p.early}%"></i>`:'').join('')
  const dist=p.early?`<span class="q-distribution"><span>改善 ${p.better}${same?'　持平 '+same:''}　恶化 ${p.worse}</span><b>${segments}</b></span>`:'<span class="muted">暂无提前退出</span>'
  const count=p.total?'提前 '+p.early+' / '+p.total:'无样本'
  return `<button type="button" class="q-exit-row" data-do="qEarly:${l.side}" ${p.early?'':'disabled'} aria-label="${marketSide(l.side)}，查看 ${p.early} 条提前退出记录">
  <span>${qSide(l.side)}<small>${count}</small></span>
  <span>${qValue(p.hold.mean)}</span><span>${qValue(p.exit.mean)}</span>
  <strong class="${qColor(p.diff)}">${qDiff(p.diff)}<small>${p.diff==null?'':' 个百分点'}</small></strong>
  <span class="q-mae">${p.total?qPct(p.hold.mae)+' → '+qPct(p.exit.mae):'—'}</span>
  ${dist}${arrow}</button>`
 }).join('')
 return `<section class="panel q-exits">
 ${title('失效后退出 '+label('T+'+n,'teal'),'收盘越过原失效位，次日开盘退出。两种方案都按整组计算均值。')}
 <div class="q-exit-row q-exit-head"><span>方向</span><span>持有到期</span><span>失效退出</span><span>平均收益差</span><span class="q-mae">平均最大浮亏</span><span>提前退出的结果</span></div>
 ${compare}
 </section>`
}

function qualityLedgerRow(r,n){
 const d=r.path[n-1]
 const verdict=t=>t.flat?'持平':t.hit?'同向':'反向'
 const when=d.breach?d.breach+' 收盘失效':'截至 T+'+n+' 未失效'
 const how=d.early?d.exit.date+' 开盘退出 '+bMoney(d.exit.price):d.hold.date+' 到期收盘 '+bMoney(d.hold.price)
 return `<details class="q-record">
 <summary class="q-record-grid">
 <b>${r.b.date}</b>${biasTag(marketSide(r.b.dir))}<span class="q-wide">${marketNames[r.market]}</span>
 <span class="q-wide">${bMoney(r.entry)}</span><span class="q-wide">${verdict(d)}</span>
 ${qValue(d.hold.ret)}${qValue(d.exit.ret)}<span class="${qColor(d.delta)} q-wide">${d.early?qDiff(d.delta):'—'}</span>${ic('chevron-down',15)}
 </summary>
 <div class="q-row-info">
 <div class="twocol"><b>${marketNames[r.market]} · ${esc(r.b.action)}</b>${more('qBasis:'+r.b.i,'回看当日依据')}</div>
 <p>研判收盘 ${bMoney(r.origin)}　固定失效位 ${bMoney(r.b.stop)}　${r.opened} 开盘入场 ${bMoney(r.entry)} ${r.gap?label('开盘已越线','gold'):''}</p>
 <p>${when}　·　${how}</p>
 <div class="q-daily"><span>周期</span><span>收盘</span><span>方向</span><span>持有收益</span><span>最大浮亏</span></div>
 ${r.path.map(t=>`<div class="q-daily ${n===t.n?'q-current':''}"><b>T+${t.n}</b><span>${bMoney(t.hold.price)}</span><span>${verdict(t)}</span>${qValue(t.hold.ret)}<span>${qPct(t.hold.mae)}</span></div>`).join('')}
 </div></details>`
}
function qualityLedger({items,n}){
 const page=Math.max(0,Math.min(S.qPage||0,Math.ceil(items.length/10)-1))
 const tabs=qualityButtons('qSide',[[0,'全部'],[1,'偏多'],[-1,'偏空']],S.qSide||0,'明细方向')
 const options=Object.entries(qualityFilters).filter(([key])=>n>1||!['fade','slip'].includes(key)).map(([key,caption])=>`<option value="${key}" ${S.qFilter===key?'selected':''}>${caption}</option>`).join('')
 const filter=`<div class="q-filters">${tabs}<select data-c="qFilter" aria-label="明细筛选">${options}</select></div>`
 const pager=items.length>10?`<div class="footnote"><button type="button" data-do="qPage:${page-1}" class="more" ${page?'':'disabled'}>上一页</button><small>${page+1} / ${Math.ceil(items.length/10)}</small><button type="button" data-do="qPage:${page+1}" class="more" ${(page+1)*10<items.length?'':'disabled'}>下一页</button></div>`:''
 return `<section class="panel q-ledger" id="qLedger">${title('逐笔核对 · '+items.length+' 条','T+'+n+' · 展开查看每天的价格与盈亏',filter)}
 ${items.length?`<div class="q-record-grid q-record-head"><span>研判日</span><span>方向</span><span class="q-wide">市场环境</span><span class="q-wide">入场开盘价</span><span class="q-wide">方向验证</span><span>持有到期</span><span>失效退出</span><span class="q-wide">差额 (百分点)</span></div>
 ${items.slice(page*10,page*10+10).map(r=>qualityLedgerRow(r,n)).join('')}${pager}`:
 empty('没有符合筛选条件的记录','明细筛选仅作用于本列表和导出文件。',btn('qReset','重置明细筛选','btn'))}
 </section>`
}
function qualityRules(q){
 const gap=q.rows.filter(r=>r.gap).length
 return `<details class="q-rules panel"><summary>${ic('book-open',16)} 计算口径与样本限制 ${ic('chevron-down',15)}</summary>
 <p><b>同一批起点</b>　研判日收盘决定多空、市场环境和固定失效位。使用当前公开日线回看，排除最初 20 个预热日。全部环境共 ${q.data.rows.length} 条完整路径，另有 ${q.data.excluded} 条未走满 5 日、${q.data.incomplete} 条缺少有效价格或失效位。本组 ${gap} 条在次日开盘时已越过原失效位，仍按统一假设计算。</p>
 <p><b>方向与收益</b>　同向率按相对研判收盘的涨跌核对。模拟盈亏按次日开盘等额入场，多头收益为价差除以开盘价，空头取反。盈利比例以全部样本为分母，持平不计盈利。盈亏比为平均盈利除以平均亏损绝对值，缺一项时显示横线。</p>
 <p><b>对照与风险</b>　对照为同一范围内所有可比日期均按该方向入场的平均收益，含中性日和信号日，未分类组不计算对照。最大浮亏取入场以来相对开盘价最不利的盘中偏移，多头看最低价，空头看最高价。最深浮亏是全组最差的一笔。</p>
 <p><b>退出时间</b>　偏多收盘严格跌破、偏空收盘严格升破原失效位后，下一交易日开盘退出。只触及或盘中越线不算。到期日才失效仍用当日收盘。提前退出的浮亏包含退出开盘跳空，排除之后的高低价。</p>
 <p>每条信号独立计算，时间窗口可能重叠。未验证参与条件，未计分红、手续费、滑点、借券成本或资金约束。样本外表现未知。明细筛选影响导出，导出保留完整五日路径及所选周期。</p>
 </details>`
}
function qualityPage(){
 const q=qualitySelection()
 const head=dailyHeader(q)
 if(!q.rows.length)return head+`<section class="panel">${empty('暂无完整的五日样本','需有方向判断、固定失效位和随后五个交易日的开高低收。',q.state!=='all'?btn('qAll','全部环境','btn'):btn('btab:1','查看逐日验证','btn'))}</section>`+qualityRules(q)
 return head+`<div class="q-pair">${qualityChart(q)}${qualitySummary(q)}</div>${qualityExits(q)}${qualityLedger(q)}${qualityRules(q)}`
}
function qualityCommand(a,v){
 const reset={qPage:0,qFilter:'all',qSide:0}
 switch(a){
 case 'qMetric':change({qMetric:v});break
 case 'qDay':change({qDay:+v,qPage:0,qFilter:+v===1&&['slip','fade'].includes(S.qFilter)?'all':S.qFilter});break
 case 'qSide':change({qSide:+v,qPage:0});break
 case 'qMarket':case 'qAll':change({...reset,qMarket:v||'all'});break
 case 'qFilter':change({qFilter:v,qPage:0});break
 case 'qReset':change(reset);break
 case 'qPage':change({qPage:+v});break
 case 'qInspect':change({...reset,qFilter:v});break
 case 'qEarly':change({qFilter:'early',qSide:+v,qPage:0});break
 case 'qBasis':go('daily',0,{bi:+v});return
 }
 if(a==='qEarly'||a==='qPage'||a==='qInspect')$('qLedger')?.scrollIntoView({block:'start'})
 if(a==='qDay'||a==='qMetric'||a==='qSide')document.querySelector(`[data-do="${a}:${v}"]`)?.focus({preventScroll:true})
}
