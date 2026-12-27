// 2025 年 1–3 月与 2024 年同期，百万美元。合并现金流量表的购建固定资产现金流出按正值展示，不含融资租赁本金。
const CLOUD = [
  {code:'MSFT',amount:16745,prior:10952,day:'04/30',url:'https://www.microsoft.com/en-us/Investor/earnings/FY-2025-Q3/press-release-webcast',scope:'微软 FY25 Q3 购建固定资产现金支出，采用单季口径。'},
  {code:'AMZN',amount:25019,prior:14925,day:'05/01',url:'https://www.sec.gov/Archives/edgar/data/1018724/000101872425000034/amzn-20250331xex991.htm',scope:'亚马逊全公司购建固定资产支出，未抵减资产处置收入及激励款。'},
  {code:'GOOGL',amount:17197,prior:12012,day:'04/24',url:'https://www.sec.gov/Archives/edgar/data/1652044/000165204425000040/googexhibit991q12025.htm',scope:'Alphabet 合并购建固定资产现金支出，涵盖云业务以外的投资。'},
  {code:'META',amount:12941,prior:6400,day:'04/30',url:'https://www.sec.gov/Archives/edgar/data/1326801/000132680125000050/meta-03312025xexhibit991.htm',scope:'Meta 购建固定资产现金支出，排除公告资本开支口径中的融资租赁本金。'}
];
// NVIDIA FY26 Q1 的两家主要直接客户 A、B 分别占营收 16%、14%，合计 30%。上年同期两家分别占 11%、13%，未确认是否同一批客户。
// 另有两家间接客户分别估计占营收至少 10%，与直接客户渠道重叠，不可相加。公司未指明 A、B 是否为以上云厂商。
// 2025-05-23 流通在外普通股约 24.4 billion（244 亿股），采用 10-Q 封面近似值。
// 来源为 2025-05-28 NVIDIA 10-Q 封面、分部信息与 MD&A 的 Customer Concentration 部分。
// https://www.sec.gov/Archives/edgar/data/1045810/000104581025000116/nvda-20250427.htm
