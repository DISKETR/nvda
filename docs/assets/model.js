const LAST='2025-05-29', Q=FIN.quarters, ER=Q.at(-1).url, MKT='https://finance.yahoo.com/quote/NVDA/history/?period1=1718150400&period2=1748563200',BLS='https://www.bls.gov/schedule/2025/06_sched_list.htm', FED='https://www.federalreserve.gov/newsevents/pressreleases/monetary20240809a.htm', NV='https://nvidianews.nvidia.com/news/'
const GROUP=[[0,1,2,3],[4,5],[6,7],[8,9,10,11]],group=d=>GROUP.findIndex(a=>a.includes(+d)), COLOR=['teal','blue','violet','gold'],GLYPH=['building-2','chart-no-axes-combined','chart-candlestick','zap']
const fmt=(n,d=2)=>Number(n).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d}),signed=(n,d=2)=>(n>0?'+':'')+fmt(n,d),pct=(a,b)=>signed((a/b-1)*100)+'%',dir=n=>Number(n)>0?'up':Number(n)<0?'down':'muted'
const dates=DATA.map(r=>r[0]),closes=DATA.map(r=>r[2]),vols=DATA.map(r=>r[5]),avg=a=>a.reduce((p,c)=>p+c,0)/a.length,ma=(a,n)=>a.map((v,i)=>i<n-1?null:+avg(a.slice(i-n+1,i+1)).toFixed(2)),M5=ma(closes,5),M20=ma(closes,20)
const pe=DATA.map(([d,o,c])=>+(c/Q.filter(q=>q.published<d).slice(-4).reduce((sum,q)=>sum+q.eps,0)).toFixed(2)),rank=i=>Math.round(pe.slice(0,i+1).filter(v=>v<=pe[i]).length/(i+1)*100),volRatio=vols.at(-1)/avg(vols.slice(-21,-1)),capital=139.19*24.4/1000
const PROXY='https://www.sec.gov/Archives/edgar/data/1045810/000104581025000095/nvda-20250512.htm'
const EVENTS=[
['t','05-29','16:00','NVDA 收涨 3.25%，成交量高于此前 20 日均值','交易行情','Yahoo Finance','中','中性','日内',[7,6],'05/29 常规交易时段','收盘 139.19 美元，开盘 142.25 美元。成交 3.69 亿股，是此前 20 个交易日均量的 '+fmt(volRatio)+' 倍。','盘前重新定价后，收盘低于开盘。缺少逐笔资金和对手方数据，无法据此断定机构净买入。','复核未来五日量价和 5 月 28 日的收盘基准。',MKT,'价'],
['g','05-29','08:30','美国一季度实际 GDP 修正值年化环比下降 0.2%','官方数据','美国 BEA','中','中性','1–3 个月',[4,5],'2025 年第一季度','美国经济分析局将一季度实际 GDP 增速较初值上修 0.1 个百分点。','整体经济收缩，但私人部门需求仍有韧性。单项宏观数据无法解释英伟达当日表现。','对照 6 月就业与通胀数据，重新评估利率路径。','https://www.bea.gov/news/2025/gross-domestic-product-second-estimate-corporate-profits-preliminary-estimate-1st-quarter','宏'],
['q','05-28','16:21','英伟达 Q1 营收超预期，H20 相关计提 45 亿美元','公司公告','NVIDIA IR','高','分歧','1–3 个月',[0,9,5,1,7,8,3,11],'财季截至 04/27 · 04/09 收到许可通知','营收 440.62 亿美元，数据中心贡献 391.12 亿。H20 库存和采购义务带来 45 亿美元费用。GAAP 毛利率降至 60.5%。','营收高于报道共识 1.74%，但毛利率环比下降 12.5 个百分点。下一季收入指引中值 450 亿美元，已含约 80 亿美元 H20 收入损失。','下一季 GAAP 毛利率能否回到指引下限 71.3%？关注 Blackwell 交付与产品组合。',ER,'财',[[FIN.filingUrl,'SEC · 10-Q 季报 · 16:32'],[FIN.consensusUrl,'StreetInsider · 媒体共识快讯 · 16:21'],[FIN.callUrl+'#page=3','NVIDIA · 电话会实录 · 17:00 开始']]],
['f','05-28','14:00','美联储公布 5 月议息会议纪要','监管文件','Federal Reserve','中','中性','1–3 个月',[4,5],'05/06–05/07 议息会议','会议维持联邦基金利率目标区间在 4.25% 至 4.50%。纪要反映与会者对通胀及就业风险的讨论。','利率路径仍不确定，估值对折现率的敏感度值得单独检验。','观察下次 FOMC 会议与经济预测。','https://www.federalreserve.gov/newsevents/pressreleases/monetary20250528a.htm','宏'],
['n','05-18','','NVLink Fusion 开放半定制 AI 基础设施互联','公司公告','NVIDIA IR','中','利多','6–24 个月',[3,2,10],'05/18 · 公告日','英伟达发布 NVLink Fusion，首批合作方包括联发科和 Marvell。','互联技术可能进入更多定制芯片项目。合作名单不能证明部署规模。','跟踪首批客户量产时间和网络业务收入。',NV+'nvidia-nvlink-fusion-semi-custom-ai-infrastructure-partner-ecosystem','新'],
['s','05-13','','HUMAIN 与英伟达宣布沙特 AI 工厂合作计划','公司公告','NVIDIA IR','高','利多','6–24 个月',[10,1,3],'05/13 · 联合公告','双方计划第一阶段部署 18,000 颗 GB300。长期目标为建设最多 500 MW 的 AI 基础设施。','主权 AI 项目扩展潜在客户基础，收入仍取决于许可、交付和验收。','等待已交货数量、付款安排和确认收入。',NV+'humain-and-nvidia-announce-strategic-partnership-to-build-ai-factories-of-the-future-in-saudi-arabia','单'],
['a','05-13','16:31','英伟达提交年度股东大会委托书','监管文件','SEC · DEF 14A','中','中性','1–3 个月',[8],'05/13 · 提交委托书','年度股东大会定于 6 月 25 日召开，议案涉及 13 人董事选举、高管薪酬咨询投票与审计机构续聘。','委托书列明待表决事项，尚不能视为选举或投票结果。','核对会后 8-K 披露的实际表决结果。',PROXY,'治'],
['i','05-13','08:30','美国 4 月 CPI 同比增长 2.3%','官方数据','美国 BLS','中','中性','1–3 个月',[4],'2025 年 4 月','4 月消费者价格指数环比上涨 0.2%，同比上涨 2.3%。','通胀数据影响利率预期，应区分大盘估值变化与公司自身盈利变化。','观察下一次核心 CPI 环比。','https://www.bls.gov/news.release/archives/cpi_05132025.htm','宏'],
['m','04-30','','微软披露 Azure 及其他云服务收入增长 33%','公司公告','Microsoft IR','中','利多','1–3 个月',[1,2],'季度截至 03/31','微软表示，AI 服务贡献了其中 16 个百分点的增速。','云业务增长为算力需求提供旁证，无法按同比增速直接推算英伟达订单。','核对服务器投入和云厂商资本开支。','https://www.microsoft.com/en-us/investor/earnings/fy-2025-q3/intelligent-cloud-performance','云'],
['w','04-17','','台积电一季度 7nm 及更先进制程占晶圆收入 73%','公司公告','TSMC IR','中','中性','1–3 个月',[2],'2025 年一季度','台积电披露一季度 3nm、5nm 和 7nm 制程分别贡献晶圆收入的 22%、36% 和 15%。','制程收入结构是上游需求的旁证，无法据此确定英伟达能获得多少 CoWoS 封装产能。','核实台积电产能计划及英伟达后续交付节奏。','https://pr.tsmc.com/english/news/3222','链'],
['h','04-15','17:22','美国对 H20 出口提出许可要求，公司披露计提上限','监管文件','SEC · 8-K','高','利空','1–3 个月',[9,0,5,11],'04/09 收到通知 · 04/14 获知期限未定','英伟达披露面向中国等目的地的 H20 出口需要许可证。公司当时预计相关费用最高约 55 亿美元。','短期承压，最终费用和后续可交付规模有待确认。','核对下一份财报的实际计提与指引。',FIN.h20Url,'策'],
['b','03-18','','GTC 发布 Blackwell Ultra AI 平台','公司公告','NVIDIA IR','高','利多','6–24 个月',[3,1,2],'03/18 · GTC','英伟达发布 Blackwell Ultra 平台，面向推理和训练负载。','新产品扩展推理算力供给，但发布与收入兑现存在时差。','关注合作伙伴何时提供可用的整机和云实例。',NV+'nvidia-blackwell-ultra-ai-factory-platform-paves-way-for-age-of-ai-reasoning','新'],
['p','02-26','盘后','FY25 Q4 营收达 393.31 亿美元','公司公告','NVIDIA IR','高','利多','1–3 个月',[0,5,3],'财季截至 01/26','数据中心收入 355.80 亿美元。下一季营收指引为 430 亿美元，上下浮动 2%。','下一季需求展望仍强，毛利率取决于新品量产初期的成本。','对照下一季收入及毛利率。',Q[7].url,'财']
].map(([id,date,time,title,type,src,level,tone,horizon,dims,occur,fact,read,next,url,badge,more=[]])=>({id,date:'2025-'+date,time,title,type,src,level,tone,horizon,dims,occur,fact,read,next,url,badge,more,status:'已确认'}))
const eventBy=id=>EVENTS.find(e=>e.id==id)||EVENTS[2],related=i=>EVENTS.filter(e=>e.dims.includes(i))
const CAL=[
['06/06','美国 5 月非农就业报告','已排期','08:30 ET','观察就业和薪资变化是否改变降息预期。',BLS],
['06/11','美国 5 月 CPI','已排期','08:30 ET','核对核心通胀，再看实际利率与成长股估值。',BLS],
['06/18','美联储 FOMC 利率决议','已排期','06/17–18','比较政策利率、经济预测与现有市场预期。',FED],
['06/25','英伟达年度股东大会','已排期','12:00 ET','核对董事选举、薪酬与审计机构相关提案。',PROXY],
['07/03','英伟达现金股息支付','已排期','登记日 06/11','每股 0.01 美元，按公司派息安排。',ER],
['08 月','FY26 Q2 财报','预计','按历史节奏估算','复核 450 亿美元营收中值与 GAAP 毛利率 71.8% 的指引。',ER],
['待定','H20 出口许可进展','待定','未公布日期','以监管文件或公司新披露为准，区分获准与实际发货。',FIN.h20Url]]
const THESIS=[
['短期','1–5 个交易日','多空分歧','财报跳空能否保持？','首个交易日收于 139.19 美元，高于披露前收盘价。','收盘较开盘回落，需求强度还需观察。','财报后的重新定价能在正常交易时段延续。','宏观风险或新增出口限制可能触发回撤。','若连续两日收于 134.81 美元下方，撤销跳空延续假设。','06/05 · 第五个后续交易日收盘','t'],
['中期','1–3 个月','偏多','交付增长能否抵消 H20 缺口？','数据中心收入环比增长约 10%，Q2 营收指引仍高于 Q1。','Q2 收入指引中值比报道共识低约 0.46%。','Blackwell 放量并改善产品组合，毛利率回升。','出口许可和供应节奏可能继续影响收入。','Q2 营收低于 441 亿美元或 GAAP 毛利率低于 71.3%。','08 月 · Q2 财报（预计）','q'],
['长期','6–24 个月','有条件看多','平台优势能否延伸至定制芯片？','NVLink Fusion 扩展定制芯片合作，沙特项目提供新增应用。','合作意向尚缺大规模验收与持续收入的证据。','新平台能保持软件及网络生态价值。','客户自研芯片、出口规则或电力瓶颈。','连续两季数据中心收入同比下滑且新项目未出现可核查交付。','FY26 年报 · 日期待定','n']]
const getStore=(k,d)=>{try{return JSON.parse(localStorage.getItem('tidal-nvda:v1:'+k))??d}catch{return d}},save=(k,v)=>{try{localStorage.setItem('tidal-nvda:v1:'+k,JSON.stringify(v));return true}catch{return false}}
const defaults={page:'home',id:0,mode:'B',pick:'q',focus:0,period:64,kind:'k',ma:true,marks:true,metric:'rev',growth:0,expiry:0,strike:4,horizon:0,sel:-1,chartTab:0,range:'近30天',filters:{},zoom:{},date1:'2025-04-01',date2:LAST,showFilters:false,scroll:0}
let S=Object.assign({},defaults,history.state||{}),light=getStore('light',false),red=getStore('red',false),collapsed=getStore('fold',false),stars=getStore('stars',['NVDA','AMD','AAPL','TSLA','MU']),reminders=getStore('rem',[]),notes=getStore('notes',[]),drawers=[],zs=[],timer,modal='',lastFocus
if(!Array.isArray(stars))stars=[]
stars=stars.filter(s=>['NVDA','AMD','AAPL','TSLA','MU'].includes(s))
if(!Array.isArray(notes))notes=[]
notes=notes.filter(n=>n&&typeof n.text==='string'&&typeof n.at==='string'&&typeof n.v==='string'&&Number.isInteger(n.h))
if(!Array.isArray(reminders))reminders=[]
const $=id=>document.getElementById(id),esc=t=>String(t??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;', '"':'&quot;',"'":'&#39;'}[c])),ic=(s,size=16)=>`<i data-lucide="${s}" width="${size}" height="${size}"></i>`
const btn=(action,html,cls='',title='')=>`<button type="button" data-do="${action}" class="${cls}" ${title?'aria-label="'+title+'" title="'+title+'"':''}>${html}</button>`, ib=(cmd,icon,t,cls='')=>btn(cmd,ic(icon,17),'icon '+cls,t)
const label=(txt,c='')=>`<span class="pill ${c}">${txt}</span>`,link=(url,txt)=>`<a href="${url}" rel="noopener noreferrer" target="_blank">${txt} ${ic('arrow-up-right',13)}</a>`,tag=t=>label(t,({利多:'up',利空:'down',偏多:'up',分歧:'gold',多空分歧:'gold',已确认:'teal',有条件看多:'teal',高:'gold',预计:'gold',已排期:'teal'})[t]||'muted')
const seg=(key,list,v)=>`<div class="seg">${list.map((l,i)=>btn(key+':'+i,l,v===i?'on':'')).join('')}</div>`
const title=(t,sub='',extra='')=>`<div class="heading"><div><h2>${t}</h2>${sub?'<small>'+sub+'</small>':''}</div>${extra}</div>`
const arrow=ic('chevron-right',15),more=(p,t='查看全部')=>btn(p,t+arrow,'more'),table=(head,rows)=>`<div class="tablewrap"><table><thead><tr>${head.map(x=>'<th>'+x+'</th>').join('')}</tr></thead><tbody>${rows.map(r=>'<tr>'+r.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`
function toast(t){clearTimeout(timer);$('toast').textContent=t;$('toast').classList.add('show');timer=setTimeout(()=>$('toast').classList.remove('show'),2300)}
function empty(t,s='',act=''){return `<div class="empty">${ic('inbox',26)}<b>${t}</b><small>${s}</small>${act}</div>`}
