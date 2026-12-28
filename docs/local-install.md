# MultiPlay 本地版 0.2.0

## 还没安装或没有资格

先读[第一次接入](../skills/multiplay/start.md)，可直接把文件交给本机助手。下文安装的是 MultiPlay 本身，平台工具、Skill、登录和资格分别核对。抖音首次安装脚本会打开授权页，需事先确认这两项许可。仅允许安装且无法分开时先暂停，扫码和授权由本人完成。先看[中文快速开始](quick-start.md)。同版本号存在不同构建，按可信摘要区分。阶段 8 旧包只有 18 个工具，本批本地候选应发现 26 个，含 platform_onboarding、platform_recover 和 release_track。

## 安装和迁移

Windows 版以 Node.js 26、pnpm 10.34.10 验证。解压到新的独立目录，保留旧版本。不要把作品、凭证、素材、台账或验收证据放在安装目录。校验下载包 SHA-256 后，在解压目录运行以下 PowerShell 命令。

```powershell
pnpm install --offline --frozen-lockfile --ignore-scripts --ignore-workspace
node dist/cli.js --help
node dist/cli.js project list --json
```

以上要求已有完整依赖缓存。缺依赖先报告，获准联网后才能去掉 `--offline`。ZIP 已包含编译结果，不要求安装到系统目录。安装依赖时保留 TypeScript，阅读副本构建器会核对它。获准联网且本机无 pnpm 时，可运行 `npm.cmd install --prefix .local/toolchain --no-save --no-package-lock --ignore-scripts pnpm@10.34.10`，以 `node .local/toolchain/node_modules/pnpm/bin/pnpm.cjs` 替代上述 pnpm。

旧版本升级前先在旧目录执行 `node dist/cli.js registry backup --json`，记下本机备份 ID，另行保留原作和忽略目录中的唯一验收证据。关闭旧服务，使用同一 Windows 用户和相同台账目录（默认 LOCALAPPDATA，显式 MULTIPLAY_REGISTRY_BASE 优先） 启动新版本。新库版本不兼容时停止，旧库迁移前自动备份。先核对项目和绑定，再决定是否恢复。恢复先执行 `registry restore --backup <id>` 查看计划，获准后才加 `--confirm <同一id>`。不要把旧版本授权或历史提交说明作为新权限。旧计划可能显示 PLAN_CHANGED，请保留原记录并重新规划。

## 跨客户端

MCP 客户端配置 stdio，command 使用 node.exe 的绝对路径，args 仅含解压目录下 dist/mcp.js 的绝对路径，带空格的路径保持为单个参数。不要用 pnpm 启动 MCP。只转交运行所需的 Windows 环境，常规配置不传正式授权或宿主预载参数。为 MCP 登记设置 MULTIPLAY_PROJECTS 指向专用副本父目录，子目录名等于项目 ID。按客户端规则注册 skills 目录下的 multiplay、multiplay-doctor 和 multiplay-reader。

- 不同客户端指向同一受信任的本机台账时可按 ID 找回任务。不要把共享目录当作隔离边界。不同账号或测试环境需要隔离时使用不同用户或私有目录，勿共用凭证。跨客户端前先核对账号、项目和版本。
- `project_list` 和 `project_status` 找回登记。用 `release_status` 的 taskId 读取冻结计划。CLI 对应 `release status --task <id>`。另一个客户端应解释缺项，过期计划禁止执行。
- `release simulate --fixture practice --targets douyin,xhs,sandbox` 生成虚构批次。用 releaseId 或 jobId 查模拟进度。按 jobId 恢复前检查中断原因，只有明确未受理的模拟失败才可重试。真实上传不走模拟工具。
- templates/packing-list 是独立 H5 示例。复制到安装目录外，在副本上运行 `project register --project travel --name 出行清单 --path <副本目录> --version 1.0.0` 和 `release plan --project travel`。建议改用带 multiplay.json 的 samples/travel-list、pocket 和 tide，在独立副本登记和规划。静态双端 build、check、preview 需要 Python 3.12、Node 和包内工具依赖。抖音仅生成转换输入，小红书仅离线 H5。直接打开副本的 index.html 即可练习。阅读样本的 build、check、preview 需要 Python 3.12 及另行保留的专用副本，不能代替其他工程的平台适配。

## 恢复与官方交接

先用 `platform_recover` 查本机原交付，按作品、账号别名、版本、摘要和批次核对。真实记录使用 live，虚构交付使用 fixture。只有模拟计划时查 release_status。找不到或结果未知就暂停，不能补发。历史凭据不能续权。

旧的 MULTIPLAY_PAGE_GRANT 和单独的授权文件已经失效。普通服务不预加载正式宿主。只查交接记录时用 `release_page` 的 mode、jobId、projectId、platform、version 和 status=true。CLI 对应 `release page --mode live --job <原任务> --project <代号> --platform <平台> --version <原版本> --status --json`。缺少任务或本人授权时停在此处。

正式打开前还需核对本人账号、实传和预览回执、当前同版同包、Android 与 iOS 分项验收及本人确认、标题简介封面和适用的首屏审核。只有另获本次授权的受信桌面宿主可按统一 Skill 请求本人确认。核对码不代表同意。发出开页请求后即停，结果未知不得重发。页面是否显示、本人是否提交、审核及上线分开核实。AI 不代点、不直接提交。

## 卸载与回退

关闭服务，移除该客户端对应的 MCP 和技能引用。核对安装目录内无唯一证据后，仅移除该独立应用目录，保留 %LOCALAPPDATA%/MultiPlay、作品、平台凭证和独立证据。回退时恢复旧入口，若库格式有变化先用备份副本验证。不要清理其他会话的工程或缓存。
