const eventIndex=e=>dates.findIndex(d=>d>=e.date),closeIndex=e=>{let i=eventIndex(e);return dates[i]===e.date&&(!e.time||e.time==='盘后'||e.time>='16:00')?i:i-1}
function reaction(e){
 let i=closeIndex(e),p=closes[i],x=closes[i+1],j=closes[i+5],t=dates[i]
 return `<section class="panel">${title('市场价格反应','日线 · 常规交易时段 · 未复权',more('jump:'+e.id,'查看 K 线'))}
 ${table(['基准收盘','下一交易日','后 5 个交易日'],[[t.slice(5)+' · $'+fmt(p),x?`<b class="${dir(x-p)}">${pct(x,p)}</b>`:'未到期',j?`<b class="${dir(j-p)}">${pct(j,p)}</b>`:'未到期']])}
 <small>${!e.time?'来源仅标注日期，保守选用当日或此前最近收盘作基准。':e.id==='t'?'收盘观察后尚无下一交易日数据。':'以公开时点前最近一次收盘为基准。'} 同期消息可能重叠，价格变化不代表因果关系。</small></section>`
}
function smallEventChart(e){
 let i=eventIndex(e),st=i-12,end=Math.min(i+8,241),data=closes.slice(st,end)
 return `<section class="panel">${title('事件前后收盘价','美元 · 竖线对应披露日或其后首个交易日',label(e.date.slice(5),'teal'))}${chartBox('window',180,()=>({opt:{grid:{left:8,right:6,top:12,bottom:6,containLabel:true},xAxis:xbase(dates.slice(st,end).map(d=>d.slice(5))),yAxis:ybase(),series:[{name:'NVDA',type:'line',data,itemStyle:{color:css('teal')},symbolSize:5,areaStyle:{color:fill(css('teal'))},markLine:{symbol:'none',lineStyle:{color:css('gold')},label:{show:false},data:[{xAxis:i-st}]}}]},click:p=>{$('pointwindow').textContent=dates[st+p.dataIndex]+'　$'+fmt(data[p.dataIndex])}}))}</section>`
}
function post(e){
 return ({h:'05/28 更新 · 确认实际计提 45 亿美元，低于此前约 55 亿美元的预估上限。许可影响仍在持续。',q:'05/29 更新 · 披露后首日收涨 3.25%。盈利能力是否恢复，仍需 Q2 报表验证。',p:'05/28 更新 · 实际营收 440.62 亿美元，高于指引上限 438.6 亿美元。GAAP 毛利率低于当时的指引。',b:'05/28 更新 · 管理层披露 Blackwell 产品结构。尚无法拆出 Ultra 单独贡献。'})[e.id]||'截至 05/29，样本内暂无足够的后续披露可验证这一判断。'
}
function sources(e,frozen=false){
 return `<section class="panel docs">${title('消息来源与原始证据',e.id==='q'?'同一财报公告按一件事处理。时间以文件或媒体披露为准。':e.type)}
 ${[[e.url,e.src+' · '+e.type],...(frozen?[]:e.more)].map(([u,n])=>`<a class="doc" href="${u}" target="_blank" rel="noopener">${ic('file-text',17)}<span>${n}<small>${new URL(u).hostname}</small></span>${ic('arrow-up-right',16)}</a>`).join('')}</section>`
}
function eventBody(e){
 let sim=EVENTS.filter(x=>x.date<e.date&&x.dims.some(d=>e.dims.includes(d))).sort((a,b)=>+['p','h'].includes(b.id)-+['p','h'].includes(a.id)).slice(0,3)
 return head(e.title,e.type+' · '+e.src+'　|　'+e.date+' '+(e.time?e.time+' ET':'未提供时刻'),btn('replay:'+e.id,ic('history')+'回到披露时点','btn'))+
 `<div class="research"><div class="stack"><section class="panel prose"><div class="row">${tag(e.level+'重要性')+tag(e.status)+tag(e.tone)+label(e.horizon,'blue')}</div>
 <div class="times"><div><small>发生时间 / 统计期</small><b>${e.occur}</b></div><div><small>披露时间${e.id==='q'||e.id==='h'?' · SEC 受理':''}</small><b>${e.date} ${e.time?e.time+' ET':'仅日期'}</b></div></div>
 <h4>原始事实</h4><p>${e.fact}</p><h4>研究解读 · ${e.tone}</h4><p>${e.read}</p><h4>下一次核查</h4><p>${e.next}</p>
 <div class="hint">${post(e)}</div></section>${reaction(e)}${smallEventChart(e)}</div>
 <div class="stack">${sources(e)}
 <section class="panel">${title('受影响的研究维度','同一事件跨维度引用，只计一次。')}
 ${e.dims.map(i=>btn('go:dim:'+i,`<span class="${COLOR[group(i)]}">${ic(GLYPH[group(i)],16)}</span>${DIM[i]}<small class="end">${CATS[group(i)]}</small>${arrow}`,'linebtn')).join('')}</section>
 <section class="panel">${title('历史相似事件','较早披露且研究维度重合')}${sim.length?feed(sim):empty('没有更早的可比事件','历史记录范围有限')}</section></div></div>`
}
function replay(e){
 const i=closeIndex(e),sample=closes.slice(i-19,i+1)
 return `<div class="replayTop">${btn('back',ic('arrow-left')+'退出回放','btn')}${label('披露时点回放','gold')} <strong>${e.date}　${e.time||'仅日期'}</strong></div><div class="stack playback">${head(e.title,e.src+' · NVDA　/　仅展示该条原始披露和当时可见的收盘记录')}
 <section class="panel prose"><h4>当时已知</h4><p>${e.fact}</p><p>本视图不使用后续报道、修订数据或事后表现。外部链接可能包含网站后续更新。</p></section>
 <section class="panel">${title('此前 20 个交易日','截止 '+dates[i]+' 收盘 · USD',label('$'+fmt(closes[i]),'teal'))+dataChart('past',dates.slice(i-19,i+1),[['收盘',sample,'teal','area']],'',240)}</section>${sources(e,true)}</div>`
}
function dayEvidence(d){
 let e=daysFor(d).find(e=>e.id===S.pickedEvent)||daysFor(d)[0];if(!e)return `<section class="panel">${title('图上事件')}${empty('所选交易日没有标记','可点击财报、政策或产品标记')}${feed(EVENTS.filter(e=>['q','h','s'].includes(e.id)))}</section>`
 return `<section class="panel prose">${title('事件与验证','',tag(e.tone))}<h3>${e.title}</h3><small>${e.date}　${e.time} · ${e.src}</small><h4>研究判断</h4><p>${e.read}</p><h4>后续验证</h4><p>${post(e)}</p><div class="footnote">${link(e.url,'原始证据')+more('go:event:'+e.id,'事件详情')}</div></section>
 <section class="panel">${title('标记索引','',more('go:history'))}<div class="row">${EVENTS.filter(e=>['q','h','b','s','m','n'].includes(e.id)).map(x=>btn('jump:'+x.id,x.date.slice(5)+' · '+x.badge,'btn '+(e.id===x.id?'teal':''))).join('')}</div></section>`
}
function chartContent(){
 return `<div class="research"><div class="stack">${stockChart(true)}
 <small>点击蜡烛或事件标记定位。K 线按收盘与开盘着色，报价涨跌以前收盘为基准。周线按自然周聚合，首末周可能不完整，点选后显示周内最后一个交易日。RSI 为 14 期简单均值。</small></div><div id="dayEvidence" class="stack">${dayEvidence(S.focusDay||'2025-05-28')}</div></div>${peerPanel()}`
}
const filters={cat:['研究分类',...CATS],tone:['影响方向','利多','利空','中性','分歧'],level:['重要程度','高','中','低'],src:['消息来源','公司公告','监管文件','官方数据','交易行情','媒体报道','未经证实的传闻'],status:['核实状态','已确认','待核实','已澄清']}
const ranges=['今天','昨天','近7天','近30天','自定义']
function historyPage(){
 let [start,end]=({'今天':[LAST,LAST],'昨天':['2025-05-28','2025-05-28'],'近7天':['2025-05-23',LAST],'近30天':['2025-04-30',LAST],'自定义':[S.date1,S.date2]})[S.range]
 let a=EVENTS.filter(e=>e.date>=start&&e.date<=end&&Object.entries(S.filters).every(([k,v])=>!v||(k==='cat'?e.dims.some(d=>CATS[group(d)]===v):k==='src'?e.type===v||v==='媒体报道'&&e.more.length:e[k]===v)))
 return head('新闻与事件时间线','按公开时间排序 · 美东时间 · 今天指 2025/05/29',btn('clear',ic('rotate-ccw',14)+'重置筛选','btn'))+
 `<div class="split"><section class="panel"><div class="toolbar filters">${seg('range',ranges,ranges.indexOf(S.range))}${ib('filter','list-filter','筛选事件','end')}</div>${S.range==='自定义'?`<div class="row dates"><input aria-label="起始日期" data-c="date1" type="date" max="${LAST}" value="${S.date1}"> 至 <input aria-label="截止日期" data-c="date2" type="date" max="${LAST}" value="${S.date2}"></div>`:''}
 ${(!mob()||S.showFilters)?`<div class="row filterrow">${Object.entries(filters).map(([k,list])=>`<select aria-label="${list[0]}" data-c="filter:${k}" class="${S.filters[k]?'teal':''}">${list.map((x,i)=>`<option value="${i?x:''}" ${S.filters[k]===x?'selected':''}>${x}</option>`).join('')}</select>`).join('')}</div>`:''}
 <div class="footnote"><small>${start} 至 ${end}　·　${a.length} 件${Object.values(S.filters).filter(Boolean).length?' · 已筛选':''}</small>${label('已合并同源报道','teal')}</div>
 ${a.length?feed(a):empty(start>end?'起始日期晚于截止日期':'当前条件下没有事件','样本仅收录可核实的历史记录，未加入虚构传闻。',btn('clear','查看最近 30 天','btn'))}</section><div class="stack">${calendar()}<section class="panel prose">${title('如何核查来源')}<p>公告与监管文件优先。媒体共识与公司指引分列。未经确认的消息只能作为线索，澄清后保留原始发布时间。</p>${more('go:sources','查看样本范围')}</section></div></div>`
}
function review(){
 let i=S.horizon,a=THESIS[i],items=notes.filter(n=>n.h===i)
 return head('多周期判断与复盘','判断形成于 2025/05/29 收盘 · 各周期独立验证',btn('go:journal',ic('history',15)+'逐日验证','btn'))+
 `<div class="decision">${THESIS.map(([t,period,tone,th],j)=>btn('horizon:'+j,`<div class="twocol"><b>${t} <small>${period}</small></b>${tag(tone)}</div><p>${th}</p>`,'panel '+(j===i?'chosen':''))).join('')}</div>
 <div class="research"><div class="stack"><section class="panel">${title(a[3],a[1],tag(a[2]))}
 ${['支持因素','反对因素','核心假设','风险因素','失效条件','下一次验证'].map((l,j)=>`<div class="argument"><b class="${['up','down','','gold','gold','teal'][j]}">${l}</b><p>${a[j+4]}</p></div>`).join('')}</section>
 <section class="panel">${title('历史判断与验证','原判断保留，后续结果另记')}<div class="argument"><b>04/15</b><p>H20 相关费用预计最高约 55 亿美元，等待财报确认。 ${more('replay:h','按当时信息回看')}</p></div><div class="argument"><b>05/28</b><p>实际计提 45 亿美元，费用风险部分兑现。下季仍需验证收入缺口。 ${more('go:event:q','查看依据')}</p></div></section></div>
 <div class="stack"><section class="panel">${title('关联证据')}${feed([eventBy(a[10]),eventBy(['q','h','s'][i])])}</section>
 <section class="panel">${title('我的复盘记录',a[0]+' · 仅保存在本机，不进入历史回放')}
 <textarea maxlength="1200" id="note" aria-label="复盘记录" placeholder="哪些证据改变了你的判断？">${esc(S.draft)}</textarea><div class="footnote"><select id="result" aria-label="验证状态">${['待验证','部分验证','已验证','已失效'].map(t=>'<option '+(S.result===t?'selected':'')+'>'+t+'</option>').join('')}</select>${btn('note','保存记录','primary')}</div>
 ${items.map(n=>`<div class="note">${tag(esc(n.v))} <small>记录于 ${esc(n.at)}</small><p>${esc(n.text)}</p></div>`).join('')}</section></div></div>`
}
function sourcePage(){
 return head('数据与来源','历史快照 · 全部时间为美东时间，金额默认美元',label('离线原型','teal'))+
 `<div class="grid2"><div class="stack"><section class="panel prose">${title('行情与估值口径')}<h4>常规交易时段 · 收盘</h4><p>2024/06/12 – 2025/05/29，共 241 个交易日。使用 Yahoo Finance 的开、高、低、收与成交量。行情显示未复权收盘，区间在 2024 年拆股之后。市值按 05/23 约 244 亿在外普通股 × 139.19 美元粗估。</p>${link(MKT,'Yahoo Finance 历史行情')}<h4>估值与技术指标</h4><p>TTM EPS 合计 3.10 美元。历史估值只使用当日收盘前已知的四季稀释 EPS，按财报公布后的首个交易日生效。分位等于样本中不高于当前值的占比。成交量倍数以前 20 日均量为分母。</p><h4>样本边界</h4><p>公司公开信息与日线为历史样本。分析师修订、同业估值、资金与期权链为模拟。缺失项目未接入历史库。行情不刷新，无法交易。星标日程和研究笔记不会发送外部通知。</p></section>
 <section class="panel">${title('历季财务公告','财季按 NVIDIA 财年排列')}${table(['财季','公开日期','公告'],Q.slice().reverse().map(q=>['FY'+q.q,q.published,link(q.url,'查看原文')]))}</section></div>
 <div class="stack">${documents()+discrepancy()}<section class="panel prose">${title('事件与研究解读')}<p>纳指、费城半导体、AMD、TSM 与 MU 同期收盘序列来自 Yahoo Finance，在联动页逐项列出。按公开时间组织样本。日期不详的消息不构造分钟时间。相同事件按来源聚合，多维引用不重复计数。分歧和失效条件为原型研究示例。标记与价格窗口仅用于观察先后关系。</p>${link(FIN.h20Url,'H20 · 4 月 15 日 8-K')}　${link(BLS,'BLS 经济日历')}　${link(FED,'FOMC 日历')}</section></div></div>`
}
function others(){
 let q=quote()
 return quoteHead()+head(q.name+' · 标的速览',q.period+'　|　此原型仅 NVDA 提供完整研究维度',btn('symbol:NVDA','返回 NVDA','btn'))+
 stats([['季度营收',q.rev,'美元'],['营收同比',q.yoy,q.period],['收盘价','$'+fmt(q.price),'2025/05/29']])+`<section class="panel prose"><h4>经营变化</h4><p>${q.fact}</p><h4>下一步关注</h4><p>${q.risk}</p>${link(q.url,'公司报告')}　${link(q.priceUrl,'行情数据')}</section>`
}
function market(){
 let a=quotes.filter(q=>S.page!=='saved'||stars.includes(q.code))
 return head(pageNames[S.page],'专题样本 · 2025/05/29 16:00 ET · USD',btn('search','切换标的','btn'))+`<section class="panel">${a.length?table(['标的','公司','收盘','涨跌幅','关注'],a.map(q=>[btn('symbol:'+q.code,q.code,'teal'),q.cn,fmt(q.price),'<span class="'+dir(q.pct)+'">'+signed(q.pct)+'%</span>',star(q.code)])):empty('尚未关注标的','使用搜索添加关注',btn('search','选择标的','btn'))}</section>`
}
function page(){
 let i=S.id
 return ({daily:dailyPage,journal:bJournalPage,cat:()=>catPage(+i),dim:()=>dimPage(+i),event:()=>eventBody(eventBy(i)),history:historyPage,calendar:()=>head('催化剂日历','观察未来的验证节点')+'<div class="split">'+calendar(true)+brief()+'</div>',review,chart:()=>head('K 线与事件联动','NVDA · 日线 · 2025/05/29 收盘',btn('go:review','判断与复盘','btn'))+chartContent(),sources:sourcePage,other:others,market,saved:market})[S.page]()
}
function peerPanel(){
 let keys=Object.keys(PEERS),pick=S.peer||'SOX',labelOf={NVDA:'NVDA',SOX:'费半',IXIC:'纳指',TSM:'TSM',MU:'MU',AMD:'AMD'},n=S.period,rel=k=>{let p=PEERS[k].slice(-n);return p.map(v=>+((v/p[0]-1)*100).toFixed(2))}
 function returns(k){let p=PEERS[k].slice(-21);return p.slice(1).map((x,i)=>x/p[i]-1)}
 let corr=k=>{let x=returns('NVDA'),y=returns(k),a=x.map(v=>v-avg(x)),b=y.map(v=>v-avg(y)),dots=(x,y)=>avg(x.map((c,i)=>c*y[i]));return fmt(dots(a,b)/Math.sqrt(dots(a,a)*dots(b,b)))}
 return `<section class="panel">${title('同业与指数联动','收盘价累计涨跌 · 与主图区间按钮同步')}<div class="row">${sw('teal','NVDA')+sw('blue',labelOf[pick])}<select data-c="peer" aria-label="联动比较标的" class="end">${keys.slice(1).map(k=>'<option value="'+k+'" '+(pick===k?'selected':'')+'>'+labelOf[k]+'</option>').join('')}</select></div>
 ${dataChart('relative',dates.slice(-n),[['NVDA',rel('NVDA'),'teal'],[labelOf[pick],rel(pick),'blue']],'%',204)}
 ${table(['标的','区间涨跌','20 日相关性','来源'],keys.map(k=>[k==='NVDA'?'NVDA':btn('peer:'+k,labelOf[k],pick===k?'teal':''),signed(rel(k).at(-1))+'%',corr(k),link('https://finance.yahoo.com/quote/'+(['IXIC','SOX'].includes(k)?'%5E':'')+k+'/history/','行情')]))}
 <small>相关性为最近 20 个交易日收盘收益率的皮尔逊系数。区间涨跌自首日收盘起算，不含现金分红。</small></section>`
}
const weekly=(()=>{let rows=[],lastKey;for(let r of DATA){let k=Math.floor((Date.parse(r[0])/86400000+3)/7),x=rows.at(-1);if(k!==lastKey){lastKey=k;rows.push([...r,[r[0]]])}else{x[0]=r[0];x[2]=r[2];x[3]=Math.min(r[3],x[3]);x[4]=Math.max(r[4],x[4]);x[5]+=r[5];x[6].push(r[0])}}return rows})()
const weekCloses=weekly.map(a=>a[2]),W5=ma(weekCloses,5),W20=ma(weekCloses,20)

