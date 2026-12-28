# 阶段 11B · 手机验收记录与离线遮挡复测

2026-12-28（UTC+8）。用户批准 11B，禁止上传。[计划](MultiPlay-development-plan-v0.2.md) · [11A 原任务与固定包](phase-11a.md)。

## 真机结论

**11B 离线部分已通过协调复核。** 已核对窗口入口、分端产物检查和隔离测试日志。拒绝、超时、复用旧答复或窗口显示期间更换产物均不能写入本次确认。未上传的新抖音包会阻断旧确认，小红书同版同包的验收结果保留。以上场景均使用隔离数据和窗口替身。

出行清单没有同版实传和预览凭证。抖音、小红书各自的 Android、iOS 四组均待验，九项结果全部留空，原因均为缺同版实传及扫码。无用户本人确认。未使用其他作品记录，未查私人回执。未启动官方工具、联网联调、登录、上传、生成真实二维码、扫码、操作手机、打开发布页、提交或推送。未进入 11C。

## 记录与失效

[服务](../src/mobile.ts)由 CLI 和 MCP 共用。CLI 在 platform mobile 后传单个 JSON 参数，MCP 用 platform_mobile。用原任务的 mode、jobId、platform、version、uploadedDigest 加 os（android 或 ios）和 action=status 起查。SQLite 与 11A 共用 delivery-fixture 或 delivery-live 下的 delivery.sqlite，追加 mobile_events，按任务与系统隔离。核对模式、目标、上传及预览摘要、两次历史动作与回执关联、原批次实际 ZIP 字节。抖音只认 official.zip。待核对任务冻结，旧无模式记录仅允许隔离模拟。

- qr_created 只表示有预览。scan、feedback 和 confirm 各自携带上次 revision，防止并发覆盖、旧版反馈或把重复确认当新操作。模拟标记 fixture_，ownerConfirmed 恒为 false。
- feedback 为分项合并。launch、layoutSafeArea、touch、business、restore、lifecycle、platformInteraction、exception、permissionDenied 分别对应启动、布局与安全区、触摸、业务、保存恢复、前后台、平台专属交互、异常及权限拒绝。每项传 result（pass、fail 或 null），失败或空值须提供 reason。未填项初始为 null，原因为未测试。只写脱敏摘要。
- 九项通过才允许独立确认。追加反馈撤销该系统的确认。live 写入另需受信宿主对本人事件和版本逐次见证，普通进程无此入口，不能以参数声明身份。
- 状态查询也复核证据。原任务证据变化、包丢失或变化、同一所有者和平台下同项目或绑定出现新版本或新包，会在复核时追加作废记录，并同步作废同任务另一系统的确认。恢复旧文件不能自动复活。错误输入拒绝，不改正确任务。实际平台没有本次可作废的真机确认。仅用虚构台账演练双系统换包、换版、预览替换和小红书保留。独立副本不会改写历史任务。

## 复核补充 · 本人操作入口

本人用自然语言告知扫码情况及各项体验，AI 按原任务整理。明确同意打开本次验收界面后，由可信桌面集成启动带[本人入口](../src/mobile-live.ts)的进程。集成方在仓库或安装根目录使用 `node --import ./dist/mobile-live.js dist/mcp.js`，或将相同预载放在 dist/cli.js 之前。无需本人编写命令、提供 JSON 或签发凭证。普通进程默认关闭，该入口只接本机核对，不启用上传能力。

[Windows 窗口](../src/mobile-dialog.ts)显示平台、版本、系统、项目、账号别名、任务、当前批次、实传摘要和九项内容，标出本次填写项。本人在扫码登记、保存反馈和最终确认时分别阅读声明，勾选后才能确认，也可拒绝关闭。说明作为数据经标准输入传递，不拼入脚本。关闭、拒绝、超时、响应不符、界面故障均不写入该次操作。禁止自动确认或代点。受信前提是本人控制的 Windows 桌面及本机进程和台账，界面不能独立验证手机上的行为。

每次交互使用新随机值，绑定签发时间、动作、完整分项及本次修改、原任务证据、系统和当前批次修订。两分钟内仅收本次窗口返回值。写入前复读当前产物，同一事务保存事件和一次性见证，恢复时核对二者。仅用临时虚构台账，预载实际入口后替换子进程，验证同意、拒绝、界面失败、过期、重放、修改记录、切换产物与模拟隔离。Windows PowerShell 仅解析脚本，未执行真实窗口，实机显示及本人操作待验。

