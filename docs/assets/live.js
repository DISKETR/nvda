// Network panels only consume public, validated inputs. The archive has no network boot.
const LIVE_NAMES={live:'研究总览',daily:'每日研判',journal:'逐日验证',wire:'新闻与事件',tape:'行情与同业',proof:'数据与来源'}
let desk={m:null,n:null,loading:true,fail:'',loaded:0,checking:false}
const auditURL='NVDA-Logic-Audit.html',archiveURL='Tidal-NVDA.html'
const navURL=(url,g,text,style='navitem')=>`<a class="${style}" href="${url}" aria-label="${text}">${ic(g,18)}<span>${text}</span></a>`
const etStamp=iso=>iso&&Number.isFinite(Date.parse(iso))?new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',month:'2-digit',day:'2-digit',year:'numeric',hourCycle:'h23',hour:'2-digit',minute:'2-digit'}).format(new Date(iso))+' ET':'—'
const ext=(href,labelText)=>{try{const u=new URL(href);if(u.protocol==='https:'&&!u.username&&!u.password)return link(esc(u.href),esc(labelText))}catch{}return esc(labelText)}
const liveLast=()=>synced?.biases.at(-1)
const expected=()=>TidalMarket.lastClose(Date.now())
const expired=()=>!liveLast()||!expected()||liveLast().date!==expected()
const rateText=v=>Number.isFinite(v)?'<span class="'+dir(v)+'">'+signed(v)+'%</span>':'—'
const safeFmt=(v,n=2)=>Number.isFinite(v)?fmt(v,n):'—'
const netNav=[['live','layout-dashboard','研究总览'],['daily','compass','每日研判'],['tape','chart-candlestick','行情与同业'],['wire','newspaper','新闻与事件'],['journal','history','逐日验证'],['proof','database','数据与来源']]
function peerWatch(){
 const list=['daily','journal'].includes(S.page)?[]:desk.m?.peers||[]
 if(!list.length)return ''
 return `<div class="watch"><div>同业报价 · 美东时间</div>${list.map(q=>{
  const when=esc(q.time?etStamp(q.time).slice(5,16):q.date.slice(5))
  const session=esc(q.session)+(q.stale?' · 较早':'')
  return btn('peer:'+esc(q.symbol),'<b>'+esc(q.symbol)+'</b>'+rateText(q.pct)+'<small>'+when+' · '+session+'</small>','watchline peer-quote',esc(q.symbol)+' '+esc(q.date)+' '+session+'，查看报价')
 }).join('')}</div>`
}
function liveNav(){
 const navButton=([k,g,t])=>btn('go:'+k,ic(g,18)+'<span>'+t+'</span>','navitem '+(S.page===k?'active':''),t)
 return `<aside class="rail">
 <div class="railflow"><div class="navlabel">英伟达研究</div>${netNav.map(navButton).join('')}
 <div class="navlabel">专题与验证</div>
 ${navURL(auditURL,'flask-conical','策略复核')+navURL(archiveURL,'book-open-text','历史研究案例')+navURL('Tidal-Design.html','layers-3','设计报告')}
 <div id="peerWatch">${peerWatch()}</div></div>
 <div class="railend">${btn('color',ic('arrow-left-right',17)+'<span>'+(red?'红涨绿跌':'绿涨红跌')+'</span>','navitem','切换涨跌颜色')+btn('theme',ic(light?'moon':'sun',17)+'<span>'+(light?'深色模式':'浅色模式')+'</span>','navitem','切换主题')}</div></aside>`
}
const checkStatus=()=>desk.preview?'收盘快照':desk.checking?'正在核对来源':desk.loaded?'上次检查 '+etStamp(desk.loaded):'载入数据'
function liveTop(){
 const back=S.page==='live'?ib('collapse','panel-left',collapsed?'展开导航':'折叠导航','noMobile'):ib('back','arrow-left','返回')
 return `<header class="liveTop"><div class="crumb">${back}${btn('go:live','NVDA','liveCrumb')}<span>/</span><b>${LIVE_NAMES[S.page]}</b></div>
 <div class="righttools">${navURL(archiveURL,'book-open-text','历史案例','modebtn')}<span class="noMobile muted" id="checkStatus">${checkStatus()}</span>
 ${ib('refreshDesk','refresh-cw','重新加载公开数据',desk.checking?'spinning':'')+ib('theme',light?'moon':'sun','切换主题')}</div></header>`
}
function liveShell(){
 const isBias=['daily','journal'].includes(S.page)
 const body=isBias?((useLocal()||synced)?(S.page==='daily'?dailyPage():bJournalPage()):noClose()):({wire:wirePage,live:liveHome,tape:tapePage,proof:proofPage}[S.page]||liveHome)()
 const warn=isBias&&!useLocal()&&synced?closeNotice():''
 return liveNav()+'<div id="shell">'+liveTop()+'<main class="page-'+S.page+' online">'+warn+body+
 `<div class="siteFoot"><span>独立研究 · 美东时间 · 仅作研究参考</span><span><a href="${auditURL}">策略复核</a>　<a href="Tidal-Design.html">设计报告</a>　<a href="https://github.com/DISKETR/nvda" target="_blank" rel="noopener">GitHub ↗</a></span></div></main></div>
 <nav class="bottom">${netNav.map(([k,g,t],i)=>btn('go:'+k,ic(g,20)+['总览','研判','行情','新闻','验证','来源'][i],k===S.page?'teal':'')).join('')}</nav>`
}
function oldNotice(){return `<div class="syncWarn">${ic('clock-3',15)} 收盘序列仅至 ${liveLast()?.date||'未知'}，${expected()?'最新应为 '+expected():'交易日历待更新'}。当前方向仅供历史回看。</div>`}
function closeNotice(){
 if(expired())return oldNotice()
 return desk.fail?`<div class="syncWarn" role="status">${ic('clock-3',15)} 更新未完成，显示 ${liveLast().date} 已核验收盘快照。${more('refreshDesk','重试')}</div>`:''
}
function noClose(){
 if(desk.loading)return '<div class="hint" role="status">正在读取 NVDA 日线…</div>'
 return `<section class="panel">${empty('收盘数据不可用',esc(desk.fail),btn('refreshDesk','重试','btn')+btn('import','导入本地日线','btn'))}</section>`
}
function liveCommand(a,v){
 switch(a){
 case 'marketCompare':openComparison(+v,modal==='marketCompare');return true
 case 'comparePlot':
  if(NVDAContext.periods.includes(+v)){
   go('daily',0,{compareDays:+v})
   $('relativePlot')?.scrollIntoView({block:'nearest'})
  }
  return true
 case 'compareDays':
  if(NVDAContext.periods.includes(+v)){
   change({compareDays:+v,zoom:{...S.zoom,biaschart:undefined}})
   document.querySelector('#relativePlot [aria-pressed="true"]')?.focus({preventScroll:true})
  }
  return true
 case 'verifySide':{
  const b=biasNow(),bFilter=v===undefined?(b.dir===1?1:b.dir===-1?2:0):+v
  const matches=journalRows(seriesForPage().slice(0,b.i+1),bFilter)
  go('journal',0,{bi:matches[0]?.i,bFilter,reviewThrough:b.i<synced.biases.length-1?b.date:null})
  return true
 }
 case 'qMetric':case 'qDay':case 'qSide':case 'qPage':case 'qInspect':case 'qEarly':case 'qBasis':case 'qReset':case 'qAll':
  qualityCommand(a,v);return true
 case 'marketGroup':case 'marketDays':case 'marketPath':changeMarket(a,v);return true
 case 'reviewSide':selectReview(+v);return true
 case 'reviewMode':change({byWindow:v==='1'});return true
 case 'reviewLatest':change({reviewThrough:null,qPage:0,qFilter:'all',qSide:0,marketPath:'',marketGroup:null,bi:null,bPage:0,bFilter:0,casePick:''});return true
 case 'reviewCase':{
  const path=v==='clear'||S.casePick===v?'':v
  const filter=S.bFilter===1||S.bFilter===2?S.bFilter:0
  selectReview(filter,path)
  return true
 }
 case 'peer':{
  if(!desk.m?.peers?.some(q=>q.symbol===v))return true
  if(S.page!=='tape')go('tape',0,{peer:v})
  else change({peer:v})
  $('peerQuotes')?.scrollIntoView({block:'center'})
  return true
 }
 case 'financial':{const target=$('reportFacts');if(target)target.scrollIntoView({block:'center'});return true}
 case 'refreshDesk':refreshDesk();return true
 case 'go':if(!Object.hasOwn(LIVE_NAMES,v))return true
  if(v===S.page&&(S.marketView||S.qualityView)){applyBiasCmd('btab',1);return true}
  if(v===S.page){scrollTo(0,0);return true}
  if(v==='daily'&&S.page==='journal'||v==='journal'&&S.page==='daily'){applyBiasCmd('btab',+(v==='journal'));return true}
  go(v);return true
 case 'span':change({days:+v,chartDay:null,zoom:{}});return true
 case 'lens':change({lens:+v,zoom:{}});return true
 case 'wireFilter':change({wireFilter:+v,limit:12});return true
 case 'moreNews':change({limit:(S.limit||12)+12});return true
 case 'peek':{const e=desk.n?.events[+v];if(e)openEvidence(e);return true}
 case 'quoteDate':{const i=synced?.biases.find(b=>b.date===v)?.i;if(i>=20)go('daily',0,{bi:i});return true}
 }
 return false
}
function publicSummary(){
 const b=liveLast()
 if(!b)return noClose()
 return `<section class="panel todaybias">
 <div class="twocol"><h2>${ic('compass',18)} 收盘研判 <small>${b.date} · 1–5 日</small></h2>${more('go:daily','查看依据')}</div>
 <div class="b-lead">${btn('go:daily',`<strong class="${dailyTone(b.dir)}">${ic(biasMark(b),23)}${b.name}</strong><b>${b.action}</b>`,'biasTitle')}<small>${publicChange(b)}</small></div>
 <div class="b-points">
 ${[['依据','teal',b.why],['条件','blue',publicCondition(b)],['失效','gold',b.dir?b.invalid+'，原判断失效。':'尚未确立方向，暂不设失效位。']].map(([t,c,s])=>btn('go:daily',label(t,c)+'<span>'+s+'</span>'+arrow,'b-line')).join('')}
 ${compareLine(closeEvidence(b))}
 </div><div class="b-foot">${btn('go:journal',ic('history',15)+' 逐日验证','more')}<a href="${auditURL}" class="more">价格规则 · 优势未证实 ${arrow}</a></div></section>`
}
function mainQuote(b){
 return `<div class="summarybar liveSummary"><div class="identity"><div class="namebutton"><div class="nvidia"><img src="assets/nv.svg" alt="NVIDIA"></div><div><div class="tickname">NVDA</div><div class="corp">英伟达 · NASDAQ · 半导体</div></div></div></div>
 <div class="price"><strong>${fmt(b.c)}</strong><div class="${dir(b.move)}">${ic(b.move>=0?'trending-up':'trending-down',16)}${signed(b.c-b.previous)}　${signed(b.move)}%</div></div>
 <div class="tstats">${[['开盘',fmt(b.o)],['最高',fmt(b.high)],['最低',fmt(b.low)],['成交量',fmt(b.vol/1e8)+' 亿']].map(([t,v])=>`<div><small>${t}</small><b>${v}</b></div>`).join('')}</div>
 ${btn('go:proof','<span><i class="dot"></i>常规收盘 · USD</span><small>'+b.date+' ET</small>','marketstatus')}</div>`
}
function liveChart(){
 if(!synced)return noClose()
 const lens=S.lens||0,span=S.days??1,length=[22,64,126,252][span]
 const rows=synced.raw.data.slice(-length),days=rows.map(r=>r[0])
 const seq=synced.biases.slice(-length)
 const selected=seq.find(x=>x.date===S.chartDay)
 const averages=x=>sw('gold','MA5　'+safeFmt(x.ma5))+sw('violet','MA20　'+safeFmt(x.ma20))
 function chartRead(x){
  const ready=x.i>=20
  const values=lens?['NVDA','SOX','IXIC'].map((key,k)=>{
   const series=synced.raw.peers[key]
   return ['NVDA','费半','纳指'][k]+' '+signedRate(deltaPct(series[x.i],series[seq[0].i]))
  }).join('　'):'开 '+fmt(x.o)+'　高 '+fmt(x.high)+'　低 '+fmt(x.low)+'　收 '+fmt(x.c)
  const body=x.date===S.chartDay||lens?values:'量比 '+volumeRatio(x)+'　·　点选图表切换日期'
  const action=ready?'data-do="quoteDate:'+x.date+'"':'disabled'
  return `<button id="chartRead" class="dayfoot" ${action}><span>${x.date}　${body}</span><span class="read-link">${ready?'当日研判'+arrow:'仅行情 · 前 20 日'}</span></button>`
 }
 const dateClick=i=>{
  const x=seq[i],el=$('chartRead')
  if(!x||!el)return
  S.chartDay=x.date
  replace()
  el.outerHTML=chartRead(x)
  if(!lens)$('kAverages').innerHTML=averages(x)
  icons()
 }
 const line=(s,key)=>s.map(x=>x[key]??null)
 const relative=k=>{let prices=synced.raw.peers[k].slice(-length);return prices.map(v=>+deltaPct(v,prices[0]).toFixed(2))}
 const plot=lens?dataChart('publicChart',days,[['NVDA',relative('NVDA'),'teal','area'],['费半',relative('SOX'),'blue'],['纳指',relative('IXIC'),'violet']],'%',258,'',dateClick):
 chartBox('publicChart',258,()=>{const u=css('up'),d=css('down')
 return {opt:{grid:[{left:5,right:54,top:12,height:'64%'},{left:5,right:54,top:'79%',height:'11%'}],
 axisPointer:{link:[{xAxisIndex:'all'}]},xAxis:[{...xbase(days),axisLabel:{show:false}},{...xbase(days),axisLabel:{...xbase(days).axisLabel,showMinLabel:false},gridIndex:1}],yAxis:[ybase(true),{...ybase(true),gridIndex:1,axisLabel:{show:false},splitLine:{show:false}}],
 series:[{type:'candlestick',name:'NVDA',data:rows.map(r=>r.slice(1,5)),itemStyle:{color:u,color0:d,borderColor:u,borderColor0:d},tooltip:{formatter:undefined},barMaxWidth:16},
 ...['ma5','ma20'].map((k,j)=>({type:'line',showSymbol:false,lineStyle:{width:1.4},itemStyle:{color:css(j?'violet':'gold')},name:k.toUpperCase(),data:line(seq,k)})),
 {type:'bar',xAxisIndex:1,yAxisIndex:1,name:'成交量 / 万股',data:seq.map(b=>({value:Math.round(b.vol/1e4),itemStyle:{color:(b.c>=b.o?u:d)+'99'}}))}]},click:p=>dateClick(p.dataIndex)}})
 const b=liveLast()
 return `<section class="panel stockchart onlinechart">${title(lens?'累计涨跌':'股价与成交量','',`<div class="toolbar">${seg('span',['1月','3月','6月','1年'],span)}${ib('lens:'+(1-lens),lens?'chart-candlestick':'chart-no-axes-combined',lens?'显示 K 线':'对比费半及纳指')}</div>`)}
 <div class="chartinfo">${lens?sw('teal','NVDA')+sw('blue','费半')+sw('violet','纳指'):'<span id="kAverages">'+averages(selected||b)+'</span>'}${btn('lens:'+(1-lens),lens?'日 K 线':'对比指数','more end')}</div>${plot}
 ${chartRead(selected||b)}</section>`
}
function openEvidence(e){
 hideModal();modal='news'
 $('dialog').innerHTML=title(esc(e.categoryName),'首发 · '+etStamp(e.iso),ib('close','x','关闭'))+
 `<div class="prose newsStory"><h3>${esc(e.title)}</h3><p>${esc(e.sourceName)}　${tag(esc(e.tone))}</p><h4>研究线索</h4><p>${esc(e.reason)}</p>
 <small>${e.session==='live'?'上次收盘后':esc(e.session)+' 收盘窗口'} · ${e.cached?'缓存来源':e.stale?'来源更新较早':'按首发去重'}。消息标签仅供检索，未参与价格回放。</small><p>${ext(e.url,'查阅原文')}</p></div>`
 $('dialog').showModal();icons()
}
function wireRows(items){
 if(!items.length)return empty(desk.checking?'正在核对新闻来源…':'该时间窗暂无可用消息',esc(desk.n?.issues?.[0]||'可在数据与来源页查看更新状态。'))
 return items.map(e=>btn('peek:'+desk.n.events.indexOf(e),`<div class="eventdate">${etStamp(e.iso).slice(5,10)}<small>${etStamp(e.iso).slice(11,16)}</small></div><div class="evt">${esc(e.title)}<small>${esc(e.sourceName)}　·　${esc(e.categoryName)}${e.cached?'　·　缓存':e.stale?'　·　较早来源':''}</small></div>${tag(esc(e.tone))}${arrow}`,'eventrow')).join('')
}
function wirePage(){
 const all=desk.n?.events||[],idx=S.wireFilter||0
 const data=all.filter(e=>!idx||e.category===['','company','earnings','policy','supply'][idx])
 return `<div class="subhead"><div><h1>新闻与事件</h1><small>美东首发时间 · 最近十个收盘窗口及盘后消息 · ${data.length} 项</small></div>${more('go:proof','核查来源')}</div><section class="panel">${seg('wireFilter',['全部','公司动态','财报','政策','产业链'],idx)}
 <div class="feed onlinefeed">${wireRows(data.slice(0,S.limit||12))}</div>${data.length>(S.limit||12)?btn('moreNews','加载更多','wide btn'):''}</section>
 <small>${esc(desk.n?.notice)}　${esc(desk.n?.issues?.join(' '))}</small>`
}
function deskCards(b){
 const m=desk.m,n=desk.n,a=n?.financial,fx=a?.facts
 const soxx=m?.benchmarks?.SOXX||[]
 const changes=soxx.length>=2?deltaPct(soxx.at(-1)[1],soxx.at(-2)[1]):null
 const media=n?.live?.events?.length||0
 const comparisons=b&&contextCards(b)
 const data=[
 ['经营基本面','building-2','teal',a?fiscalPeriod(a)+' · 季度营收':'财务背景待核对',Number.isFinite(fx?.revenueM)?fmt(fx.revenueM/100):'—',Number.isFinite(fx?.revenueM)?'亿美元':'',Number.isFinite(fx?.yoyPct)?'同比 '+signedRate(fx.yoyPct):'待核对',a?etStamp(a.iso).slice(0,10):'','financial'],
 ...(comparisons||[
 ['板块环境','chart-no-axes-combined','blue','半导体 ETF · SOXX',safeFmt(soxx.at(-1)?.[1]),'USD',signedRate(changes),soxx.at(-1)?.[0]||'','go:tape'],
 ['相对强弱','chart-candlestick','violet','对费半指数 · SOX',b?signed(b.exSOX):'—','pp',b?'对纳指 '+signed(b.exIX)+' pp':'暂无收盘',b?.date||'','go:daily']]),
 ['事件驱动','zap','gold','近期去重消息',n?.ok?n.events.length:'—','项',n?.ok?'收盘后新增 '+media+' 项':'等待核对',n?.ok?n.activeCount+' 路来源':'','go:wire']]
 return `<div class="catsection">${title('研究维度','',more('go:proof','数据口径'))}<div class="catgrid">${data.map(([t,g,k,s,v,u,d,stamp,action])=>btn(action,`<div class="ct"><span class="tile ${k}">${ic(g,17)}</span><b>${t}</b><span class="end">${arrow}</span></div><p>${s}</p><div class="liveVal">${v} <small>${u}</small></div><div class="catfoot"><small class="${k}">${d}</small><small>${stamp}</small></div>`,'panel cat')).join('')}</div></div>`
}
function closeInfo(){
 const m=desk.m,b=liveLast()
 const ind=k=>m?.benchmarks?.[k]?.at(-1)
 const q=m?.quote
 const rows=[['费城半导体指数',safeFmt(synced?.raw.peers.SOX.at(-1)),b?.date],['纳斯达克综合',safeFmt(synced?.raw.peers.IXIC.at(-1)),b?.date],['VIX 波动率',safeFmt(ind('VIX')?.[1]),ind('VIX')?.[0]],['美国十年期国债',ind('US10')?fmt(ind('US10')[1])+'%':'—',ind('US10')?.[0]]]
 return `<section class="panel">${title('市场参照','不同市场的观察日分别列示',more('go:tape','行情'))}${table(['指标','收盘值','观察日'],rows.map(([n,v,d])=>[n,v,d||'—']))}
 <div class="hint">${q?esc(q.source)+' · '+esc(q.session)+'　$'+safeFmt(q.price)+'<br>'+esc(q.time?etStamp(q.time):q.date)+(q.stale?' · 较早报价':''):'未取得额外报价，以上为常规收盘。'}<br><small>盘后成交与常规日线分开，价格可能不同。</small></div></section>`
}
function homeDetails(){
 return deskCards(liveLast())+
 `<div class="split"><section class="panel">${title('新闻与事件','按美东首发时间排序',more('go:wire','查看全部'))}<div class="feed onlinefeed">${wireRows(desk.n?.events.slice(0,5)||[])}</div></section><div class="stack">${closeInfo()}<section id="reportFacts" class="panel">${financialBox()}</section></div></div>`
}
function liveHome(){
 const b=liveLast()
 return (b?mainQuote(b)+closeNotice()+'<div class="hero">'+liveChart()+publicSummary()+'</div>':noClose())+
 `<div id="homeDetails">${homeDetails()}</div>`
}
function fiscalPeriod(f){
 const m=f?.title?.match(/\b(first|second|third|fourth)\s+quarter(?:\s+and)?\s+fiscal(?:\s+year)?\s+(20\d\d)\b/i)
 if(!m)return '财务公告'
 return 'FY'+m[2].slice(-2)+' Q'+(1+['first','second','third','fourth'].indexOf(m[1].toLowerCase()))
}
function financialBox(){
 const f=desk.n?.financial
 if(!f)return title('财报背景','暂无可核对的财报资料')
 const facts=f.facts||{},lines=[]
 if(Number.isFinite(facts.revenueM))lines.push('季度营收 '+fmt(facts.revenueM/100)+' 亿美元')
 if(Number.isFinite(facts.yoyPct))lines.push('营收同比 '+signedRate(facts.yoyPct))
 if(Number.isFinite(facts.outlookM))lines.push('下季收入指引中值 '+fmt(facts.outlookM/100)+' 亿美元')
 return title('财报背景',fiscalPeriod(f)+' · '+etStamp(f.iso))+'<p>'+esc(f.title)+'</p><p>'+(lines.length?lines.join('，')+'。':'新公告尚未提取财务数值，请查阅原文。')+'</p>'+ext(f.url,'NVIDIA 公告')+'<small>　以公告所述期间为准。</small>'
}
function tapePage(){
 const m=desk.m,b=liveLast(),list=[m?.quote,...(m?.peers||[])].filter(Boolean)
 return `<div class="subhead"><div><h1>行情与同业</h1><small>日线采用常规收盘，独立报价标记市场与时段。</small></div>${more('go:proof','来源')}</div>
 ${b?closeNotice():''}<div class="split">${liveChart()+closeInfo()}</div>
 <section id="peerQuotes" class="panel">${title('独立报价','IEX 与全市场收盘的成交范围不同。较早的报价仅供参考。')}
 ${list.length?table(['标的','美元','涨跌幅','口径','观察时间','来源'],list.map(q=>[S.peer===q.symbol?label(esc(q.symbol),'teal'):esc(q.symbol),fmt(q.price),rateText(q.pct),esc(q.session)+(q.stale?' · 较早报价':''),q.time?etStamp(q.time):esc(q.date),ext(q.url,q.source)])):empty(desk.checking?'正在同步…':'暂时无法核验报价')}</section>
 ${m?.common?.length>20?`<section class="panel">${title('原站收盘对照','最近 21 个共同收盘日 · 相对起始日涨跌 · SOXX 为 ETF')}<div class="chartinfo">${sw('teal','NVDA')+sw('blue','SOXX')+sw('violet','纳指')}</div>${benchmarkPlot(m.common.slice(-21))}</section>`:''}
 ${m?.bars?.length?`<section class="panel">${title('IEX 近期成交',(m.historyBackupAt?'原站备份 · ':'')+'IEX 单一场所 · 未复权 · 不参与收盘研判')}${table(['交易日','开','高','低','收','成交股数'],m.bars.slice(-10).reverse().map(([d,o,c,l,h,v])=>[esc(d),fmt(o),fmt(h),fmt(l),fmt(c),fmt(v,0)]))}</section>`:''}`
}
function benchmarkPlot(rows){return dataChart('peerTape',rows.map(x=>x.date),['nvda','soxx','ixic'].map((k,i)=>[k.toUpperCase(),rows.map(x=>+deltaPct(x[k],rows[0][k]).toFixed(2)),['teal','blue','violet'][i]]),'%',210)}
function proofPage(){
 const m=desk.m,n=desk.n
 return `<div class="subhead"><div><h1>数据与来源</h1><small>核对更新时间、公开数据和研究范围</small></div>${btn('refreshDesk',ic('refresh-cw',14)+'刷新','btn')}</div>
 <div class="grid2">
 <div class="stack"><section class="panel prose">${title('每日收盘研判',liveLast()?.date||'未通过校验')}
 <p>来自 Yahoo Finance 的 NVDA、费城半导体指数 SOX 和纳斯达克综合指数 IXIC。三项按常规交易日对齐。完整日线可用后才更新。最近应有收盘日为 ${expected()||'待核对'}。</p>
 <p>先按趋势、当日涨跌及相对两项指数的表现确定价格方向，再核对指数五日环境。参与条件与方向分别记录。新闻、IEX 成交、估值与财报不进入该版计算。</p>
 ${['NVDA','%5ESOX','%5EIXIC'].map((k,i)=>ext(BENCH_URL(k),['NVDA','SOX','IXIC'][i])).join('　')}　<a href="data/daily.csv" download>下载日线 ↓</a><p class="gold">${esc(desk.fail)}</p>
 <p>未扣交易费用，历史回放窗口存在重叠。量价规则没有经过充分验证。行情不构成买卖建议。</p></section>
 <section class="panel prose">${title('数据边界')}<p>最新研究与 2025 年 5 月的事件案例分开。原型中的期权、机构资金及部分卖方指标使用标明的模拟数据。仅在本浏览器保存导入日线、笔记及偏好。请勿录入敏感资料。</p>
 <p><a href="Tidal-NVDA.html">历史工作台</a>　<a href="NVDA-Logic-Audit.html">策略复核</a>　<a href="Tidal-Design.html">设计报告</a></p>
 ${btn('import','导入个人日线','btn')}　${btn('color','切换涨跌颜色','btn')}</section></div>
 <div class="stack"><section class="panel prose">${title('潮汐公开行情',etStamp(m?.asOf))}
 <p>原站快照中的 SOXX 为半导体 ETF，和研判页的费半指数不同。IEX 为单一交易场所，盘前盘后报价可与常规收盘价不同。直连不可用时尝试带原始时间的公开备份。未能核实时显示常规收盘或缺档。</p>
 ${Object.entries(TidalMarket.sources).map(([k,url])=>ext(url,({market:'市场快照',board:'IEX 报价',detail:'NVDA 报价',history:'IEX 日线'})[k])).join('　')}
 <p class="gold">${esc(m?.issues?.join(' '))}</p></section>
 <section class="panel prose">${title('潮汐公开新闻',etStamp(n?.checked))}<p>${n?.ok?'近期可用 '+n.activeCount+' / '+n.sourceCount+' 路。'+n.candidateCount+' 条候选，窗口内筛选去重后展示 '+n.events.length+' 条。':'暂无核验结果。'}按首发时点整理，可能含后来收录的报道，不作事前回测。</p>
 ${ext(TidalNews.endpoint,'新闻快照')}　${ext('https://github.com/DISKETR/tidal-macro','原项目')}<p class="gold">${esc(n?.issues?.join(' '))}</p></section>
 <section class="panel prose">${financialBox()}</section></div></div>`
}
function rememberClose(){
 if(!['daily','journal'].includes(S.page)||S.localData||!Number.isInteger(S.bi)){delete S.publicDay;return}
 if(synced)S.publicDay=synced.biases[S.bi]?.date
}
function restoreClose(){
 if(!synced||S.localData||!['daily','journal'].includes(S.page))return
 if(S.reviewThrough&&synced.biases.findIndex(b=>b.date===S.reviewThrough)<20){
  S.reviewThrough=null;S.qPage=0;S.casePick='';S.marketPath='';S.marketGroup=null;S.publicDay=null;S.bi=null;S.bFilter=0;S.bPage=0
  toast('原截止日已超出可见区间，已切换至最近收盘。')
  replace();return
 }
 if(!S.publicDay)return
 let i=synced.biases.findIndex(x=>x.date===S.publicDay)
 if(i<20){S.bFilter=0;S.casePick='';i=S.reviewThrough?reviewCut(synced.biases):synced.biases.length-1;toast('原日期已超出可见区间，已切换至最近收盘。')}
 S.bi=i
 const list=S.page==='journal'&&typeof journalRows==='function'?journalRows(synced.biases,S.bFilter):synced.biases.slice(20).reverse()
 const pos=list.findIndex(x=>x.i===i)
 if(pos<0&&S.marketView){S.bi=null;S.bPage=0}
 else if(pos<0){S.bFilter=0;S.casePick='';S.bPage=Math.floor(((S.reviewThrough?reviewCut(synced.biases):synced.biases.length-1)-i)/10)}
 else S.bPage=Math.floor(pos/10)
 replace()
}
// An unrelated feed must not re-mount the active chart or date picker.
function refreshView(source='close'){
 if(!LIVE)return
 if(modal){desk.pending=true;return}
 const state=$('checkStatus')
 if(state)state.textContent=checkStatus()
 document.querySelector('.liveTop [data-do="refreshDesk"]')?.classList.toggle('spinning',desk.checking)
 if(source==='status')return
 const biasPage=['daily','journal'].includes(S.page)
 if(biasPage&&(useLocal()||source!=='close'))return
 if(source==='market'&&$('peerWatch'))$('peerWatch').innerHTML=peerWatch()
 if(source!=='close'&&S.page==='live'&&$('homeDetails')){
  if(source!=='done'||!desk.n?.events?.length){
   $('homeDetails').innerHTML=homeDetails()
   icons()
  }
  return
 }
 if(S.page==='wire'&&source==='market')return
 if(S.page==='tape'&&(source==='news'||source==='done'&&(desk.m?.quote||desk.m?.peers?.length)))return
 render(scrollY)
}
// Both the Pages snapshot and a later response must pass the same checks.
function acceptCloses(text){
 if(!text||text.length>200000)throw Error('size')
 if(text===synced?.text)return false
 const next=customSeries(text,expected())
 if(next.raw.events.length||next.biases.length<200||next.biases.at(-1).date<(liveLast()?.date||''))throw Error('invalid')
 next.raw.public=true
 synced=next
 restoreClose()
 return true
}
function seedDesk(text){
 if(!text)return
 try{acceptCloses(text);desk.loading=false}catch{/* A missing or invalid seed falls back to the daily request. */}
}
async function loadCloses(){
 let changed=false
 const previousFailure=desk.fail
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000)
 try{
  const response=await fetch('data/daily.csv',{signal:controller.signal,credentials:'omit',cache:'no-cache',redirect:'error'})
  if(!response.ok)throw Error('HTTP')
  changed=acceptCloses(await response.text())
  desk.fail=''
 }catch{desk.fail='同步日线核验未通过。'+(synced?'保留上次有效收盘。':'请稍后重试或使用本地日线。')}
 finally{
  clearTimeout(timer);desk.loading=false
  if(changed||!synced||desk.fail!==previousFailure)refreshView()
 }
}
async function refreshDesk(initial=false){
 if(desk.checking)return
 desk.checking=true;desk.loading=!synced
 if(!initial)refreshView('status')
 const market=loadTidalMarket().then(m=>{desk.m=m;refreshView('market')})
 const news=TidalNews.load().then(n=>{desk.n=n;refreshView('news')})
 await Promise.allSettled([loadCloses(),market,news])
 desk.loaded=new Date().toISOString();desk.checking=false;refreshView('done')
}
function startDesk(){
 refreshDesk(true)
 let previous=expected()
 function verifyClock(){
  if(document.hidden||modal||desk.checking)return
  const next=expected(),changed=next!==previous
  previous=next
  const elapsed=Date.now()-Date.parse(desk.loaded)
  if(changed)refreshView()
  if(changed||elapsed>900000||expired()&&elapsed>300000)refreshDesk()
 }
 setInterval(verifyClock,60000)
 document.addEventListener('visibilitychange',verifyClock)
}
