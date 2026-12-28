---
name: multiplay
description: 引导首次安装、申请资格和待审恢复，在 Windows 上使用 MultiPlay 接手双端项目，检查开发与预览证据，跨客户端恢复本机任务，按明确授权打开官方发布页。适用于抖音小站和小红书小工具的联合交付。
---

# MultiPlay

## 首次接入或收到开通通知

先读同目录 [start.md](start.md)。先问作品用途、平台、已有进度，直接提供对应官方链接、限制和本人下一步。没有基座时也能引导。材料只按真实情况协助起草，不收集个人资料。安装和更新先核对当日官方指引及副作用。抖音首次安装脚本会打开授权页，执行前明确告知本人并核对安装、打开授权页两项许可。若仅允许安装且官方流程无法分开，暂停该步骤。获准后由 AI 按官方说明执行并验证工具与 Skill。扫码、确认授权和申请由本人完成，禁止代扫码或自动授权。

有基座时调用 `platform_onboarding`，默认双端离线检查。作品已登记就从 project_status 找回绑定和原进度。只用本人确认的固定本机别名，未绑定时可约定不含身份信息的别名，不能据此认定账号已核实。自述有变化时用单端 platform、environment、accountRef 和 reported 记下。未登录 signed_out、无资格 unavailable、已登录未开通 logged_in_no_access、申请待审 pending、收到通知 notified、过期 expired、受限 restricted、不明 unknown。恢复时省略 reported，分开报告自述、历史时间、当前安装和未核验项。不把旧通知或历史成功视作新授权。

收到通知后先恢复原项目，按 multiplay-doctor 及本次授权使用 platform_status 核验。抖音 account 需明确的 logged_in=true 和 access_granted=true 才可报告登录与资格通过，current 只限当次。小红书 account 只核本机凭证，另获授权的 list 成功只证明能读列表。只按 access.readyFor 指定范围报告就绪，上传及预览另核。身份不符、过期、准入未知或受限就停在该端，不重发申请。明确告诉用户可继续共享原型和另一端。

## 先识别任务

沿用用户指定的项目、版本、平台和停止点。开发基座时先读仓库 AGENTS.md 并运行 `node scripts/handoff.mjs`。管理作品时优先调用已配置的 MultiPlay MCP，缺工具时用同版本 CLI 的 `--help`。未知账号、缺任务或路径已变更时先核对，禁止另建任务来掩盖找不到旧记录的问题。

- 先用 `project_list`、`project_status`，同名按 ID 区分。环境安装、账号和快照核对详见 multiplay-doctor。读取状态不能继承上一会话授权。
- `release_status` 一次只传一个 ID。taskId 用于冻结的本机计划，过期时复核差异。releaseId 或 jobId 只用于虚构模拟任务，切勿当成平台 ID。模拟恢复先查未决回执，结果不明停止，不自动重发。
- 真实任务查本机原始证据，核对账号、来源、平台标识、版本、实传摘要和反馈。只在获准范围内查官方状态。二维码、原始回执和路径保留在本机，不带入仓库或分发包。

## 换窗口后找回上传与扫码进度

用户说“接着上次的出行清单，看看两边到哪了”时，先确认是同一 Windows 用户和原台账。AI 直接调用 `platform_recover`，或 `platform recover <单个 JSON 参数>`。正式交付传 `{"mode":"live","title":"出行清单"}`。有登记 ID 时优先用 projectId 替代 title。标题按交付名称匹配，若两端名称不同仍带回同批次。名称不清可只传 mode 列出候选。不要让用户输入 UUID、路径、授权文件或回执。仅明确演练时用 fixture，旧 release_simulate 另走 release_status，三者不得互相回退。

遇 choose，把工程代号、版本、账号别名、包摘要和批次短码列成编号选项，等用户选择后原参数加对应完整 choice。单端 ambiguous 同样询问，携带 choice 和 select 中相应平台的 localRef（如 select.xhs）。无法区分就停。不要猜最新一条。找不到、选择变动或证据不足时核对原工程与台账，禁止新建、重建、换库碰运气或重发。

