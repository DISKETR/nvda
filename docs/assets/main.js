const LIVE=!location.pathname.endsWith('/Tidal-NVDA.html')
function icons(){lucide.createIcons()}
function render(y=0){
 zs.forEach(z=>z.ch.dispose());zs=[];drawers=[]
 document.body.className=[light?'light':'',red?'red':'',collapsed?'folded':'','mode'+S.mode].join(' ')
 $('app').innerHTML=LIVE?liveShell():S.page==='replay'?replay(eventBy(S.id)):nav()+'<div id="shell">'+topbar()+'<main class="page-'+S.page+'">'+(S.page==='home'?home():page())+'</main></div>'+bottomNav()
 icons();mount();scrollTo(0,y)
}
const replace=()=>{if(LIVE)rememberClose();S.scroll=scrollY;history.replaceState(S,'')}
function change(update){Object.assign(S,update);replace();render(S.scroll)}
function go(page,id=0,patch={}){
 hideModal();replace()
 S={...defaults,page,id,mode:S.mode,depth:(S.depth||0)+1,zoom:{},filters:{},...(page==='review'?{horizon:+id}:{}),...patch}
 if(LIVE)rememberClose();history.pushState(S,'',LIVE?location.pathname+location.search+(page==='live'?'':'#'+page+(S.qualityView?'/quality':S.marketView?'/market':'')):undefined);render()
 if(page==='calendar'&&id)document.querySelectorAll('.full')[id]?.scrollIntoView({block:'center'})
}
function back(){if(modal)hideModal();else if(S.depth)history.back();else go(LIVE?'live':'home')}
history.scrollRestoration='manual'
addEventListener('popstate',e=>{hideModal();S={...defaults,...(e.state||{})};if(LIVE)restoreClose();render(S.scroll)})
function results(v){
 let t=v.trim().toLowerCase(),match=(...a)=>a.join(' ').toLowerCase().includes(t)
 let html=quotes.filter(q=>match(q.code,q.name,q.cn,q.sector)).map(q=>`<div class="linebtn">${btn('symbol:'+q.code,'<b>'+q.code+'</b>　'+q.cn+'<span class="end '+dir(q.pct)+'">'+fmt(q.price)+'　'+signed(q.pct)+'%</span>','wide')}${star(q.code)}</div>`).join('')
 if(t)html+=DIM.map((name,i)=>match(name,...FIELDS[i])?btn('go:dim:'+i,ic(GLYPH[group(i)])+name+'<small class="end">'+CATS[group(i)]+'</small>','linebtn'):'').join('')+EVENTS.filter(x=>match(x.title,x.fact)).map(e=>btn('go:event:'+e.id,e.title+arrow,'linebtn')).join('')
 $('results').innerHTML=html||empty('没有匹配结果','请尝试 NVDA、毛利率或 H20');icons()
}
function hideModal(){if(modal){$('dialog').close();modal='';$('dialog').innerHTML='';if(LIVE&&desk.pending){desk.pending=false;queueMicrotask(refreshView)}}}
function showModal(type){
 hideModal();modal=type
 let content=type==='search'?`<input class="wide" type="search" id="find" placeholder="搜索标的、指标或事件" aria-label="搜索标的、指标或事件" autocomplete="off"><div id="results"></div>`:type==='settings'?`<div class="config">${[['主题','theme',light?'浅色':'深色'],['涨跌颜色','color',red?'红涨绿跌':'绿涨红跌'],['首页方案','about',modes['ABC'.indexOf(S.mode)]]].map(([t,a,v])=>btn(a,t+'<span class="end">'+v+'</span>'+arrow,'linebtn')).join('')}<p>方向标签使用文字辅助识别。研究分类的颜色固定。偏好保存在当前浏览器。</p>${btn('go:sources','数据与来源'+arrow,'linebtn')}</div>`:
 `<p>切换首页的研究路径。各方案共享同一组历史数据与详情页。</p>${modes.map((name,i)=>btn('mode:'+'ABC'[i],`<span class="tile ${COLOR[i]}">${'ABC'[i]}</span><span><b>${name} ${i===1?' · 推荐':''}</b><small>${['选中分类，同时对照指标、走势与证据。','从每日变化和四个入口逐层进入研究。','选中一条新闻，检查原文与股价反应。'][i]}</small></span>${S.mode==='ABC'[i]?ic('check'):arrow}`,'dimrow '+(S.mode==='ABC'[i]?'teal':''))).join('')}
 <p class="hint">历史截面为 2025/05/29 收盘。按 ⌘ K 搜索，Esc 返回。图表可点选、双指缩放或按住 Ctrl 滚轮缩放。标记与记录仅保存在本机。</p>${more('go:sources','数据口径与来源')}`
 $('dialog').innerHTML=title(({search:'研究搜索',settings:'显示偏好',about:'工作台方案'})[type],'',ib('close','x','关闭'))+content
 $('dialog').showModal();icons();if(type==='search'){results('');$('find').focus()}
}
function toggle(a,v,k){let i=a.indexOf(v);if(i>=0)a.splice(i,1);else a.push(v);save(k,a);return i<0}
function handle(cmd){
 let [a,v,x]=cmd.split(':'),n=+v,j=+x
 if(LIVE&&liveCommand(a,v,x))return
 switch(a){
 case 'go':
 if(v==='daily'&&S.page==='journal')return applyBiasCmd('btab',0)
 if(v==='daily'&&S.page==='daily'){hideModal();scrollTo(0,0);return}
 if(v==='daily'&&custom&&!LIVE)return go('daily',0,{localData:true})
 if(v==='dailySample')return go('daily')
 if(v==='event')S.selected=x
 if(v==='chart')return go(v,0,{period:S.period,kind:S.kind,marks:S.marks,ma:S.ma,focusDay:S.focusDay,zoom:{...S.zoom}})
 if(S.page==='home'&&v==='home'){hideModal();scrollTo(0,0);return}
 return go(v,x||0)
 case 'symbol':return go(v==='NVDA'?'home':'other',v)
 case 'replay':return go('replay',v)
 case 'back':return back()
 case 'search':case 'about':case 'settings':return showModal(a)
 case 'close':return hideModal()
 case 'theme':case 'color':case 'collapse':{
 if(a==='theme'){light=!light;save('light',light)}else if(a==='color'){red=!red;save('red',red)}else{collapsed=!collapsed;save('fold',collapsed)}
 let m=modal;change({});if(m)showModal(m);return}
 case 'star':{let on=toggle(stars,v,'stars');change({});if(modal==='search')results($('find').value);toast(v+(on?' 已加入关注':' 已取消关注'));return}
 case 'rem':{let on=toggle(reminders,n,'rem');change({});toast(on?'已在本机标记该日程':'已取消标记');return}
 case 'mode':go('home',0,{mode:v});return
 case 'pick':return change({pick:v,zoom:{}})
 case 'focus':case 'expiry':case 'strike':case 'growth':return change({[a]:n,zoom:{}})
 case 'imp':return change({imp:n,pick:n===2?'h':n===1?'q':'t',zoom:{}})
 case 'peer':return change({peer:v})
 case 'frequency':return change({frequency:n,zoom:{}})
 case 'period':return change({period:[22,64,125,241][n],zoom:{}})
 case 'kind':return change({kind:S.kind==='k'?'line':'k'})
 case 'ma':case 'marks':return change({[a]:!S[a]})
 case 'sub':return change({chartTab:n})
 case 'metric':change({metric:v});$('financial')?.scrollIntoView({block:'center'});return
 case 'jump':{let day=dates[eventIndex(eventBy(v))],state={focusDay:day,pickedEvent:v,period:dates.indexOf(day)>178?64:dates.indexOf(day)>116?125:241,zoom:{}};if(S.page==='chart'){change(state);$('stock').scrollIntoView({block:'center'})}else go('chart',0,state);return}
 case 'range':return change({range:ranges[n]})
 case 'clear':return change({filters:{},range:'近30天',date1:defaults.date1,date2:LAST})
 case 'filter':return change({showFilters:!S.showFilters})
 case 'horizon':return change({horizon:n,draft:'',result:''})
 case 'note':{let text=$('note').value.trim();if(!text){$('note').focus();toast('请先写下验证依据');return}
 notes.unshift({text,h:S.horizon,v:$('result').value,at:new Date().toLocaleString('zh-CN',{hour12:false})});let ok=save('notes',notes);change({draft:'',result:''});toast(ok?'已保存至本机':'浏览器未开放本地存储，本次会话内可见');return}
 default:return applyBiasCmd(a,v)
 case 'zoom':{let z=zs.find(z=>z.key===v),p=z.ch.getOption().dataZoom[0],step=(p.end-p.start)*.15
 z.ch.dispatchAction({type:'dataZoom',start:j?Math.max(0,p.start-step*j*2):0,end:j?p.end:100});return}
 }
}
document.addEventListener('click',e=>{let t=e.target.closest('[data-do]');if(t)handle(t.dataset.do);if(e.target===$('dialog')){let r=$('dialog').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)hideModal()}})
document.addEventListener('change',e=>{let t=e.target,c=t.dataset.c;if(t.id==='dailyFile')return stageCsv(t)
 if(c==='qFilter'||c==='qMarket')return qualityCommand(c,t.value)
 if(c==='tradeDay')return applyBiasCmd('session',t.value)
 if(c==='bFilter'){let n=+t.value;if(usePublic())return selectReview(n);let d=journalRows(seriesForPage(),n)[0];return change({bFilter:n,bPage:0,bi:d?.i})}
 if(t.id==='result')S.result=t.value;if(!c)return;if(c.startsWith('filter:'))change({filters:{...S.filters,[c.split(':')[1]]:t.value}});else change({[c]:t.value})})
