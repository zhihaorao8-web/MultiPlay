# 阶段 6 · 模拟发布与中断恢复

2026-12-27 · [开发计划](MultiPlay-development-plan-v0.1.md) · [逐步记录](phase-6-record.md) · **已通过审核** · [阶段 7A](phase-7a.md)

> 这是阶段 6 的历史结果。自阶段 8 起，两端的模拟 submit 均只交接发布页，必须另有模拟人工提交事件才能进入待审核状态。

本轮只使用虚构样本、模拟账号、合成摘要和本机子进程。两名 Agent 并发发起同一操作时，两端各接收一次上传、一次预览、一次投稿请求。抖音的第三次请求只产生网页交接。小红书回执暂不可见时，恢复没有增加上传次数。改包、换账号和撤销权限后，旧确认产生的接收次数均为零。

没有调用真实平台、访问登录态、打开投稿页、生成真实二维码或处理《阅读示例》的候选包。演练结果不能证明外部平台严格单次执行。阶段 7A 需要另选首端并明确核对范围。

## 如何查看和复现

构建步骤见[阶段 1](phase-1.md)。在工作区根目录运行 `node scripts/rehearse.mjs`，脚本在系统临时目录新建独立模拟库，输出可与[记录](phase-6-record.md)逐行比较的表格。运行 `node --test test/rehearsal.test.mjs` 可复查十组故障与恢复用例。全套测试使用 `pnpm test`。

以下 PowerShell 示例使用新建的虚构名称。先核对 `jobs` 的输入、变更和 `checks` 里的动作及摘要。确认只覆盖当前模拟范围。

```powershell
$f = 'demo-' + [guid]::NewGuid().ToString('N').Substring(0,8)
$r = .\multiplay release simulate --fixture $f --json | ConvertFrom-Json
$id = $r.releaseId
$x = ($r.jobs | Where-Object { $_.input.platform -eq 'xhs' }).jobId
.\multiplay simulate event --job $x --event opaque
$p = .\multiplay release upload --release $id --json | ConvertFrom-Json
$p.jobs.input
$p.checks
```

核对后用同一范围的确认码执行模拟上传。第一个恢复命令只会发现回执仍不可见。

```powershell
.\multiplay release upload --release $id --confirm $p.reviewCode
.\multiplay release resume --job $x
.\multiplay simulate event --job $x --event reveal
.\multiplay release control --job $x --action reconcile
.\multiplay release status --release $id --json
```

- `release simulate` 对同一虚构名称和相同输入返回原批次。可用 `--targets xhs` 或 `--targets douyin` 限定一端。计划变化后用同名重建批次，未变平台保留原任务。多个批次共享同一任务时，对该任务的控制在所有关联批次可见。
- `upload`、`preview` 和 `submit` 各自分两次调用。可用 `--job` 代替 `--release`，不能互换确认码。`required` 等待确认，`matched` 代表已匹配确认，结果以逐端状态为准。`invalid` 拒绝旧确认，`reused` 复用已知回执，`blocked` 表示当前无可执行动作。命令正常返回仍需看每端 `state`、`next`、`changedFields`、`intent`、`receipts` 和 `review`。
- `release control --job <id> --action pause|skip|cancel|reconcile` 分别暂停、跳过、取消或核对。暂停后用单端 `resume` 解除。已跳过或取消的任务不再发送。已发出的请求仍须核对。批次 `resume` 只核对未决动作或重试明确未受理的失败动作，不会推进到下一动作。审核驳回需修订再规划。
- MCP 工具为 `release_simulate`、`release_upload`、`release_preview`、`release_submit`、`release_status`、`release_control`、`release_resume`。新会话按 `releaseId` 或 `jobId` 继续。`release_status` 传 `taskId` 仍走阶段 3 的冻结计划。模拟任务不接收真实台账、项目路径、凭证、指令或正式环境参数。
- `simulate event --job <id> --event <事件>` 仅在 CLI 注入虚构事件。`scan` 后需 `pass` 或 `decline`。抖音交接之后需 `web-posted`。后续 `reviewing`、`reject`、`approve`、`live` 分开记录。`completed` 仅说明投稿办理结束，审核及上线以 `review` 为准。

## 实现和故障证据

[任务服务](../src/rehearsal/service.ts)在 `%LOCALAPPDATA%\MultiPlay\simulation` 下独立维护 `jobs.sqlite` 和 `platform.sqlite`。前者用立即事务登记批次、子任务、动作尝试和目标锁，后者由[模拟 CLI](../src/rehearsal/worker.ts)独立提交接收记录。统计按每个尝试计算，模拟平台不按业务动作去重。锁按平台、环境、账号和目标互斥。任务历史保留时间和尝试编号，控制指令和超时均不能清除未决锁。

确认绑定范围、动作、前序回执和不可变输入。源、包、封面、素材、元数据及权限使用合成摘要，平台、环境、账号、目标和版本逐项比较。接收前在模拟平台事务内再验一次计划及同版证明。小红书模拟 dry-run 和 planHash 确认，进度不能充当 RESULT_JSON。抖音展示上传可能附带样式审核的影响，模拟 publish 退出 7 转人工。确认码只校验模拟计划，不能授予真实操作权限。

| [测试](../test/rehearsal.test.mjs)覆盖范围 | 观察结果 |
|---|---|
| 两个独立 CLI 并发，随后重复同一请求 | 双端三种动作分别只接收 1 次。扫码前不能反馈，反馈通过前不能投稿 |
| 旧确认、跨批次与子任务范围、11 种变更事件 | 拒绝旧确认，返回变更字段。未变的另一端复用原任务 |
| opaque、reveal、取消和新版本争锁 | 不可见时冻结。取消仍保留锁，查到原回执后才解除 |
| prompt | 受理前暂停，恢复后旧确认失效 |
| 并发且一端 lost | 只补齐缺失回执，成功端历史与计数不变 |
| refused | 受理前拒绝端由 0 次恢复到 1 次，另一端保持 1 次 |
| lost、invalid、timeout | 进度、异常回执和超时均进入待核对。核对到原尝试后仍各 1 次 |
| delay 后终止调用进程 | 平台已提交、客户端未保存回执，新进程恢复到待预览 |
| 暂停、跳过、取消、拒绝预览、unknown-digest、wrong-digest | 用户拒绝或版本证据不足时禁止后续提交，未知摘要保留空值 |
| 新 MCP 会话、CLI、非法参数 | 跨入口恢复结果一致，MCP 不提供事件注入 |

独立副本逐文件核对后，冻结依赖离线安装成功。全套测试 58 项通过，失败和跳过各 0 项。复跑记录与归档逐行相符。上方 PowerShell 示例实测两端各收到一次模拟上传，核对后均可进入预览。

本机 Codex app-server 发现 17 个 MCP 工具。用 `MULTIPLAY_CHECK_SIMULATION=1` 运行 `node scripts/check-codex.mjs` 可核对模拟计划和 CLI 查询一致性。完整模拟记录只列操作后状态与累计次数，省略路径、随机编号和原始回执。

**边界**　模拟库与原台账相互独立。未决时如平台始终无法提供证据，任务会持续冻结。真实平台的二次转换、权限核对、扫码、手机反馈、审核和上线均未在本轮验证。
