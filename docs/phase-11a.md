# 阶段 11A · 平台任务接入与离线替身验收

2026-12-28（UTC+8）。[计划 v0.2](MultiPlay-development-plan-v0.2.md) · [阶段 10](phase-10.md)。协调窗口已复核 1.2.1 整合，抖音重入头像遮挡保留为真机复验项。用户批准 11A 开发及替身验收，禁止上传。未重建既有验收批次，未接触真实平台或账号。

## 2026-12-28 · 抖音 1.2.1 固定 ZIP

用户通过 11A 离线审核后要求先解决抖音打包一致性，禁止上传。已将阶段 10 的官方 ZIP 原字节固定到独立本机目录，保留原件和所有审核批次。未重新构建或运行官方程序，未登录、联网、打开网页、扫码、上传、提交或推送。未进入 11B。

**能力边界。** 本机抖音互动桥 Skill 主表第 69、77 行及第 323 行分别列出目录 upload、输出 ZIP 和 sha256 的 pack、手动上传 ZIP 的用途。结合[平台协议](phase-0-platforms.md)、[旧实传记录](phase-7c.md)和[本次原包](phase-10.md)，未找到移动端 1.3.1 可指定已打包 ZIP 或在发送前强制摘要匹配的依据。保留 EXACT_ARCHIVE_REQUIRED，不以事后发现差异代替事前约束。当前可证明本机交接副本一致，未验证网页能否按原字节接收此包。

**协调复核通过。** 协调窗口独立逐字节比较原批次 official.zip 和本机固定副本，78,952 字节全部一致。复算副本、清单和两份原始报告的 SHA-256，均与下表一致。清单中 uploadAuthorized 和 uploaded 均为 false。

本机目录以仓库为起点，位于 Git 忽略范围内。该目录仅有 official.zip 与 manifest.json。

```text
.local/phase10-integrated/MultiPlay/archives/douyin/travel-next/af9c9716a1164fb5a8043e42a41c04ec/e5a7eddbc8b0aedbbf04ace45b91f4e04ae745dc72bdf66d17fab4cb32451985/
```

| 复核对象 | SHA-256 |
| --- | --- |
| official.zip，78,952 字节 | `e5a7eddbc8b0aedbbf04ace45b91f4e04ae745dc72bdf66d17fab4cb32451985` |
| manifest.json，985 字节 | `e89573aae7ce28be9cdeb3c6b94e6cee843553f6e1366eb355cea365f2c6950b` |
| 登记源码 | `89815423fe3eebc1d9d254dbf16cb9bff81ed2c69e3a5eafbd15746d00463497` |
| 原 report.json | `bb469cf909a1a3bc942ab1cc916c7ad764d2be64cf62afe736ee23015ed3e57c` |
| 原 official.json | `247fe097c32d7655f451a8a41aea92ddbd957dd91d14cbb0cdba2123e9013733` |

**复核方式。** CLI 与 MCP `project_archive` 共用[离线归档服务](../src/archive.ts)。先按 projectId 和 runId 重走 project_check，复算当前源码、版本、批次、输入、官方 ZIP 和逐文件证据。仅接受 official-local 的 check-pack 包。首次返回 review，确认仅用于本地固定。reviewCode 为完整清单的 SHA-256，包含工具版本和两份证据摘要。原参数加 confirm 后以临时目录校验原字节并整体改名，已有目录仅复核，禁止覆盖修复。复读下列命令和独立 MCP stdio 调用返回一致的 pinned、uploadAuthorized=false、uploaded=false。Get-FileHash 另核对副本及清单。将 packageRef、manifestRef 解析到该台账的 MultiPlay 根直接交给用户。

```powershell
$env:MULTIPLAY_REGISTRY_BASE = Join-Path $PWD '.local/phase10-integrated'
node dist/cli.js archive --project travel-next --run af9c9716a1164fb5a8043e42a41c04ec --json
```

**验收。** 编译后执行 `node --test test/archive.test.mjs test/delivery.test.mjs test/doctor.test.mjs test/canvas.test.mjs`，32 项通过。完整 pnpm test 112 项通过。[新增 4 项](../test/archive.test.mjs)用隔离副本、虚构 SDK 和打包替身验证 CLI 与 MCP 跨进程复用、换包、改清单、改证据、错批次、同包新批次、源码变化、仅转换输入、默认禁用和仅 ZIP 时间戳变化。时间戳变更后即使同步复算本地报告也不能沿用旧确认。

