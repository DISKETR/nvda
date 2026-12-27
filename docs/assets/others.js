// Nasdaq regular close, USD, 2025-05-29 vs 2025-05-28. Yahoo Finance indicators.quote[0].close.
// YoY calculated from the two quarterly revenue amounts in USD millions, rounded to one decimal.
const OTHERS=[
  {code:'AAPL',cn:'苹果',name:'Apple',price:199.95,diff:-0.47,pct:-0.23,sector:'消费电子',
   period:'FY2025 Q2',rev:'953.59 亿美元',yoy:'+5.1%',
   fact:'服务收入达到 266.45 亿美元，创季度新高。',
   risk:'大中华区收入同比下降 2.3%，需跟踪当地需求能否回升。',
   url:'https://www.sec.gov/Archives/edgar/data/320193/000032019325000055/a8-kex991q2202503292025.htm',
   priceUrl:'https://query1.finance.yahoo.com/v8/finance/chart/AAPL?period1=1748390400&period2=1748563200&interval=1d'},
  {code:'AMD',cn:'超威半导体',name:'Advanced Micro Devices',price:113.03,diff:0.17,pct:0.15,sector:'半导体',
   period:'FY2025 Q1',rev:'74.38 亿美元',yoy:'+35.9%',
   fact:'EPYC 与 Instinct 销售增长带动数据中心收入同比增长 57%。',
   risk:'公司预计新出口管制将在第二季度带来约 8 亿美元的库存及相关准备费用。',
   url:'https://ir.amd.com/news-events/press-releases/detail/1247/amd-reports-first-quarter-2025-financial-results',
   priceUrl:'https://query1.finance.yahoo.com/v8/finance/chart/AMD?period1=1748390400&period2=1748563200&interval=1d'},
  {code:'MU',cn:'美光科技',name:'Micron Technology',price:96.80,diff:0.62,pct:0.64,sector:'存储芯片',
   period:'FY2025 Q2',rev:'80.53 亿美元',yoy:'+38.3%',
   fact:'HBM 季度收入突破 10 亿美元，数据中心 DRAM 收入创纪录。',
   risk:'GAAP 毛利率从上季度的 38.4% 降至 36.8%，需跟踪盈利能力恢复进度。',
   url:'https://www.sec.gov/Archives/edgar/data/723125/000072312525000006/a2025q2ex991-pressrelease.htm',
   priceUrl:'https://query1.finance.yahoo.com/v8/finance/chart/MU?period1=1748390400&period2=1748563200&interval=1d'},
  {code:'TSLA',cn:'特斯拉',name:'Tesla',price:358.43,diff:1.53,pct:0.43,sector:'电动汽车',
   period:'FY2025 Q1',rev:'193.35 亿美元',yoy:'-9.2%',
   fact:'发电与储能业务收入同比增长 67%，达到 27.30 亿美元。',
   risk:'汽车业务总收入同比下降 20%，需关注新款 Model Y 切换后的交付量与平均售价。',
   url:'https://www.sec.gov/Archives/edgar/data/1318605/000162828025018911/tsla-20250331.htm',
   priceUrl:'https://query1.finance.yahoo.com/v8/finance/chart/TSLA?period1=1748390400&period2=1748563200&interval=1d'}
];
