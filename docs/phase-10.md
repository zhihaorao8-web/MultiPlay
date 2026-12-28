# 阶段 10 · 一次开发、双端构建与验证

2026-12-28（UTC+8）。[计划](MultiPlay-development-plan-v0.2.md)阶段 10。**用户已批准抖音修正版。1.2.1 整合复核通过，未上传。**

协调窗口已核对双端实物包摘要、逐文件对照和重入截图。小红书包与原包一致。抖音重入时有一帧头像遮挡标题，另一张重入截图中标题完整。保留批准版布局，将该现象列为真机复验项。用户已授权 11A 开发与替身验证，禁止上传。

## 1.2.1 · 从源码生成批准效果

[独立副本](../samples/travel-canvas-v2/)与 1.2.0 仅三文件不同。抖音 index.html 用模块入口，main.js 直接使用全屏 clientX/Y，scenes/detail.js 增加白底和未勾选框描边。共享 app/list.js 仍为 `3bdd12dcede78a3a4d527c9fd163ac0c4617e7da96bd8d891a4370a9812c8217`。源码摘要 `89815423fe3eebc1d9d254dbf16cb9bff81ed2c69e3a5eafbd15746d00463497`。构建不读取旧包或执行历史补丁。

CLI 与 MCP 共用 [Canvas 适配器](../scripts/canvas_build.py)。新构建要求实际入口为 `<script type="module" src="main.js"></script>`，阻断 getBoundingClientRect。原经典入口只供历史复核。官方路径沿用按工程、端和源码授权的短时进程及登录资格和版本门槛，单独保存官方 ZIP、工具版本、输入和逐文件摘要。check 和 preview 复算官方包与证据，拒绝替换。默认仅离线。MULTIPLAY_REGISTRY_BASE 只分离台账根目录，官方工具仍从原 LOCALAPPDATA 定位。请求不能指定授权、命令或输出路径。

本机根目录 `.local/phase10-integrated/`，以下命令仅在独立 PowerShell 进程中复核，不重建。原 1.2.0 和 1.1.1 批次也已分别 check 通过。

```powershell
$env:MULTIPLAY_REGISTRY_BASE = Join-Path $PWD '.local/phase10-integrated'
node dist/cli.js check --project travel-next --run af9c9716a1164fb5a8043e42a41c04ec --json
node .local/phase10-integrated/verify.mjs
python .local/phase10-integrated/compare.py
```

在该根目录下看 `MultiPlay/artifacts/travel-next/runs/af9c9716a1164fb5a8043e42a41c04ec/`。分端 report.json 记录离线包，抖音 official.json 单列本地官方包。此前同版正常构建 d2cf733a077542aaa45f71dff7e3d6f6 两端离线 ZIP 与本批逐字节相同。verified.json 记录 CLI 与 MCP 一致的复核结果，compare.json 记录批准版和本批的逐文件对照。

| 文件 | 字节 | SHA-256 |
| --- | ---: | --- |
| douyin/package.zip 转换输入 | 16931 | `183222943db8b6ef9bb30f38e59d240c86af2e328907f535d7e6bbb0d9c1ce79` |
| douyin/official.zip 官方 check、pack | 78952 | `e5a7eddbc8b0aedbbf04ace45b91f4e04ae745dc72bdf66d17fab4cb32451985` |
| xhs/package.zip 与原审核包完全相同 | 4596 | `052078bf8f6d6351c6fb485319cdb190d1ed5258f117e1e743236a3fa3628c38` |

