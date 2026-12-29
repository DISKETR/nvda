// Every date view is isolated from current ticker quotes, pinned commentary and the review table.
function dailySummary(){
 const b=lastBias
 return `<section class="panel todaybias">
 <div class="twocol"><h2>${ic('compass',18)} 每日研判 <small>1–5 日</small></h2>${more('go:dailySample','查看依据')}</div>
 <div class="b-lead">${btn('go:dailySample',`<strong class="${dailyTone(b.dir)}">${ic(biasMark(b),23)}${b.name}</strong><b>${b.action}</b>`,'biasTitle')}<small>${biasChange(b,archiveDays)}　·　财报后首个交易日</small></div>
 <div class="b-points">
 ${[['支持','up','放量突破 $'+fmt(b.hi)+'，跑赢费半 '+fmt(b.exSOX)+' 个百分点。','go:chart'],['反证','gold','收盘低于开盘，H20 计提拖累毛利率。','go:event:q'],['失效','down',b.invalid+'，撤销本次短线判断。','go:dailySample']].map(([t,c,s,v])=>btn(v,label(t,c)+'<span>'+s+'</span>'+arrow,'b-line')).join('')}
 </div><div class="b-foot">${btn('go:journal',ic('history',15)+' 逐日验证 · 优势未证实','more')}${btn('go:review','多周期判断'+arrow,'more')}</div>
 </section>`
}
function dailyStrip(){
 return btn('go:dailySample',`<b>${ic('compass',17)} 每日研判</b>${biasTag(lastBias.name)}<b>${lastBias.action}</b><span>${lastBias.invalid} 时撤销判断</span><small class="end">规则待验证</small>${arrow}`,'daystrip panel')
}
const bTick=t=>t.slice(5).replace('-','/')
const bMoney=x=>x==null?'—':'$'+fmt(x)
const showRate=v=>v==null?'—':'<span class="'+dailyTone(v)+'">'+signedRate(v)+'</span>'
const bDirs=['全部方向','偏多','偏空','中性','证据不足']
const marketURL=t=>BENCH_URL(t==='SOX'?'%5ESOX':t==='IXIC'?'%5EIXIC':'NVDA')
const marketLink=(b,t='NVDA')=>b.archive||usePublic()?link(marketURL(t),t+' 历史行情'):'<small>本地日线 · '+t+'</small>'
function journalRows(series,filter=0,path=S.casePick){
 const scoped=S.page==='journal'&&usePublic()
 const cut=scoped?reviewCut(series):series.length-1
 if(scoped&&S.marketView)return marketSelection().rows
 if(scoped&&Object.hasOwn(reviewCases,path)&&filter<=2){
  return reviewSet(series,cut,filter).cases[path].map(item=>item.b).reverse()
 }
 return series.slice(20,cut+1).reverse().filter(b=>!filter||b.dir===[null,1,-1,0,null][filter])
}
function datePicker(b,series,isJournal){
 const filter=isJournal?S.bFilter||0:0
 const rows=journalRows(series,filter),pos=rows.findIndex(x=>x.i===b.i)
 if(pos<0)return ''
 const step=(offset,glyph,name)=>{
  const next=rows[pos+offset],action=next?'data-do="session:'+next.i+'"':'disabled'
  return `<button type="button" class="icon${next?'':' endday'}" ${action} aria-label="${name}" title="${name}">${ic(glyph,17)}</button>`
 }
 const unit=filter||S.casePick||S.marketView?'条记录':'交易日'
 return `<div class="datepick">${step(1,'chevron-left','前一'+unit)}<select aria-label="选择交易日" data-c="tradeDay">${rows.map(a=>`<option value="${a.i}" ${a.i===b.i?'selected':''}>${a.date}</option>`).join('')}</select>${step(-1,'chevron-right','后一'+unit)}${btn('session:'+rows[0].i,'最近','more')}</div>`
}
function journalDay(){
 if(!S.marketView||!usePublic())return biasNow()
 const {rows,view}=marketSelection()
 return rows.find(b=>b.i===S.bi)||rows[0]||synced.biases[view.cut]
}
function dailyHeader(quality){
 let local=useLocal(),b=journalDay(),series=seriesForPage(),isJournal=S.page==='journal'
 const reviewing=usePublic()&&isJournal
 const cut=reviewing?reviewCut(series):series.length-1
 return `<div class="dailyheader${quality?' q-header':''}">
 <div class="twocol daily-hd"><div><h1>${quality?'信号有效期与盈亏':isJournal?'逐日验证':'每日研判'} <span>NVDA</span>${usePublic()&&!isJournal?`<span class="decision-price">${bMoney(b.c)} ${showRate(b.move)}</span>`:''}</h1>
 <small>${local?'本地导入 · 量价与自填事件':usePublic()?'公开日线':'历史样本 · 规则重建'}　/　${isJournal?'验证截至 '+series[cut].date:b.date+' 常规收盘'}　·　美东时间</small>${quality?'<small class="q-note">假设次日开盘等额入场，不检查参与条件，未计交易成本。样本有重叠。</small>':''}</div>
 <div class="actions">
 ${reviewing&&(!quality||quality.items.length)&&(!S.marketView||marketSelection().rows.length)?btn('export',ic('download',14)+'导出列表','btn','导出当前筛选的全部页 CSV'):''}
 ${custom?seg('dataset',[LIVE?'公开日线':'内置样本','本地日线'],local?1:0):''}
 ${local?btn('appendClose',ic('plus',14)+'追加收盘','btn'):''}${btn('import',ic('upload',15)+'导入日线','btn')+btn('rules',ic('book-open',15)+'研判规则','btn')}
 </div></div>
 <div class="twocol daily-tabs">${seg('btab',usePublic()?['收盘判断','逐日验证','市场环境','信号质量']:['收盘判断','逐日验证'],isJournal?quality?3:S.marketView?2:1:0)}
 ${quality?qualityMarkets(quality):datePicker(b,series,isJournal)}</div>
 ${cut<series.length-1?`<div class="cut-note">历史回看 · 验证截至 ${series[cut].date} 收盘 ${more('reviewLatest','更新至最新收盘')}</div>`:''}
 </div>`
}
function dailyReport(b){
 const series=seriesForPage(),intraday=deltaPct(b.c,b.o)
 let contra=b.gate==='mixed'?'重大披露有多空分歧。':b.tight?'前一观察日 VIX 与十年期收益率同升。':b.ratio<1?'成交量低于此前 20 日均量。':'单日表现还需要后续收盘验证。'
 if(usePublic()&&b.dir&&b.action.startsWith('等待放量')){
  const distance=deltaPct(b.dir>0?b.upper:b.lower,b.c)
  contra='区间边界距收盘 '+fmt(Math.abs(distance))+'%，失效位距收盘 '+fmt(100*b.danger/b.c)+'%。'
 }
 if(b.dir&&(b.c-b.o)*b.dir<0)contra='收盘相对开盘 '+signedRate(intraday)+'。'+contra
 return `<section class="panel verdict">
 <div class="twocol"><h2>${ic('compass',18)} 短线方向</h2>${label('未来 1–5 个交易日','muted')}</div>
 <div class="b-lead"><div class="biasTitle"><strong class="${dailyTone(b.dir)}">${ic(biasMark(b),27)}${b.name}</strong><b>${b.action}</b></div>
 <small>${usePublic()?publicChange(b):biasChange(b,series)}</small></div>
 <div class="thesis-row"><b>主导因素</b><p>${b.why}</p></div>
 <div class="thesis-row"><b>确认条件</b><p>${usePublic()?publicCondition(b):b.reason}</p></div>
 <div class="thesis-row"><b class="gold">${usePublic()&&b.dir&&b.action.startsWith('等待放量')?'价位距离':'留意反证'}</b><p>${contra}</p></div>
 <div class="thesis-row"><b>较前日</b><p>${biasChangeReason(b,series)}</p></div>
 <div class="risk-note">${ic('shield-alert',16)}<span>${b.dir?b.invalid+' 时撤销判断，后续五日逐日检查。':'当前无方向假设，下一交易日收盘重新判断。'}</span></div>${validationLine(b)}
 </section>`
}
function dailyPlot(b){
 if(usePublic()&&typeof relativePlot==='function'){
  const plot=relativePlot(b,closeEvidence(b))
  if(plot)return plot
 }
 const src=sourceForPage(),start=Math.max(0,b.i-20),xx=src.data.slice(start,b.i+1).map(r=>r[0])
 const line=k=>src.peers[k].slice(start,b.i+1).map(v=>+deltaPct(v,src.peers[k][start]).toFixed(2))
 return `<section class="panel bplot">${title('相对强弱','近 20 个交易日 · 自起点收盘累计涨跌',label(b.date,'teal'))}
 <div class="bphead"><strong>${bMoney(b.c)}</strong> ${showRate(b.move)}<small>成交量 / 前 20 日均量　${fmt(b.ratio)}×</small></div>
 <div class="row">${sw('teal','NVDA')+sw('blue','费城半导体')+sw('violet','纳斯达克综合')}</div>
 ${dataChart('biaschart',xx,[['NVDA',line('NVDA'),'teal','area'],['费半',line('SOX'),'blue'],['纳指',line('IXIC'),'violet']],'%',198)}
 <div class="bpret">${[['当日费半',b.s],['当日纳指',b.x],['超额 · 费半',b.exSOX],['超额 · 纳指',b.exIX]].map(([t,n],i)=>`<div><small>${t}</small><b class="${dailyTone(n)}">${signed(n)}${i<2?'%':' pp'}</b></div>`).join('')}</div>
 </section>`
}
function biasLevels(b){
 const invalid=b.dir?b.stop:b.ma5
 const lvl=b.dir>0?b.upper:b.lower
 const max=b.dir?Math.max(lvl,invalid):b.upper,min=b.dir?Math.min(lvl,invalid):b.lower,at=v=>4+92*(v-min)/(max-min||1)
 const levels=b.dir?[[b.dir>0?'失效位':'下方参考',Math.min(lvl,invalid),'gold'],['收盘',b.c,'teal'],[b.dir<0?'失效位':'上方参考',Math.max(lvl,invalid),'blue']]:[['区间低点',b.lower,'blue'],['收盘',b.c,'teal'],['区间高点',b.upper,'blue']]
 if(b.dir<0){levels[0][2]='blue';levels[2][2]='gold'}
 const scenarios=b.dir>0?[
 ['延续','收盘高于 '+bMoney(b.upper)+' 且量比 ≥ 1。另核对当日是否跑赢两项指数。'],
 ['降温','回落至 '+bMoney(b.stop)+' 附近时，先检查是否守住，再比较板块强弱。'],
 ['失效',b.invalid+'，原偏多判断失效。重新研判后再定方向。']]:
 b.dir<0?[['延续','收盘低于 '+bMoney(b.lower)+' 且量比 ≥ 1。另核对当日是否跑输两项指数。'],['反弹','观察反弹是否受阻于 '+bMoney(b.stop)+'，同时复核相对强弱。'],['失效',b.invalid+'，原偏空判断失效。重新研判后再定方向。']]:
 [['转强','收盘高于 MA5，MA5 高于 MA20，并在上涨时跑赢两项指数。'],['转弱','收盘低于 MA5，MA5 低于 MA20，并在下跌时跑输两项指数。'],['等待','有待核实重大消息或盘后财报时，先核查再判断。']]
 return `<section class="panel blevels">${title('关键位置与情景','价格单位为美元，区间含当日与此前 20 个交易日。')}
 <div class="levelrail">${levels.map(([t,v,c])=>`<i title="${t+' '+fmt(v)}" class="${c}" style="left:${at(v)}%"></i>`).join('')}</div>
 <div class="leveltext">${levels.map(([t,v,c])=>`<div><small>${t}</small><b class="${c}">${bMoney(v)}</b></div>`).join('')}</div>
 <div class="hint">${b.dir?`至区间边界 ${bMoney(b.room)}　/　至失效位 ${bMoney(b.danger)}<br>距离比 ${fmt(b.space)} 倍，仅比较已观察到的位置。`:'尚无方向假设，暂不计算失效距离。'}</div>
 ${scenarios.map(([t,v])=>`<div class="thesis-row"><b>${t}</b><p>${v}</p></div>`).join('')}
 </section>`
}
function companyEvidence(b){
 let q=b.latest,previous=Q[Q.indexOf(q)-1],prior=Q[Q.indexOf(q)-4]
 const event=b.events,find=id=>event.find(e=>e.id===id)
 const ev=(e,role,desc='')=>e?[e.tone,desc||e.fact,role,link(e.url,e.src+' · '+bTick(e.date))]:['缺数据','截至此日，样本没有收录可独立核验的相关披露。','不参与','']
 const none=()=>['未导入','价格规则不使用其他时点的财报或补录消息。','不参与','']
 const quoteRef=marketLink(b)
 const p=b.archive?[
 [b.categories[0],'FY'+q.q+' 营收 '+fmt(q.rev/100)+' 亿美元，同比 '+pct(q.rev,prior.rev)+'。毛利率 '+fmt(q.gm,1)+'%，环比 '+signed(b.marginChange,1)+' pp。','强度约束',link(q.url,q.published+' 公告')],
 find('m')?ev(find('m'),'需求旁证'):['中性','数据中心营收 '+fmt(q.dc/100)+' 亿美元，尚无法拆分单一客户订单。','需求旁证',link(q.url,'季度公告')],
 ev(find('w'),'供应背景'),ev(find('n')||find('b'),'产品进展')
 ]:[none(),none(),none(),none()]
 p.push([b.categories[1],'近五日费半 '+signedRate(b.s5)+'，纳指 '+signedRate(b.x5)+'。'+(b.vix&&b.us10?'VIX '+fmt(b.vix.v)+'（'+bTick(b.vix.d)+'），十年期美债 '+fmt(b.us10.v)+'%（'+bTick(b.us10.d)+'）。'+(b.tight?'两者同升，限制追多。':''):'未使用补充宏观值。'),'环境过滤',[marketLink(b,'SOX'),marketLink(b,'IXIC'),...(b.vix&&b.us10?[link(MACRO.sources.vix,'Cboe'),link(MACRO.sources.us10.replace('2025',b.us10.d.slice(0,4)),'美国财政部')]:[])].join('　')])
 p.push(b.archive?[find('q')?'分歧':'中性','滚动市盈率 '+fmt(b.valuation)+'×，位于当时 '+(b.i+1)+' 日样本的第 '+b.percentile+' 百分位。'+(find('q')?'Q1 实际营收高于报道共识 1.74%，Q2 指引中值低 0.46%。':'缺少该时点的历史共识，不能还原预期差。'),'预期参照',find('q')?link(FIN.consensusUrl,'媒体快讯 · 05/28'):link(q.url,'最近财报')]:none())
 p.push(['缺数据','缺少当时可核验的期权链与资金净流数据。日线量比无法识别机构方向，模拟期权不参与。','不参与',''])
 p.push([b.categories[2],'收盘 '+bMoney(b.c)+'，MA5 '+bMoney(b.ma5)+'，MA20 '+bMoney(b.ma20)+'。当日相对费半 '+signed(b.exSOX)+' pp，相对纳指 '+signed(b.exIX)+' pp。','方向依据',quoteRef])
 if(b.archive){
  p.push(ev(find('a'),'治理背景'))
  p.push(find('q')?['利空','H20 计提 45 亿美元，下季预计少收约 80 亿美元，已在指引内。与财报共享同一事件。','合并引用',link(ER,'NVIDIA · 05/28')]:ev(find('h'),'政策跟踪'))
  p.push(ev(find('s'),'项目观察'))
  p.push(['缺数据','本样本未提供独立实时舆情源，不能推断没有未披露风险。','不参与',''])
 }else p.push(none(),none(),none(),none())
 return p
}
function biasEvidence(b){
 if(usePublic())return publicEvidence(b)
 const rows=companyEvidence(b),prior=seriesForPage()[b.i-1]?.categories
 const changed=j=>!prior?'首个可比较交易日':b.categories[j]===prior[j]?'与上一交易日相同':'上一交易日　'+prior[j]+'　→　当日　'+b.categories[j]
 const summaries=[b.archive?'营收与毛利率 · 最近季报 FY'+b.latest.q:'当前仅用于价格研判', '近五日费半 '+signedRate(b.s5)+'　纳指 '+signedRate(b.x5),'MA5 '+fmt(b.ma5)+'　MA20 '+fmt(b.ma20)+'　量比 '+fmt(b.ratio)+'×',usePublic()?'另见最新新闻与事件':b.scheduled?'盘后财报待公布':b.important.length?'五日内 '+b.important.length+' 项重大披露':'五日内未收录新增重大事件']
 return `<section class="panel evidenceTable">${title('四类研究证据','展开查看 12 个维度的分工。相同事件合并引用，不按票数决定方向。',ib('rules','info','查看研判规则'))}
 ${GROUP.map((ids,j)=>`<details ${S.openGroups?.includes(j)?'open':''} data-group="${j}"><summary><span class="tile ${COLOR[j]}">${ic(GLYPH[j],17)}</span><b>${CATS[j]}</b>${biasTag(b.categories[j])}<small>${summaries[j]}</small>${ic('chevron-down',15)}</summary>
 <small class="evcompare">${changed(j)}</small>${ids.map(d=>{let [t,s,k,a]=rows[d];return `<div class="evdetail"><div><b>${DIM[d]}</b> ${biasTag(t)} <small>${k}</small></div><p>${s}</p>${a}</div>`}).join('')}</details>`).join('')}
 <div class="evidenceSource"><h4>重大事件核查</h4>
 ${b.scheduled?link(EARNINGS_SCHEDULE[b.date][1],EARNINGS_SCHEDULE[b.date][0]+' 公告 · '+bTick(b.date)+' 盘后发布财报'):''}
 ${b.important.map(e=>`<div>${biasTag(e.tone||({risk:'利空',positive:'利多',mixed:'分歧',pending:'待核实'})[e.event])}${link(e.url||esc(e.source),bTick(e.date)+' '+(e.title||'用户提供的来源'))}</div>`).join('')||(!b.scheduled?'<small>本序列近五日未纳入重大事件，不代表没有风险。</small>':'')}
 </div></section>`
}
function biasHistory(b){
 let a=seriesForPage().slice(Math.max(20,b.i-19),b.i+1)
 return `<section class="panel btrail">${title('近期方向','仅显示所选日及此前的判断，点选交易日回看。',more('btab:1','验证记录'))}
 <div class="trail">${a.map(t=>btn('session:'+t.i,ic(biasMark(t),15)+'<span>'+bTick(t.date)+'</span>',dailyTone(t.dir)+(b===t?' active':''),t.date+' '+t.name)).join('')}</div></section>`
}
function dailyPage(){
 const b=biasNow()
 return dailyHeader()+`<div class="b-columns">${dailyReport(b)+dailyPlot(b)}</div>
 <div class="b-columns lower">${biasEvidence(b)+biasLevels(b)}</div>${biasHistory(b)}
 <small>${biasVersion} · 历史收盘重建，未经样本外验证。${useLocal()?'仅使用上传的同步日线与事件标签。':usePublic()?'仅使用同步日线，新闻与财报在研究总览独立核查。':'财报按公布后的下一交易日生效，VIX 和美债取前一可用值。'}未纳入交易成本或滑点。</small>`
}