逐端报告历史实传摘要、回执核验、当前包、预览及 Android 和 iOS 分项。phones 为空表示待核，null 表示未测，二维码不代表扫码。保留本地 jobId 供后续工具使用。历史回执可保留，身份和授权始终需要重新核实。遇 needs_reconciliation 只保留原尝试，待另获许可并核对本人、环境和原目标后按 11A 规则核对，不自动执行。任何恢复请求均不打开窗口、不查询平台、不上传。

## 从需求到本机登记

1. 先问要完成的操作、数据如何保留、目标端和已有作品。逐项识别自定义物品名、昵称、备注、自由作答等录入流程，区别于纯展示和点选。调用 `dev_requirements`，scope 为 h5、canvas2d（P0）、creation（P1）、threejs（P2），旧阅读样本显式传 reader。按需传 needs 数组，cross_save 和 native_plugin 超出范围，先询问是否接受分端存档或公开 API。network、export、webgl 逐项查权限、性能和降级。优先级只表示开发顺序。向用户逐端说明差异、未验项和下一步。
   - 有业务自由文本时传 `needs:["free_text"]` 或 CLI `--needs free_text`。抖音小站 Feed 与详情均禁止业务自由文本输入，包括系统输入法、粘贴、网页或引擎输入框和自绘键盘。列出受影响流程，先请用户确认是否接受分类点选或预设选项，未确认前暂停该端相关交互。小红书单独核对容器规范、软键盘和恢复，不承诺可用。
   - 双端仅抖音受阻时总状态为 partial，逐端看 status 和 blockedNeeds。共同阻断项仍作用于全部目标端。
2. 从 [start.md](start.md) 的官方入口核对当前文档、Skill 修订和容器要求。离线只能引用快照，注明仍待核实。共享数据和业务规则，平台入口各自处理安全区、横竖屏、触摸去重、生命周期、存档、失败和权限拒绝。抖音分 Feed 和详情，小红书核对容器与客户端版本。创作另验底栏和导出，Canvas 核对像素比与命中，3D 先评估低端设备。
3. 复用已登记 ID 和绑定，更新已有作品先核对远端引用、环境、账号与分册。新建用小写字母开头的稳定 ID，后续只用小写字母、数字、下划线和短横线，共不超过 40 字符。将 MCP 启动环境 MULTIPLAY_PROJECTS 指到本机专用副本父目录，勿选用户目录、原作或台账。只在其下新建同 ID 的独立空目录。导入仅复制必要源码和素材，拒绝链接与硬链接，不运行原工程脚本，核对原件未变。目录已存在先停止核对，禁止覆盖或按标题合并。
4. 工程根写 `multiplay.json`，最小为 `{"schemaVersion":1}`。默认入口 index.html，可用 entry 指定根文件或共享、平台目录内的 HTML 或 JS 入口。directories 的 shared、douyin、xhs、assets、tests 默认依次为 src/shared、src/douyin、src/xhs、assets、tests。自定义值用互不嵌套的已存在相对目录和正斜线。入口、配置和这些目录内支持的源码、素材、测试计入摘要，其他文件不要作为运行依赖。产物、临时文件、证据与凭证放在工程外。AI 在副本中做业务和浏览器测试，分开报告本地、模拟、官方工具和手机结果。
5. 新建调用 `project_register` 传 projectId、name、version 和可选 targets，修改调用 `project_update` 传原 projectId 和新版本，可选 name。首次省略 confirm，核对同名 ID、入口、版本、目标、差异、源码摘要和原绑定。确认本次写入范围后原参数加 confirm=reviewCode。内容变化重新预检，确认码只校验预检一致性。MCP 不接收路径、迁移或执行命令。无配置的旧工程继续用原 CLI，迁移须先核对新副本。跨客户端共享同一 Windows 用户台账和副本根，从 project_status 核对 versions、config、platforms、tasks。旧计划过期先复查。登记不代表通用构建、预览或发布通过。

## 验证实物

