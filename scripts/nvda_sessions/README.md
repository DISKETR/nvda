# 三次研判采集

在仓库根目录用 Node.js 22 运行。默认演练只读本地公开日线，输出计划、采集截止时间和快照，不写文件。当前时段还未到计划时间、休市或缺少可核验日线时，快照为 `null`。

```sh
node scripts/nvda_sessions/collect.cjs --dry-run
node scripts/nvda_sessions/collect.cjs --dry-run --at=2026-12-24T18:45:00Z
NVDA_SESSION_SCHEDULE='{"pre":"09:05","intra":"11:45","postMinutes":30}' node scripts/nvda_sessions/collect.cjs --dry-run --at=2026-12-24T18:30:00Z
NVDA_SESSIONS_DISABLED=true node scripts/nvda_sessions/collect.cjs --dry-run
node tests/fixtures/sessions/collector.cjs
```

如需用真实时钟核对现有公开市场、新闻适配器，可运行 `node scripts/nvda_sessions/collect.cjs --dry-run --live`。联网时禁用 `--at`，防止拿当前数据回填早先时点。

## 调度与禁用

沿用唯一的 `.github/workflows/pages.yml`。GitHub Actions 使用 UTC，Node 按 `America/New_York` 和 `TidalMarket.lastClose` 复查美东交易日、阶段、提前收盘与偏移。仅在当前阶段已到计划时刻且 UTC 目标匹配时采集。记录开始采集时的实际 `asOf`，数据只取该时刻之前已知的内容。请求完成后再次核对阶段，跨日或跨阶段丢弃。缺失阶段不补造。

| 美东计划 | 夏令 UTC | 冬令 UTC | 同一小时重试分钟 |
| --- | --- | --- | --- |
| 09:10 盘前 | 13:10 | 14:10 | 20 |
| 12:00 盘中 | 16:00 | 17:00 | 15 |
| 13:45 半日盘后 | 17:45 | 18:45 | 55 |
| 16:45 常规盘后 | 20:45 | 21:45 | 55 |

- 原 UTC 22:23 与次日 00:31 复查继续运行。Yahoo 校验失败时，这两次定时复查仍中止发布。独立阶段任务允许在历史日线验证通过后记录待确认状态。后续取得完整日线再追加修订。推送与手工运行恢复历史并发布，不补拍阶段。
- 设仓库 Actions 变量 `NVDA_SESSIONS_DISABLED=true` 可暂停新增公共快照，保留已有历史与原日线链路。清空可恢复。浏览器本地刷新独立运行。
- 时间由 Actions 变量 `NVDA_SESSION_SCHEDULE` 配置，格式见演练命令。盘前从 04:00 到开盘前，盘中从 09:30 到 13:00 前，盘后延迟 0–420 整分钟。发布时只把校验过的三项数字时间写进 `lab.html` 的 `data-schedule`，未设置时使用默认计划。
- 更改时间时要同步编辑工作流中对应的夏冬及半日 cron。每行固定一个 UTC 小时，分钟列表首项为目标，其余为同小时重试。UTC 跨午夜的时段用周二至周六。Actions 不保证准点，也可能跳过排队中的任务。无历史可用时保留缺口。

## 恢复、校验和发布

1. 原 `scripts/restore.py` 与 `scripts/refresh.py` 继续处理日线。先对仓库基线运行 `tests/public-data.cjs`。刷新后在 `verifyDaily` 使用相同原版模型断言，并显式传交易所最新收盘日，让提前收盘日 13:45 的完整日线通过。
2. `--ci` 仅供 Actions 调用，读取上一次公开的 `lab.html`、`data/sessions.json` 和 Actions 缓存。发布产物的页面注释保存日线日期、公开条数与规范化 JSON 的 SHA-256 摘要。首发需两个新资源均返回 404、旧站脚本尚无研究页链接且旧日线无回退。页面与工作流应一同上线。
3. 后续发布验证字段、时间、顺序、指纹及已发布前缀。缓存可冷启动，可比线上更旧，也可包含上次中断部署的有效追加记录。线上 JSON 暂不可读时，只允许使用与页面摘要匹配的缓存前缀。历史分叉、日期回退、无法证明前缀或超过 16 MiB 都会阻止发布，需先复核并恢复上一版已验证产物。
4. 更新仅追加公开快照。缓存和 Pages 只存允许字段，新闻只存摘要标识、来源代码、主题分类、方向和时间。没有用户导入、偏好、账本、原始响应和密钥。日线未变而阶段有变化时仍发布。生成 JSON 及页面注释只存在于构建产物，不提交仓库。

离线测试用合成日线与内存中的发布内容覆盖调度、延迟、重复请求、冷缓存、校验失败及禁用。合并后需观察真实的定时任务、缓存恢复、公开源可用性、Pages 缓存一致性和收盘修订。请在 2028 年结束前维护上游交易日历。
