# 阶段 11E · 发布后作品管理

2026-12-28，离线开发。仅使用临时虚构台账、进程和窗口替身。没有真实平台、账号、私人回执、上传、扫码、打开页面或发布操作。

## 查询边界

[共用服务](../src/tracking.ts)通过 CLI `release track <单个 JSON 参数>` 和 MCP `release_track` 提供同一入口。普通进程返回 TRACK_DISABLED。仅受信宿主在单独获准后预载 [dist/tracking-live.js 对应源码](../src/tracking-live.ts)，不启用任何交付、窗口或提交入口。模拟宿主只能读 fixture。参数由 AI 从原交付记录取，用户不需要填写凭证。

| 字段 | 核对内容 |
| --- | --- |
| mode、jobId、projectId | live 或 fixture、原交付 UUID、登记工程 |
| platform、environment、accountRef、version | douyin 或 xhs、prod、固定账号别名、确切三段版本 |
| 本机专项许可 | delivery-对应模式 目录内的 `<jobId>.track.json`。包含以上七项、action 为 release_track、交付结果中的 targetDigest 和 uploadReceipt，以及下述 access 对象 |
| access | 沿用 [checkAccess](../src/status/runtime.ts) 的 platform、account、binding、expiresAt。抖音须 allowAutoUpdate 为真，小红书须 allowTelemetry 为真、source 为 thirdAgent 和对应 gate。只由可信方提供，AI 不创建或续签 |

许可最多剩余 15 分钟，单次查询限 120 秒。每个进程调用前后检查文件全文及有效期。目标摘要绑定身份、作品、版本、批次和包，上传凭据另核对原记录、回执和归档。只读打开 SQLite，查询后再核对。已换版仍可按原任务核实历史，同版官方结果不可用就返回未知。许可有效期内可按相同范围复查，不是单次写授权。

复用安装检查、readTarget、liveRunner 与最终参数白名单。抖音仅允许版本、帮助、权限和绑定任务 status，查询前后核对稳定身份。小红书仅 whoami 与单作品 status，凭证临近过期即停。更新须匹配已绑定作品，新建须由可信方提供作品 ID 并从同版结果核对上传文件 ID。禁止按名称猜测绑定。没有列表、历史回退、启动页面或提交分支。工具可能自动更新或遥测，因此 MCP 保留副作用提示。

## 证据和人工处理

[状态解释](../src/status/tracking.ts)要求同版、同名和身份一致。抖音处理成功后只认明确的发布文字，处理阶段、首屏检查或已投稿均不证明审核通过。小红书按既有枚举联合核对作品和版本审核状态，已发布且审核通过才报上线，未发布且审核通过只报通过。未知值、矛盾字段或本人称已提交但平台显示未投稿时停止。授权、目标或证据校验失败仅返回未知和错误码。

facts 分列 uploaded、waitingOwner、ownerSubmitted、reviewing、rejected、approved、online 和 unknown。正值表示有对应证据。等待本人要求本人看到页面、尚未补记提交且平台明确未投稿。平台 submitted 不代表本人补记。timeline 从原台账取上传、预览、页面请求及本人补记，最后附本次状态、观察时间和回执摘要。simulated 标记整个结果。查询不写台账，不存历次平台快照。观察时间并非平台发生时间。正文、原始标识、意见、路径和凭证均不输出。

驳回后由本人先核对并提供同版官方意见，按[统一 Skill](../skills/multiplay/SKILL.md)逐项修改独立副本、升版、重建和复验。另行授权交付后，双系统重新验收，复核资料并另行授权页面交接。本人自行决定是否提交。任何未知结果都保留原任务，不重发。

## 离线复核

[四项双端用例](../test/tracking-cases.mjs)由 [page 测试](../test/page.test.mjs)注册。两端均从 1.2.1 虚构任务经替身页面、本人补记到驳回。模拟按标题遮挡意见修改，生成 1.2.2 不同源码摘要、批次、包和构建报告，另建任务，拒绝旧手机 revision、单系统验收和旧页面确认码。新版双系统重新确认后仅交接一次，原任务仍返回相同历史和替身驳回摘要。构建采用合成字节和报告，未执行真实转换、官方打包或真机验收。

```powershell
$pnpm = '.local/toolchain/node_modules/pnpm/bin/pnpm.cjs'
node $pnpm run build
node --test test/page.test.mjs test/status.test.mjs test/doctor.test.mjs test/recover.test.mjs test/mobile.test.mjs test/delivery.test.mjs
node $pnpm test
node scripts/handoff.mjs --check
```

专项 57 项、完整离线回归 137 项通过。本机日志为 .local/11e-target.log 和 .local/11e-full.log。

真实证据仍缺双端正式身份、当前权限、可绑定同版实传、真机验收、页面和本人提交、真实审核字段及驳回意见、审核通过与公开展示。抖音 1.3.1 稳定身份和固定包限制仍在，小红书正式网关、作品关联及字段可用性待核实。缺证不推定成功，不为测试发布。
