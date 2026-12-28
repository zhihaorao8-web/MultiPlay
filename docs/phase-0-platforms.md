# 阶段 0 · 双平台命令与副作用

> 本文保留历史能力核对结果。现行[发布边界](local-install.md#打开官方发布页)只允许 AI 打开官方页面。下表的直接提交能力不作为执行授权。

2026-12-26 · [阶段结论](phase-0.md) · [接口与测试](phase-0-contracts.md)

下表记录本机安装版本。**帮助**表示本轮读取了命令帮助，**源码**表示检查了安装包实现，**说明**表示本机 Skill 有明确记载。三者都不能证明当前账号有权限。**待核**的能力不默认开放。全部业务动作均未执行。

## 抖音小站

命令前缀为 `douyin-interact-bridge-cli`，一次性调用带 `--json`。PATH 命中 Windows 可执行文件。Skill 的 `VERSION` 和样本既有 `dy-build-meta.json` 均记为 **1.3.1**，构建记录的渠道为 release。当前可执行文件未自报版本，不能仅凭更新缓存的 latest 认定一致。

**启动风险**　随附 `references/install.md` 说明启动可联网检查并替换 CLI 与 Skill，还可能记录本地日志。本轮未启动该程序，包括 `version --json` 和 `--help-json`。允许自动更新的环境就绪后，先读取这两项，核对版本、命令、返回码及前后文件摘要。版本改变则重读对应说明。`upgrade` 是主动升级，`upgrade --check` 也不属于离线探测。

| 动作 | 命令与输入 | 结果、交互及限制 | 依据 |
|---|---|---|---|
| 登录 | `login` → `auth wait` | 浏览器授权。退出 7 等用户，取消后停止，可能写登录状态 | D1 第8条 |
| 资格及账号 | `auth status --require-access` | 需退出 0 且 `access_granted=true`。4 表示登录缺失或过期。稳定账号标识字段待核，禁止据资格自动绑定 | D1 第8条 |
| 作品列表 | `list` | `tasks` 表示云端已上传内容。安装引导最多展示 10 项。分页、总量、覆盖范围待核，不能声称全量 | D2 |
| 指定状态及审核 | `status <目录>` 或 `status --task <任务ID>` | 目录方式依赖本机绑定。分别显示处理进度、失败原因和投稿状态。已投稿之后的审核结论、上线字段待核 | D1、D3 |
| 构建、检查 | `check <目录>`、`pack <目录>` | check 转换并写工程内隐藏 build，校验失败可退出 5。pack 生成 ZIP 和摘要。仅在副本上运行 | D1 |
| 本地预览 | `preview <目录或ZIP> --json --no-open --port 0 --selftest-browser auto` | 启动服务和无头浏览器，区分进程启动、首屏就绪和交互验收。常驻预览另管生命周期 | D1 第4条 |
| 上传 | `upload <目录> --title <标题> --cover <图片>`，可传 `--first-screen <PNG>` | 会重新检查、建任务或更新草稿、写本机绑定、等待处理并可能触发样式审核。记录 task、版本与包证据。目标冲突停下核对 | D1 第6条、D3 |
| 首屏审核 | `style-check <目录> --task <ID> --version <版本>` | 可能上传截图并提交，禁止包装成只读查询。样式未通过仍保留已上传事实 | D1 |
| 手机预览 | `real-device-preview <任务ID> --mode preview --platform android` 或选择 ios | 依赖已上传版本，生成扫码入口。二维码、本机调试与用户认可分别记录 | D1 |
| 投稿交接 | `publish <目录>` | 打开网页，退出 7 等人工投稿。`open --task <ID> --no-open` 仅取链接，不验证作品存在或可访问 | D1 第7条 |

**版本一致性风险**　`upload` 接收目录，尚未证明可直接上传原 ZIP。阶段 5 必须锁定输入快照和工具版本，核对二次转换结果。若无法证明实际上传字节与预览包一致，只标记为同源、包一致性待核，不沿用原先的包确认。上传所含自动样式审核也需写进授权范围。返回 2 查参数，3 查版本及环境，6 或部分成功先查任务，禁止盲目重传。

## 小红书小工具

### 开发工具与运行时

`@skillbuilder/minitool-cli 0.2.2` 的 `redminitool -V`、顶层帮助、`docs --help` 和 `skill --help` 已读。使用 Node 权限模式执行已安装入口，只开放文件读取。`lib/core/capabilities.js` 中 `MINITOOL_MANAGEMENT_ENABLED=false`。当前包不能承担登录、作品管理或 MCP 服务。

| 动作 | 入口与输入 | 边界 |
|---|---|---|
| 规范发现 | `redminitool docs topics --json` 或 `docs index`，再 `docs get <专题ID> --json` | 读取指定环境的公开文档，记录修订。未抓取业务 API，未确认 H5 宿主 SDK 版本 |
| Skill 维护 | `skill list`、`skill check --skill <组合> --json` | 可联网或调用 Git。`setup`、`skill install/update` 会改项目指引、安装项或锁文件。阶段 0 仅盘点，未检查远端更新 |
| 构建与检查 | 当前帮助未提供通用 build、pack 或独立 check | 后续从公共源码生成独立 H5 目录和 ZIP，校验入口、脚本、资源、字体和体积。按当期官方文档与模拟器实测，社区脚本仅辅助 |

本机开发 Skill 版本为 minitool-cli 0.0.2、minitool-h5-builder 0.0.2、minitool-official-publish-bar 0.0.3。发布底栏属于创作场景，不自动加到阅读样本。以上版本均不是宿主 SDK 版本。

### 账号、作品和发布

`redskillhub-upload 1.0.7` 在单独的 npm 前缀，当前 PATH 找不到 `redapp`，本轮通过已安装的 `redapp.cmd --help --agent` 核对协议。下表省略前缀 `redapp` 和通用参数 `--agent`。默认 prod，beta 显式加 `--env beta`。`S` 代表 `--source <分配的来源>`，不得猜值。环境、来源、账号逐项核对。

| 动作 | 命令与输入 | 结果、交互及限制 | 依据 |
|---|---|---|---|
| 登录／账号 | `login`、`whoami` | 登录可能需扫码并写凭证。whoami 读取并遮蔽本地凭证，不能证明线上授权仍有效。logout 会移除凭证 | X1、X2 |
| 配置／列表 | `config S`、`list S --page-num 1 --page-size 20` | 取配置或 `data.apps` 和 `data.total`。请求可能续期或自动登录，按环境、账号及 appId 去重，分页不完整要标出 | X1、X2 |
| 单项／审核 | `status S --app-id <ID>`、`history S --app-id <ID>` | 分开展示当前状态、历史版本、审核及驳回信息。真实字段和值域待核 | X1 |
| 本地预览 | `dev --dir <静态目录> --no-open` | 会起服务，首次可能安装模拟器 0.2.0。不需发布登录，不传 S 或网关，不证明手机预览通过 | X1、X2 |
| 上传 | `upload --file <ZIP或图片> --type pkg`，图片用 `image` | 不传 S。写入后保存文件引用与 md5，单独检查包、图标和封面 | X1、X2 |
| 手机预览 | `preview S --file <JSON> --qr-out <新PNG>` | 使用 pkgFileId、md5 等同版材料。确认前核对付费与代码依赖，二维码失败须先检查是否已有预览 | X1、X2 |
| 投稿／送审 | `submit S --file <JSON>` | 新建省略 appId，更新绑定已有 appId 与新版本。必须先获得用户对本次手机预览的通过反馈。submitted 仅为送审接收 | X1、X2 |
| 基础资料修改 | `edit S --file <JSON>` | 限 appId 和待改字段。属于远端写入，首版默认不开放 | X1 |

**写操作协议**　upload、preview、submit、edit 先 `--dry-run` 核对完整计划，再以相同输入改用 `--confirm <planHash>`。dry-run 仍可能读凭证和写遥测队列。哈希只绑定计划，不能防重复提交。解析两路输出，`PROMPT` 是交互，`UPLOAD_PROGRESS` 是进度，`RESULT_JSON` 才是业务回执。`OUTCOME_UNKNOWN` 先核对远端，无法确认就冻结。

**探测时的副作用**　X2 的 `telemetry.mjs` 默认读已有凭证以取得登录标识，可能落盘并发送命令事件，帮助也经过此逻辑。本次一次普通 redapp 帮助调用存在该可能，是否送达未知。未调用登录或业务接口。后续默认只读安装清单。创服口令流程的 `scripts/ensure-cli.mjs` 会查 npm 并可能安装或升级，不能用于静默检查。本轮只盘点本地版本，未宣称通过动态门禁。

**已有 MCP**　`redapp-mcp --help` 在只给文件读权限的 Node 进程中核过。源码注册查询、写入和任务控制，`mcp-jobs.mjs` 使用进程内 Map。保留为兼容性对照。首版继续由共享核心显式调用 CLI，持久化跨平台任务，不直接向客户端开放全部原生工具。

## 本机依据索引

- D1　`douyin-interact-bridge-skill/SKILL.md` 的命令表、规则 4、6–8 和退出码表。GameDock 随包 Skill 仅用于调试，未启动设备服务。
- D2　同 Skill 的 `references/install.md`，重点看安装完成后的云端查询、升级和工程状态。D3 为 `references/errors.md` 的指定任务、草稿冲突和部分成功说明。
- X1　`redapp-cli/SKILL.md` 及安装包帮助。X2 为 `redskillhub-upload/cli/` 下的 `index.mjs`、`telemetry.mjs`、`redapp/index.mjs`、`redapp/files.mjs`、`redapp/dev.mjs` 和 `redapp/mcp*.mjs`。
