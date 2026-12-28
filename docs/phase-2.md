# 双平台只读查询

## 使用方法

在已构建的工作区根目录运行。以下示例不访问实际平台。

```powershell
.\multiplay platform status
.\multiplay platform status --source demo --json
.\multiplay platform status --platform xhs --source demo --scope history --binding-ref example
.\multiplay platform status --platform douyin --source demo --scope bound --binding-ref example
```

MCP 仍从 `node dist/mcp.js` 启动。原 `platform_inspect` 负责本机能力盘点。新增 `platform_status` 的参数示例如下。

```json
{"platform":"all","environment":"prod","scope":"list","source":"demo"}
```

| CLI 选项 | MCP 字段 | 可选值与限制 |
|---|---|---|
| `--platform` | platform | 默认 all，另有 douyin、xhs |
| `--environment` | environment | 默认 prod。仅小红书支持 beta，不能跨环境回落 |
| `--source` | source | 默认 local。demo 为合成样本，snapshot 读取历史文件，live 请求当前授权下的官方查询。此字段不等于 redapp 的第三方来源 |
| `--scope` | scope | 默认 list。account 核对会话，bound 读取绑定对象，history 仅小红书。后两者要求 bindingRef |
| `--account-ref` | accountRef | live 和 snapshot 必填。current 仅代表查询发生时当前会话，不能当作稳定账号 ID |
| `--binding-ref` | bindingRef | 单个任务或应用的本机别名。其他范围禁止传入。两种别名都以小写字母开头，最长 40 位，其余允许小写字母、数字、短横线和下划线 |

**如何读结果**　顶层 status 为 ok、partial 或 error，退出码分别为 0、1、2。参数错误也返回 2。按 results 分端读取平台、环境、范围 range、来源 source、采集时间 asOf、状态 state、覆盖度 coverage、下一页 nextPage、条目 items 和问题 issues。requestedSource 记录原始请求。授权缺失返回 blocked，不用快照填补。小红书 account 只读取本机登录状态，实际来源为 local。展示结果仅含脱敏引用、格式受限的版本和白名单状态，不输出标题、原始错误、审核原因、账号或链接。

| 状态或问题 | 处理方式 |
|---|---|
| local、ok、empty | 本机检查、范围内成功、完整查询为空分别表示。只有最后一项可以据此判断零条 |
| partial、PAGE_INCOMPLETE、COVERAGE_UNKNOWN | 保留已验证结果，标记缺口。小红书每页 20 条，最多 50 页，以 appId 去重。总数漂移、页无进展或后续失败时不声明完整。nextPage 是未完成位置，重新查询从第一页开始 |
| TOOL_MISSING、INSTALL_INVALID、UNSUPPORTED、VERSION_GATE | 依次核对安装、文件可信性、平台能力和版本协议。不自动安装、更新或转用另一工具 |
| AUTHORIZATION_REQUIRED、NOT_LOGGED_IN、PERMISSION_DENIED、IDENTITY_UNVERIFIED | 授权不足、登录无效、资格不足或账号不匹配。停止相应动作，另一端独立返回 |
| INTERACTION_REQUIRED、TIMEOUT、CANCELLED、INVALID_RECEIPT、QUERY_FAILED | 停止并报告分类。不会自动扫码、续期、重放业务请求或展示原始输出 |

## 平台差异

| 范围 | 抖音小站 | 小红书小工具 |
|---|---|---|
| 入口 | 已知安装位置的官方 exe。启动可能自更新 | 文档与 Skill 仍由 redminitool 负责。管理只调用独立前缀下已核验的 redapp 入口，固定 `--agent`。实时隔离要求 Node 26 及以上，本轮验证 26.13.1 |
| 账号 | 资格核对，退出码 4 未登录、7 待交互，资格不足另报 | whoami 只读本机。正式环境省略环境参数，测试环境明确传 `--env beta` |
| 列表 | list 只认返回的 tasks，不推断全量 | list 校验 RESULT_JSON、data.apps 和 data.total。两路输出合并检查，进度和退出码不能单独证明成功 |
| 指定对象 | bound 解析授权中指定的 task，固定 `status --task`，不传工程路径。分开呈现处理与投稿 | status 按 appId，history 读取 versions，展示状态与历史审核分列。无权通过一个绑定扩大至整个账号 |
| 其他能力 | 不调用 login、upgrade、style-check、publish 等命令 | 不调用 login、logout、edit、upload、preview、submit 或自动版本安装。命令参数在执行前再次按授权逐项比对 |

## 本机授权与快照约定

正式读取依赖用户或可信宿主配置，不能通过请求字段自授权限。CLI 和 MCP 只从 `%LOCALAPPDATA%/MultiPlay/` 读取。文件名按 `平台.环境.账号别名.范围[.绑定别名].access.json` 组成，例为 `xhs.prod.current.list.access.json`。没有对应文件就不启动工具。本轮实测没有写入这种可复用授权。

- 授权仅针对一个文件名所标明的范围。内容含 platform、account、expiresAt（带时区的到期时间）。指定目标时另含 binding，存对应平台的远端标识。current 会话要求 accountRef 和 account 都是 current。指定账号时使用已核实的标识，不保存登录凭证。
- 抖音需要 allowAutoUpdate 明确为 true。小红书需要 allowTelemetry 明确为 true，另有 source（正式分配的第三方来源）和 gate（实际官方门禁的完整 `CLI_VERSION_JSON:` 行），不由模型填造。门禁选择与环境必须一致，当前固定适配 1.0.7。先核实无需安装升级再按授权执行门禁，出现变化时停止。
- 每次发起工具子进程前重新检查授权是否到期或改变。文件属于本机信任边界，不能交给不受信任的调用者写入。单条命令最多等待 35 秒，整批超过两分钟后不再发出新命令。
- 快照以同样名称替换后缀为 `.snapshot.json`，内容是先前经授权保存的 `platform status --source live --json` 报告。系统不自动写快照。按平台、环境、别名、范围、来源、时间、状态及条目格式校验，保留原采集时间。拒绝 demo 数据或范围不符的文件。历史 current 不证明仍是当前账号。快照只作历史参考，不作为授权证明。