- 对照批准版 review/，8 个输入中仅 index.html 的构建标记由 395ac9744fce 开头变为 641ae3aba3cd 开头。官方 CLI 1.3.1、SDK 3.0.0、适配器 0.1.0。对照 review.zip，9 个文件中 7 个完全相同，dy-web-env.js 仅两处标记变化，dy-build-meta.json 只变 built_at。小红书沿用原包禁网 dry-run 和 dev 证据，本轮未再调用。
- 抖音官方无界面自检三组 source_hash 均为新官方包摘要。根目录 verify/、reentry/、cold/ 留存截图和同名 JSON。DPR 1、2 均通过启动及稳定性，前两组操作和往返通过，冷启动未覆盖操作。重入见已勾雨伞 1 / 1，清空见 0 / 0。reentry/dpr-1-action-06-2224645078.png 与批准版同一步截图摘要相同，模拟器头像与标题局部重叠，保留批准版布局。模拟保存不证明真机存档。
- 专项 `node --test test/canvas.test.mjs test/project-build.test.mjs test/travel.test.mjs` 14 项及 pnpm test 91 项通过。含替身换包、换证据、伪模块入口及旧入口复核。本轮未变更登录、上传、扫码、开发布页或提交推送。由协调窗口复核后另开 11A，只先用替身，禁止上传。

## 1.2.0 修正批次的官方检查和模拟器结果（历史证据）

本机打开 `.local/phase10-official/index.html`，含双端试用、候选、截图及 summary.json。抖音地址含本机会话参数，不进 Git。交接时 preview 进程 40312、redapp dev 进程 34528，均仅本机监听。关闭后试用地址失效，截图和包仍可看。

| 对象 | 字节 | SHA-256 |
| --- | ---: | --- |
| 抖音修正候选 review.zip，官方 pack | 78954 | `5b5ba36f649f6ba80a8ae23893b1fc4192b6d3dc213d403bac7f0fcc2ad85cd3` |
| 小红书 xhs.zip，沿用审核包 | 4596 | `052078bf8f6d6351c6fb485319cdb190d1ed5258f117e1e743236a3fa3628c38` |

**抖音**　既有会话登录与使用资格通过。CLI 1.3.1（bda22a8），SDK 3.0.0，H5 适配器 0.1.0。CLI 可执行文件前后摘要一致。两端原包复算与下方离线基线一致。抖音解压副本首次 check 因详情动态导入须从模块脚本发起而失败。改用模块入口后，检查发现 dy.createCanvas 对象不支持 getBoundingClientRect。全屏画布改用 clientX/Y 逻辑坐标。首个可打包版本独立详情启动截图可见中文，但官方自检判定为纯色。详情清单区改为白底后通过，人工看图发现空框与白底重合，补深色描边后重新完整检查。中间包不用作候选。

[本批复现脚本](../scripts/travel-official.py)固定读取审核 ZIP，不调用平台。仅在目标目录不存在时写入 review/，实际复核以 review-manifest.json 的八文件清单为准，清单 SHA-256 为 `c5a7dc5ef63f846169f9108288e32098980d7a43bcbb7799f61c3c687c41ab11`。逐文件复算与脚本输出一致。仅 index.html、main.js 和 scenes/detail.js 变化，业务脚本、Feed、SDK 和 1.2.0 原件不变。通用构建器仍生成原转换前输入，不能重新 build 后直接替代本批官方包。

- check、pack 通过。三组官方 preview 的 source_hash 与 review.zip 一致。review-verify/、review-reentry/、cold-review/ 分别保存清空、重入及详情冷启动证据。使用 --no-open --port 0 --selftest-browser auto --dpr both，前两组分别配 verify.json、reentry.json，冷启动配 --scene detail。DPR 1、2 启动与稳定性均通过，画面亮度标准差最小 30。操作组往返与动作均通过，点按均下发触摸事件，等待步骤单列。冷启动仅核对启动和画面。
- 已看中文截图。重复点选雨伞后仍为 0 / 1，勾选后返回 Feed 再进详情为 1 / 1，清空组等到模拟存档写入空数组后再进入。Web 适配层记录本地模拟写入。未证明抖音跨进程读档，独立详情冷启动从空档开始。
- **小红书**　redapp 1.0.7 在空账号目录、Node 权限禁网条件下仅执行 --dry-run --agent。返回 dry_run，计划无账号，大小和摘要与审核 ZIP 一致。未确认。dev 复用 0.2.0 模拟器缓存，静态目录逐文件与原 ZIP 一致。浏览器加载官方模拟器资源，未上传作品。首次嵌套元素点按偏离按钮，按设备画面坐标复测，中文可读、快捷添加雨伞、勾选、刷新恢复 1 / 1、输入同名去重、清空再刷新 0 / 0。截图 red-rain.png、red-done.png、red-restored.png、red-duplicate.png、red-empty.png。
- 专项 17 项和完整离线 pnpm test 91 项通过。未变更登录、未申请、未实传、未扫码或打开发布页。官方模拟器不能替代真机、真实存档或实传摘要验收。停在用户审核新候选，未提交、推送或进入 11A。

