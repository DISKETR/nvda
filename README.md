# NVDA · 潮汐研究工作台

[打开独立网站](https://disketr.github.io/nvda/) · [短线策略复核](https://disketr.github.io/nvda/NVDA-Logic-Audit.html) · [历史研究案例](https://disketr.github.io/nvda/Tidal-NVDA.html) · [设计报告](https://disketr.github.io/nvda/Tidal-Design.html)

独立的英伟达研究前端。最新行情、收盘方向、新闻证据、历史研究和事后验证分开展示。数据以各模块显示的日期及来源为准。用于研究与界面演示，未连接交易账户。

## 数据范围

- 复用 [tidal-macro](https://github.com/DISKETR/tidal-macro) 的公开市场和新闻快照、IEX 公开分支以及来源核查逻辑。浏览器直接读取公开内容，原仓库及 Mac 同步服务无需变更。
- 常规日线与原站沿用 Yahoo Finance chart。短线规则需要 NVDA 的开高低收、成交量、费城半导体指数 SOX、纳斯达克综合指数 IXIC。原站提供的 SOXX 属于半导体 ETF，作为额外参照。IEX 报价与常规收盘价单列。
- 最新收盘方向仅由同步日线计算。新闻可能后补，财报有明确的报告期，均保留原文链接供核对。缺少同日数据时不拼接跨日价格。该规则未证明具有稳定预测优势。
- 历史案例截至 2025-05-29，保留 A/B/C 三种布局、四类研究入口、十二个维度、导入与逐日验证。期权及部分分析师指标为标明的模拟数据。策略复核单列后续一年，结果不代表实盘业绩。
- 本地 CSV、笔记、偏好只保存于当前浏览器。相同域名下的项目共享浏览器存储，请勿输入密钥或账户信息。

## 首页如何读取市场背景

首页继续按原有收盘规则给出方向、需满足的条件与失效位。点击收盘研判中的「对照」或「分歧」，可比较同一起止日的 NVDA、费城半导体指数 SOX 和纳斯达克综合指数 IXIC。在「每日研判」可切换 1、3、5、20 个交易日及回看日期。相对表现使用简单收益率之差，以百分点显示。只有公开同步日线会提供这项比较。观察到的市场状态和相对表现不增加多空票数，不代表成交信号。

主站不启动实验室的机会账本、形态扫描、三时段采集或模拟回测，不对用户导入的数据做跨来源填充。独立研究页面仍可通过原地址访问。

## 如何比较不同观察周期

[逐日验证](https://disketr.github.io/nvda/#journal) 默认按同一批研判日比较 T+1、T+3 和 T+5。只纳入五个后续交易日均已走完、三个观察点均有收盘价的偏多或偏空判断。选择「各自到期」可按每个周期分别统计。偏多后收涨、偏空后收跌记为同向，收平计入分母，不算同向或反向。

选择方向后，可查看从 T+1 到 T+5 的变化、曾失效的记录和期末方向。每条记录的失效位固定在研判日，收盘严格越线才记失效。只触及价位、盘中越线不计。不同分类有重叠，不能直接相加。对照的是方向，不模拟成交和损益，无法据此选择最佳持有期。

从每日研判的历史同向率进入时，验证截至所选日。可回到最新收盘。导出列表保留当前筛选和验证截止日，覆盖所有分页。本地导入和历史样本保持独立。

本地服务使用 8080 端口时，可用 `NVDA_TEST_URL=http://127.0.0.1:8080/ node tests/horizons-browser.cjs` 测试周期切换、筛选、回看和导出。

## 本地运行

使用 Python 3 在仓库根目录运行 `python3 -m http.server 8080 --directory docs`，打开 http://localhost:8080/ 。前端无需打包。公开行情与新闻需要网络。第三方组件声明见 [licenses](licenses/)。


## 更新与验证

- GitHub Pages 通过 `.github/workflows/pages.yml` 发布 `docs/`。推送主干、手动运行和计划任务都会检查同步日线。常规时间为 UTC 周一至周五 22:23，次日 00:31 复查。计划运行时间可能延后。
- 发布时根据同一份已核验日线生成首页行情、K 线和收盘研判，脚本就绪后再核对更新。请求失败或返回更早的日期时保留原快照，并显示数据日期。直接运行本地源码时，首页从同站日线文件读取数据。启动本地服务后，可用 `NVDA_TEST_URL=http://127.0.0.1:8080/ node tests/first-paint-browser.cjs` 模拟发布版首屏和断网恢复。
- 收盘任务只写发布产物和缓存，主干保留首版数据。先检查缓存及上次线上日期，拒绝使用较旧的数据替换。日线获取失败时计划任务中止发布，代码更新仍允许带上次核验的日线发布。请以网站显示日期为准。
- 客户端直接请求潮汐公开新闻及市场快照。原站 IEX 分支直连故障时可使用本站生成的字段白名单备份，备份带原始时间，缺档时回退常规收盘或显示不可用。断网或休市时没有实时推送。
- 交易日历沿用原站的交易所例外日期，覆盖到 2028 年底，后续应滚动维护。针对行情源变动，禁止用不完整的盘中记录填充收盘数据。
- 运行环境为 Node.js 22、Python 3.9+ 和系统时区数据。前端及基础测试无第三方依赖。浏览器交互测试另需本机安装 Playwright 和 Chromium。

```sh
for t in tests/*-test.cjs tests/public-data.cjs; do node "$t" || exit 1; done
python3 -m unittest discover -s scripts -p 'test_refresh.py'
python3 scripts/refresh.py --output docs/data/daily.csv
node scripts/prepare-iex.cjs
```

日期使用美国东部时间。选择 [每日研判](https://disketr.github.io/nvda/#daily)、[新闻](https://disketr.github.io/nvda/#wire)、[行情](https://disketr.github.io/nvda/#tape)、[逐日验证](https://disketr.github.io/nvda/#journal) 或 [数据与来源](https://disketr.github.io/nvda/#proof) 可直接定位模块。

