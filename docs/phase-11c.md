# 阶段 11C · 本机恢复双端交付任务

2026-12-28（UTC+8）。[计划](MultiPlay-development-plan-v0.2.md) · [11A](phase-11a.md) · [11B](phase-11b.md)。用户通过 11B 离线审核并批准 11C，禁止上传。待协调复核。

## 真实任务恢复证据与缺口

本次没有读取私人台账或回执，没有可报告的正式任务恢复样本。未上传、联网联调、运行官方程序、访问账号、扫码、操作手机或真实弹窗、打开发布页、提交或推送。原审核批次、固定包及历史证据未动。未进入 11D。

- 出行清单没有同版实传凭证。抖音固定 ZIP 仅有本机归档证据，目录上传仍阻断。小红书正式网关和实传回执待核。两端实际发送字节、平台版本、本人身份、扫码以及 Android 和 iOS 四组验收均未证实。
- 7C 的其他作品记录未导入。旧记录缺模式、原路径摘要、预留尝试校验或回执关联时停止，不能按标题补造成功。以下结果只说明隔离替身和本机软件行为。未验证跨 Windows 用户或跨机器迁移、真实客户端安装包、账号切换后的官方响应。

## 从自然语言到本机快照

见[统一 Skill](../skills/multiplay/SKILL.md)和[共享服务](../src/recover.ts)。用户只需说明作品。MCP platform_recover 与 CLI platform recover 使用同一个 JSON 对象。mode 必填。live、fixture 分库，旧模拟 release_status 不参与。可选 projectId 或 title，省略时仅查指定库。按工程、runId、源码摘要聚合。任一端标题命中即保留同组另一端。多组返回 choose，由本人根据工程代号、平台、别名、版本、包摘要前缀和批次选择。AI 原参数加 choice 重查。单端重复时另用 select 对应平台的 localRef。候选变化后旧选择拒绝。无匹配、库缺失或损坏时停止。

结果 authorized 恒为 false。jobId、pendingAttempt 是本机定位号，不能作为平台 ID。按端区分历史 uploadReceipt、uploadedDigest、previewReceipt 与当前候选、阻碍及下一步。回执只返回摘要。分系统只返回状态、是否本人确认和九项结果，省略反馈原文。模拟始终标明 simulated，不能产生本人验收。缺一端不推测其上传情况。

## 边界和复用

- [交付](../src/delivery.ts)在确认及事务预留前检查[工程来源](../src/delivery-origin.ts)。正式任务复扫登记副本、入口、版本、源码和平台，绑定台账及工程规范路径。仅无登记的 fixture 可用隔离根替代。重新打开时复算路径和来源、原 ZIP 与分端当前候选。新候选变化阻止旧确认复用，历史回执单列。
- [证据](../src/delivery-proof.ts)把预留计划和原尝试关联，成功后按 11A 解码通过的结果绑定任务、目标、历史动作和独占子目录。重新核验原回复、归档、二维码，预览前同样核验前序证据。摘要用于发现本机变化，信任本人控制的本机进程和数据库，不能防止有权限者重写全套证据。未证明二维码当前仍有效。
- 离线比较当次授权文件与历史任务的模式、账号别名、稳定身份摘要、环境、目标、有效期、键及字节。撤销、变化、缺失、其他任务或旧授权都不会放行。无法从本机文件证明当前登录人。正式动作仍需单独授权及 11A 身份复核。
- 只读 SQLite 事务取得双端及[手机验收](../src/mobile.ts)一致快照。复用 11B 判定，不建表、不写失效事件、不请求见证。外部文件不受数据库锁保护，快照不能代替下一次执行前复核。写操作沿用事务预留和一次性许可。同端同批次换号阻断。强退、超时或未决只提示原尝试，另获许可后仅允许原任务 reconcile。完全丢失就冻结，不按最新版本猜测，不重发。

## 离线验证

[新增七项](../test/recover.test.mjs)复用[隔离工程](../test/delivery-setup.mjs)和虚构适配器。实际启动 Node CLI 与独立 MCP stdio 进程，临时目录随测试清理。本机日志为 .local/11c-final.log 和 .local/11c-full.log。专项 41 项、完整回归 129 项全部通过，无跳过。

| 场景 | 替身发送及核对结果 |
| --- | --- |
| 同批次抖音强退、小红书成功 | 发送共 3 次，抖音 1 次、小红书上传和预览各 1 次。两次独立 MCP 恢复与 CLI 相同，SQLite 文件摘要不变。iOS 已模拟扫码，Android 仅生成码。原尝试无结果仍冻结 |
| 并发确认、回复丢失 | 2 个 CLI 共发送 1 次，MCP 只查，另授权原尝试后恢复同一回执，发送仍为 1 次 |
| 同别名换身份、换环境、撤销、换包、删回执 | 共发送 1 次，变化分项报告，回执缺失阻断 |
| 已登记工程移动到同内容新目录 | 共发送 1 次，路径变更阻断 |
| 同名不同批次 | 共发送 2 次，按选择重查，过期选择拒绝 |
| 跨库复制、换号、修改尝试号 | 共发送 1 次，模式和尝试错配拒绝 |
| 缺少实传归档 | 共发送 1 次，后续预览被阻断 |

```powershell
$pnpm = '.local/toolchain/node_modules/pnpm/bin/pnpm.cjs'
node $pnpm run build
node --test test/recover.test.mjs test/delivery.test.mjs test/mobile.test.mjs test/doctor.test.mjs
node $pnpm test
node scripts/handoff.mjs --check
node scripts/handoff.mjs
git diff --check
```