## 1.2.0 · 用户已审核通过的离线基线（以下保留历史记录）

用户已确认抖音分类点选预设常用物品，小红书保留自定义输入和雨伞快捷添加。独立副本 [travel-canvas](../samples/travel-canvas/multiplay.json) 与 1.1.1 不共用台账。本机打开 `.local/phase10-canvas/MultiPlay/artifacts/travel-canvas/runs/6d360b64898c45dba1c22c0261d34d1a/index.html`，可试用、查看十张截图、下载候选和查看外部报告。抖音模拟页用浏览器后退返回 Feed，手机宿主返回仍待验证。原版 1.1.1 保留作对照。

| 1.2.0 候选 | 字节 | SHA-256 |
| --- | ---: | --- |
| 抖音竖屏 Canvas 2D 转换输入，8 文件 | 16937 | `6e5ce3faaf727314cfe8ff6a735c9aad1f78c8bdd3e7fc5ab37fc5998b21319d` |
| 小红书离线 H5，5 文件 | 4596 | `052078bf8f6d6351c6fb485319cdb190d1ed5258f117e1e743236a3fa3628c38` |

两端源码快照 `ac10eaac118e15396342a33783b618cff47e308d366cf30a752e430a838b4c92`。两份 ZIP 的 [共享清单](../samples/travel-canvas/app/list.js) 均为 `3bdd12dcede78a3a4d527c9fd163ac0c4617e7da96bd8d891a4370a9812c8217`。沿用原清单数据和增删勾选规则，同名去重，读取失败或坏档保留原档，写入期间合并新变化，写结果不明停止覆盖。抖音同类写入至少间隔 3 秒，退出前未完成的写入仍可能丢失。

- 依据本机互动桥 references/container.md 与 canvas2d 下的 SKILL.md、canvas2d-visual.md、canvas2d-recipes.md。已对照 1.1.1 原图。[抖音入口](../samples/travel-canvas/src/douyin/main.js)用 dy.createCanvas、宿主触摸、生命周期、安全区和存档。全屏青底，保留标题、进度、行内勾选和删除。Feed 自绘入口单击请求，场景回调确认后按 [openplay.json](../samples/travel-canvas/src/douyin/openplay.json) 加载 [详情](../samples/travel-canvas/src/douyin/scenes/detail.js)。随身、衣物、洗护各四项，另有雨伞。安全区不足时提示扩大区域。业务不使用 DOM 表单、网络、浏览器存储或键盘。[小红书视图](../samples/travel-canvas/src/xhs/view.js)保持暖底和自定义输入。
- [Canvas 构建适配器](../scripts/canvas_build.py)按抖音映射目录下 openplay.json 识别该配置，将此目录提升至包根。仅支持约定的竖屏自绘入口和固定相对详情导入。复用原静态检查和官方授权门槛。SDK 3.0.0 来自本机既有副本，缓存于 `.local/runtime/douyin/3.0.0/douyin-interact-bridge-sdk.js`，固定摘要 4df1d1d96708 开头，缺失或变更时阻断，不自动安装。Node v26.13.1、Python 3.12.10、TypeScript 5.9.3，通用构建器摘要仍为 9ccf720945f4 开头。额外 Canvas 脚本摘要 395ac9744fce 开头，写入入口 meta。原 H5 构建器未修改。
- [离线验收](../scripts/check-canvas.py)先运行 check 和 preview，复算包内逐文件与共享摘要，再在包外试用副本用[模拟宿主](../scripts/canvas-mock.js)代替 SDK。Chromium 对 file 协议的模块加载有限制，试用页把相对导入地址替换为原详情字节的 data URL。包内保留原始相对导入，未执行真实 SDK、转换工具或官方模拟器。浏览器本地存储只模拟宿主。审核页链接的是试用副本，不能将其作为交付包。
- 离线 Chromium 156.0.8078.4 的 320×640 DPR 1、390×844 DPR 2、844×390 DPR 3（画布封顶 2）均通过。模拟 Feed 右侧占位及详情顶部按钮。点选证件、雨伞、重复雨伞、切换衣物加外套，删除证件、勾选雨伞，返回 Feed 再进入及直接刷新详情均为 1 / 2，清空刷新为 0 / 0。横屏检查分页，另验拖动取消、额外触摸结束、坏档保护。小红书自定义物品和雨伞刷新恢复、删除、清空及模拟存储通过。横屏仅为布局压力检查，未声明横屏 Feed。
- 编译后执行 `node --test test/canvas.test.mjs test/project-build.test.mjs test/artifacts.test.mjs test/travel.test.mjs`，17 项通过。含映射、SDK 摘要、越界导入、禁用 API、写入合并和异常保护。完整离线 pnpm test 91 项通过。两包另用 Get-FileHash 复算一致。

