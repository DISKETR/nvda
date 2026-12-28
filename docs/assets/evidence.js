// The original desk owns all UI. The two inputs are descriptive, not votes.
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
