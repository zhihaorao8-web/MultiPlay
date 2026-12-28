# 阶段 11D · 本人发布交接

2026-12-28（UTC+8）。本轮仅开发和隔离验证。未读取真实账号、台账或回执，未联网联调、运行官方工具、显示真实弹窗、扫码、操作手机、上传、打开发布页、投稿或送审。无实际页面、正式提交或线上证据。未进入 11E。

## 本人如何交接

1. 先按 [11C](phase-11c.md) 找回原 jobId，按 [11B](phase-11b.md) 核对两套系统本人反馈。必须有 [11A](phase-11a.md) 同版实传归档与原始回执、预览凭证和当前候选。固定包、历史草稿、自述及模拟任务不能补足证据。抖音 1.3.1 的目录上传限制仍在。
2. 经用户同意由本机宿主协助整理下节资料。用户无需输入命令、确认码、凭证或 JSON。只有本次明确许可打开该页、核对账号与平台资料、接受工具副作用和弹窗，才可由桌面宿主预载 [page-live.js 的源码](../src/page-live.ts)。例如受信进程使用 `node --import ./dist/page-live.js dist/mcp.js`。普通 CLI 和 MCP 不加载它。禁止在离线复核中启动真实宿主。
3. [CLI 与 MCP 共用入口](../src/page.ts) 为 `release page --mode live --job <jobId> --project <projectId> --platform <platform> --version <version> --json` 和 `release_page` 的 mode、jobId、projectId、platform、version。无 confirm 时仅做本机复核。告知本人目标及影响，核对后再传同组参数和 confirm（CLI 用 --confirm）等于 reviewCode。旧 MULTIPLAY_PAGE_GRANT、旧三参数入口、previewPassed 等声明均不能启用跳转。
4. 本人阅读独立窗口中的账号别名与身份摘要、上传标识、作品、版本、摘要、文案、封面、适用的首屏凭据及影响。默认拒绝。本人明确勾选并确认才会签发本次内存挑战的应答。最多两分钟，受资料更早到期时间限制。拒绝、关闭、撤销、换资料或无权即停。AI 不能代操作。抖音可能自动更新，小红书可能发送遥测。
5. 宿主复核当前账号后只请求打开官方页面，立刻交还本人。小红书仅通用创作入口，必须由本人选择作品并核对版本。浏览器登录账号也须本人核对。任何发布、投稿、送审按钮只由本人操作。

## 本机资料约定

资料放在原台账的 `delivery-live/pages/<jobId>/`，替身只用独立的 `delivery-fixture`。目录内 `materials.json` 使用 UTF-8，严格字段见[校验及本人提示](../src/page-materials.ts)。材料文件只描述候选资料，不能授权。没有从客户端传 URL、可执行文件、任意资料路径或签名的参数。

| 字段 | 依据 |
|---|---|
| targetDigest、uploadReceipt | 取原 platform_delivery status 的两项摘要，绑定完整目标和原实传 |
| title、description、details | 同版标题、简介及其他必填资料的可读摘要，非空单行，逐项给本人核对 |
| coverDigest | 同目录 cover.png 的 SHA-256。抖音还须等于原上传目标的封面摘要 |
| expiresAt | 带时区的绝对时间，距复核不超过 15 分钟。删除或变更资料会阻断 |
| 仅抖音 directory、styleEvidenceDigest | 原隔离工程绝对路径及同目录 style.png 的 SHA-256。工程 state.json 需匹配任务、mobile、版本及实传包。style.png 必须清楚显示同任务、同版官方首屏样式通过结论，由本人对照右下图核实，不清晰时拒绝 |
| 仅小红书 gate | 本次官方版本检查原文，沿用 11A 版本门禁 |

图片与文案只作为数据传入[本机窗口](../src/mobile-dialog.ts)，不拼入命令。宿主检验文件和摘要并在界面解码显示。图片语义及资料完备性依赖本人核实，未自动认证截图来源，不能把阶段号或普通首帧当成审核通过。没有调用可能上传截图的 style-check。

## 阻断与证据

- 复用 [11C 快照](../src/recover.ts)重算源位置、原件、回执与预览图摘要，检查未决任务，按端核对当前包。两套系统各九项均通过且正式记录有本人见证才放行。复核码绑定原任务、手机记录修订及资料全文，重新反馈或更换候选后重新核对。
- [进程适配器](../src/delivery-process.ts)的 page-read 只允许账号、版本与作品只读命令。抖音比对身份、资格、任务、标题、版本、处理成功及未投稿状态。小红书复核 whoami、有效期、完整清单和更新时的原作品状态与历史，新建时排除标题冲突。小红书上传文件 ID 不是作品 ID，独立预览不能证明网页已关联作品。
- 同台账的独立 SQLite 锁串行化本人提示，进程退出释放。再次复核后在原 delivery.sqlite 的 page_attempts 先持久占用平台、环境、账号、工程和版本，再启动固定页面命令。抖音官方 publish 只接受同版参数、退出 7 和官方站点回执，小红书仅向 Explorer 传固定官方入口。没有自动点击、提交接口或自动重发。
- `status=true` 或 `--status` 可在普通进程只读查原任务。requestedAt 表示已持久登记请求，崩溃时可能尚未启动进程。launcher 仅表示启动器回执，unknown 时冻结。openedAt、submittedAt 初始均为空，退出码不能证明可见或已提交。本人后续另行要求补记，才可分别用 witness=opened、submitted（CLI 用 --witness）请求本人在独立窗口确认。按顺序以本机记录时间及独立挑战留证，不再打开或查询平台。本人陈述不证明平台审核结果或上线。
- 真实 Windows 界面及可读性、正式版本与账号权限、实际跳转、本人操作均待单独授权验证。小红书仅能证明工具身份与可读范围，浏览器登录和最终发布资格还须本人确认。无同版正式证据时停止。

## 复跑

最终专项 49 项、完整离线回归 133 项全部通过，无跳过。本机日志为 .local/11d-target.log 和 .local/11d-full.log。并发锁初版误拒 SQLite 的零字节锁文件，改为检查普通文件与链接数，拒绝后重试及崩溃后查询复测通过。

[八项页面测试](../test/page.test.mjs)用[替身宿主](../test/page-host.mjs)和临时虚构交付库。两端独立 CLI 并发各仅一次窗口替身和一次打开替身，MCP 读回相同计划并分次见证。覆盖旧授权、无宿主、模式错配、拒绝、超时、换号、无权限、任务已投稿、反馈变更、换包、换资料、图片缺损、启动异常及崩溃不重发。脚本解析不执行真实窗口。

```powershell
$pnpm = '.local/toolchain/node_modules/pnpm/bin/pnpm.cjs'
node $pnpm run build
node --test test/page.test.mjs test/recover.test.mjs test/mobile.test.mjs test/delivery.test.mjs test/doctor.test.mjs
node $pnpm test
node scripts/handoff.mjs --check
node scripts/handoff.mjs
git diff --check
```