协调窗口复核（2026-12-27，UTC+8）独立运行原批次 check，两端均返回 ok、uploadable 为 false。逐项核对源码清单、两份 ZIP、包内 13 个文件和共享脚本的 SHA-256，均与报告相符。确认审核页 16 个不同的本地引用均可解析，十张截图在位。查看窄屏信息流、两端详情和横屏分页截图。

另在 1280×800 离线 Chromium 临时上下文中从审核页分别点击两个试用入口。鼠标操作抖音模拟页，选洗护、牙刷、雨伞并勾选雨伞，浏览器后退再进入、刷新后均显示已装好 1 / 2。小红书本地页键入充电宝、快捷添加雨伞、勾选充电宝，刷新后同样为 1 / 2。没有页面异常。未修改候选或原截图，未启动官方工具。用户确认的是输入方案，仍需审核本版效果。

仅复核本批次，在独立 PowerShell 进程中运行以下命令。重跑浏览器脚本应使用正常浏览器缓存环境，脚本只对子进程设置隔离台账，会刷新本批次本地试用页及截图，不会构建。

```powershell
$env:LOCALAPPDATA = Join-Path $PWD '.local/phase10-canvas'
node dist/cli.js check --project travel-canvas --run 6d360b64898c45dba1c22c0261d34d1a --json
```

## 1.1.1 网页原型对照

本机打开 `.local/phase10/MultiPlay/artifacts/travel-dual/runs/ca579d9876ec487ea9f6efa4262315a4/index.html`。页面提供两端试用入口、截图、包与外部报告。抖音先点“打开清单”。每端目录的 input 为冻结输入，package.zip 为离线包，report.json 和 report.sha256 留在包外。各 preview 子目录由通过核验的原包内容生成。证据、台账与包不进 Git。旧批次留存供追溯。

| 1.1.1 候选 | 字节 | SHA-256 |
| --- | ---: | --- |
| 抖音 DOM 交互原型，转换前 | 4040 | `4abf628fb56cfde0206b24c17c362340085bd11aed0d137a03e04889c276ce3e` |
| 小红书离线 H5 | 3857 | `319de7680a721f9402813aa411b2e4dcbbc1eac8f9eb349665fce0d315404c31` |

