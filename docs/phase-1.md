# 阶段 1 · 本机平台检查与 Codex 接入

2026-12-26 · [开发计划](MultiPlay-development-plan-v0.1.md) · [能力依据](phase-0-platforms.md) · 已审核通过。下文保留阶段 1 交付记录，新增接口见[阶段 2](phase-2.md)。

## 验收演示

用户要求“检查这台电脑支持哪些平台”。在已构建的项目根目录运行 `.\multiplay doctor`。Codex 对应调用 `platform_inspect`，参数为 `{}`。本机得到以下文本。

```text
MultiPlay 本机静态检查 · partial
抖音小站
  douyin-interact-bridge-cli · CLI 版本未知，Skill 1.3.1 · 安装目录在 PATH
  文档列出（未执行） 已上传内容列表 / 校验 / 预览 / 上传 / 投稿或送审
  未核实 CLI 版本，Skill 版本不能代替 CLI 版本。
  启动抖音工具可能自动更新，本次未运行。
小红书小工具
  redminitool · 0.2.2 · 安装目录在 PATH
  redapp · 1.0.7 · 独立安装，目录不在 PATH
  文档列出（未执行） 文档 / 列表 / 预览 / 上传 / 投稿或送审
  redapp · 帮助命令也可能读取登录信息和上报，本次未运行。
未检查登录、账号权限或线上作品。
```

返回 1 表示有检查缺口。单查小红书的静态安装信息返回 0。两者都不证明已登录或能发布。只识别当前 Windows 用户的已知安装布局。当前版本不搜索其他磁盘、网络共享、自定义 npm 前缀或任意 PATH 目录，也不声称已验证可执行文件完整性。

## 入口和契约

| 操作 | CLI（PowerShell） | MCP 参数 |
|---|---|---|
| 两端默认检查 | `.\multiplay doctor` | `{}` |
| 指定两端、JSON 输出 | `.\multiplay doctor --targets 'douyin,xhs' --json` | `{"targets":["douyin","xhs"]}` |
| 只查小红书 | `node dist/cli.js doctor --targets xhs --json` | `{"targets":["xhs"]}` |

- 唯一 MCP 工具为 `platform_inspect`。进程入口为 `node dist/mcp.js`，通过 stdio 接收 MCP 消息。CLI、MCP 共用 `src/inspect.ts`。CLI 直接使用 Node 入口时也支持相同选项。
- 不传 targets 时查两端。显式指定时接受 1–32 项，按 douyin、xhs 顺序去重。未知字段、其他平台、路径、命令、权限开关、空值、重复 CLI 选项均拒绝。MCP 使用 isError 报错，CLI 使用退出码 2。错误信息不回显输入。
- CLI 的 `--json` 在 stdout 输出一个 JSON 对象。MCP 用 structuredContent 返回同一对象，content 附中文摘要。排除每次独立生成的 requestId、checkedAt 后可直接比较。
- schemaVersion 固定 1。operation 为 platform_inspect。status 为 ok（退出 0）、partial（退出 1）、error（退出 2）。目标缺失或版本未确认会得到 partial。所有目标的安装均异常时得到 error。预期的自动升级、遥测提醒及未检查账号本身不降低静态检查状态。
- results 按平台包含 tools、capabilities、issues。tool.location 为 path、configured、missing 或 unknown。path 只表示已知安装目录在 PATH，未核对命令解析优先级。configured 表示独立安装。工具版本只来自符合包名和入口约束的清单。抖音的 version 留空，skillVersion 单列。Skill 文件时间早于程序时标记 STALE_RECORD，时间只作风险线索。
- 能力逐项标明 tool、action、support、scope、coverage、execution。阶段 1 只给 documented、unsupported 或 unknown，全部 execution 为 blocked。文档中的已上传列表没有全量保证。小红书按工具分开描述，同一个 list 在 redminitool 上未开放，在 redapp 上有文档支持。
- 检测范围限定为本机标准 Programs 下的抖音程序、用户 Skill 版本记录、漫游 npm 下的 redminitool 和本地 redapp-cli 独立前缀。忽略不受信的 PATH 候选，拒绝目录联接和符号链接。清单限 128 KiB，版本记录限 64 字节。未执行任何平台命令。

## 从源码运行

