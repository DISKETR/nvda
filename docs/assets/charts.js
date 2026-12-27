const css=k=>getComputedStyle(document.body).getPropertyValue('--'+k).trim(),mob=()=>innerWidth<720
const sw=(c,txt)=>`<span class="legend ${c}"><i></i>${txt}</span>`
function chartBox(key,height,fn,small=false){
 drawers.push([key,fn])
 return `<div class="graph" style="--gh:${height}px"><div role="img" aria-label="交互图表，悬停或点按查看数值" id="${key}" class="plot"></div>${small?'':`<div class="zooms">${ib('zoom:'+key+':1','minus','缩小区间视图')+ib('zoom:'+key+':-1','plus','放大区间视图')+ib('zoom:'+key+':0','rotate-ccw','恢复图表')}</div><div class="point" id="point${key}"></div>`}</div>`
}
function mount(){
 for (let [key,fn] of drawers){
 const el=$(key);if(!el)continue
 const ch=echarts.init(el,null,{renderer:'canvas',devicePixelRatio:Math.max(window.devicePixelRatio,1.75)})
 const {opt,click}=fn(ch)
 let zoom=S.zoom[key]
 const z={type:'inside',zoomOnMouseWheel:'ctrl',moveOnMouseMove:!mob(),preventDefaultMouseMove:false,filterMode:'filter',xAxisIndex:Array.isArray(opt.xAxis)?opt.xAxis.map((_,i)=>i):[0],minValueSpan:2,start:zoom?.[0]??0,end:zoom?.[1]??100}
 ch.setOption({animation:false,textStyle:{fontFamily:'Inter, PingFang SC, sans-serif',fontSize:11,color:css('muted')},tooltip:{trigger:'axis',confine:true,backgroundColor:css('pop'),borderColor:css('edge'),textStyle:{color:css('fg'),fontSize:12},axisPointer:{type:'line',lineStyle:{color:css('muted'),type:'dashed'}},extraCssText:'box-shadow:0 3px 14px #0002;max-width:95%;'},dataZoom:[z],...opt})
 ch.on('datazoom',()=>{let p=ch.getOption().dataZoom[0];S.zoom[key]=[p.start,p.end]})
 ch.on('click',p=>{if(p.seriesType==='scatter'){showDay(p.data.anchor);return}if(click)click(p)})
 ch.getZr().on('click',p=>{if(!p.target&&click&&ch.containPixel({gridIndex:0},[p.offsetX,p.offsetY])){let idx=ch.convertFromPixel({xAxisIndex:0},p.offsetX);click({dataIndex:idx})}})
 zs.push({key,ch})
 }
}
function xbase(names){return {type:'category',data:names,axisTick:{show:false},axisLine:{lineStyle:{color:css('line')}},axisLabel:{formatter:x=>String(x).length===10?x.slice(2).replaceAll('-','/'):x,fontSize:10.5,hideOverlap:true,color:css('muted'),margin:11}}}
function ybase(right=false,unit=''){return {type:'value',position:right?'right':'left',scale:true,splitNumber:4,splitLine:{lineStyle:{color:css('grid')}},axisLabel:{fontSize:10.5,formatter:'{value}'+unit,color:css('muted')}}}
function fill(c){return new echarts.graphic.LinearGradient(0,0,0,1,[{offset:0,color:c+'36'},{offset:1,color:c+'01'}])}
function dataChart(key,x,series,u='',h=260,dual='',click=null){
 return chartBox(key,h,()=>({opt:{grid:{left:5,right:x.length>20?27:10,top:22,bottom:9,containLabel:true},xAxis:xbase(x),yAxis:[ybase(false,u),...(dual?[ybase(true,dual)]:[])],
 series:series.map(([name,data,c,type='line',ax=0],k)=>({name,data,type:type==='area'?'line':type,yAxisIndex:ax,barMaxWidth:34,itemStyle:{color:css(c),borderRadius:[3,3,0,0]},lineStyle:{width:2},symbolSize:6,showSymbol:x.length<14,areaStyle:type==='area'?{color:fill(css(c))}:undefined,tooltip:{valueFormatter:v=>v===null?'缺少对照期':v+(ax?dual:u)}}))},click:p=>{let i=p.dataIndex;if(!x[i])return;$('point'+key).textContent=x[i]+'　'+series.map(s=>s[0]+' '+(s[1][i]===null?'缺少对照期':s[1][i]+(s[4]?dual:u))).join('　');if(click)click(i)}}))
}
function spark(a,c,type='line'){
 const lo=type=='bars'?0:Math.min(...a),hi=Math.max(...a),d=a.map((x,i)=>[1+i*100/(a.length-1),35-(x-lo)/(hi-lo||1)*31])
 return `<svg aria-hidden="true" viewBox="0 0 102 40" preserveAspectRatio="none" class="spark ${c}">${type=='bars'?d.map(([x,y],i)=>`<rect x="${i*(102/d.length)}" width="${75/d.length}" y="${y}" height="${37-y}" rx="1.3" fill="currentColor" opacity="${.38+.6*i/(d.length-1)}"/>`).join(''):`<defs><linearGradient id="${c}grad" x1="0" y1="0" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".27"/><stop offset="1" stop-color="currentColor" stop-opacity=".01"/></linearGradient></defs><path d="M${d.join(' L')} L101 39 L1 39Z" fill="url(#${c}grad)"/><path d="M${d.join(' L')}" stroke="currentColor" stroke-width="1.65" fill="none" stroke-linejoin="round"/>`}</svg>`
}
const daysFor=d=>EVENTS.filter(e=>dates.find(v=>v>=e.date)===d)
function candles(key,h,compact=false,cut=241){
 const week=!!S.frequency,len=S.period,source=week?weekly:DATA,rows=week?source.filter(r=>r[0]>=dates.at(-len)):source.slice(-len),xx=rows.map(r=>r[0])
 cut=source.length
 const skip=cut-xx.length,closes=source.map(r=>r[2]),M5=week?W5:ma(closes,5),M20=week?W20:ma(closes,20)
 const inBucket=d=>week?rows.find(r=>r[0]===d)[6].flatMap(daysFor).filter(x=>x.id!=='t').sort((a,b)=>+(b.level==='高')-+(a.level==='高')):daysFor(d)
 return chartBox(key,h,()=>{
 let up=css('up'),down=css('down'),muted=css('muted'),right=mob()?48:57
 let points=xx.flatMap((d,i)=>{let e=inBucket(d)[0];if(!e||['t','w'].includes(e.id)||(len>75&&e.level!=='高')||(len>150&&e.id==='s'))return []
 let c=css(({q:'teal',p:'teal',h:'gold',n:'blue',s:'violet',b:'blue',m:'blue'})[e.id]||'muted')
 return [{name:e.title,anchor:dates[eventIndex(e)],value:[d,0.73],itemStyle:{opacity:1,color:css('panel'),borderColor:c,borderWidth:1.25},label:{show:true,color:c,fontSize:10,fontWeight:600,formatter:e.badge}}]})
 let ind=S.chartTab,ema=(a,n)=>{let v=a[0];return a.map(x=>v=v+(x-v)*2/(n+1))},macd=ema(closes,12).map((x,i)=>x-ema(closes,26)[i]),dea=ema(macd,9)
 let rs=closes.map((c,i)=>{if(i<14)return null;let dx=closes.slice(i-13,i+1).map((v,j)=>v-closes[i-14+j]);return +fmt(100*avg(dx.map(d=>Math.max(d,0)))/avg(dx.map(Math.abs)),2)})
 let ohl=rows.map(r=>r.slice(1,5)),ymax=Math.max(...rows.map(r=>r[4])),ymin=Math.min(...rows.map(r=>r[3]))
 let tip=p=>{let j=p[0]?.dataIndex??0,r=rows[j],i=skip+j;if(!r)return '';return `<b>${r[0]}　NVDA ${week?'周末':'日线'}</b><br>开 ${fmt(r[1])}　收 ${fmt(r[2])}<br>高 ${fmt(r[4])}　低 ${fmt(r[3])}<br>成交 ${fmt(r[5]/1e8)} 亿股${ind===1?'<br>RSI '+(rs[i]??'—'):ind===2?'<br>DIF '+fmt(macd[i])+'　DEA '+fmt(dea[i]):''}${inBucket(r[0]).length&&S.marks?'<br>● '+inBucket(r[0])[0].title.slice(0,16)+'…':''}`}
 let axis=(g,show=false)=>({...xbase(xx),gridIndex:g,axisLine:{show:false},axisLabel:{show,color:muted,fontSize:10.5,formatter:v=>v.slice(5).replace('-','/'),interval:Math.max(1,Math.floor(xx.length/(mob()?5:9))),margin:8}})
 let sub=(name,data,c,type='line')=>({name,type,data:data.slice(skip,cut),showSymbol:false,itemStyle:{color:c},lineStyle:{width:1.3},xAxisIndex:1,yAxisIndex:1})
 let last=rows.at(-1)[2],lc=last>=rows.at(-2)[2]?up:down
 return {opt:{grid:[{left:18,right,top:12,height:'60%'},{left:18,right,top:'68%',height:'13%'},{left:18,right,top:'82%',bottom:24}],axisPointer:{link:[{xAxisIndex:'all'}]},tooltip:{trigger:'axis',confine:true,formatter:tip,backgroundColor:css('pop'),borderColor:css('edge'),textStyle:{fontSize:12,color:css('fg')},axisPointer:{type:'line',lineStyle:{color:muted,type:'dashed'}}},xAxis:[axis(0),axis(1),axis(2,true)],yAxis:[{...ybase(true),min:Math.floor(ymin-1),max:Math.ceil(ymax+1),splitNumber:5,axisLabel:{color:muted,fontSize:10.5,margin:9,showMinLabel:false,showMaxLabel:false,formatter:n=>Math.abs(n-last)<(ymax-ymin)*.08?"":fmt(n,2)}},{gridIndex:1,show:false,scale:ind===2},{gridIndex:2,min:0,max:1.5,show:false}],series:[
 {name:'NVDA',type:S.kind==='k'?'candlestick':'line',data:S.kind==='k'?ohl:rows.map(r=>r[2]),barMaxWidth:15,itemStyle:{color:up,color0:down,borderColor:up,borderColor0:down},lineStyle:{width:2,color:css('teal')},showSymbol:false,areaStyle:S.kind==='k'?undefined:{color:fill(css('teal'))},markLine:{silent:true,symbol:'none',lineStyle:{color:lc,width:1,type:'dashed'},label:{show:true,formatter:fmt(last),color:'#091118',fontWeight:650,backgroundColor:lc,fontSize:10.5,padding:[3,4],borderRadius:3,distance:1},data:[{yAxis:last}]}},
 ...(S.ma?[M5,M20].map((a,i)=>({type:'line',name:i?'MA20':'MA5',showSymbol:false,data:a.slice(skip,cut),lineStyle:{width:1.35,color:css(i?'violet':'gold')},silent:true})):[]),
 ...(ind===1?[sub('RSI',rs,css('violet'))]:ind===2?[sub('DIF',macd,css('blue')),sub('DEA',dea,css('gold')),sub('MACD',macd.map((x,i)=>2*(x-dea[i])),css('violet'),'bar')]:[{name:'成交量',type:'bar',xAxisIndex:1,yAxisIndex:1,barMaxWidth:15,data:rows.map(r=>({value:r[5],itemStyle:{color:r[2]>=r[1]?up:down,opacity:.5}}))}]),
 ...(S.marks?[{name:'事件',type:'scatter',data:points,symbol:'roundRect',symbolSize:mob()?17:19,xAxisIndex:2,yAxisIndex:2,z:10,clip:false,tooltip:{show:false}}]:[])
 ]},click:p=>{if(xx[p.dataIndex])showDay(xx[p.dataIndex])}}
 },compact)
}
function chartTools(expand=true){
 return `<div class="toolbar">${seg('period',['1月','3月','6月','全部'],[22,64,125,241].indexOf(S.period))}<span class="vr"></span>${ib('kind',S.kind==='k'?'chart-candlestick':'chart-line','切换折线与日 K')}${expand?ib('go:chart','maximize-2','展开 K 线与事件'):''}</div>`
}
function stockChart(large=false){
 return `<section class="panel stockchart">${title('股价与事件','',chartTools(!large))}
 <div class="chartinfo">${btn('ma',sw('gold','MA5　'+fmt((S.frequency?W5:M5).at(-1)))+sw('violet','MA20　'+fmt((S.frequency?W20:M20).at(-1))),S.ma?'':'off')}<span class="desktopOnly">${S.frequency?'周量　'+fmt(weekly.at(-1)[5]/1e8)+' 亿':'成交量　3.69 亿'}</span>${btn('marks',ic('flag',13)+'事件',S.marks?'teal':'muted')}</div>
 ${candles('stock',large?425:268,!large)}
 ${large?`<div class="footnote">${seg('sub',['成交量','RSI 14','MACD'],S.chartTab)}${seg('frequency',['日线','周线'],S.frequency||0)}<small>${link(MKT,'行情')}</small></div>`:''}
 <div id="selectedDay">${dayFoot(S.focusDay||'2025-05-28',large)}</div></section>`
}
function dayFoot(d,large=false){
 let i=dates.indexOf(d),r=DATA[i],items=daysFor(d),e=items[0],p=i<240?pct(closes[i+1],r[2]):null
 if(!large)return btn(e?'go:event:'+e.id:'go:chart',`<span class="miniDate">${d.slice(5).replace('-','/')}</span> ${e?label(e.badge==='财'?'财报':e.type,'teal'):''}<span class="truncate">${e?(e.id==='q'?'FY26 Q1 财报发布':e.title):'开 '+fmt(r[1])+'　收 '+fmt(r[2])}</span>${p?`<span class="end">次日 <b class="${dir(closes[i+1]-r[2])}">${p}</b></span>`:''}${arrow}`,'dayfoot')
 return `<div class="dayfull">${title(d+'　'+fmt(r[2])+' USD','开 '+fmt(r[1])+'　高 '+fmt(r[4])+'　低 '+fmt(r[3])+'　量 '+fmt(r[5]/1e8)+' 亿股',label(items.length+' 条关联事件','teal'))}${table(['前收盘','当日收盘','下一日','后 5 日'],[[i?fmt(closes[i-1]):'—',fmt(r[2]),p||'未到期',i+5<241?pct(closes[i+5],r[2]):'未到期']])}<small>后续涨跌以所选日收盘为基准。非交易日公告挂接下一交易日。</small>${items.length?items.map(eventRow).join(''):empty('这一天没有收录事件','仅展示样本内已收录的公开记录')}</div>`
}
function showDay(d){
 if(S.page==='home'&&S.mode==='C'){let e=daysFor(d)[0];if(e)return change({pick:e.id});}
 S.focusDay=d;S.pickedEvent=null
 if($('selectedDay')){$('selectedDay').innerHTML=dayFoot(d,S.page==='chart'||S.page==='dim'&&+S.id===7);if($('dayEvidence'))$('dayEvidence').innerHTML=dayEvidence(d);icons();if(mob()&&$('dayEvidence'))$('selectedDay').scrollIntoView({block:'nearest'})}
}