- [独立副本](../samples/travel-dual/index.html)六文件源码摘要 `47d513d259968c94d2c90fe354cf1648f22ec942bd3fe5502e37dfb3837c5ac7`。两份 ZIP 的 [app/list.js](../samples/travel-dual/app/list.js) 摘要相同，均为 `b5a9ad67d93c6e8b620ef953c5fb24c8045776e40180e4731d28611d7c8ae993`。雨伞快捷添加、避免重复点击、全部清空、坏档保护与写入顺序只维护一处。9B 四文件摘要仍为 `f73984dd2886ae741f68e4e0bfc6505aca63fe57f1e6c706922fb725460f0cff`。
- Node v26.13.1、Python 3.12.10、TypeScript 5.9.3，构建脚本组合摘要 `9ccf720945f4a2ea48beb6010976c2941faa57e8719081494c4357dd3c4a5e64`。两端原包另用 Get-FileHash 复算一致。工具版本及每个输入和输出文件的摘要见报告。
- 在仓库根使用下列 PowerShell 只核对现有候选。若已重新构建，旧批次应被拒绝。重新验收前另起正常环境运行 `python -B scripts/check-dual.py`，脚本仅对子进程指定隔离台账，会创建新批次并替换当前指针。全新检出先编译并在隔离台账用 CLI 登记 samples/travel-dual，ID 为 travel-dual，版本 1.1.1。浏览器使用已有 Playwright 和本机 Chromium。

```powershell
$env:LOCALAPPDATA = Join-Path $PWD '.local/phase10'
node dist/cli.js check --project travel-dual --run ca579d9876ec487ea9f6efa4262315a4 --json
```

## 效果与差异

[离线回归脚本](../scripts/check-dual.py)在 Chromium 156.0.8078.4 独立离线上下文测试 320×640 DPR 1、390×844 DPR 2、844×390 DPR 2。两端分别拒绝空白、添加证件和充电线、点按一次雨伞并禁用快捷按钮、勾选证件、删除充电线。刷新后显示已装好 1 / 2，清空再刷新为零，坏档未覆盖。检查按钮和标签命中区至少 44×44 CSS 像素，无横向溢出。横屏使用纵向滚动。截图为浏览器存储，和模拟宿主测试分开。

- [抖音适配](../samples/travel-dual/src/douyin/boot.js)使用青色底，先看 Feed，再进详情，顶部默认留 52 像素。初版 Feed 先插入导致首个 main 被错误解锁，详情无法操作。1.1.1 按表单所在页面解锁并复测通过。模拟生命周期回调验证 Feed 往返，模拟存档读取、保存和清空，写入间隔至少 3 秒。真实宿主、退出前未完成写入和云端冲突待验。
- [小红书适配](../samples/travel-dual/src/xhs/boot.js)使用暖色底，直接显示清单，默认 84 像素顶部避让。模拟容器读取版本、窗口和菜单位置，按能力调用 getStorage、setStorage，刷新后确认雨伞与清空结果。两端无宿主时按端使用浏览器存储，读取失败或超时保留原档，仅当前页面可改。没有跨端互通、创作或导出场景。

## 接口、限制与故障

[CLI 和 MCP](../src/artifacts.ts) 共用 build、check、preview，对应 project_build、project_check、project_preview。以 projectId 选择登记工程，targets 可选，sourceDigest 可锁定版本，后两项可指定 runId。preview 生成可查看入口，不自动运行工程脚本。读取同一 LOCALAPPDATA 下 MultiPlay 台账，返回相对 MultiPlay 的位置。旧 reader-demo 保留原[阅读流程](phase-5.md)。离线候选不写入发布材料目录。

[构建器](../scripts/project_build.py)支持配置化静态 H5，使用根 HTML 或平台目录 index.html 作为包根入口，引用按包内位置编写。选 shared、assets 和该平台目录，省略测试和另一端。平台 boot.js 存在时在标准小写 head 内优先插入 defer 脚本。要求移动 viewport、外部 defer 普通脚本和本地引用。不加载工程依赖、命令、插件或 tsconfig。小红书用固定编译器把可选链和空值合并降到 ES2019。JS 单入口、动态资源、模块、任意构建脚本和复杂工程不在此支持范围。静态引用和敏感模式检查无法证明任意程序安全，仅使用可信副本。

