// Keep public explanations tied to the selected close, even during historical review.
function publicChange(b){
 const p=synced.biases[b.i-1]
 if(!p||p.i<20)return '首个可比交易日'
 if(p.name!==b.name)return '前一日'+p.name+' → 当日'+b.name
 const lead='维持'+b.name
 if(b.dir&&p.stop!==b.stop)return lead+' · 失效位 $'+fmt(p.stop)+' → $'+fmt(b.stop)
 if(p.action!==b.action)return lead+' · 确认条件有变化'
 return lead
}
function volumeRatio(b){
 // Don't round a value below the threshold up to 1.00.
 return b.ratio<1&&b.ratio>=.995?'略低于 1×':fmt(b.ratio)+'×'
}
function publicCondition(b){
 if(!b.action.startsWith('等待放量'))return b.reason
 const edge=b.dir>0?'高于 $'+fmt(b.upper):'低于 $'+fmt(b.lower)
 return '收盘'+edge+'，量比需达到 1×，当日为 '+volumeRatio(b)+'。'
}
function publicEvidence(b){
 const trend=b.trend>0?'多头排列':b.trend<0?'空头排列':'未形成趋势'
 const relative=b.rel>0?'跑赢两项':b.rel<0?'跑输两项':'表现不一'
 const market=b.env>0?'两项上涨':b.env<0?'两项下跌':'方向不一致'
 const rows=[
  ['均线趋势',trend,dailyTone(b.trend),'收盘 '+bMoney(b.c)+'　MA5 '+bMoney(b.ma5)+'　MA20 '+bMoney(b.ma20)],
  ['当日强弱',relative,dailyTone(b.rel),'相对费半 '+signed(b.exSOX)+'，相对纳指 '+signed(b.exIX)+' 个百分点'],
  ['指数近 5 日',market,dailyTone(b.env),'费半 '+signedRate(b.s5)+'　纳指 '+signedRate(b.x5)+(b.raw&&b.env===-b.raw?'，两项均逆向，转为中性':'')],
  ['成交量',b.ratio>=1?'达到均量':'低于均量',b.ratio>=1?'teal':'gold','量比 '+volumeRatio(b)+'　当日 '+fmt(b.vol/1e4,0)+' 万股，前 20 日均量 '+fmt(b.vol/b.ratio/1e4,0)+' 万股']
 ]
 return `<section class="panel close-inputs">${title('研判依据',b.date+' · 美东收盘',more('go:proof','数据来源'))}
 ${rows.map(([name,status,tone,values])=>`<div class="input-row"><b>${name}</b>${label(status,tone)}<p>${values}</p></div>`).join('')}
 <small>趋势和当日强弱决定候选方向，指数近 5 日表现用于筛选。成交量用于确认突破。新闻与财报单独展示，不参与这次判断。</small></section>`
}
function publicRules(){
 return `<div class="prose ruletext"><p>用同一交易日的 NVDA、费城半导体指数和纳斯达克综合指数收盘数据，评估此后 1–5 个交易日。盘中报价、新闻和财报不参与计算。</p>
 <h4>方向怎么定？</h4><p>收盘价高于 MA5，MA5 高于 MA20，且当天上涨并跑赢两项指数，才形成偏多候选。偏空要求全部反向。若两项指数近 5 日都与候选方向相反，或条件不齐，结果为中性。</p>
 <h4>为什么方向明确仍需等待？</h4><p>先检查收盘相对开盘是否逆向，再比较区间边界和失效位距收盘的远近。突破需要收盘越过此前 20 个交易日的最高或最低价，且成交量至少达到此前 20 日均量。等待时列出的下一处参考边界包含当日行情。</p>
 <h4>如何检查失效？</h4><p>突破时以此前 20 日区间边界为准，其余取研判日 MA5。此后 5 个交易日，偏多看收盘是否严格跌破，偏空看收盘是否严格升破。每日判断单独记录，后续新值不会修改旧记录。</p>
 <h4>历史验证怎么看？</h4><p>将研判日收盘与第 1、3、5 个交易日的收盘分别比较。已到期的偏多、偏空记录进入统计，持平不计为同向。同批起点只比较已满 5 日的记录。各自到期按每个周期分别统计。期间失效另记，首次收盘越线后仍跟踪至第 5 日。样本窗口可能重叠，结果不代表交易收益。</p></div>`
}