**后续。** 未获实传许可。若以后获授权，先在原台账复核固定包、账号、目标、版本、标题、封面和副作用，再单独核实官方接收路径。实传后须另核对同任务同版本的官方回执、实传归档和摘要，缺失时保持未证实，禁止重发。手动交接不会生成任务号、实传台账或预览通过记录。重入头像遮挡仍待真机复验。

## 协调复核后的补充

[受信宿主入口](../src/delivery-live.ts)仅供获准的启动方显式预载，CLI 和 MCP 默认不导入它。两端共用[进程适配器](../src/delivery-process.ts)，每次请求独立创建，使用已知安装目录、固定参数、独立工作目录和最小化环境。复用状态查询的进程执行、超时、交互中止、版本及分页规则。注入进程执行器只能走 fixture 台账。未执行正式入口或任何官方程序。

原实现已将解析后的授权对象计入确认码。本次另将授权文件完整字节摘要绑定复核码，分离一次性授权键与内容摘要。确认时、预留事务内、发送及每次启动子进程前重读并检查文件、有效期与授权范围。原键下改目标、只改排版、过期或撤回均阻断。reconcile 须另发仅查原任务的单次许可，绑定 status 返回的 pendingAttempt、原目标及前序上传回执，禁止借用其他任务或尝试。

正式适配器按任务固定输入文件，按尝试独占结果目录。进程返回后先保存原始 stdout、stderr 和退出码，连同原计划摘要和尝试号落盘，再验回执。仅可从该目录恢复原计划的结果，仍核对归档、引用或二维码。完全丢失回执时没有经核实的按本机尝试号反查接口，不能用同名作品或最新版本代替，不重发。reconcile 仅读本机原始证据，不调用远端。

## 入口与授权

- CLI `node dist/cli.js platform delivery --mode fixture --job <uuid> --action status --json`，MCP `platform_delivery` 对应 mode、jobId、action，可选 confirm。两者共用 [任务服务](../src/delivery.ts) 和 [协议](../src/delivery-protocol.ts)。任务按端分开，同一项目、源码和 runId 可相互核对。旧 release_upload、release_preview 仍只模拟。
- 普通进程没有传输适配器，上传、预览或查远端返回 TRANSPORT_DISABLED。fixture 与 live 的台账及授权根为本机 MultiPlay 下的 delivery-fixture、delivery-live，均与 simulation 分开。仅可信宿主能注入对应模式的 Transport。测试专用包替身只能用于 fixture。客户端不能传程序、路径、地址、原始账号、作品号或授权内容。
- 可信宿主在明确许可后为单端任务分配 UUID，通过 MULTIPLAY_FIXTURE_GRANT 或 MULTIPLAY_DELIVERY_GRANT 指向对应根下的 UUID.access.json。严格字段见 grant。有效期剩余最多 15 分钟。授权绑定模式、动作、jobId、目标、上传回执摘要和副作用。先不传 confirm，核对返回的批次、包摘要、账号别名、目标摘要和副作用后，同一动作传 reviewCode。确认码本身不授予权限。发送前重查包、身份、目标和许可，SQLite 事务占用授权并持久化尝试号。
- upload、preview 分开授权。预览绑定已核实的上传回执，按原版本及引用请求。status 仅读本机。进程中断、超时、回执缺失、归档不符、预览证据不足均保留原任务，同端同账号冻结新写入。另授 reconcile 仅允许核对原尝试，不重发。证据不足保持冻结。成功的另一端单独保留。原始回执、归档与二维码只存本机尝试目录，输出仅含别名、摘要、状态及受控错误，不回显凭证、链接、文件引用、真实任务号或路径。

## 平台约束

复用 project_check 与模拟任务的命令映射、确认摘要和事务规则。只处理登记的配置化项目。核对本人稳定身份摘要、正式环境、工具版本、权限和完整清单。别名 current 或不完整清单不能证明本人及无冲突。新建拒绝已绑定工程和同名作品，更新核对绑定、旧版本及历史，拒绝已投稿、同版和倒退。传输宿主应从官方证据归一化这些字段，不能依据自述填充。