配置化静态 H5 可调用 project_build、project_check、project_preview，CLI 对应 build、check、preview。只传已登记 projectId，可选 targets 和 sourceDigest，后两项可锁定 runId。使用移动 viewport、外部 defer 普通脚本和包内引用，平台目录可放 boot.js 或覆盖包根 index.html。按端核对 status、kind、artifactDigest 和 reportRef。preview 返回离线入口，需在可信离线环境查看。重新构建使该端旧批次失效。离线 ZIP 不可直接上传。官方工具需另获本次许可，旧阅读工程沿用原流程。

按 `dev_requirements` 和目标平台当前规范检查。阅读样本另见 multiplay-reader。只改独立副本，封面、测试输出、日志及证据放在工程外。已验证的同版上传直接复用。

抖音区分纯 Feed、自绘入口和宿主入口。固定同一 ZIP，DPR 1、2 分别核对启动、真实触摸和业务结果，避免一次点按触发两次。纯 Feed 可不测往返，双场景验证进入、返回保留进度和独立详情冷启动。检查安全区、后台恢复、坏档与晚到读档。首屏样式审核用本版首屏，封面单独核对。对照本地验收 ZIP、实传归档和平台版本，逐项解释差异，影响行为须重验。按手机系统列出已测和缺口。

## 抖音固定 ZIP 交接

用户要求固定或交付抖音审核包时，先按项目进度找到对应登记工程、原隔离台账和批次。不要重新 build。使用 `project_archive` 传 projectId、runId，CLI 对应 `archive --project <id> --run <runId> --json`。不能传路径、命令或替换文件。仅在用户已要求固定本地副本且 review 对应审核版本、源码、原批次及官方包摘要时，按原参数加 confirm=reviewCode。它只确认本地复制。已有 pinned 直接复核，不重新打包。

向用户直接交付本机 MultiPlay 根目录下 packageRef 指向的唯一 official.zip 和 manifestRef 清单，附版本、字节数与 SHA-256，不让用户自行选包。不得使用转换输入 package.zip。不接受时间戳差异、同内容重打包或跨批次沿用确认。任何异常保留原件并停止。交接后仍是未授权上传、未上传状态。用户另行授权前不得启动官方工具、网页或实传，目录上传仍阻断。将来核验必须另取同账号、任务、版本的官方回执及实传归档证据，单凭本机副本不能认定远端一致。

## 上传与本人预览

使用 `platform_delivery` 或 CLI `platform delivery`，按端传 mode、jobId、action。先用 status 查原台账。fixture 仅为替身，live 仅供获准的可信宿主，默认未接外部进程。不得自行签发授权、安装适配器或借用模拟确认。TRANSPORT_DISABLED 时停止。旧 release_upload、release_preview 仍为模拟。

可信宿主须分别取得 upload 和 preview 许可。按本人、正式环境、作品和任务、新建或更新、目标版本、源码、runId、指定包及副作用复核。抖音仅核准 official.zip，禁止上传转换输入，若工具无法保证同一归档就停。小红书核对正式网关和来源，预览前核对实际代码权限并告知本人。核对授权范围后才使用同一动作的 reviewCode 作为 confirm。预览必须绑定实传回执。二维码生成后等待本人操作，不推断已扫码、通过或发布。

遇 needs_reconciliation 冻结原任务。用 status 核对 pendingAttempt，另获该尝试的单次只查授权后使用 reconcile，仅复核本机原始证据。找不到充分证据继续冻结，禁止新建替代任务或重复发送。授权文件改变、过期或撤回立即停止。抖音 1.3.1 目录上传不能保证固定归档，遇 EXACT_ARCHIVE_REQUIRED 不得改用目录上传。回执、文件引用、账号、任务号、二维码及归档只在本机保存。详见[阶段 11A](../../docs/phase-11a.md)。

## 手机验收

先查原 platform_delivery 任务。无同版实传摘要和预览凭证时，标为真机待验并停止。不得用自述、固定 ZIP、其他作品或替身代替。使用 `platform_mobile` 或 `platform mobile <单个 JSON 参数>`，逐端逐系统传 mode、jobId、platform、version、uploadedDigest、os（android 或 ios）和 action=status。状态复核可作废过期确认。