function closeEvidence(b){
 return b && globalThis.NVDAContext?.get(synced?.raw,b.i)
}
function strongValue(v){
 const n=Math.abs(v)<.00005?0:v*100
 return '<span class="'+dir(n)+'">'+signed(n)+'</span>'
}
function compareLine(view){
 const w=view?.windows[5]
 if(!w)return ''
 const mixed=w.stockExcess*w.vsIndex<0
 const text=(view.market?'大盘'+view.market+'。':'')+'近 5 日'+NVDAContext.lead(w)+'。'
 return btn('marketCompare:5',label(mixed?'分歧':'对照',mixed?'gold':'violet')+'<span>'+esc(text)+'</span>'+arrow,'b-line context-line')
}
function contextCards(b){
 const v=closeEvidence(b),w=v?.windows[5]
 if(!w)return null
 return [
  ['市场环境','chart-no-axes-combined','blue','纳斯达克综合指数',v.market||'样本不足',v.market?'持续 '+v.days+' 日':'',
    '费半 5 日 '+rateText(w.sox*100),b.date,'marketCompare:5'],
  ['相对强弱','chart-candlestick','violet','近 5 日 · 对费半',strongValue(w.stockExcess),'个百分点',
    '对纳指 '+strongValue(w.vsIndex)+' 个百分点',b.date,'marketCompare:5']
 ]
}
function openComparison(days=5,restore=false){
 const b=liveLast(),v=closeEvidence(b),w=v?.windows[days]
 if(!w||!NVDAContext.periods.includes(days))return
 if(!restore){hideModal();modal='marketCompare'}
 const controls=NVDAContext.periods.map(n=>`<button type="button" data-do="marketCompare:${n}" aria-pressed="${days===n}" class="${days===n?'on':''}" ${v.windows[n]?'':'disabled'}>${n} 日</button>`).join('')
 const rows=[['NVDA','teal',w.nvda],['费半 SOX','blue',w.sox],['纳指 IXIC','violet',w.ixic]]
 const max=Math.max(...rows.map(r=>Math.abs(r[2])),.0001)
 const group=rows.map(([name,tone,value])=>{
  const size=Math.abs(value)/max*49
  const start=value<0?50-size:50
  return `<div class="compare-bar"><b>${name}</b><div class="compare-scale"><i class="${tone}" style="width:${size}%;left:${start}%"></i></div><strong>${rateText(value*100)}</strong></div>`
 }).join('')
 const footer=`<div class="compare-meta">${v.market?label(v.market+' · '+v.days+' 日','blue'):''}<span>${esc(v.explanation||'连续行情不足，暂不判断市场环境。')}</span></div>`
 const dialog=$('dialog')
 dialog.innerHTML=title('市场与个股',w.from+' 至 '+v.date+' · 美东收盘',ib('close','x','关闭'))+
  `<div class="compare-body"><div class="twocol"><h3>${esc(NVDAContext.lead(w))}</h3><div class="seg" aria-label="比较周期">${controls}</div></div>
  <div class="compare-chart" aria-label="同期涨跌幅">${group}</div>
  <div class="relative-pair">${[['费半',w.stockExcess],['纳指',w.vsIndex]].map(([k,n])=>`<div><small>相对${k}</small><b>${strongValue(n)} <small>个百分点</small></b></div>`).join('')}</div>
  <p class="context-caveat">${esc(NVDAContext.caveat(v,days))}</p>
  ${footer}
  <div class="compare-next"><small>用于解释背景，不改变收盘方向。${expired()?'仅供历史回看。':''}</small>${more('comparePlot:'+days,'查看同区间走势')}</div></div>`
 if(!restore)dialog.showModal()
 icons()
 if(restore)dialog.querySelector('[aria-pressed=true]')?.focus({preventScroll:true})
}
function relativePlot(b,v){
 const days=S.compareDays??5,w=v?.windows[days]
 if(!w)return null
 const start=b.i-days,src=synced.raw,xx=src.data.slice(start,b.i+1).map(row=>row[0])
 const series=[['NVDA','NVDA','teal'],['费半','SOX','blue'],['纳指','IXIC','violet']]
 const path=series.map(([n,k,tone])=>[n,src.peers[k].slice(start,b.i+1).map(price=>+deltaPct(price,src.peers[k][start]).toFixed(2)),tone])
 const segs=NVDAContext.periods.map(n=>`<button type="button" data-do="compareDays:${n}" class="${n===days?'on':''}" aria-pressed="${n===days}" ${v.windows[n]?'':'disabled'}>${n} 日</button>`).join('')
 return `<section id="relativePlot" class="panel bplot compare-plot">
 ${title('相对强弱',w.from+' 至 '+v.date,'<div class="seg">'+segs+'</div>')}
 <div class="bphead"><strong>${esc(NVDAContext.lead(w))}</strong><small>累计涨跌</small></div>
 <div class="row">${sw('teal','NVDA　'+signedRate(w.nvda*100))+sw('blue','费半　'+signedRate(w.sox*100))+sw('violet','纳指　'+signedRate(w.ixic*100))}</div>
 ${dataChart('biaschart',xx,path,'%',198)}
 <div class="compare-deltas"><span>对费半 ${strongValue(w.stockExcess)} 个百分点</span><span>对纳指 ${strongValue(w.vsIndex)} 个百分点</span></div>
 <p class="context-caveat">${esc(NVDAContext.caveat(v,days))}</p>
 </section>`
}