本轮使用 Windows x64、PowerShell 7.7.1、Node 26.13.1、pnpm 10.34.10。根包是单包 pnpm workspace。安装清单要求 Node 22.20 以上，仅本轮实际版本通过验证。新检出可用下列命令，不需要全局安装 pnpm。

```powershell
npm.cmd install --prefix .local/toolchain --no-save --no-package-lock --ignore-scripts --no-fund --no-audit pnpm@10.34.10
$pnpm = '.local/toolchain/node_modules/pnpm/bin/pnpm.cjs'
node $pnpm install --frozen-lockfile --ignore-scripts
node $pnpm test
node dist/cli.js doctor --json
```

test 先执行 TypeScript 构建，再运行 Node 测试。只构建可用 `node $pnpm run build`。已有对应 pnpm 版本时可以直接调用。不要把 pnpm 的运行横幅写入 MCP 通道，客户端直接启动 Node。

## Codex 接入和回退

**隔离验证（本轮采用）**　在根目录运行 `node scripts/check-codex.mjs`。默认从 Windows 漫游 npm 前缀寻找 Codex，其他位置可追加本机可信的 codex.exe 或 codex.js 绝对路径。该脚本使用 Codex 0.180.0 的实验性 app-server 协议，版本变化时需重新核实协议。

1. 在已忽略的 `.local/codex-check-*/` 生成一次性 CODEX_HOME、配置和 Skill 副本，不继承现有客户端配置或模型密钥。
2. 使用 `skills/list` 检查启用状态，创建临时只读会话，调用 `mcpServerStatus/list` 核对唯一工具，再直接调用 `mcpServer/tool/call` 并和 CLI 比较。没有发起模型对话或测试自然语言自动路由。
3. 脚本结束关闭 app-server。配置仅对子进程生效，无须修改用户配置来回退。隔离目录保留在本机，未纳入 Git。

**如需长期接入**　仅在决定启用的 Codex 配置中，先备份并检查同名项，再添加以下独立段落。以 `(Get-Command node.exe).Source` 和 `(Resolve-Path dist/mcp.js).Path` 的实际值替换占位符。使用正斜杠，路径中的空格保留在同一个字符串中。

```toml
[mcp_servers.multiplay]
command = "<Node 可执行文件绝对路径>"
args = ["<构建后的 dist/mcp.js 绝对路径>"]
env_vars = ["APPDATA", "LOCALAPPDATA", "USERPROFILE", "PATH"]
```

把 [multiplay-doctor](../skills/multiplay-doctor/SKILL.md) 所在目录按原名放入该配置对应的 skills 目录，避免覆盖已有版本。重新启动客户端后核对工具及 Skill。卸载时仅移除本次添加的配置段和 Skill 副本，原先已有同名项则从备份恢复，保留其他改动。无需删除作品、凭证或平台工具。本轮未做长期注册。

## 验收记录与下一步

| 检查 | 本轮结果 |
|---|---|
| 编译与自动化 | 11 项通过。覆盖两端缺失、独立安装、过期与损坏清单、异常版本、路径联接、输入拒绝、日志、CLI 与 MCP 一致性 |
| 干净副本 | 将本阶段输入文件逐个核对摘要后放入含中文和空格的独立目录，离线按锁文件安装 95 个包，重新构建。11 项测试、PowerShell 入口和 Codex 调用再次通过 |
| 本机隔离 | 合成 CLI 与 MCP 在 Node 只开放文件读权限的进程中完成，未授予网络、写文件或启动子进程权限 |
| 模拟平台 | 只允许当前 Node 和固定模拟入口。中文空格目录、非 JSON、业务失败、超时、运行前和运行中取消、越界与写操作拒绝均通过。模拟模块不注册为用户工具 |
| 真实 Codex | Skill 格式校验通过。临时客户端已发现并启用 Skill，发现唯一 MCP 工具，真实调用与 CLI 返回一致 |
| 未验收 | 常驻服务进程树清理、多主机适配、自然语言自动选择、平台账号和实际工作流。当前没有作品查询、绑定、上传或投稿入口 |

**审核点**　确认 `doctor / platform_inspect` 的命名、返回结构和部分结果的提示。阶段 2 需要单独批准，届时再实现两端只读适配器和业务回执解析。
