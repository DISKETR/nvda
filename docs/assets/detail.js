const head=(t,s='',a='')=>`<div class="subhead"><div><h1>${t}</h1>${s?'<small>'+s+'</small>':''}</div><div class="actions">${a}</div></div>`
function stats(data){return `<div class="stats panel" style="--n:${data.length}">${data.map(([l,v,t,c='muted'])=>`<div><small>${l}</small><strong>${v}</strong><small class="${c}">${t}</small></div>`).join('')}</div>`}
function tabs(i){return `<div class="tabs">${CATS.map((c,j)=>btn('go:cat:'+j,ic(GLYPH[j],16)+c,i==j?'on':'')).join('')}</div>`}
function catPage(i){
 let data=[
 [['总营收','440.62 亿','同比 +69.2%','up'],['数据中心','391.12 亿','同比 +73.3%','up'],['毛利率','60.5%','环比 −12.5 pp','down'],['自由现金流','261.35 亿','公司口径']],
 [['市盈率 TTM','44.90×','241 日 · 23 分位'],['TTM EPS','$3.10','GAAP · 稀释'],['营收预期差','+1.74%','FY26 Q1','up'],['指引预期差','−0.46%','FY26 Q2','down']],
 [['收盘价','$139.19','+3.25%','up'],['成交量','3.69 亿股','前 20 日均量的 1.72 倍'],['MA5','$134.72','5 日均价'],['MA20','$126.92','20 日均价']],
 [['本月重大披露','2 项','5 月 · 去重'],['H20 计提','45 亿','FY26 Q1 实际'],['收入影响','约 80 亿','Q2 预计损失'],['待跟踪日程','7 项','包含待定日期']]
 ]
 return tabs(i)+head(CATS[i],['增长能否转化为持续的利润与现金流？','股价中包含了多少盈利预期？','量价与持仓是否支持同一个判断？','哪些新信息会改变现有假设？'][i],label('NVDA · 05/29','teal'))+stats(data[i])+`<div class="split"><section class="panel">${title('研究维度','',label(GROUP[i].length+' 个维度','muted'))}
 ${GROUP[i].map(d=>btn('go:dim:'+d,`<span class="tile ${COLOR[i]}">${ic(['file-chart-column','users','network','cpu','globe','scale','layers','chart-candlestick','contact','landmark','handshake','radio'][d],19)}</span><span><b>${DIM[d]}</b><p>${GUIDES[d][0]}</p><small>${FIELDS[d].length} 项跟踪指标　·　${related(d).length} 条关联证据</small></span>${arrow}`,'dimrow')).join('')}</section>
 <section class="panel">${title('关键证据','',more('go:history','时间线'))}${feed(EVENTS.filter(e=>e.dims.some(d=>group(d)===i)).slice(0,5))}</section></div>${i===0?trends():i===1?valuationChart():i===2?stockChart():calendar()}`
}
const fm=[['rev','总营收'],['dc','数据中心'],['gaming','游戏'],['auto','汽车'],['gm','毛利率'],['om','营业利润率'],['op','营业利润'],['net','净利润'],['eps','稀释 EPS'],['fcf','自由现金流'],['ar','应收账款'],['inv','库存']]
Q.forEach(q=>q.om=q.op/q.rev*100)
const unit=k=>['gm','om'].includes(k)?'%':k==='eps'?'美元':'亿美元'
function fval(k,i,g=0){
 let cur=Q[i],prev=Q[i-(g===1?4:1)];if(!cur||g&&!prev)return null
 let n=cur[k],is=unit(k)==='%'
 return +(g?(is?n-prev[k]:100*(n/prev[k]-1)):is||k==='eps'?n:n/100).toFixed(g||is?1:2)
}
function changeText(k,i,g){let n=fval(k,i,g);return n==null?'—':`<span class="${dir(n)}">${signed(n,1)}${unit(k)==='%'?' pp':'%'}</span>`}
function trends(){
 let k=S.metric,g=S.growth,m=fm.find(a=>a[0]===k)[1],u=g?unit(k)==='%'?'pp':'%':unit(k),b=k==='gm'?'rev':'gm',v=g?b==='gm'?'pp':'%':unit(b),labelB=b==='rev'?'营收':'毛利率'
 return `<section class="panel">${title('财务趋势','',seg('growth',['原值','同比','环比'],g))}<div class="twocol wrap"><select aria-label="财务趋势指标" data-c="metric">${fm.map(([x,y])=>`<option value="${x}" ${x===k?'selected':''}>${y}</option>`).join('')}</select><div class="ts">${sw('teal',m+' · '+u)+sw('gold',labelB+' · '+v)}</div></div>
 ${dataChart('financial',Q.map(q=>q.q),[[m,Q.map((q,i)=>fval(k,i,g)),'teal','bar'],[labelB,Q.map((q,i)=>fval(b,i,g)),'gold','line',1]],u==='亿美元'?'':u,258,v==='亿美元'?'亿':v)}
 <div class="footnote"><small>FY24 Q1 – FY26 Q1 · GAAP，FCF 为公司口径${g?'。空列缺少可比期。':''}</small>${link(ER,'财报原文')}</div></section>`
}
function discrepancy(){
 return `<section class="panel">${title('实际值与市场预期','营收 · 亿美元　|　市场共识为媒体报道值')}
 ${table(['财季','实际 / 指引中值','共识','差异'],[['Q1 实际','440.62','433.10','<b class="up">+1.74%</b>'],['Q2 指引','450.00','452.10','<b class="down">−0.46%</b>']])}
 <p class="hint">Q2 共识在公司 441–459 亿美元指引范围内。媒体未披露样本与采集时间，不能还原盘前预测。</p><div class="footnote">${link(FIN.consensusUrl,'StreetInsider · 05/28')+link(ER,'公司指引')}</div></section>`
}
function documents(){
 return `<section class="panel">${title('财报原文与电话会议','FY26 Q1 · 2025/05/28 美东时间')}
 ${[[ER,'16:21','业绩公告 · 8-K','当季财务报表、下一季公司指引'],[FIN.filingUrl,'16:32','SEC · 10-Q','库存承诺、风险因素与回购'],[FIN.callUrl+'#page=3','17:00','财报电话会实录 · PDF','第 3 页产品结构，第 7 页利润率']].map(([url,t,x,s])=>`<a class="doc" href="${url}" target="_blank" rel="noopener">${ic('file-text',18)}<span><b>${x}</b><small>${s}</small></span><small>${t}</small>${ic('arrow-up-right',15)}</a>`).join('')}</section>`
}
function financial(){
 return stats([['季度营收','$44.06B','同比 +69.2%','up'],['毛利率','60.5%','环比 −12.5 pp','down'],['净利润','$18.78B','同比 +26.2%','up'],['稀释 EPS','$0.76','GAAP · 已拆股调整']])+`<div class="research"><div class="stack">${trends()}
 <section class="panel">${title('关键财务指标','单位为亿美元，EPS 为美元。选择指标可切换趋势。')}
 ${table(['指标','FY25 Q4','FY26 Q1','同比','环比'],fm.map(([k,n])=>[btn('metric:'+k,n,k===S.metric?'teal':''),...([7,8].map(i=>fmt(fval(k,i),unit(k)==='%'?1:2)+(unit(k)==='%'?'%':''))),changeText(k,8,1),changeText(k,8,2)]))}
 <div class="footnote">${link(FIN.trendUrl,'分市场收入表')+link(Q[7].url,'上一季财报')}</div></section></div><div class="stack">${discrepancy()+documents()}
 <section class="panel prose">${title('管理层披露')}<h4>业绩指引</h4><p>${FIN.guide}</p><h4>电话会重点</h4><p>${FIN.call}</p><h4>资本回报</h4><p>${FIN.capital}</p>${more('go:event:q','核查 H20 影响')}</section></div></div>`
}
function valuationChart(){
 let sort=pe.slice().sort((a,b)=>a-b),mid=sort[120]
 return `<section class="panel">${title('历史估值分位','P/E TTM · 按当日已公开的四季稀释 EPS 计算',label('241 个交易日','blue'))}
 <div class="row">${sw('blue','滚动市盈率')+sw('gold','截至当日的历史中位数')}</div>
 ${dataChart('pe',dates,[['P/E',pe,'blue','area'],['历史中位数',pe.map((v,i)=>{let x=pe.slice(0,i+1).sort((a,b)=>a-b);return +((x[Math.floor(i/2)]+x[Math.ceil(i/2)])/2).toFixed(2)}),'gold']],'×',250)}
 <div class="range"><span style="left:${rank(240)}%"></span></div><div class="twocol"><small>最低 ${sort[0]}×</small><b class="blue">当前 ${rank(240)} 分位</b><small>中位 ${mid}×</small><small>最高 ${sort.at(-1)}×</small></div></section>`
}
function valuation(){
 return stats([['市盈率 TTM','44.90×','GAAP 稀释 EPS $3.10'],['历史分位',rank(240)+'%','自 2024/06/12 起'],['预期市盈率','32.37×','模拟 · NTM','gold'],['隐含盈利增长','38.2%','模拟 · 固定 32.5×','gold']])+`<div class="research"><div class="stack">${valuationChart()}
 <section class="panel">${title('同行业估值比较','统一采用未来 12 个月预测 · 05/29',label('模拟数据','gold'))}
 ${table(['公司','Forward PE','PEG','PS','EV/EBITDA'],[['NVDA','32.37×','1.23','18.6×','26.5×'],['AMD','31.18×','1.45','7.5×','21.2×'],['AVGO','29.80×','1.61','14.5×','23.6×'],['MU','12.60×','0.81','3.9×','8.1×']])}
 <p class="hint">模拟情景下，若未来合理市盈率设为 32.5 倍，当前股价要求每股盈利达到 ${fmt(139.19/32.5)} 美元。相对过去四季 3.10 美元增长约 38.2%。假设改变时，隐含增速也会改变。</p></section></div><div class="stack">${discrepancy()}
 <section class="panel">${title('分析师盈利预测变化','固定 FY26 · 稀释 EPS / 美元',label('模拟数据','gold'))}${dataChart('revisions',['03/31','04/15','04/30','05/15','05/27','05/29'],[['FY26 EPS',[4.41,4.25,4.14,4.16,4.2,4.12],'violet','area']],'',155)}
 ${table(['截至 05/29','最新','本月变化'],[['FY26 EPS','$4.12','−$0.02'],['未来 12 个月','$4.30','+$0.06'],['目标价中位数','$158','−$2'],['正面评级','32 / 42','−1']])}<small>预测、评级及同业倍数基于演示假设，未接入卖方历史数据库。</small></section></div></div>`
}
const chain=[
 [[12,18,30,46,92,64,37,28,13],[31,42,58,29,17,13,9,6,3]],
 [[16,19,45,58,66,81,42,22,8],[39,56,51,23,19,10,7,5,3]],
 [[49,47,66,89,119,88,158,54,44],[91,130,96,64,41,38,26,13,12]]]
