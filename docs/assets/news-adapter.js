// DISKETR/tidal-macro @ 16714b2f98189700ae7e48168e5a8019dd97975f.
// Static adapter for the public news snapshot. No local feeds or credentials.
;(function (root) {
'use strict'
const endpoint='https://disketr.github.io/tidal-macro/store/news.json'
const DAY=86400000
const categories={company:'公司动态',earnings:'财报与指引',policy:'政策监管',supply:'产业链'}
const notice='按原始发布时间回看，可能含后来收录的资料。来源仅覆盖部分报道。'

// Trading dates from Alpaca /v2/calendar (2021–2028), checked for 2026–2028
// against https://www.nyse.com/markets/hours-calendars. Store exceptions only.
// Dates are exchange-local calendar days, never browser-local timestamps.
const from='2021-01-01',to='2028-12-31'
const closed=new Set([
  '2021-01-01','2021-01-18','2021-02-15','2021-04-02','2021-05-31',
  '2021-07-05','2021-09-06','2021-11-25','2021-12-24',
  '2022-01-17','2022-02-21','2022-04-15','2022-05-30','2022-06-20',
  '2022-07-04','2022-09-05','2022-11-24','2022-12-26',
  '2023-01-02','2023-01-16','2023-02-20','2023-04-07','2023-05-29','2023-06-19',
  '2023-07-04','2023-09-04','2023-11-23','2023-12-25',
  '2024-01-01','2024-01-15','2024-02-19','2024-03-29','2024-05-27','2024-06-19',
  '2024-07-04','2024-09-02','2024-11-28','2024-12-25',
  '2025-01-01','2025-01-09','2025-01-20','2025-02-17','2025-04-18','2025-05-26',
  '2025-06-19','2025-07-04','2025-09-01','2025-11-27','2025-12-25',
  '2026-01-01','2026-01-19','2026-02-16','2026-04-03','2026-05-25','2026-06-19',
  '2026-07-03','2026-09-07','2026-11-26','2026-12-25',
  '2027-01-01','2027-01-18','2027-02-15','2027-03-26','2027-05-31','2027-06-18',
  '2027-07-05','2027-09-06','2027-11-25','2027-12-24',
  '2028-01-17','2028-02-21','2028-04-14','2028-05-29','2028-06-19',
  '2028-07-04','2028-09-04','2028-11-23','2028-12-25'
])
const short=['2021-11-26','2022-11-25','2023-07-03','2023-11-24',
  '2024-07-03','2024-11-29','2024-12-24',
  '2025-07-03','2025-11-28','2025-12-24','2026-11-27','2026-12-24',
  '2027-11-26','2028-07-03','2028-11-24']
const dates=[]
for(let t=Date.parse(from),end=Date.parse(to);t<=end;t+=86400000){
  const date=new Date(t),day=date.toISOString().slice(0,10)
  if(date.getUTCDay()%6!==0&&!closed.has(day))dates.push(day)
}
const tradingCalendar={from,to,dates,short}

const ny = new Intl.DateTimeFormat('en-US',{
  timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23',
})
function newYork(time) {
  const parts = Object.fromEntries(ny.formatToParts(time).map(p=>[p.type,p.value]))
  return {date: [parts.year,parts.month,parts.day].join('-'), minutes:Number(parts.hour)*60 + Number(parts.minute)}
}

// Background only. The NVIDIA release on GlobeNewswire (3405200) is stamped
// 16:20 ET to the minute. USD millions from the income statement and midpoint
// of the following quarter's revenue outlook (±3%), not consensus estimates.
const nvdaFinancials=[{
  source:'nvidia',
  iso:'2026-11-17T21:20:00Z',
  title:'NVIDIA Announces Financial Results for Third Quarter Fiscal 2027',
  url:'https://investor.nvidia.com/news/press-release-details/2026/NVIDIA-Announces-Financial-Results-for-Third-Quarter-Fiscal-2027/',
  facts:{revenueM:115844,yoyPct:103,outlookM:130000}
}]

// Only a whole, attributable statement can carry a direction. Qualifiers,
// extra clauses and different subjects must not inherit a keyword's polarity.
const product='(?:h200|h100|h20|b200|gb200|gb300|blackwell|vera rubin|rubin)'
const chips="nvidia(?:'s)? (?:"+product+' )?(?:ai )?(?:chips?|gpus?|processors?|accelerators?)'
const buyer='(?:meta|microsoft|amazon|aws|google|oracle|openai|coreweave|xai|spacex)'
const supplier='(?:tsmc|micron|sk hynix|samsung)'
const part='(?:hbm(?:[34]e?)?|cowos|advanced packaging|chip)'
const regulator='(?:us|bis|commerce department|us commerce department|washington|china|beijing)'
const guidance='(?:its )?(?:quarterly |annual |q[1-4] |full-year |next-quarter )?(?:revenue |sales |earnings )?(?:guidance|outlook|forecast)'
const metric='(?:quarterly |q[1-4] )?(?:earnings|revenue|sales|eps|profit|earnings per share)'
const contract='(?:a |an )?(?:new |major |multiyear |multi-year |ai |gpu |chip |supply |data center |[$][1-9][0-9]*(?:[.][0-9]+)? (?:billion |million )){0,4}(?:orders?|contracts?|deals?)'
const rules=[]
function rule(category,topic,direction,reason,pattern) {
  rules.push({category,topic,direction,reason,pattern:new RegExp('^(?:'+pattern+')$')})
}

rule('earnings','guidance',1,'公司上调指引，经营预期改善。','nvidia (?:raises|raised|lifts|boosts|hikes) '+guidance)
rule('earnings','guidance',-1,'公司下调指引，经营预期转弱。','nvidia (?:cuts|cut|lowers|lowered|slashes|trims|reduces) '+guidance)
for (const [verb,direction,reason] of [
  ['beats?',1,'英伟达公布的业绩超过预期。'],
  ['misses|missed',-1,'英伟达公布的业绩低于预期。']
]) {
  rule('earnings','results',direction,reason,
    "(?:nvidia(?:'s)? "+metric+" (?:"+verb+") (?:wall street |analyst )?|nvidia (?:"+verb+") "+metric+" )(?:expectations|estimates|forecasts)")
}
rule('earnings','results',1,'英伟达营收同比增加，业务规模扩大。',
  "nvidia(?:'s)? (?:quarterly )?revenue (?:rises|grows|jumps|increases|up) [1-9][0-9]*% (?:year over year|yoy|from a year ago)")
rule('earnings','results',-1,'英伟达营收同比减少，业务规模收缩。',
  "nvidia(?:'s)? (?:quarterly )?revenue (?:falls|drops|declines|decreases|down) [1-9][0-9]*% (?:year over year|yoy|from a year ago)")
rule('earnings','results',1,'公司披露收入或盈利创纪录，经营表现改善。',
  'nvidia (?:reports|posts|announces) record '+metric)
rule('company','orders',1,'公司取得新订单或合同，后续业务获得支撑。',
  'nvidia (?:wins|won|secures|lands|signs) '+contract+'(?: (?:from|with) '+buyer+')?')
rule('company','orders',-1,'公司失去订单或合同，未来收入面临压力。',
  'nvidia (?:loses|lost) '+contract+'(?: (?:from|with) '+buyer+')?')
rule('company','shipping',1,'产品开始交付，有助于订单转化为收入。',
  'nvidia (?:begins|starts) shipping '+product+'(?: (?:ai )?(?:chips|gpus|systems))?')
rule('company','shipping',-1,'产品交付延后，相关收入可能推迟。',
  'nvidia (?:delays|halts|suspends) '+product+'(?: (?:chip|gpu))? (?:deliveries|shipments|production|rollout)')

const target='(?:'+chips+"|nvidia(?:'s)? "+product+')(?: (?:exports|sales|shipments))?(?: (?:to|in) china)?'
rule('policy','exports',1,'出口许可获批或限制放宽，有助于恢复相关市场供货。',
  regulator+' (?:approves|allows|clears|authorizes|permits|licenses|lifts (?:the )?ban on|eases (?:export )?(?:restrictions|curbs|controls) on) (?:exports of |sales of |export licenses? for )?'+target)
rule('policy','exports',-1,'芯片出口或销售受限，相关市场的交付面临阻力。',
  regulator+' (?:bans|blocks|restricts|halts|denies export licenses? for|(?:imposes|tightens|expands) (?:new )?(?:export )?(?:restrictions|curbs|controls|ban) on) (?:exports of |sales of )?'+target)
rule('policy','exports',1,'英伟达取得出口许可，具备向目标市场交付的条件。',
  'nvidia (?:gets|receives|secures|obtains|wins) (?:a |an )?(?:us )?export licenses?(?: to (?:ship|sell|export) '+product+'(?: chips)? to china)?')
rule('policy','antitrust',-1,'监管机构启动反垄断调查，公司面临合规风险，尚无处罚结论。',
  '(?:'+regulator+'|eu|doj|ftc) (?:opens|launches|starts) (?:an )?antitrust (?:probe|investigation) into nvidia')

const quantity='(?:[1-9][0-9]*(?:,[0-9]{3})* |more |additional )?'
rule('supply','deployment',1,'下游客户采购或部署英伟达芯片，表明产品有实际需求。',
  buyer+' (?:orders|buys|purchases|deploys|installs|adopts) '+quantity+chips)
rule('supply','deployment',-1,'客户削减采购，英伟达产品需求承压。',
  buyer+' (?:cancels|cuts|reduces|slashes|halts) (?:its )?(?:orders for '+chips+'|nvidia (?:gpu|chip) orders)')
rule('supply','capacity',1,'供应商扩大对英伟达的供给，有助于缓解交付瓶颈。',
  supplier+' (?:expands|increases|boosts|doubles|ramps up|starts|begins) '+part+' (?:production|capacity|shipments|supply|deliveries) (?:for|to) nvidia')
rule('supply','capacity',-1,'供应商缩减或延迟供货，可能拖慢英伟达交付。',
  supplier+' (?:halts|cuts|delays|suspends|reduces) '+part+' (?:production|capacity|shipments|supply|deliveries) (?:for|to) nvidia')

// Credit agencies act on issuer risk. A stock rating, unexplained downgrade,
// outlook change or analyst comment is not evidence of a credit action.
const agency="(?:s&p(?: global ratings)?|moody's(?: ratings)?|fitch(?: ratings)?)"
const issuer="nvidia(?:'s)? (?:issuer |long-term issuer )?credit rating"
const creditCause="(?: (?:on|amid) (?:senior management 'failure'|governance concerns|potential export violations)(?:, export scrutiny| and lack of executive oversight)?)?"
const creditCut=new RegExp('^(?:'+agency+' (?:cuts|lowers|downgrades) '+issuer+
  '|'+issuer+' (?:cut|lowered|downgraded) by '+agency+
  '|'+agency+' downgrades nvidia by one notch)'+creditCause+'$')
const creditRaise=new RegExp('^(?:'+agency+' (?:raises|upgrades|lifts) '+issuer+
  '|'+issuer+' (?:raised|upgraded) by '+agency+')$')

const chamber='(?:us )?(?:senate|house|congress)'
const link='(?:amid|after|in (?:the )?(?:wake|aftermath) of) nvidia (?:scandal|hearings|investigations)'
const limit='(?:bills? (?:to restrict|restricting) nvidia (?:ai )?chip exports|(?:ai |ai chip )?export control bills? (?:targeting|restricting) nvidia|(?:ai chip curbs|ai (?:chip )?export control bills?|bills? to tighten ai export controls) '+link+')'
const passed=new RegExp('^(?:'+chamber+' (?:passes|approves) '+limit+'(?:, sends to (?:house|senate))?'+
  '|'+chamber+' votes [1-9][0-9]*-0 to restrict (?:nvidia (?:ai )?chip exports|chip exports '+link+')'+
  '|ai chip curbs passed by '+chamber+' '+link+')$')
const vetoed=new RegExp('^(?:(?:us )?(?:president|trump|white house) vetoes|'+chamber+' rejects) '+limit+'$')

function newsAction(text) {
  if (creditCut.test(text)) return {category:'company',topic:'credit',direction:-1,
    reason:'发行人信用评级下调，可能推高融资成本。信评衡量偿债风险，不能据此推断盈利下滑。'}
  if (creditRaise.test(text)) return {category:'company',topic:'credit',direction:1,
    reason:'发行人信用评级上调，有助于改善融资条件。信评衡量偿债风险，不能据此推断盈利增长。'}
  if (passed.test(text)) return {category:'policy',topic:'legislation',direction:-1,
    reason:'出口限制通过表决，英伟达芯片对外供货受限的风险上升。尚不能据此认定限制已生效。'}
  if (vetoed.test(text)) return {category:'policy',topic:'legislation',direction:1,
    reason:'新增芯片出口限制遭否决，供货受限风险降低。已有管制仍需另行核对。'}
  return null
}

function pending(category,topic,reason) {
  return {category,topic,direction:0,reason}
}

// A headline can describe adoption, credit terms or a negotiation without
// establishing a new sale. Keep those mechanisms separate from booked orders.
const customer='^(?:watch |exclusive: )?(?:'+buyer+'|anthropic|cloud (?:firm|provider|customer)) '
const potentialOrder=new RegExp(customer+'(?:to buy|to order|plans to buy|to deploy) (?:[$0-9,.]+ (?:billion |million )?(?:in )?)?'+chips+'(?: |$)')
const amount='[$][0-9.,]+ (?:million|billion)'
const financing=new RegExp(customer+'(?:(?:in talks for |seeks |secures |negotiates )?(?:'+amount+
  ' )?(?:financing|loan|funding)|seeks? '+amount+') (?:to buy|to purchase|for) '+chips+'\\b')
const adoption=new RegExp('(?:trained on|trained using|runs on|powered by) (?:'+chips+'|nvidia, [a-z]+ chips)\\b')
function commercialContext(text) {
  if (/^nvidia (?:offers|gives|allows|grants)\b/.test(text)&&/\b(?:(?:year|months?|days?) to pay|pay later|deferred payments?|payment extensions?)\b/.test(text)&&/\b(?:chips?|gpus?)\b/.test(text))
    return pending('company','receivables','允许延期付款或能促成采购，也可能延长回款周期，需核对账期和金额。')
  if (/^nvidia (?:provided|provides|offers|funds)\b.*\b(?:equipment|vendor|customer) financing\b/.test(text))
    return pending('company','equipment','设备融资可能带来回款风险，需确认出资方和还款责任。')
  if (/^nvidia (?:proposes|offers|changes)\b.*\brevenue[- ]sharing\b/.test(text))
    return pending('company','terms','分成条款可能改变云业务收入，需确认客户是否接受。')
  if (adoption.test(text))
    return pending('supply','usage','报道提到英伟达芯片用于训练或运行，不能据此确认新增采购。')
  if (financing.test(text)||/^nvidia nears\b.*\bchip sale\b.*\bfinancing\b/.test(text))
    return pending('supply','financing','客户融资若落实可支持采购，款项和订单均待确认。')
  if (potentialOrder.test(text))
    return pending('supply','deployment','潜在采购若落实可支撑芯片需求，订单与交付仍待核实。')
  return null
}

function context(text) {
  if (/\bnvidia (?:reportedly )?(?:halts?|pauses?|suspends?) (?:china (?:shipments|exports|deliveries)|(?:chip |gpu )?(?:shipments|exports|deliveries) to china)\b/.test(text))
    return pending('company','shipment','若暂停对华出货，收入可能推迟，涉及型号和期限待核。')
  if (/\b(?:to charge|to penalise|to penalize|criminal charges|alleged nvidia smuggler)\b/.test(text)&&
      !/(?:charge|penali[sz]e) nvidia\b|nvidia faces/.test(text))
    return pending('policy','enforcement','第三方违规调查可能拖慢渠道交付，尚不能认定英伟达违规。')
  if (/\b(?:compliance (?:shortcuts|failures?|investigations?)|probes? nvidia|investigates? nvidia|nvidia board to testify|prevent chip smuggling|police their customers)\b/.test(text))
    return pending('company','compliance','合规审查可能增加核查成本，管理层责任和整改范围待确认。')
  if (/\b(?:succession plan|board reinstates|appoints|interim team|boardroom changes)\b/.test(text))
    return pending('company','management','管理层安排可能影响业务连续性，需核对实际职责变化。')
  if (/\b(?:scrutiny|review)\b/.test(text)&&/\b(?:deal|acquisition)\b/.test(text))
    return pending('policy','merger','收购审查可能延后交易，尚需核对审批进展。')
  const lead=commercialContext(text)
  if (lead) return lead
  if (/\b(?:tsmc|asml|micron|sk hynix|foxconn|hon hai)\b/.test(text)&&/\b(?:export controls|shortage|theft|sold|supply)\b/.test(text))
    return pending('supply','production','上游供货若受阻可能影响交付，需核实英伟达实际获配数量。')
  if (/\b(?:exports?|chip curbs|ai chip)\b/.test(text)&&/\b(?:bills?|congress|senate|legislation|votes?)\b/.test(text))
    return pending('policy','legislation','出口限制可能影响供货，适用型号和生效日待核。')
  if (/\b(?:antitrust|regulators?|sanctions?)\b/.test(text))
    return pending('policy','review','监管进展可能增加合规成本，需核对调查对象和处理结果。')
  if (/\b(?:exports?|tariffs?|license|licensing|ban|bans|restrictions)\b/.test(text))
    return pending('policy','review','许可条件若收紧，相关交付可能推迟，实际适用范围待核。')
  if (/\b(?:earnings|guidance|revenue|outlook|eps|financial results|profits?)\b/.test(text))
    return pending('earnings','disclosure','尚需核对英伟达实际业绩、比较基准与管理层指引。')
  if (/\b(?:hbm[34]?e?|cowos|tsmc|micron|sk hynix|supply chain)\b/.test(text))
    return pending('supply','production','尚需确认英伟达实际获配的产能或供货变化。')
  if (/\b(?:orders?|contracts?|partnership|shipments?|deliveries|launches|deploys|production)\b/.test(text))
    return pending('company','business','合同、交付或业务影响仍需核实。')
  return null
}

function reportedResults(title,facts) {
  const {revenueM,yoyPct,outlookM}=facts||{}
  if (!Number.isInteger(revenueM)||revenueM<1||revenueM>10000000||
    !Number.isInteger(yoyPct)||yoyPct< -100||yoyPct>10000||
    (outlookM!==undefined&&(!Number.isInteger(outlookM)||outlookM<1||outlookM>10000000))) return context(title.toLowerCase())
  const change=yoyPct>0?'增长'+yoyPct+'%':yoyPct<0?'下降'+(-yoyPct)+'%':'持平'
  const outlook=outlookM?'下季营收指引中点为 '+outlookM/100+' 亿美元。':''
  return {category:'earnings',topic:'results',direction:Math.sign(yoyPct),
    reason:'本季营收 '+revenueM/100+' 亿美元，同比'+change+'。'+outlook+'同比变化不能说明是否符合市场预期。'}
}

function classifyNvda(item) {
  if (typeof item?.title!=='string'||item.title.length>500) return null
  const {source,title,facts}=item
  if (source==='nvidia' && /^NVIDIA Announces Financial Results for (?:(?:First|Second|Third|Fourth) Quarter|Fourth Quarter and) Fiscal 20[0-9]{2}$/.test(title)) {
    return reportedResults(title,facts)
  }
  const publisher=/ - (?:Reuters|Bloomberg\.com|CNBC|WSJ|Financial Times|AP News|Yahoo Finance|Tom's Hardware)$/
  if (source==='wire'&&!publisher.test(title)) return null
  const headline=source==='wire'?title.replace(publisher,''):title
  const text=headline.toLowerCase().replace(/[’‘]/g,"'").replace(/\bu\.s\.?/g,'us')
    .replace(/\bnvidia (?:corporation |corp\.? )?\((?:nasdaq: *)?nvda\)|\bnvda\b/g,'nvidia')
    .replace(/\s+/g,' ').trim().replace(/\.$/,'')
  if (source==='media'||source==='wire') {
    // Rolling coverage can append a later handoff to the executive to a
    // headline that retains the earlier publication time of a chamber vote.
    if (/\b(?:passes|approves|passed)\b.*\b(?:sending|sends|sent|heads?)\b.*\b(?:trump|president|white house)\b/.test(text)) return null
    const action=newsAction(text)
    if (action) return action
  }
  if (/\b(?:stocks?|shares?|price|ratings?|downgrade[sd]?|valuation|investors?|etfs?|options?|dividend|rival|competitor|nvidia-backed)\b/.test(text)) return null
  if (/\b(?:recap|rewind|previously|last (?:year|week|month)|ago|commentary|opinion|deserves?|should|could be|what .*will mean)\b/.test(text)) return null
  if (/\b(?:denies|denied|not|never|refuse[sd]?|reject(?:s|ed)?|decline[sd]?|no|false|isn't|won't|didn't|can't|cannot)\b/.test(text)) return null
  if ((source==='wire'||source==='media')&&/\bai chips?\b/.test(text)&&
      /\b(?:curbs|restricting|restrictions|export control)\b/.test(text)&&
      /\b(?:to sign|must sign|whether .*sign|veto or|awaits?.*call|awaiting .*signature)\b/.test(text))
    return pending('policy','signature','芯片出口法案的签署或否决尚待确认。若限制生效，相关交付可能受阻。')
  if (!/\bnvidia\b/.test(text)) {
    if (source==='micron'||source==='sk') {
      if (/\b(?:hbm[34]?e?|high[- ]bandwidth memory|advanced packaging)\b/.test(text))
        return pending('supply','supplier','高带宽内存或封装产能影响芯片供应，量产和分配待核。')
      if (/\breports (?:record )?results\b/.test(text))
        return pending('supply','supplier-results','供应商财报反映上游经营状况，无法推算英伟达订单。')
    }
    if (source==='wire'&&/\bai chips?\b/.test(text)&&/\b(?:export|curbs|bill|controls)\b/.test(text))
      return pending('policy','legislation','芯片出口政策动向尚未明确英伟达受限范围和生效条件。')
    if (source==='policy'&&/\b(?:ai chips?|advanced computing|semiconductors?)\b/.test(text))
      return pending('policy','review','监管文件未明确英伟达的适用范围和生效条件。')
    return null
  }

  const direct=rules.find(r=>r.pattern.test(text))
  if (direct && (source!=='policy'||direct.category==='policy')) {
    const {category,topic,direction,reason}=direct
    return {category,topic,direction,reason}
  }
  // A mixed headline is a single piece of evidence. Preserve both mechanisms
  // without letting either side independently vote in the daily aggregation.
  const clauses=text.split(/,? (?:but|while|and) |[,;] /)
  if (clauses.length===2) {
    const [a,b]=clauses.map((s,i)=>rules.find(r=>r.pattern.test(s) ||
      (i===1 && text.startsWith('nvidia ') && r.pattern.test('nvidia '+s))))
    if (a&&b&&a.direction!==b.direction)
      return pending(a.category,'mixed',a.reason+b.reason+'两项影响相反。')
  }
  return context(text)
}

function closeTime(date) {
  const noon=Date.parse(date+'T12:00:00Z')
  const minutes=tradingCalendar.short.includes(date)?780:960
  return noon+(minutes-newYork(noon).minutes)*60000
}

function windows(now) {
  if (!Number.isSafeInteger(now) || now<Date.UTC(2021,0) || now>=Date.UTC(2030,0)) return []
  const {date}=newYork(now)
  if (date<tradingCalendar.from || date>tradingCalendar.to) return []
  return tradingCalendar.dates.filter(d=>d<=date).slice(-12)
    .map(date=>({date,time:closeTime(date)})).filter(d=>d.time<=now).slice(-11)
}

const paths={
  nvidia:['investor.nvidia.com/news/press-release-details/'],
  blog:['blogs.nvidia.com/blog/'],media:['finance.yahoo.com/news/'],
  wire:['news.google.com/rss/articles/'],
  policy:['www.federalregister.gov/documents/','www.federalregister.gov/public-inspection/'],
  micron:['investors.micron.com/news/press-release/'],sk:['news.skhynix.com/en/'],
  arm:['newsroom.arm.com/blog/','newsroom.arm.com/news/']
}
const names={nvidia:'英伟达公告',blog:'英伟达博客',media:'雅虎财经',wire:'聚合报道',
  policy:'联邦公报',micron:'美光',sk:'SK 海力士',arm:'Arm'}
const publisher=/ - (Reuters|Bloomberg\.com|CNBC|WSJ|Financial Times|AP News|Yahoo Finance|Tom's Hardware)$/
const results=/^NVIDIA Announces Financial Results for (?:(?:First|Second|Third|Fourth) Quarter|Fourth Quarter and) Fiscal 20[0-9]{2}$/
const object=x=>!!x && typeof x==='object' && !Array.isArray(x)
const fields=(x,list)=>object(x) && Object.keys(x).every(k=>list.includes(k))
const second=t=>typeof t==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(t) &&
  t>='2020-01-01' && Number.isFinite(Date.parse(t)) &&
  new Date(t).toISOString()===t.slice(0,-1)+'.000Z'
const money=x=>Number.isInteger(x) && x>0 && x<=1e7
const articleKey=item=>item.url.replace(/\/$/,'')
const disclosure=item=>item.source==='nvidia' && results.test(item.title)

function validItem(item) {
  if (!fields(item,['source','title','url','iso','facts'])) return false
  const {source,title,url,iso,facts}=item
  if (typeof source!=='string' || !Object.hasOwn(paths,source) || !second(iso) ||
      typeof title!=='string' || !title || title.length>600 || [...title].length>300 ||
      title.trim()!==title || title.includes('://') || /[<>\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(title) ||
      typeof url!=='string' || url.length>1500) return false
  const prefix=paths[source].find(p=>url.startsWith('https://'+p))
  if (!prefix) return false
  const path=url.slice(8+prefix.length)
  if (!/^[a-zA-Z0-9._~/-]+$/.test(path) || path.startsWith('/') || path.includes('//') ||
      path.split('/').some(part=>part==='.' || part==='..')) return false
  if (source==='wire' && (!/^[A-Za-z0-9_-]+$/.test(path) || !publisher.test(title) ||
      !title.replace(publisher,'').trim())) return false
  return !Object.hasOwn(item,'facts') || (disclosure(item) && fields(facts,['revenueM','yoyPct','outlookM']) &&
    money(facts.revenueM) && Number.isInteger(facts.yoyPct) && facts.yoyPct>=-100 && facts.yoyPct<=10000 &&
    (!Object.hasOwn(facts,'outlookM') || money(facts.outlookM)))
}

function collect(feed,now,issues,stats) {
  const {nvda,checked}=feed??{}
  if (nvda===undefined) {
    issues.push('快照未收录英伟达专用新闻。')
    return []
  }
  const batch=typeof checked==='string' && checked.replace(/\+00:00$/,'Z')
  if (!second(batch) || Date.parse(batch)>now ||
      !fields(nvda,['sources','items']) || !fields(nvda.sources,Object.keys(paths)) ||
      !Object.keys(nvda.sources).length || !Array.isArray(nvda.items) || nvda.items.length>360) {
    issues.push('专用新闻格式或采集时间无效。')
    return []
  }
  stats.checked=batch
  stats.candidateCount=nvda.items.length
  const missing=[],cached=[],stale=[],accepted=new Map()
  for (const [id,name] of Object.entries(names)) {
    const state=nvda.sources[id]
    if (!fields(state,['at','ok']) || typeof state.ok!=='boolean' ||
        !(state.ok===false && state.at===null || second(state.at) && state.at<=batch)) {
      missing.push(name)
      continue
    }
    if (!state.ok) cached.push(name)
    else if (now-Date.parse(state.at)>86400000) stale.push(name)
    if (state.at) {
      accepted.set(id,state)
      stats.sourceCount++
      if (state.ok && now-Date.parse(state.at)<=DAY) stats.activeCount++
    }
  }
  if (missing.length) issues.push('未覆盖或来源无效：'+missing.join('、')+'。')
  if (cached.length) issues.push('未更新，旧条目标为缓存：'+cached.join('、')+'。')
  if (stale.length) issues.push('采集已超过 24 小时，仅供历史回看：'+stale.join('、')+'。')
  let prior='',invalid=false
  const items=[],urls=new Map()
  for (const item of nvda.items) {
    const state=accepted.get(item?.source)
    if (!state || !validItem(item) || item.iso>state.at) {
      invalid=true
      continue
    }
    if (prior && item.iso>prior) {
      issues.push('新闻时间顺序异常，未采用该批条目。')
      return []
    }
    prior=item.iso
    const url=articleKey(item)
    const other=urls.get(url)
    if (other && (other.title!==item.title || JSON.stringify(other.facts)!==JSON.stringify(item.facts))) {
      issues.push('同一原文包含冲突记录，未采用该批条目。')
      return []
    }
    urls.set(url,item)
    items.push(item)
  }
  if (invalid) issues.push('已排除来源、时间或字段无法核实的报道。')
  stats.ok=accepted.size>0 && (!invalid || !!items.length)
  return items
}

// Prefer verified reports to failed-source copies. Within each group use
// first publication, including items before the first visible session.
function unique(items,sources,now,last) {
  const status=item=>{
    const state=sources[item.source]
    if (!state.ok) return '来源未更新，沿用缓存'
    if (Date.parse(item.iso)>last && now-Date.parse(state.at)>86400000) return '采集已过期'
    return ''
  }
  const ordered=[...items].sort((a,b)=>Number(!!status(a))-Number(!!status(b)) ||
    a.iso.localeCompare(b.iso) || Number(!!b.facts)-Number(!!a.facts) ||
    Number(b.source==='nvidia')-Number(a.source==='nvidia') || a.url.localeCompare(b.url))
  const seen=new Set(),actions=new Map(),events=[]
  for (const item of ordered) {
    // Match classifyNvda's issuer aliases before dropping punctuation.
    const title=item.title.replace(publisher,'').normalize('NFKC').toLowerCase()
      .replace(/\bu\.s\.?/g,'us')
      .replace(/\bnvidia (?:corporation |corp\.? )?\((?:nasdaq: *)?nvda\)|\bnvda\b/g,'nvidia')
      .replace(/[^\p{L}\p{N}]+/gu,'')
    const url=articleKey(item)
    const signal=classifyNvda(item)
    const agency=signal?.topic==='credit' && /\b(s&p|moody|fitch)\b/i.exec(item.title)?.[1].toLowerCase()
    const repeat=seen.has(url) || (!agency && seen.has(title))
    seen.add(url)
    seen.add(title)
    if (repeat || !signal) continue
    const issue=status(item)
    if (agency && signal.direction && !issue) {
      // Anchor to the first report, not to the latest echo. A reversal
      // resets this agency's window even within the same trading session.
      const previous=actions.get(agency),time=Date.parse(item.iso)
      if (previous?.direction===signal.direction && time-previous.time<=36*3600000) continue
      actions.set(agency,{time,direction:signal.direction})
    }
    events.push(issue ? {...item,...signal,direction:0,topic:'unconfirmed',reason:issue+'，仅供回看。'}
      : {...item,...signal})
  }
  return events.sort((a,b)=>b.iso.localeCompare(a.iso))
}

// Group by mechanism, never by headline count. Different legislative
// stages remain traceable while repetitions cannot amplify their direction.
function explanation(events) {
  const reasons=new Map()
  for (const e of events) {
    const key=e.category+'/'+e.topic
    if (!reasons.has(key)) reasons.set(key,e.reason)
  }
  return [...new Set(reasons.values())].join('')
}

function assess(events) {
  const up=explanation(events.filter(e=>e.direction>0))
  const down=explanation(events.filter(e=>e.direction<0))
  const mixed=events.find(e=>e.topic==='mixed')
  const pending=explanation(events.filter(e=>!e.direction))
  if (up && down) return {verdict:'分歧',reason:up,counter:down+pending}
  if (mixed) return {verdict:'分歧',reason:up+down+pending,counter:'同一报道包含相反影响，不能按报道数量抵消。'}
  if (up || down) return {verdict:up?'利多':'利空',reason:up || down,
    counter:pending || '已收录事件未见明确反向证据，其他来源可能有遗漏。'}
  const flat=events.find(e=>e.facts?.yoyPct===0 && e.topic==='results')
  if (flat) return {verdict:'中性',reason:pending,counter:'同比持平不能说明是否符合市场预期。'}
  return {verdict:'证据不足',reason:pending || '该时段未收录可核实的相关事件。',
    counter:pending?'仅有背景或待核实信息，尚不能确认对经营的方向。':'收录有空档，不能据此认定没有事件。'}
}

function nvdaEvidence(feed,now,stats) {
  const sessions=windows(now)
  if (sessions.length<2) return {rows:[],live:null,issues:['查看时刻超出可核交易日历。']}
  const issues=[]
  const background=nvdaFinancials.filter(f=>validItem(f) && Date.parse(f.iso)<=now)
  const items=collect(feed,now,issues,stats).filter(item=>!disclosure(item) ||
    !background.some(f=>f.title===item.title && f.iso<item.iso))
  const last=sessions.at(-1).time
  if (!stats.ok) return {rows:[],live:null,issues}
  const events=unique(items,feed?.nvda?.sources,now,last)
  const filings=[...items.filter(disclosure),...background]
    .sort((a,b)=>b.iso.localeCompare(a.iso) || Number(!!b.facts)-Number(!!a.facts))
  function row(date,start,end) {
    const inWindow=events.filter(e=>Date.parse(e.iso)>start && Date.parse(e.iso)<=end)
    const financial=filings.find(f=>Date.parse(f.iso)<=end)??null
    return {date,from:new Date(start).toISOString(),to:new Date(end).toISOString(),
      ...assess(inWindow),events:inWindow,financial}
  }
  const rows=sessions.slice(1).map(({date,time},i)=>row(date,sessions[i].time,time)).reverse()
  return {rows,live:now>last?row('live',last,now):null,issues}
}

// Keep only validated fields. Consumers always render strings as text.
function empty(issue) {
  return {ok:false,checked:null,notice,issues:issue?[issue]:[],sourceCount:0,activeCount:0,
    candidateCount:0,events:[],rows:[],live:null,financial:null}
}
function parse(feed,now=Date.now()) {
  const out=empty()
  try {
    const view=nvdaEvidence(feed,now,out)
    out.issues=view.issues
    if (!out.ok) return out
    const decorate=row=>{
      const events=row.events.map(e=>{
        const s=feed.nvda.sources[e.source]
        const tone=e.direction===1?'利多':e.direction===-1?'利空':e.topic==='mixed'?'分歧':
          e.topic==='results' && e.facts?.yoyPct===0?'中性':'待核实'
        return {...e,session:row.date,tone,sourceName:names[e.source],categoryName:categories[e.category],
          updated:s.at,cached:!s.ok,stale:now-Date.parse(s.at)>DAY}
      })
      return {...row,events}
    }
    out.rows=view.rows.map(decorate)
    out.live=view.live && decorate(view.live)
    out.events=[...(out.live?.events||[]),...out.rows.flatMap(r=>r.events)]
    out.financial=out.live?.financial??out.rows[0]?.financial??null
    if (!out.events.length) out.issues.push('所覆盖时段未收录可核实的相关事件。')
    return out
  } catch {
    return empty('新闻快照无法核验，请稍后重试。')
  }
}
async function load({signal}={}) {
  const controller=new AbortController()
  const cancel=()=>controller.abort()
  if (signal?.aborted) return empty('已取消新闻更新。')
  signal?.addEventListener('abort',cancel,{once:true})
  const timer=setTimeout(cancel,12000)
  try {
    const options={credentials:'omit',cache:'no-store',redirect:'error',signal:controller.signal,referrerPolicy:'no-referrer'}
    const response=await fetch(endpoint,options)
    if (!response.ok) return empty('新闻源暂时不可用，请稍后重试。')
    if (Number(response.headers.get('Content-Length'))>2000000) return empty('新闻快照过大，未采用本批数据。')
    const text=await response.text()
    if (text.length>2000000) return empty('新闻快照过大，未采用本批数据。')
    return parse(JSON.parse(text))
  } catch {
    return empty(signal?.aborted?'已取消新闻更新。':'暂时无法读取潮汐新闻，请稍后重试。')
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort',cancel)
  }
}
root.TidalNews=Object.freeze({endpoint,parse,load})
})(globalThis)
