const logo=`<svg viewBox="0 0 36 32" width="32" height="30" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round"><path d="M3 13C12 13 9 4 18 4S24 13 33 13"/><path d="M3 20c9 0 6-9 15-9s6 9 15 9" opacity=".8"/><path d="M3 27c9 0 6-9 15-9s6 9 15 9" opacity=".52"/></svg>`
const quotes=[{code:'NVDA',name:'NVIDIA',cn:'英伟达',sector:'半导体',price:139.19,diff:4.38,pct:3.25},...OTHERS],stockBy=s=>quotes.find(q=>q.code===s)||quotes[0]
const quote=()=>stockBy(S.page==='other'?S.id:'NVDA')
const pageNames={daily:'每日研判',journal:'逐日验证',home:'研究总览',cat:'研究分类',dim:'研究详情',chart:'股价与事件',history:'事件时间线',event:'事件详情',calendar:'催化剂日历',review:'研究判断与复盘',sources:'数据与来源',other:'标的速览',market:'市场总览',saved:'我的关注'}
function nav(){
 let n=(page,g,t)=>btn('go:'+page,ic(g,18)+'<span>'+t+'</span>','navitem '+((page===S.page||page==='daily'&&S.page==='journal'||page==='home'&&['cat','dim','other'].includes(S.page)||page==='history'&&S.page==='event')?'active':''),t)
 return `<aside class="rail">
 ${btn('go:home',logo+'<span>潮汐 <strong>Tidal Macro</strong></span>','brand','潮汐 Tidal Macro')}
 <div class="railflow"><div class="navlabel">交易工作台</div>
 <a class="navitem" href="./" aria-label="最新研究">${ic('radio',18)}<span>返回最新研究</span></a>
 ${n('market','panels-top-left','市场总览')+n('home','book-open-text','研究跟踪')+n('daily','compass','每日研判')+n('history','newspaper','新闻与事件')+n('calendar','calendar-days','财经日历')}
 <div class="navlabel">研究与复盘</div>
 ${n('chart','chart-candlestick','行情联动')+n('review','notebook-pen','判断与复盘')+n('sources','database','数据与来源')}
 ${['daily','journal'].includes(S.page)?`<div class="b-navnote"><small>研判数据</small><b>${useLocal()?'本地日线':'内置历史样本'}</b>${btn('import',ic('upload',14)+' 更新数据','more')}</div>`:`<div class="watch"><div>${btn('go:saved','我的关注','muted')}${ib('search','plus','添加或切换关注标的')}</div>
 ${stars.map(code=>{let q=stockBy(code);return btn('symbol:'+q.code,'<i class="dot"></i><b>'+q.code+'</b><span class="'+dir(q.pct)+'">'+signed(q.pct)+'%</span>','watchline '+(quote()===q?'selected':''))}).join('')||'<small>暂无关注</small>'}</div>`}</div>
 <div class="railend">${btn('settings',ic('settings-2',18)+'<span>显示偏好</span>','navitem','显示偏好')+btn('about',ic('circle-help',18)+'<span>原型说明</span>','navitem','原型说明')}</div></aside>`
}
const modes=['机构终端','研究总览','事件聚焦']
function topbar(){
 const crumb=S.page==='dim'?DIM[S.id]:S.page==='cat'?CATS[S.id]:pageNames[S.page]
 return `<header><div class="crumb">${ib('collapse','panel-left','折叠导航','noMobile')}${S.page!=='home'?ib('back','arrow-left','返回原位置','back-top'):btn('about',logo,'mobilebrand','原型说明')}
 ${btn('go:home','研究跟踪','noMobile')}<span class="noMobile">/</span>${['daily','journal'].includes(S.page)?btn('go:home','NVDA','ticker'):btn('search',quote().code+ic('chevron-down',13),'ticker')}${S.page==='home'?'':`<span>/</span><b>${crumb}</b>`}</div>
 <div class="righttools"><a href="./" class="more teal">最新研究</a>${btn('about',ic('layers-3',15)+modes['ABC'.indexOf(S.mode)]+ic('chevron-down',13),'modebtn','切换设计方案')}<span class="vr"></span>
 ${['daily','journal'].includes(S.page)?btn('rules',ic('history',15)+biasVersion,'asof'):btn('go:sources',ic('history',15)+'历史快照 <b>2025/05/29</b>','asof')}
 ${['daily','journal'].includes(S.page)?'':btn('search',ic('search',17)+'<kbd>⌘ K</kbd>','searchbtn','搜索标的或研究页面')}
 ${ib('theme',light?'moon':'sun','切换深浅主题','noMobile')+ib('settings','sliders-horizontal','显示偏好','mobileOnly')}</div></header>`
}
function bottomNav(){
 return `<nav class="bottom">${[['home','layout-dashboard','总览'],['daily','compass','研判'],['chart','chart-candlestick','行情'],['history','newspaper','事件'],['calendar','calendar-days','日历'],['review','notebook-pen','复盘']].map(([v,g,t])=>btn('go:'+v,ic(g,20)+t,(S.page===v||(v==='history'&&S.page==='event')||(v==='daily'&&S.page==='journal')||v==='home'&&['cat','dim','other'].includes(S.page))?'teal':'')).join('')}</nav>`
}
function star(code){return ib('star:'+code,'star',stars.includes(code)?'取消关注':'添加关注',stars.includes(code)?'starred':'')}
function quoteHead(){
 let q=quote()
 return `<div class="summarybar">
 <div class="identity">${btn('search',`<div class="nvidia">${q.code==='NVDA'?'<svg role="img" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><title>NVIDIA</title><path d="M8.948 8.798v-1.43a6.7 6.7 0 0 1 .424-.018c3.922-.124 6.493 3.374 6.493 3.374s-2.774 3.851-5.75 3.851c-.398 0-.787-.062-1.158-.185v-4.346c1.528.185 1.837.857 2.747 2.385l2.04-1.714s-1.492-1.952-4-1.952a6.016 6.016 0 0 0-.796.035m0-4.735v2.138l.424-.027c5.45-.185 9.01 4.47 9.01 4.47s-4.08 4.964-8.33 4.964c-.37 0-.733-.035-1.095-.097v1.325c.3.035.61.062.91.062 3.957 0 6.82-2.023 9.593-4.408.459.371 2.34 1.263 2.73 1.652-2.633 2.208-8.772 3.984-12.253 3.984-.335 0-.653-.018-.971-.053v1.864H24V4.063zm0 10.326v1.131c-3.657-.654-4.673-4.46-4.673-4.46s1.758-1.944 4.673-2.262v1.237H8.94c-1.528-.186-2.73 1.245-2.73 1.245s.68 2.412 2.739 3.11M2.456 10.9s2.164-3.197 6.5-3.533V6.201C4.153 6.59 0 10.653 0 10.653s2.35 6.802 8.948 7.42v-1.237c-4.84-.6-6.492-5.936-6.492-5.936z"/></svg>':q.code[0]}</div><div><div class="tickname">${q.code} ${ic('chevron-down',15)}</div><div class="corp">${q.cn} · NASDAQ · ${q.sector}</div></div>`,'namebutton','切换研究标的')}${star(q.code)}</div>
 <div class="price"><strong>${fmt(q.price)}</strong><div class="${dir(q.pct)}">${ic(q.diff>=0?'trending-up':'trending-down',16)}${signed(q.diff)} &nbsp;${signed(q.pct)}%</div></div>
 ${q.code==='NVDA'?`<div class="tstats">${[['市值','3.40 万亿'],['最高','143.49'],['最低','137.91'],['成交量','3.69 亿']].map(([t,v])=>`<div><small>${t}</small><b>${v}</b></div>`).join('')}</div>`:''}
 ${btn('go:sources','<span><i class="dot"></i>已收盘 · USD'+(q.code==='NVDA'?'<em class="cap"> · 市值 3.40 万亿</em>':'')+'</span><small><em>历史快照 2025/</em>05/29 16:00 ET</small>','marketstatus')}</div>`
}
function alertBlock(){
 let e=EVENTS.find(e=>e.level==='高'&&e.date>='2025-05-28');if(!e)return ''
 return btn('go:event:'+e.id,`<strong>${ic('triangle-alert',17)} 重大事件</strong><span class="alertText">H20 出口限制导致 Q1 计提 <span class="nowrap">45 亿美元，</span><span class="newLine">Q2 指引已含约 80 亿美元收入损失</span></span><small>05/28 16:21 ET　·　NVIDIA IR　·　利空 · 1–3 个月</small><span class="verified">${ic('badge-check',14)} 已确认</span>${arrow}`,'alert')
}
function brief(){
 return `<section class="panel brief">${title(ic('notebook-text',18)+'今日研究摘要','',more('go:review','多周期判断'))}
 <div class="briefcontent"><div class="briefhead"><h3>营收超预期，毛利率承压</h3>${btn('go:event:t','财报后首日高开 5.52%，收盘涨幅收窄至 3.25%。','intraday')}</div>
 ${[['利多','数据中心收入同比增长 73%，占营收近九成。','go:dim:0'],['利空','H20 计提拖累毛利率，环比降 12.5 个百分点。','go:event:q'],['分歧','Q2 指引中值低于共识，区间仍覆盖共识。','go:dim:5']].map(([t,s,a])=>btn(a,tag(t)+'<span>'+s+'</span>'+arrow,'briefrow')).join('')}
 </div>${btn('go:review:1',ic('scan-eye',16)+'<b>待验证</b><span>下一季毛利率能否回到 71.3% 以上？</span>','verifyline')}</section>`
}
const CATDATA=[
 ['数据中心带动收入增长','季度营收','440.62','亿美元','同比 +69%','up','FY26 Q1',Q.map(q=>q.rev),'bars'],
 ['盈利增长消化部分估值','市盈率 TTM','44.90','×','第 '+rank(240)+' 百分位','blue','241 日',pe.slice(-62),'line'],
 ['财报后放量，盘中回落','当日成交量','3.69','亿股','均量 '+fmt(volRatio)+'×','violet','20 日',vols.slice(-20),'bars'],
 ['出口限制影响下季指引','Q2 收入影响','−80','亿美元','公司预计','gold','05/28',[],'risk']]