const strikes=[120,125,130,135,140,145,150,155,160],exps=['05/30','06/06','06/20']
function options(){
 let [calls,puts]=chain[S.expiry],idx=S.strike,ratio=avg(puts)/avg(calls),m=strikes[calls.indexOf(Math.max(...calls))],n=strikes[puts.indexOf(Math.max(...puts))]
 return `<div class="warning">${ic('flask-conical')}以下期权链、资金与波动率为模拟数据，未连接交易所或机构持仓库。行情基准为真实收盘价。</div>`+stats([['30 日 ATM IV','46.2%','模拟 · 较前日 −9.6 pp','gold'],['IV Rank','38 / 100','模拟 · 52 周范围'],['持仓 Put/Call',fmt(ratio),'所选期限 · 9 档'],['最大看涨持仓','$'+m,'到期日 '+exps[S.expiry]]])+`<div class="research"><div class="stack">
 <section class="panel">${title('期权持仓分布','',seg('expiry',exps,S.expiry))}<div class="twocol"><div class="ts">${sw('teal','Call')+sw('violet','Put')}</div><small>行权价 USD · 千张 · 模拟</small></div>
 ${dataChart('oi',strikes.map(String),[['Call',calls,'teal','bar'],['Put',puts,'violet','bar']],'',230,'',i=>change({strike:i}))}
 <div class="strikebar">${strikes.map((v,i)=>btn('strike:'+i,v,i===idx?'current':'')).join('')}</div>
 <p class="hint">${exps[S.expiry]} 到期 · $${strikes[idx]} 行权价，看涨 ${calls[idx]} 千张，看跌 ${puts[idx]} 千张。此样本最大看涨持仓在 $${m}，最大看跌持仓在 $${n}。</p><small>持仓为 05/28 清算口径。成交与未平仓量不可混用，持仓集中也无法判断做市商净方向。</small></section>
 <section class="panel">${title('隐含波动率历史','近 30 个交易日 · 固定 30 日平值 IV · 16:00 ET',label('模拟','gold'))}${dataChart('iv',dates.slice(-30),[['IV',[61,59,62,58,55,55,54,53,55,50,51,52,49,47,46,44,44,46,43,43,44,48,47,48,49,51,50,53,55.8,46.2],'blue','area']],'%',190)}</section></div>
 <div class="stack"><section class="panel">${title('资金与筹码','示例 · 同一交易日，披露时间各异',label('模拟','gold'))}${table(['指标','观察值','统计期'],[['期权成交量','385 万张','05/29'],['25Δ 偏斜','+3.2 pp','30 日'],['ETF 净流入','+$2.1 亿','05/28'],['空头占流通股','1.2%','05/15'],['机构持股变化','+0.8 pp','Q1 13F']])}<p class="hint">13F 反映季末多头持仓。即使当天披露，也不能解释当日机构买卖。</p>${link('https://www.sec.gov/edgar/search/','SEC · 核查 13F 原文')}</section>
 <section class="panel">${title('关键行权价','到期 '+exps[S.expiry]+' · 千张 · 模拟')}${table(['行权价','Call OI','Put OI','P/C'],strikes.map((v,i)=>[btn('strike:'+i,'$'+v,idx===i?'teal':''),calls[i],puts[i],fmt(puts[i]/calls[i])]))}</section></div></div>`
}
const FIELDNOTES={
 0:['季度财报与指引','FY26 Q1 已披露'],
 1:['微软 Azure 及其他云服务收入','同比 +33%'],2:['台积电 · 7nm 及更先进制程','占一季度晶圆收入 73%'],3:['Blackwell 产品结构','占数据中心计算收入近 70%'],4:['美联储目标区间','4.25%–4.50%'],5:['滚动市盈率','44.90×'],6:['示例 · 30 日 IV','46.2%'],7:['5 月 29 日收盘','$139.19'],8:['股东大会 · 06/25','13 名董事候选人待选'],9:['出口限制相关费用','Q1 计提 45 亿美元'],10:['沙特项目第一阶段','计划部署 18,000 颗 GB300'],11:['信息核查','4 月预估与 5 月实际计提口径不同']}
