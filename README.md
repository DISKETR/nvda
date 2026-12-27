# NVDA · 潮汐研究工作台

[打开独立网站](https://disketr.github.io/nvda/) · [短线策略复核](https://disketr.github.io/nvda/NVDA-Logic-Audit.html) · [历史研究案例](https://disketr.github.io/nvda/Tidal-NVDA.html) · [设计报告](https://disketr.github.io/nvda/Tidal-Design.html)

独立的英伟达研究前端。最新行情、收盘方向、新闻证据、历史研究和事后验证分开展示。数据以各模块显示的日期及来源为准。用于研究与界面演示，未连接交易账户。

## 数据范围

- 复用 [tidal-macro](https://github.com/DISKETR/tidal-macro) 的公开市场和新闻快照、IEX 公开分支以及来源核查逻辑。浏览器直接读取公开内容，原仓库及 Mac 同步服务无需变更。
- 常规日线与原站沿用 Yahoo Finance chart。短线规则需要 NVDA 的开高低收、成交量、费城半导体指数 SOX、纳斯达克综合指数 IXIC。原站提供的 SOXX 属于半导体 ETF，作为额外参照。IEX 报价与常规收盘价单列。
- 最新收盘方向仅由同步日线计算。新闻可能后补，财报有明确的报告期，均保留原文链接供核对。缺少同日数据时不拼接跨日价格。该规则未证明具有稳定预测优势。
- 历史案例截至 2025-05-29，保留 A/B/C 三种布局、四类研究入口、十二个维度、导入与逐日验证。期权及部分分析师指标为标明的模拟数据。策略复核单列后续一年，结果不代表实盘业绩。
- 本地 CSV、笔记、偏好只保存于当前浏览器。相同域名下的项目共享浏览器存储，请勿输入密钥或账户信息。

## 本地运行

使用 Python 3 在仓库根目录运行 `python3 -m http.server 8080 --directory docs`，打开 http://localhost:8080/ 。前端无需打包。公开行情与新闻需要网络。第三方组件声明见 [licenses](licenses/)。