document.addEventListener('input',e=>{if(e.target.id==='find')results(e.target.value);if(e.target.id==='note')S.draft=e.target.value})
document.addEventListener('keydown',e=>{if(!LIVE&&(e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'&&!['replay','daily','journal'].includes(S.page)){e.preventDefault();showModal('search')}else if(e.key==='Escape'){e.preventDefault();back()}else if(e.key==='Enter'&&e.target.id==='find')$('results').querySelector('button')?.click()})
let resized,prevWidth=innerWidth
addEventListener('resize',()=>{clearTimeout(resized);resized=setTimeout(()=>{if(innerWidth===prevWidth)return;prevWidth=innerWidth;render(scrollY)},100)})
if(!history.state){
 const route=location.hash.slice(1).split('/')
 if(['A','B','C'].includes(route[0]))S.mode=route[0]
 if(['daily','journal','chart','review','history','calendar','sources'].includes(route[1]))S.page=route[1]
 if(route[1]==='daily'&&custom&&route[2]==='local')S.localData=true
 if(route[1]==='event'&&EVENTS.some(e=>e.id===route[2])){S.page='event';S.id=route[2]}
 if(['cat','dim'].includes(route[1])&&/^([0-9]|10|11)$/.test(route[2])&&+route[2]<(route[1]==='cat'?4:12)){S.page=route[1];S.id=+route[2]}
}
if(LIVE){
 if(!history.state||!Object.hasOwn(LIVE_NAMES,S.page)){
  const hash=location.hash.slice(1)
  if(hash==='journal/quality')S={...defaults,page:'journal',qualityView:true}
  else if(hash==='journal/market')S={...defaults,page:'journal',marketView:true}
  else S={...defaults,page:Object.hasOwn(LIVE_NAMES,hash)?hash:'live'}
 }
 seedDesk($('publishedCloses')?.content.textContent)
 startDesk()
}
replace();render(S.scroll)
document.fonts.ready.then(()=>zs.forEach(z=>z.ch.resize()))

