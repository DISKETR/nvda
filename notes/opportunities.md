# 04 · 交易机会跟踪

本模块用事件日志还原从首次发现到退出的过程。真实数据入口只读取工作台输入。独立预览的合成场景与真实日线使用不同的数据集。模块不连接交易账户，不发送订单，不上传日志。

## 本地复现

在 `feat/nvda-opportunities` 工作树根目录使用 Node.js 22 和 Python 3。基础测试无需网络、DOM 或浏览器存储。

```sh
node tests/opportunities-test.cjs
node tests/fixtures/opportunities/breakout.cjs
for t in tests/*-test.cjs tests/public-data.cjs; do node "$t" || exit 1; done
git diff --check
python3 -m http.server 8314 --bind 127.0.0.1 --directory docs
```

[打开独立预览](http://127.0.0.1:8314/modules/opportunities/preview.html)。直接打开 `preview.html` 也能查看合成场景。真实 CSV 读取和跨标签存储检查请使用本地 HTTP。

另一个终端可运行 `node tests/fixtures/opportunities/browser.cjs`。此选测复用 `tests/pa.cjs`，需可解析的 Playwright 和本机 Chromium。若未在默认路径安装，分别用 `NODE_PATH` 和 `CHROMIUM_PATH` 指定模块目录与浏览器可执行文件。它使用临时浏览器上下文，核对 320、390、768、1024、1440 像素宽度、键盘选行、手工和模拟切换、取消与确认、刷新、两个标签、导出与预检、损坏保护及挂载清理。

- **合成测试**默认给出 7 笔机会、18 条事件。4 笔触发，3 笔成交，其中 2 笔已平仓。平仓胜率 50%，合计净损益 +16 美元，另有 13.50 美元持仓初始风险。可选 BR-027 登记成交或选 BD-024 核对止损预警。刷新会保留操作，重新核对初始数字时使用新的浏览器上下文。
- **真实日线**通过 `parseDailyCsv` 读取 `docs/data/daily.csv`，按 `[date,open,close,low,high,volume]` 转换，SOX、IXIC 按原行对齐。使用 `TidalMarket.lastClose` 检测缺行、提前收盘与过期。只含日期的行假设在该日交易所收盘时已知。独立预览未载入形态引擎，不能从这些日线恢复实际成交，也不会拿样例填空。
- **无数据**显示降级原因。**冲突测试**提交内容变化的同编号触发，保留原日志。四个场景都可重复挂载。

## 纯函数与日志

经典脚本 `docs/modules/opportunities/index.js` 只注册 `globalThis.NVDAResearch.opportunities`。Node 的 `require` 返回同一对象。加载、`reduce`、`replay` 和 `compute` 不访问 DOM、存储、网络或系统当前时刻。

| 调用 | 规则 |
| --- | --- |
| `reduce(book, event)` | 初始值为 `{byId:{},seen:{}}`。新事件返回新账本。规范化键序与时间精度后一致的重复事件返回原对象。非法操作抛出带 `code` 的错误。 |
| `replay(events)` | 按原序严格重放。除已见重复外，全局时间须非降序，同刻按数组顺序。用于回测、存储与导入校验。 |
| `compute(ctx)` | 先处理 `config.events`，再处理 `inputs.patterns.data.events`。拒绝项进入 `warnings` 和 `data.rejected`，有效事件保留在 `data.events`。结果含 `data.book`、按最近事件倒序的 `rows`、`summary` 和 `byMode`。 |
| `mount(root, ctx)` | 优先使用研究时间、日期与阶段一致的 `inputs.opportunities`。本地有额外事件时先重放已保存历史，旧决策不能抹掉成交。返回清理函数，卸载时移除节点与存储监听。 |

事件外层仅含 `eventId, setupId, type, at, payload`。编号须为非空字符串。时间使用带 Z 的 UTC，日期与显示使用 `America/New_York`。日志中的 `at` 表示可知时点。不能用事后得知的价格或未知发布时间的新闻倒填。拒绝同编号不同内容、非法字段、无效日期、方向与目标关系错误的计划、非正价格、非正整数股数、负费用与跨模式退出。

| 前态 | 允许的事件 | 后态 |
| --- | --- | --- |
| 无 | CANDIDATE | candidate |
| candidate | TRIGGERED / INVALIDATED / EXPIRED | triggered / invalidated / expired |
| triggered | FILLED / INVALIDATED / EXPIRED | filled / invalidated / expired |
| filled | EXITED | exited |
| exited / invalidated / expired | 无 | 保持终态 |

- CANDIDATE 的 `payload.setup` 采用 v1 的 11 个字段。复制并冻结首次发现的价格计划、`regime`、`driver` 和规则版本。界面将 `driver` 作为当时的相对强弱标签。触发日的 `regime`、`driver` 单列在 TRIGGERED 事件，缺失时不会拿最新数据补写。
- 非候选事件必填 `reason`。非交易事件可另含参考 `price`、`regime`、`driver`。FILLED、EXITED 还须给出 `price, qty, fees, mode`。按 `setupId` 配对，若提供 `orderId`，两端须一致。只允许一次全额成交和一次等量退出。
- `expiresOn` 是美东最后有效日。未成交机会在其后第一次计算时追加 EXPIRED，时间记为本次 `asOf`。无时钟的 `replay` 只还原给定事件。持仓后过期或失效均不能关仓，止损提示不会生成交易。
- 收盘触发当日不能成交。对该类信号，纸上模拟从下一个交易日美东 09:30 起允许登记，手工模式允许次交易日 04:00 起登记盘前成交。独立纯引擎沿用基线行情适配器 2021 至 2028 年休市与提前收盘例外，之后仅能识别周末，须同步维护日历。价位先后与具体执行时点由第 5 组模拟器或手工记录提供。引擎不核实委托、流动性或交易所实际成交。
- 未来事件不参与当前视图。来源错日、未来批次或无效时间会提示。风险参考优先使用同日、未过期、在成交之后且不晚于截止时点的报价，保留来源和时段。没有可用报价时仅在盘后检查同日已知的常规收盘。盘前、盘中不读当日最终日线。IEX 单独标识，不替代常规收盘。该提示不能复原完整盘中路径。

## 统计与公式

用美元计价，股数为正整数，费用是每次登记的总额。设成交价为 E，退出价为 X，原止损为 S，股数为 Q，多头方向系数 d 为 1，空头为 −1。

| 项目 | 计算方式 |
| --- | --- |
| 触发率、成交率 | 有过触发的候选数 / 全部候选数，已成交数 / 有过触发的候选数。未成交原因含观察中、等待成交及终止原因。 |
| 价差 | 成交价 − 计划触发价，退出价 − 目标价。保留原始方向，空头也按此相减。 |
| 初始风险 | `abs(E − S) × Q`。未平仓风险为持仓初始风险之和，未包含费用、跳空和滑点，不能视为最大亏损。 |
| 毛损益、净损益 | `d × (X − E) × Q`，再减成交与退出两端费用。未退出时损益为空。 |
| 净 R、持有时间 | 净损益 / 初始风险。风险为零时净 R 为空。持有时间按 UTC 时间差计算，未退出用 `asOf` 截止，含休市时间。 |
| 胜率 | 净损益大于零的已平仓笔数 / 已平仓笔数。平手计入分母。未成交和持仓均不进入胜率。 |

零分母返回 `null`，比例用小数传递，界面才显示百分数。价格和费用用 JavaScript 数值，美元中间结果保留至小数第 10 位以减轻浮点尾差。显示金额取 2 至 4 位小数。模式切换同时切换本地日志，未成交机会在两种视图可见。状态筛选仅影响列表，顶部统计保持当前模式全样本口径。

## 第 5 组离线验收

```js
const api = require('./docs/modules/opportunities/index.js')
const example = require('./tests/fixtures/opportunities/breakout.cjs')
const book = example.assertExample(api, example.events)
const trade = book.byId['breakout-01']
console.log(trade.metrics.netPnl, trade.metrics.netR) // -5, -1
```

`example.bars` 仅用于执行顺序验收，不能替代完整形态回看窗口。D 日放量收 101，只触发。D+1 开盘 102 成交一股，日高 107、日低 96 同日覆盖目标 106 和止损 97。由模拟器先按止损 97 退出，费用为零。另一笔在成交前失效。可将使用相同机会编号的独立模拟日志传给 `assertExample`，并按 TRIGGERED 的快照分组验证。

## 第 6 组接线与存储

加载 `style.css` 和 `index.js` 即可。不要加载独立预览脚本。以下演示手工模式，`datasetId` 需要与工作台的数据源稳定对应。若未传入，组件默认使用 `public`。切换 CSV 或回测数据集应更换编号。

```js
const api = NVDAResearch.opportunities
const events = await api.readEvents(datasetId)
const config = {...ctx.config, datasetId, mode: 'manual', events}
const before = api.compute({...ctx, config, inputs: {...ctx.inputs, patterns: undefined}})
const patterns = NVDAResearch.patterns.compute({
  ...ctx, config, inputs: {...ctx.inputs, opportunities: before}
})
const next = {...ctx, config, inputs: {...ctx.inputs, patterns}}
const opportunities = api.compute(next)
await api.appendEvents(datasetId, opportunities.data.events)
const release = api.mount(root, {...next, inputs: {...next.inputs, opportunities}})
// 页面卸载时调用 release()
```

- 第 3 组评估前由工作台将上一次有效的 `setups` 传入 `config.activeSetups`。决策前账本可供检查已经触发的机会。评估后保存通过校验的事件。工作台只调适配器，不修改账本。接线时捕获读写异常并向用户提示，损坏日志不得按空日志覆盖。
- `readEvents(datasetId, mode = 'manual')` 与 `appendEvents(datasetId, events, mode = 'manual')` 均异步返回完整事件数组。纸上模式显式传 `'paper'`。键名为 `tidal-nvda:v1:opportunities:<mode>:<编码后的数据集>`。数据仅保存在当前浏览器、当前来源内，同源页面共享权限。不要填写账户、个人资料或密钥。
- 每次追加在 Web Locks 独占锁内重读最新日志，整批校验后原子写入同一 localStorage 键。重复刷新不重写。每次序列化完整日志，容量受浏览器限制。无锁环境只读，损坏时保留原文，写入失败不清除旧值。跨标签通过 storage 事件重新核对。浏览器清除站点数据会丢失记录。
- `exportJSON(datasetId, events, mode)` 输出 `{version:1,datasetId,mode,events}`。只支持同模式、同数据集的完整日志。用 `preflight(datasetId, text, current, mode)` 检查文件并取得 `events, added, duplicates`。每个来源先独立有序回放，再按时间稳定归并，同刻保留本地顺序。用户确认后调用 `importJSON(datasetId, text, mode, plan.events)`，锁内再次预检。若合并结果变化、内容冲突、状态非法或容量不足，整批不写。界面拒绝导入晚于研究时点的事件。
- 持久化只收事件，不接受外部状态、统计或账户字段。界面登记时间用美东时钟，拒绝夏令时歧义、未来和早于最新事件的补录。修复历史顺序可使用经过完整校验的 JSON 合并。第一版不支持改写已保存事件、分批成交、分批退出或自动下单。

## 待合入后联调

1. 第 3 组接入第 1、2 组实际环境与相对强弱结果，核对候选和触发快照分别对应当日。重复运行同一时点应不重复触发，已成交后收到失效决策须保留持仓。
2. 第 5 组独立产生上述模拟事件，核对收盘后下一交易时点、同日双触及、费用和触发时点分组。
3. 第 6 组按上例接入主站，切换真实数据与本地 CSV、刷新、跨标签冲突、切换盘前盘中盘后与卸载。确认各数据集和模式隔离，缺失的形态与过期行情均有提示。这些跨模块验证不属于本分支的离线通过项。