每端独立标记最近尝试，复核重扫源码并比较版本、工具、报告、冻结输入、原包摘要和全部包内文件。仅核对本机一致性，无签名保证。限 2000 项，小红书压缩 10 MiB、解压 30 MiB，抖音离线防护上限分别 64、128 MiB，沿用仓库快照。官方规则仍需另核。

专项 `node --test test/project-build.test.mjs test/artifacts.test.mjs test/travel.test.mjs` 12 项通过。含两种 ID、9B 原样副本、旧阅读工程、CLI 与 MCP 接续、缺图单端失败保留另一端、解压超限、敏感文件和内容、越界、工程命令、源码变更、换包、报告被改与旧批次拒绝。[官方调用替身](../test/project_build_test.py)覆盖授权后的固定命令、回执摘要不符阻断。完整 `node .local/toolchain/node_modules/pnpm/bin/pnpm.cjs test` 86 项通过。

## 协调复核补充 · 规划时识别自由文本

依据本机抖音互动桥 references/convert.md 第 42、121 行及 references/canvas2d/canvas2d-recipes.md 第 19 行，[统一 Skill](../skills/multiplay/SKILL.md)要求先识别自定义物品名、昵称、备注、自由作答等流程。[需求检查](../src/requirements.ts)在抖音通用提示中提前说明 Feed 和详情均禁止业务自由文本，包括系统输入法、粘贴、网页或引擎输入框、自绘键盘。纯点选无需声明。

CLI `requirements --needs free_text --json` 和 MCP `dev_requirements` 的 `{"needs":["free_text"]}` 默认检查双端。仅抖音该项 blocked，分类点选或预设选项须先获用户同意。小红书 review，独立核对容器、软键盘与恢复。总状态 partial。叠加 cross_save 或 native_plugin 时共同限制仍阻断两端，逐端查看 blockedNeeds。未声明时不自动推断需求。

专项 `node --test test/travel.test.mjs test/doctor.test.mjs` 12 项通过，覆盖单端、双端、未声明、混合限制及旧阅读规则。完整离线回归 87 项通过。保留 1.1.1 交互、构建器、审核批次与截图，没有执行 Canvas 迁移或官方操作。

## 1.1.1 复核与后续适配

2026-12-27 用户已确认下述替代方案，继续阶段 10 抖音 Canvas 适配。抖音用分类预设物品点选，小红书保留自定义输入和快捷添加。以下技术限制针对 1.1.1 基线，新版本独立验收。未授权真实平台操作。

协调复核已逐项核对 1.1.1 两份 ZIP 内文件与报告摘要。已查看两端窄屏恢复截图和抖音信息流入口。1.1.1 演示允许键入物品名，不能据此推断抖音宿主支持该操作。用户已确认替代交互，当前审核对象为 1.2.0。

依据[原平台记录](phase-0-platforms.md)、已安装的抖音互动桥和 redapp-cli Skill 及既有适配器。未启动官方程序或模拟器、访问账号、更新安装、上传、扫码或打开发布页。替身结果没有进入候选。真实动作须分端转达明确许可，先核对工具、账号、环境和输入。仅对获准短时进程设置 MULTIPLAY_OFFICIAL_BUILD，值按工程 ID、平台、源码 SHA-256 用冒号连接，不能从请求或工程传入。不要持久化。

1. 抖音 1.2.0 已有 Canvas 转换输入。真实转换仍需授权登录资格查询、版本检查、check 和 pack，按旧流程另设 MULTIPLAY_DOUYIN_LOCAL。启动可能联网自动更新、写日志和转换副本。转换结果仅单列待核摘要，不替换离线候选。官方转换、分包、中文字体、宿主触摸和存档均待验。
2. 小红书需另准本机 redapp 1.0.7 禁网 dry-run，使用空账号目录、校验大小与摘要，无确认上传。隔离台账并未安装平台程序，实测需另核工具来源和环境。
3. 双端官方模拟器、手机、宿主存档和官方包一致性均未验。模拟器可能加载远程资源或写入缓存，需分别授权。协调窗口已完成离线复核，待用户审核 1.2.0 效果，未进入 11A。