function generic(d){
 const id=['q','m','w','q','f','q','t','t','a','h','s','h'][d],e=eventBy(id),a=related(d),[k,val]=FIELDNOTES[d]
 return `<div class="research"><div class="stack"><section class="panel prose">${title(k,'截至 05/29 · '+e.src,tag('已确认'))}<h1>${val}</h1><p>${d===3?FIN.call:d===11?'4 月披露的是预计上限 55 亿美元，财报确认实际金额 45 亿美元。两者合并为同一事项的进展。':e.fact}</p>${link(d===3?FIN.callUrl:e.url,'查看原始证据')}
 <h4>研究解读</h4><p>${GUIDES[d][1]}</p><h4>下一步验证</h4><p>${GUIDES[d][2]}</p></section>${d===1?cloudPage():d===3||d===2?`<section class="panel">${title('数据中心收入','相关经营指标 · 亿美元，不代表单一客户或产品收入')+dataChart('dc',Q.map(q=>q.q),[['收入',Q.map(q=>+(q.dc/100).toFixed(2)),'teal','bar']],'',190)+link(FIN.trendUrl,'业务收入趋势表')}</section>`:smallEventChart(e)}</div>
 <section class="panel">${title('新闻与研究证据','样本内已披露的关联记录')+feed(a.length?a:[e])}${''}</section></div>`
}
function fields(d){
 return `<details class="panel tracker"><summary>跟踪指标与核查清单 <small>${FIELDS[d].length} 项 · ${DIM[d]}</small></summary><p>${GUIDES[d][1]}${GUIDES[d][2]}</p><small>以下为研究范围。未显示数值的项目缺少可核验的历史快照或订阅数据，不能按零处理。</small><div class="fieldgrid">${FIELDS[d].map(f=>'<span>'+f+'</span>').join('')}</div></details>`
}
function dimPage(d){
 return head(DIM[d],GUIDES[d][0],btn('go:cat:'+group(d),ic('layers',14)+CATS[group(d)],'btn')+label(d===0?'FY26 Q1':'05/29 快照','teal'))+({0:financial,5:valuation,6:options,7:chartContent}[d]||(()=>generic(d)))()+fields(d)
}
function cloudPage(){
 return `<section class="panel">${title('云厂商资本支出','1–3 月现金购建固定资产 · 亿美元，不含融资租赁本金')}
 <div class="row">${sw('blue','2024 Q1')+sw('teal','2025 Q1')}</div>
 ${dataChart('cloud',CLOUD.map(c=>c.code),[['2024 Q1',CLOUD.map(c=>+(c.prior/100).toFixed(2)),'blue','bar'],['2025 Q1',CLOUD.map(c=>+(c.amount/100).toFixed(2)),'teal','bar']],'',205)}
 ${table(['公司','本期','同比','披露与原文'],CLOUD.map(c=>[c.code,fmt(c.amount/100),pct(c.amount,c.prior),link(c.url,c.day)]))}
 <small>${CLOUD.map(c=>c.code+' · '+c.scope).join('　')}</small><p class="hint">英伟达 FY26 Q1 两名直接客户分别贡献 16% 和 14% 的收入。公司未在该披露中点名，不能将两者直接对应到上表公司。</p>
 <div class="footnote">${link(FIN.filingUrl,'10-Q · 客户集中度')}</div></section>`
}