function cats(compact=false){
 return `<div class="catgrid ${compact?'compact':''}">${CATS.map((n,i)=>{let [s,t,v,u,x,c,ts,a,k]=CATDATA[i]
 return btn('go:cat:'+i,`<div class="ct"><span class="tile ${COLOR[i]}">${ic(GLYPH[i],17)}</span><b>${n}</b>${biasTag(lastBias.categories[i])}${arrow}</div>
 <p>${s}</p><div class="catbody"><div><small>${t}</small><div class="catval">${v}<span>${u}</span></div></div>${i===3?' <div class="riskmet"><span>05/28</span><b>公司指引</b></div>':spark(a,COLOR[i],k)}</div>
 <div class="catfoot"><span class="${c}">${x}</span><small>${i===3?'1 项重大披露':ts}</small></div>`,'cat panel')}).join('')}</div>`
}
function eventRow(e,sel=false){
 if(typeof sel!=='boolean')sel=false
 let mult=e.more.length?'<span class="multi">'+ic('layers',12)+' '+(1+e.more.length)+' 来源</span>':''
 return btn((sel?'pick:':'go:event:')+e.id,`<div class="eventdate">${e.date.slice(5).replace('-','/')}<small>${e.time||'仅日期'}</small></div><div class="eventdot ${e.level==='高'?'gold':''}"></div><div class="evt"><b>${e.title}</b><small>${e.src} <i>·</i> ${CATS[group(e.dims[0])]} ${mult}</small></div>${tag(e.tone)}${arrow}`,'eventrow '+((sel?S.pick:S.selected)===e.id?'current':''))
}
function feed(a=EVENTS){return `<div class="feed">${a.map(e=>eventRow(e)).join('')}</div>`}
function calendar(full=false){
 return `<section class="panel calendar">${title(full?'未来重要催化剂':'近期催化剂',full?'计划按 05/29 当时可用日程整理。星标仅保存在本机。':'',full?label(reminders.length+' 项已标记','teal'):more('go:calendar','全部日历'))}
 ${CAL.slice(0,full?CAL.length:4).map(([d,t,st,tm,n,url],i)=>`<div class="calrow ${full?'full':''}"><div class="caldate">${d}</div><div class="caltext">${full?'<b>'+t+'</b>':btn('go:calendar:'+i,t)}<small>${tm}　·　${st}</small>${full?'<p>'+n+'</p>'+link(url,'参考原文'):''}</div>${ib('rem:'+i,reminders.includes(i)?'bell-ring':'bell',reminders.includes(i)?'取消本地标记':'标记到本地日历',reminders.includes(i)?'teal':'muted')}</div>`).join('')}</section>`
}
function horizonBar(){return `<section class="panel horizons">${title('多周期研究判断','',more('go:review','查看复盘'))}<div>${THESIS.map(([t,d,u,v],i)=>btn('go:review:'+i,`<b>${t} <small>${d}</small></b> ${tag(u)}<p>${v}</p>`)).join('')}</div></section>`}
function homeB(){
 return `<div class="hero">${stockChart()}${dailySummary()}</div>
 <div class="catsection">${title('研究维度','',btn('go:sources',ic('database',13)+'数据口径','more'))}${cats()}</div>
 <div class="split entries"><section class="panel">${title('研究事件时间线','',more('go:history','查看全部'))+feed(EVENTS.slice(0,4))}</section>${calendar()}</div>${horizonBar()}`
}
function homeA(){
 let i=S.focus
 let lists=[[['营业收入','440.62 亿','+69.2%'],['数据中心','391.12 亿','+73.3%'],['GAAP 毛利率','60.5%','−17.9 pp'],['稀释 EPS','$0.76','+26.7%']],[['滚动市盈率','44.90×','23 分位'],['TTM EPS','$3.10','4 财季'],['Q1 营收','440.62 亿','+1.74%'],['Q2 指引','450 亿','−0.46%']],[['开盘价','142.25','+5.52%'],['收盘价','139.19','+3.25%'],['成交量','3.69 亿','1.72×'],['MA20','126.92','日线']],[['H20 费用','45 亿','Q1 实际'],['收入影响','约 80 亿','Q2 预计'],['Q2 指引','450 亿','±2%'],['Q2 毛利率','71.8%','±50 bp']]]
 let charts=[['营收 · 亿美元',Q.map(q=>q.q),Q.map(q=>+(q.rev/100).toFixed(2))],['滚动市盈率 · 倍',dates.slice(-64),pe.slice(-64)],['成交量 · 亿股',dates.slice(-64),vols.slice(-64).map(v=>+(v/1e8).toFixed(2))],['GAAP 毛利率 · %',Q.map(q=>q.q),Q.map(q=>q.gm)]],c=charts[i]
 return `<div class="terminal"><section class="panel">${title('研究矩阵','选择分类以联动右侧数据与证据')}
 ${CATS.map((n,j)=>btn('focus:'+j,`<span><b>${n}</b><small>${CATDATA[j][0]}</small></span><strong class="${COLOR[j]}">${CATDATA[j][2]}<small>${CATDATA[j][3]}</small></strong>`,'matrix '+(i===j?'current':''))).join('')}
 ${btn('go:cat:'+i,'进入'+CATS[i]+arrow,'primary wide')}</section>
 <section class="panel">${title(c[0],['按财季 · 同比','241 日分位 · 预期差','较前收 · 20 日量比','披露值与展望'][i],more('go:dim:'+GROUP[i][i===1?1:0],'深入分析'))}
 ${dataChart('matrix',c[1],[[c[0],c[2],COLOR[i],i%2?'area':'bar']],'',140)}
 ${table(['指标','观察值','参照'],lists[i])}</section><section class="panel">${title('关联证据','',more('go:history'))}${feed(EVENTS.filter(e=>e.dims.some(d=>group(d)===i)).slice(0,5))}</section></div>
 <div class="split">${stockChart()+brief()}</div><div class="split">${horizonBar()+calendar()}</div>`
}
function homeC(){
 let e=eventBy(S.pick)
 return `<div class="eventdesk"><section class="panel">${title('事件追踪','点击消息联动右侧证据与价格',more('go:history','筛选'))}${seg('imp',['全部','高重要性','仅利空'],S.imp||0)}<div class="feed">${EVENTS.filter(x=>!S.imp||(S.imp===1?x.level==='高':x.tone==='利空')).map(e=>eventRow(e,true)).join('')}</div></section>
 <div class="stack"><section class="panel">${title(e.title,e.date+' '+e.time+' · '+e.src,tag(e.tone))}
 <p>${e.fact}</p><div class="hint">${e.read}</div><div class="footnote">${link(e.url,'查看原始证据')+more('go:event:'+e.id,'查看完整判断')}</div></section>
 ${reaction(e)}${smallEventChart(e)}</div></div>${cats(true)}<div class="split">${brief()+calendar()}</div>${horizonBar()}`
}
function home(){return quoteHead()+alertBlock()+(S.mode==='B'?'':dailyStrip())+({A:homeA,B:homeB,C:homeC}[S.mode])()}