function dayStatus(v){
 return v.breached?'已失效':v.breached===false?'未触发':v.mae==null&&v.observed?'无方向':'观察中'
}
function resultView(b,o,market){
 const a=o.horizons
 const status=b.dir?dayStatus(o):'不适用'
 const start=market?.view.labels.get(b.i)?.since
 return `<section class="panel day-result">
 ${title(b.date+'　'+b.name,'原判断 · '+b.action,more('btab:0','回看当日依据'))}
 ${start?`<small>${marketNames[market.group.state]} · 本段自 ${start} 起</small>`:''}
 <p>${b.why}</p>
 ${table(['验证窗口','NVDA','对费半','对纳指','判断'],a.map(x=>['T+'+x.n+(x.done?' <small>'+bTick(x.date)+'</small>':''),showRate(x.ret),x.exSOX!=null?signed(x.exSOX)+' pp':'—',x.exIXIC!=null?signed(x.exIXIC)+' pp':'—',label(x.verdict,x.verdict==='同向'?'up':x.verdict==='反向'?'down':'muted')]))}
 <div class="resultbits"><div><small>最大不利偏移</small><strong>${o.mae===null?'—':fmt(o.mae)+'%'}</strong><small>${o.maeDate||'已观察 '+o.observed+' 日'}</small></div>
 <div><small>收盘失效位</small><strong>${bMoney(b.stop)}</strong><small>${b.dir?b.prevRange:'无方向判断'}</small></div>
 <div><small>${market?'5 日失效检查':'失效检查'}</small><strong class="${o.breached?'gold':''}">${status}</strong><small>${o.breachDate||'已观察 '+o.observed+' / 5 日'}</small></div></div>
 ${usePublic()?breachNote(b,o):''}
 <p class="hint">${o.reason}</p>
 <div class="footnote"><small>超额为个股减指数，单位 pp。方向只核对期末涨跌，失效单独记录。</small></div></section>`
}
function journalRate(samples,days){
 const n=samples.length,hits=samples.filter(x=>x.verdict==='同向').length
 return `<div><b>${n?fmt(100*hits/n,1)+'%':'—'}</b><small>T+${days} 同向 ${n?hits+' / '+n:'· 暂无样本'}</small></div>`
}
function bJournalPage(){
 if(usePublic()&&S.qualityView)return qualityPage()
 const b=journalDay(),src=sourceForPage()
 const market=usePublic()&&S.marketView?marketSelection():null
 const filter=S.bFilter||0,filtered=journalRows(seriesForPage(),filter)
 const pg=Math.max(0,Math.min(S.bPage||0,Math.ceil(filtered.length/10)-1))
 const rows=filtered.slice(pg*10,pg*10+10)
 const pub=usePublic()
 const cut=pub?reviewCut(seriesForPage()):src.data.length-1
 const read=d=>evaluateBias(d,cut,src)
 const summary=pub?[]:filtered.map(read)
 const buckets=[0,1,2].map(j=>summary.map(o=>o.horizons[j]).filter(x=>['同向','反向','持平'].includes(x.verdict)))
 const header=market?marketHeader(market):pub?publicReview(cut,filter):`<div class="log-bar panel"><div><b>${filtered.length} 个交易日</b><small>${bDirs[filter]} · 不含 20 日预热期</small></div>${buckets.map((z,i)=>journalRate(z,[1,3,5][i])).join('')}
 ${btn('export',ic('download',15)+'导出 CSV','btn','导出全部日期与方向 CSV')}</div>
 ${!filter&&buckets[2].length?`<div class="baseline"><b>五日对照</b> 同一批 ${buckets[2].length} 个起点中，规则与后续方向一致 ${buckets[2].filter(x=>x.verdict==='同向').length} 次，始终判断上涨则一致 ${buckets[2].filter(x=>x.ret>0).length} 次。样本窗口重叠，不能据此推断未来表现。</div>`:''}
 `
 const active=pub&&Object.hasOwn(reviewCases,S.casePick)
 const controls=market?(market.view.total?more('marketExport','导出全部分组'):''):`<select data-c="bFilter" aria-label="方向筛选">${bDirs.map((t,i)=>`<option value="${i}" ${i===filter?'selected':''}>${t}</option>`).join('')}</select>`
 const subtitle=market?.group?marketDescription(market.group)+' · 核对至 T+'+market.view.n+'，明细保留 5 日':pub?'股价相对研判日的涨跌幅':'T+1 / 3 / 5 为股价涨跌幅，点选日期核对方向'
 return dailyHeader()+header+`<div class="b-columns logbody">
 <section id="reviewList" class="panel j-list">${title('每日记录'+(pub?' · '+filtered.length+' 条':''),subtitle,controls)}
 ${market?.path?`<div class="case-strip">T+${market.view.n} · ${marketPaths[market.path]} ${btn('marketPath:all','清除'+ic('x',13),'more')}</div>`:''}
 ${active?`<div class="case-strip">${reviewCases[S.casePick]} ${btn('reviewCase:clear','清除'+ic('x',13),'more')}</div>`:''}
 ${rows.length?`<div class="jh"><span>日期</span><span>方向</span><span>T+1</span><span>T+3</span><span>T+5</span></div>${rows.map(d=>{let o=read(d);return btn('result:'+d.i,`<span>${bTick(d.date)}<small>${d.date.slice(0,4)}</small></span>${biasTag(d.name)}${o.horizons.map(h=>h.done?showRate(h.ret):'<span class="muted">—</span>').join('')}`,'jh jr '+(b===d?'current':''),d.date+' '+d.name)}).join('')}
 <div class="footnote">${btn('pg:'+(pg-1),ic('chevron-left',14)+'上一页','more '+(pg?'':'endday'))}<small>${pg+1} / ${Math.ceil(filtered.length/10)}　·　— 未到期</small>${btn('pg:'+(pg+1),'下一页'+arrow,'more '+((pg+1)*10>=filtered.length?'endday':''))}</div>`:market?empty('暂无满 5 日的判断','可回到逐日验证查看未到期的记录',btn('btab:1','逐日验证','btn')):empty('没有符合条件的研判','尝试查看全部方向',btn('allbias','重置筛选','btn'))}
 </section>
 <div class="stack" id="journalDetail">${filtered.length?resultView(b,read(b),market):''}
 <section class="panel prose">${title('复盘口径','只验证方向，参与条件供回看')}
 ${market?'<p>按研判日收盘已知的纳指综合指数（IXIC）重建环境，使用 20 日和 50 日均线、斜率、动量、回撤与波动。连续收盘不足 55 日、状态待确认或费半数据不同步时，单列为未分类。同一状态连续维持计为一段。</p><p>以当前日线重建历史，假定指数收盘当日可知。对照排除最初 20 个预热日，持平不计同向。筛选仅看所选周期，逐日详情和导出保留完整 5 日路径。</p>':''}
 <p>基准为研判日收盘，分别与之后第 1、3、5 个交易日的收盘比较。中性、证据不足及未到期记录不进入同向率分母。</p>
 <p>偏多观察后续最低价，偏空观察后续最高价。盘中不利偏移与收盘越过失效位分开计算，失效后仍保留原窗口的涨跌。</p>
 <small>相邻窗口重叠。以上是固定规则的历史重建，未扣除滑点或交易成本，不能作为真实交易业绩。${market?'导出列表仅含当前筛选。导出全部分组包含所有满 5 日的多空判断。':pub?'导出包含当前列表全部页，按验证截止日截断。':'导出包含全部方向与日期。'}</small>
 </section></div></div>`
}
function biasDialog(a){
 let content=a==='rules'&&usePublic()?publicRules():a==='rules'?`<div class="prose ruletext">
 <p>每日按常规交易时段收盘判断未来 1–5 个交易日。以下门槛为可复核的初始假设，未做样本外验证。</p>
 <h4>01　哪些事件能暂停判断？</h4><p>仅取近五个交易日首次可见的重大披露。内置样本另含四次财报预告，本地日线需手动标注重大事件。未核实重大事件输出「证据不足」。已知盘后财报排期日先转中性。新增利空拦截偏多，新增利多拦截偏空。多空并存时保留量价方向，等待确认。</p>
 <h4>02　市场是否配合？</h4><p>费半和纳指五日同涨或同跌确定市场环境。若两项都与候选方向相反则转中性。VIX 与十年期收益率最近已知观察值均上升时，偏多需等待。两者仅用早于当日的记录。</p>
 <h4>03　股价与预期如何分工？</h4><p>季度营收同比和毛利率环比限定方向强度。历史估值与共识作为反证线索，缺少共识时不推测预期差。事件只计一次，模拟资金和期权不参与。</p>
 <h4>04　什么时候判多或判空？</h4><p>偏多需收盘高于 MA5、MA5 高于 MA20，当天上涨并跑赢两项指数。偏空需全部反向。其他情况为中性。若同时突破前 20 日区间、量比至少为 1、开收同向、市场同向、无相反事件或限制，且营收和毛利率均支持，才显示强烈方向。</p>
 <h4>05　为什么还要等？</h4><p>先检查盘中反向、事件分歧和宏观限制。其次比较到区间边界与到失效价的距离，前者小于后者时标记空间有限。否则等待量能与突破同时确认。突破后固定此前 20 日边界为失效位，其余取研判日 MA5。后续五日任一收盘严格越线即失效。</p>
 <p>本地导入仅用用户提供的行情和事件，不补齐财务或宏观值。只有内置样本可检验财务强度。前 20 日仅用于计算基准。</p></div>`:
 `<div class="prose ruletext"><p>导入 NVDA、费半与纳指的同步日线，每次使用一份完整序列。数据仅保存在此浏览器，与内置的历史专题隔离。</p>
 <div class="actions">${btn('samplefile',ic('download',15)+'下载 60 日模板','btn')}${custom?btn('myfile',ic('download',15)+'备份本地日线','btn'):''}</div>
 <h4>准备 21–1500 个交易日</h4>
 <p>UTF-8 CSV，按日期升序。填写美元开高低收、成交股数、费半与纳指收盘值。前 20 日用于预热。保留全部历史并追加最新交易日，可同时更新旧判断的后续验证。首次导入后也可在本地日线中逐日追加。</p>
 <p>event 和 source 可同时留空。若填写，使用 risk（利空）、positive（利多）、mixed（分歧）或 pending（待核实），并提供 HTTPS 来源。仅录入该日收盘时已知的新增重大事件，盘后消息记到下个交易日。本地序列没有自动财报日历，披露前可标记 pending。</p>
 <small>模板不含事件。请自行核对交易所休市日、缺行、拆股和来源时点。导入后只计算量价、市场环境和自填事件，不加载旧财报或模拟数据。</small>
 <label class="filedrop">${ic('file-spreadsheet',19)} <b>选择 CSV 文件</b><input id="dailyFile" type="file" accept=".csv,text/csv"></label>
 <div id="importPreview" aria-live="polite"></div></div>`
 hideModal();modal=a
 $('dialog').innerHTML=title(a==='rules'?'每日研判规则 · 1.0':'更新本地日线','',ib('close','x','关闭'))+content
 $('dialog').showModal();icons()
}
function dailyDownload(text,name){
 const blob=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}))
 const a=document.createElement('a');a.href=blob;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(blob),2500)
}
let staged=null
async function stageCsv(input){
 const file=input.files[0],output=$('importPreview')
 if(!file||!output)return
 staged=null;output.textContent='正在核对字段与日期…'
 try{
  if(file.size>1600000)throw Error('文件过大。请选择小于 1.6 MB 的日线。')
  const text=await file.text()
  if(!output.isConnected||input.files[0]!==file)return
  staged=customSeries(text)
  const rows=staged.biases
  output.innerHTML=`<p>${rows[0].date} 至 ${rows.at(-1).date} · ${rows.length} 日<br>可生成 ${rows.length-20} 条研判。${custom?'确认后替换原本地序列。':''}</p>${btn('usefile','确认导入并研判','primary wide')}`
 }catch(e){output.innerHTML='<p class="down">'+esc(e.message)+'</p>'}
}
function applyBiasCmd(a,v){
 let i=+v,seq=seriesForPage()
 switch(a){
 case 'appendClose':addClose();break
 case 'rules':case 'import':staged=null;biasDialog(a);break
 case 'marketExport':case 'export':{
  const cut=usePublic()?reviewCut(seq):seq.length-1
  if(usePublic()&&S.qualityView){
   const {items,n}=qualitySelection()
   if(items.length)dailyDownload(qualityCsv(items.slice().reverse(),seq[cut].date,n),'NVDA-quality-'+seq[cut].date+'-T'+n+'.csv')
   break
  }
  if(usePublic()&&S.marketView){
   const items=a==='marketExport'?Array.from(marketSelection().view.labels.keys(),i=>seq[i]):journalRows(seq).reverse()
   dailyDownload(marketCsv(items,cut),'NVDA-market-'+(a==='marketExport'?'all-':'')+seq[cut].date+'.csv');break
  }
  const items=usePublic()?journalRows(seq,S.bFilter).reverse():seq.slice(20)
  dailyDownload(biasCsv(items,cut,sourceForPage()),'NVDA-review-'+seq[cut].date+'.csv');break
 }
 case 'samplefile':dailyDownload(demoDailyCsv(),'NVDA-template.csv');break
 case 'myfile':if(custom)dailyDownload(custom.text,'NVDA-history.csv');break
 case 'usefile':
 if(staged){custom=staged;staged=null;const ok=save('dailyCSV',custom.text);hideModal();go('daily',0,{localData:true});toast(ok?'已保存到本地并重算研判':'仅本次会话有效，存储空间不足')}break
 case 'dataset':if((S.marketView||S.qualityView)&&i){go('journal',0,{localData:true});break}
 change({localData:!!i,reviewThrough:null,casePick:'',byWindow:false,bi:null,bPage:0,bFilter:0,zoom:{},openGroups:[]});break
 case 'btab':{
  const b=journalDay()
  const fromPast=usePublic()&&S.page==='daily'&&b.i<seq.length-1
  const reviewThrough=fromPast?b.date:S.reviewThrough
  if(i===3&&usePublic()){
   if(!S.qualityView)go('journal',0,{qualityView:true,reviewThrough,qMarket:S.marketView&&S.marketGroup?marketSelection().group?.state:'all'})
   break
  }
  if(i===2&&usePublic()){
   if(!S.marketView)go('journal',0,{marketView:true,reviewThrough})
   break
  }
  if(S.page===(i?'journal':'daily')&&!S.marketView&&!S.qualityView)break
  const end=fromPast?b.i:S.marketView||S.qualityView?reviewCut(seq):seq.length-1
  const bi=S.qualityView?end:b.i
  go(i?'journal':'daily',0,{localData:useLocal(),bi,bPage:Math.floor((end-bi)/10),reviewThrough:i?reviewThrough:null});break
 }
 case 'session':case 'result':if(i>=20&&i<seq.length){
 const pos=journalRows(seq,S.page==='journal'?S.bFilter:0).findIndex(b=>b.i===i)
 if(pos<0)break
 change({bi:i,zoom:{},bPage:Math.floor(pos/10)})
 if(a==='result'&&innerWidth<=960)$('journalDetail')?.scrollIntoView({block:'start'})}break
 case 'pg':if(i>=0){const filtered=journalRows(seq,S.bFilter);if(filtered[10*i])change({bPage:i,bi:filtered[10*i].i})}break
 case 'allbias':if(usePublic())selectReview(0);else change({bFilter:0,bPage:0,bi:null});break
 }
}
document.addEventListener('toggle',e=>{
 const el=e.target;if(el.dataset?.group==null||!el.isConnected)return
 S.openGroups=[...document.querySelectorAll('details[data-group][open]')].map(n=>+n.dataset.group)
},true)