- 抖音以官方 check/pack 证据、输入摘要、源码、版本、runId 和 official.zip 实物为准，拒绝 package.zip 转换输入。上传命令接收隔离工程，核对封面、绑定、首屏样式检查与工具更新副作用。宿主必须先证明可固定同一归档。新建任务号不能命中已有任务，更新必须匹配原号。回执与实传归档再次核对摘要。本人预览采用 real-device-preview 普通模式。
- 小红书复算 package.zip，按 upload --type pkg 预检，不加来源。核对正式网关、账号、大小、SHA-256、计划和确认。实传核对 MD5、文件引用和归档。独立 preview 使用 thirdAgent、原 pkgFileId、MD5、名称及版本，单独预检确认并请求新二维码。更新仅核对已有作品，不写作品资料。进度或退出码不能代替 RESULT_JSON。
- **抖音实传阻断。** 1.3.1 只证实目录上传，无法保证用核准的固定归档。进程适配器直接返回 EXACT_ARCHIVE_REQUIRED，未提供目录上传后门。新建及更新的成功样本仅来自原有任务替身。已有同版可信上传台账时可核验版本、本人资格、稳定身份和指定任务的状态，再生成普通预览。仅查该任务，不能推断全量。当前未导入历史私人回执，也不支持凭别名补建实传台账。缺少可信前序上传、稳定身份或二维码文件不在本次目录时不能完成该路径。
- **小红书实测待授权。** 受信宿主需附本次 gate 版本证据并明确遥测等副作用。固定使用正式安装入口，禁止环境覆盖。先查 whoami，再以无网络权限的 dry-run 核对 plan.command、environment、apiBase、account、payload 和 planHash，正式网关限 https://edith.xiaohongshu.com 。核对完整列表，更新另查 status 和 history，发出前再验本人和文件。未使用替身自填的放行字段。未核实的回执形态、网关、来源、二维码路径或权限均阻断。真实字段、权限、实际归档和官方预览入口仍须另获许可验证。二维码只校验文件范围、摘要与 PNG 签名，未验证可扫码性。未进行手机、真实存档或发布验收。

## 离线复核

用仓库已有 pnpm，先编译并运行专项，再运行全套。测试以临时目录及虚构工程隔离，替身由测试进程预载。未安装、登录、联网联调、调用平台工具、上传、生成真实预览、扫码、打开发布页、送审、提交或推送。

```powershell
$pnpm = '.local/toolchain/node_modules/pnpm/bin/pnpm.cjs'
node $pnpm run build
node --test test/delivery.test.mjs test/doctor.test.mjs test/canvas.test.mjs test/adapters.test.mjs
node $pnpm test
```

专项 43 项、完整离线回归 108 项通过。[任务用例 17 项](../test/delivery.test.mjs)中，原 10 项覆盖虚构工程实际本地构建检查、换包、批次失效、抖音新建、小红书更新、双端身份与冲突、单端成功、回执丢失后核对、强退后冻结、尝试号错配、实传归档异常和二维码缺失。CLI 与 MCP stdio 跨进程读取一致，替身发送次数可查。见[任务替身](../test/delivery-host.mjs)。

补充 7 项使用[进程执行器替身](../test/delivery-runner.mjs)，只在临时目录放置不可执行的工具占位文件，贯通生产适配器。验证小红书更新查询、上传和预览参数与权限、错误网关在联网命令之前阻断、二维码越界拒绝、抖音上传零进程与已有任务预览、同键换授权及过期撤回。另验证仅进度、回执全丢、进程已返回但入账前中断三种结果，只有持有原始成功证据时才恢复。错尝试、错动作范围、过期或已使用的核对授权均拒绝，核对不新增进程调用。

2026-12-28 协调窗口核对正式宿主入口、进程适配器、授权校验与异常用例，11A 离线部分通过。抖音上传在启动工具之前阻断。已有任务预览要求台账已有可核实的上传回执，不能仅凭任务号启动。两端均未实传或验收真实预览入口，未进入 11B。