二维码生成后等本人扫码。由 AI 根据本人实际操作和口述整理分项，让本人在 Windows 界面核对，无需本人填命令、JSON 或凭证。先确认用户允许打开本次本机验收界面，仅获准的受信桌面宿主预载 dist/mobile-live.js。普通 CLI 和 MCP 默认关闭。scan、feedback、confirm 分次传最新 revision，每次由本人阅读后勾选并确认，或拒绝关闭。绝不能代点、代签或自动重试。遇 OWNER_REQUIRED、拒绝、超时或界面不可用均停止。

反馈逐项填启动、布局与安全区、触摸、业务、存档恢复、前后台、平台专属交互、异常及权限拒绝。未测填 null 和原因，失败说明问题，避免个人信息。九项通过仍需本人单独确认。补充反馈后重新确认。复核 currentRunId 和 recordedRunId，当前端换包换版即使未再上传也不能沿用旧确认。相同版本、同包跨批次可保留结果，重新取 revision 后才可继续。遇 EVIDENCE_CHANGED 或 CANDIDATE_CHANGED 停止并核对本端原任务与当前构建。fixture_ 状态仅供模拟。字段与复核入口见[阶段 11B](../../docs/phase-11b.md)。

## 正式发布到打开页面为止

用户只要求预览时在预览反馈后停止。要发布时先核对其明确授权、本人账号、已验收的确切版本和资料。抖音另查同版首屏审核。不得把最新版本当成已验收版本。

仅使用 `release_page` 或 `release page`。按[11D 本机资料约定](../../docs/phase-11d.md)协助本人整理标题、简介、封面及资料。先恢复原 jobId，核对实传与预览回执、当前包、Android 和 iOS 各九项反馈及本人确认。抖音必须另有同任务、同版本明确通过的官方首屏审核凭据，阶段号不足。缺证、换包、账号不符或反馈有未决项时停止。

默认只可用 mode、jobId、projectId、platform、version 和 status=true 查本机交接记录。仅在用户明确允许本次核对、工具副作用和打开该页后，才由受信桌面宿主预载 dist/page-live.js。去掉 status 取得 reviewCode，展示目标及影响，核对后按原参数传 confirm。确认码不能授权。请本人在独立窗口核对后自行决定，拒绝、超时、界面不可用或记录变化均停止。禁止代签、代点、改用其他入口、直接投稿或调用送审接口。

发出请求后即停。小红书仅为通用入口，提示本人选择正确作品、核对网页账号和版本。若已有请求或结果未知，只查原记录，不重发。请求、启动器回执、本人看到页面、本人提交分别报告。本人后续主动反馈并同意补记时才可另行请求 witness=opened 或 submitted，逐次由本人在本机确认，不能由 AI 填入结果。补记不查询平台，审核和上线仍待另行核实。fixture 和模拟 `release_submit` 无正式效力。

## 发布后查进度及处理驳回

先用 platform_recover 找回原任务。仅在本人另行授权查询指定账号、平台、作品和版本及工具副作用后，按[11E 约定](../../docs/phase-11e.md)由受信宿主启用 release_track 或 release track，传单个 JSON 对象，字段为 mode、jobId、projectId、platform、environment、accountRef、version。只用固定别名和 prod。不得代签、预载写入口或借用旧授权。查不到同版结果就停止，不自动改查列表、换号或重发。

逐端报告 facts 和 timeline，注明是否模拟、观察时间和来源。本人补记只证明本人陈述。平台显示已投稿也不能证明操作者身份。已上传、等本人、本人已提交、审核中、驳回、审核通过、上线与未知分开说。遇到 unknown 或错误，先向本人核对官方同版证据，不推测结果。

驳回后请本人核对同版官方意见，取得授权后只摘录脱敏问题，逐项列出修改位置和验收方法。保留旧任务、原包和反馈。在独立副本修改并升版，重新 build、check，核对新批次及包摘要。上传和预览另行授权，Android 与 iOS 重新扫码、反馈、本人确认。复核新版资料和适用的首屏审核，另行授权交接，不沿用旧 revision 或 reviewCode。最终操作始终由本人完成。
