# 06 · 三时段研判与研究页

基线为 `3a91fc29c82db1dde4424669e80a59076fb00b29`，开发分支为 `feat/nvda-sessions`。原首页只增加一个页脚链接，原收盘方向、用户导入、日志和历史案例保持独立。

## 入口与复现

在本工作树根目录使用 Node.js 22、Python 3.9+ 和带时区数据的系统。

```sh
python3 -m http.server 8316 --bind 127.0.0.1 --directory docs
```

- [研究页](http://127.0.0.1:8316/lab.html) 默认使用公开数据。六个模块分别支持 `#sessions`、`#regime`、`#strength`、`#patterns`、`#opportunities`、`#backtest`。单独的 06 分支缺少其他五组文件，会标记待接入。
- [只读预览](http://127.0.0.1:8316/modules/sessions/preview.html) 可切换真实数据、完整三阶段、收盘延迟、空数据、日历越界。后四项都是合成测试，生产页不加载样例脚本。选择完整三阶段，点盘中，切换第 1、2 版，可复核晚到的同向消息为何改变了临时倾向。
- 刷新按钮手动核对。页面可见时每 30 秒检查时钟，每 5 分钟、进入新时段、抵达计划时间和恢复焦点时更新。相同页面只有一次在途采集。自动核对保留打开的机会表单和回测结果，手动刷新可重新载入。切换视图或离开页面时调用上一个模块的清理函数。
- 发布历史文件由唯一的 Pages 构建生成。源码工作树没有 `data/sessions.json` 时，页面使用本次浏览器核对结果和本机已核验的快照。公开源失联时会标明缺口。已有快照可回看，无法用本机缓存补发公共快照。

## 交易时钟与可用时间

使用 `America/New_York` 和既有 `TidalMarket.lastClose`。从同一当地日期的时区偏移反推 UTC，查询当日 13:00 和 16:00 是否为最后收盘。离线测试逐日对照 `scripts/refresh.py` 的休市及半日市清单。已核日历限于 2021–2028 年，越界暂停。周末、休市日无阶段快照，可保留旧日线供回看。

| 阶段 | 默认美东目标 | 实际采集范围 |
| --- | --- | --- |
| 盘前 | 09:10 | 交易日开盘前，盘前 IEX 限 04:00 后 |
| 盘中 | 12:00 | 09:30 起至常规收盘前 |
| 盘后 | 16:45，半日市 13:45 | 常规收盘起至当日结束 |

`config.schedule` 可提供 `pre`、`intra` 和 `postMinutes`。计划时间为 `plannedAt`，实际发起核对的 UTC 截止时刻为 `asOf`，参与证据最晚可用时间为 `dataAt`。页面按分钟显示提前或迟到。定时采集不会提前，浏览器的提前查看有独立时标。越过开盘、收盘或日期边界的请求不回填。

`public.js` 在浏览器及 Node 环境沿用相同公开适配器。日线调用 `parseDailyCsv`，先按截止时间截去未收盘的行，核对 NVDA 开高低收及正整数股数和同日两项基准。CSV 的事件列必须为空。日期型历史行按交易所收盘时已知处理，标记 `assumedAtClose`，最早成交假设在下一可交易时点。日期没有提供真实首次发布时间，历史修订仍可能影响重算。

`loadTidalMarket` 核对来源，IEX 区分成交时间和生成时间，备份不改变原时间。附加行情用快照时间作为可用时刻。SOX 是指数，SOXX 是 ETF。美元用于股价，指数用点，US10 除以 100 后按小数传入。新闻经 `TidalNews.load` 的来源白名单和去重，保留首发时间，首次可用于判断的时间取可验证的采集批次。连续核对时完全相同的报道沿用已知的较早批次。缺时间、缓存、过期、超出截止点或跨收盘补录的旧闻不作为本期新证据。

## 判断与对比

1. 取截至目标日最近连续 21 个同步交易日。通过 `bias-env.js` 隔离旧脚本的演示初始化与本地导入，直接调用原 `buildDailyBias` 的公开日线分支。均线、前 20 日区间、成交量比、单日相对强弱、指数 5 日方向及失效价均沿用原计算。收益率用小数，展示时乘 100。相对费半等于 NVDA 收益减 SOX 收益，相对纳指同理。
2. 盘前列前收依据和上次收盘后的事件，有可用盘前成交时单列，不推算盘前涨跌。没有常规交易证据时显示待确认。
3. 盘中只用同日、同阶段且距成交不足 15 分钟的已核验 IEX 价格。临时倾向采用保守的研究参数。令 `r = IEX / 前收 - 1`，需 `|r| ≥ 1%`，至少一件明确同向的新消息，无反向或分歧事件，且不与上一收盘方向相反。证据冲突时等待收盘。1% 是本次设定的演示阈值，未经收益验证。缺分钟线、VWAP、实时量时明确列出，绝不以全日量代替。
4. 盘后只有当日量价、SOX、IXIC 和连续窗口齐全才确认，消息、IEX、形态、环境及个人记录均不改变原收盘方向。迟到数据追加修订。旧失效位只用新收盘核对。相同证据在多个阶段出现不代表获得多次验证。
5. `compute(ctx)` 返回 v1 结果，`data.snapshot` 为冻结的公开记录或空值。按交易日、阶段、规则版本、输入指纹去重。窗口量价、报价成交时间与价格、事件标识、主题、来源、方向和首发时间等决定输入是否改变。仅轮询时间变动不生成修订。状态回到已存指纹时界面标注本次核对，不重复归档。每版以时间顺序还原新增、移出和失效依据。
6. 持久化仅允许固定字段，事件使用摘要标识和受限分类，不保存原始标题、链接或个人记录。浏览器轻量指纹用于变化检测，不能证明数据来源。恢复历史时核对版本、字段、时序、重复、内容校验和及判断一致性。公开与本地记录只在显示时汇合，同一指纹优先展示公开版本。

## 六模块联调

研究页用自身脚本地址定位站点根目录，适配 `/nvda/` 和深层预览。加载分析用的四个同级模块，先算环境和强弱。通过第 4 组 `readEvents('public')` 和机会计算结果读出当前状态，只恢复 candidate 和 triggered 的 setup，再传给形态引擎，最后归并机会。只向 `appendEvents` 传入新接受的事件。预览隔离本地账本，休市、数据落后或本地记录异常时暂停追加。回测模块进入回测页时才加载，点击其按钮才执行，隔离真实报价、手工账本和存储适配器。

```sh
node tests/sessions-test.cjs
for test_file in tests/*-test.cjs tests/public-data.cjs; do node "$test_file" || exit 1; done
python3 -B -m unittest discover -s scripts -p 'test_refresh.py'
git diff --check
```

可选浏览器检查需安装 Playwright 与 Chromium，保持 8316 预览服务运行。非默认安装可配置 `NODE_PATH`、`CHROMIUM_PATH`。浏览器测试使用隔离上下文，阻断外部请求。

```sh
node tests/fixtures/sessions/browser.cjs
node tests/daily-check.cjs
node tests/verify.cjs
# 合并前只读加载五个本地分支的十个 JS/CSS 文件
node tests/fixtures/sessions/engines.cjs --branches
node tests/fixtures/sessions/full-browser.cjs --branches
# 同级目录齐全后直接核对实际文件
node tests/fixtures/sessions/engines.cjs
node tests/fixtures/sessions/full-browser.cjs
```

本地已用五组提交做只读联调，覆盖 251 日、候选去重、触发状态恢复、次日失效、休市只读、部分缺席、按键回测及 320 像素窄屏。单分支默认测试在同级文件缺失时跳过真实目录联调，仍执行模拟接口与降级断言。合并后还需用实际目录和部署后的子路径复测。

## 单链发布与恢复

[采集脚本和调度说明](../scripts/nvda_sessions/README.md) 列出了夏冬 UTC、半日市、重试、禁用和恢复策略。页面与工作流各自独立提交，请在同一次上线中包含两者。保留旧工作流的 22:23 UTC 收盘复查和次日 00:31 UTC 夜间复查。阶段任务仅写运行器上的 Pages 产物与缓存。日线相同且快照变化也触发更新。首发校验旧站和日线，后续以已发布页面中的日期、条数和摘要核对线上历史及缓存前缀。无法复原历史就停止发布。

```sh
node scripts/nvda_sessions/collect.cjs --dry-run --at=2026-12-24T18:45:00Z
node tests/fixtures/sessions/collector.cjs
NVDA_SESSIONS_DISABLED=true node scripts/nvda_sessions/collect.cjs --dry-run
```

本地演练不写发布文件。仓库 Actions 变量 `NVDA_SESSIONS_DISABLED=true` 暂停新增公共快照并保留旧历史。线上更改 `NVDA_SESSION_SCHEDULE` 时同步调整工作流 UTC cron。仅在合并部署后核对真实调度与延迟、公开源连通性、发布摘要、冷缓存恢复、日线未变时的阶段发布和 Pages 缓存刷新。实际网页缺盘前成交、分钟线、VWAP、实时量或可信消息时，缺口保留。