## 复核补充 · 未上传的新候选

[候选检查](../src/mobile-candidate.ts)读取 project_build.py 的分端 current-平台.json，严格限制批次格式，复核原包、当前报告与摘要、项目、版本、平台、输入和实传对应 ZIP，抖音还核对 official.json 与转换输入的关联。读取后重查标记。缺标记、报告异常、只有转换输入或未上传的新包已替换本端，复查时均阻止复用，按任务追加双系统失效记录，保留历史。

同版同字节换批次允许保留原结果，currentRunId 指当前批次，recordedRunId 指记录当时的批次，旧 revision 不能用于新反馈。抖音单独换包、小红书同包换批次的测试保留两端旧 ZIP，不新建上传任务。另用[真实构建器与打包替身](../test/archive.test.mjs)检查同内容换批次及缺官方包。当前检查校验本地构建选择与包身份，不代替发布前完整源码复验或平台回执核对。

## 离线重入与触摸

原图保留于 `.local/phase10-integrated/reentry/dpr-1-action-06-2224645078.png`。图中手机画面左上角的头像与标题重合。原 safeBox 只依据宿主报告的安全区和避让矩形，未报告的浮层仍能盖住内容。模拟把安全区顶部设为 18，详情不报避让，重入后叠加可截获触摸的头像。该机制能复现现象，原宿主的具体上报时序仍待实测。

[独立副本](../samples/travel-mobile/src/douyin/main.js)仅改抖音 main.js。在详情顶部左右各预留 152 × 106 CSS 像素，并沿用安全区算法选择下方或中间可用列。预留量来自样本，非官方保证。极小空间仍会提示扩大可用区域。原 1.2.1 和固定 ZIP 保持原状。新副本未做官方转换，不沿用旧抖音包确认。

[离线脚本](../scripts/check-mobile.py)逐文件比较副本，用本地 mock 替换 SDK 和 file 模块加载方式，Chromium 156.0.8078.4 离线上下文拦截外部请求。模拟 Feed → 详情 → 添加雨伞并勾选 → 返回 → 重入，按实际文字坐标触摸分类、添加证件、刷新恢复。小红书直接使用原批次 ZIP 的本地解包页，验证自定义添加、快捷添加、勾选、刷新恢复与横向溢出。无真实云存档、宿主权限、系统前后台或原生手势结论。

| 视口与 DPR | 原版 | 修复副本 |
| --- | --- | --- |
| 390 × 844，1、2 | 标题中心线 y=76 落入头像 | y=170，触摸及恢复通过 |
| 320 × 460，2 | 随身按钮中心 y=91 被截获 | y=185，命中并恢复 1 / 2 |
| 844 × 390，2 | 居中列正常 | 保持原布局，触摸通过 |

共八组，小红书每组均通过。本机 `.local/phase11b-op2nh7vj/summary.json` 记录坐标、拦截结果及 16 张 PNG 的完整 SHA-256。截图名为宽度-DPR-修复标记，0 为原版，1 为修复，小红书加 xhs-。例如 390-1-0.png 与 390-1-1.png、320-2-0.png 与 320-2-1.png。每次复跑新建目录。

| 对象 | SHA-256 |
| --- | --- |
| 抖音原 main.js | 85cc582389e428e3690d38be834635abb5445b50d250876091a5a3e443940ea4 |
| 抖音副本 main.js | f8d0f490f196e160498ab2de48fff717da21151754798b9746f42538f8457ede |
| 小红书沿用 ZIP | 052078bf8f6d6351c6fb485319cdb190d1ed5258f117e1e743236a3fa3628c38 |

## 复核

```powershell
$pnpm = '.local/toolchain/node_modules/pnpm/bin/pnpm.cjs'
node $pnpm run build
python -B scripts/check-mobile.py
node --test test/archive.test.mjs test/mobile.test.mjs test/delivery.test.mjs test/doctor.test.mjs test/canvas.test.mjs
node $pnpm test
node scripts/handoff.mjs --check
node scripts/handoff.mjs
git diff --check
```

[手机专项](../test/mobile.test.mjs)与[交付跨进程用例](../test/delivery.test.mjs)均用临时隔离数据。首次专项 34 项、完整离线回归 118 项通过，日志保存在上述截图目录。补充后专项 42 项、完整离线回归 122 项通过，均无跳过。本机日志在 `.local/phase11b-owner-7a2ec967/` 的 targeted-final.log 和 full.log。协调窗口已核对原 16 张截图摘要及遮挡对照，本次未改样本。