// Calculate validation totals using only completed windows on the visible as-of day.
function biasStats(hist,src,limit,side=0){
 const pool=hist.slice(20,limit+1).filter(x=>x.dir&&(!side||x.dir===side))
 const dir5=pool.map(x=>evaluateBias(x,limit,src).horizons[2]).filter(h=>h.done&&h.ret!=null)
 return {n:dir5.length,hits:dir5.filter(v=>v.verdict==='同向').length,up:dir5.filter(v=>v.ret>0).length}
}
function validationLine(b){
 if(usePublic())return dailyReview(b)
 const v=biasStats(seriesForPage(),sourceForPage(),b.i)
 return `<div class="b-past"><div><b>历史验证 · T+5</b> ${btn('btab:1','逐日核查'+arrow,'more')}</div>
 ${v.n?`<p>此前 ${v.n} 次判断已满五日，${v.hits} 次方向正确。同一批日期若始终看涨，则正确 ${v.up} 次。</p>`:'<p>当前尚无方向明确且已满五日的样本。</p>'}
 <small>样本窗口重叠，未证明规则有预测优势。</small></div>`
}
function addClose(){
 hideModal()
 if(!custom)return biasDialog('import')
 modal='oneClose'
 const inputs=[['date','交易日','date'],['open','开盘'],['high','最高'],['low','最低'],['close','收盘'],['volume','成交股数'],['sox','费半收盘'],['ixic','纳指收盘']]
 $('dialog').innerHTML=title('追加一个收盘日','本地序列截至 '+custom.biases.at(-1).date+' · 美东时间',ib('close','x','关闭'))+
 `<form id="addclose"><div class="bin-grid">${inputs.map(([id,t,type])=>`<label>${t}<input name="${id}" type="${type||'number'}" ${type?'':'min="0" step="'+(id==='volume'?'1':id==='sox'||id==='ixic'?'any':'0.01')+'"'} required></label>`).join('')}</div>
 <label>当日新增重大事件<select name="event"><option value="">未录入</option><option value="risk">利空</option><option value="positive">利多</option><option value="mixed">分歧</option><option value="pending">待核实</option></select></label>
 <label>事件来源<input type="url" name="source" placeholder="如有事件，填写 HTTPS 原文链接"></label>
 <p id="addErr" aria-live="polite" class="down"></p><small>仅追加下一个交易日。请确认未漏掉交易日，盘后消息计入下一交易日。</small>
 <button class="primary wide" type="submit">保存并生成研判</button></form>`
 $('dialog').showModal();icons()
}
document.addEventListener('submit',e=>{
 if(e.target.id!=='addclose')return
 e.preventDefault()
 const f=new FormData(e.target)
 try{
  if(!custom)throw Error('请重新导入完整日线。')
  const row=['date','open','high','low','close','volume','sox','ixic','event','source'].map(k=>'"'+String(f.get(k)).replaceAll('"','""')+'"').join(',')
  staged=customSeries(custom.text.trimEnd()+'\r\n'+row+'\r\n')
  applyBiasCmd('usefile','')
 }catch(err){$('addErr').textContent=err.message}
})

