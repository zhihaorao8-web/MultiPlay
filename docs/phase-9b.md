# 阶段 9B · 通用工程接入与双端开发规范

2026-12-27（UTC+8）。本地离线验收已通过协调窗口复核。基于当前未提交工作区，保留 9A 修正。未修改批准计划，未提交或推送。

## 可复现工程

[出行清单](../samples/travel-list/index.html)从空清单起步，独立编写页面、样式和交互。无第三方脚本、私人输入或旧模板依赖。[配置](../samples/travel-list/multiplay.json)将 shared 映射为 app，入口 index.html。此次四文件摘要为 `f73984dd2886ae741f68e4e0bfc6505aca63fe57f1e6c706922fb725460f0cff`。不含平台实现，浏览器存储只验证本地刷新。

1. 在已有依赖环境运行 `node node_modules/typescript/bin/tsc -p tsconfig.json`。执行 `python -B scripts/check-travel.py`，脚本将新工程复制到临时目录，使用离线 Chromium 独立上下文。320×640 DPR 1 和 390×844 DPR 2 均通过。拒绝空白，添加证件与充电线，勾选证件后刷新显示 1 / 2，删除充电线再刷新显示 1 / 1。坏档提示且保留原值，无页面异常或横向溢出。
2. 执行 `node --test test/travel.test.mjs test/registry.test.mjs test/doctor.test.mjs`，20 项通过。[专项](../test/travel.test.mjs)按临时 LOCALAPPDATA 和 MULTIPLAY_PROJECTS 建立独立台账与副本，使用 Node MCP SDK 的两个客户端与两个 stdio 服务进程，另起 CLI 核对。MCP 发现共 21 项。A 预检后登记 travel 1.0.0，CLI 确认两端虚构绑定，A 记录本机计划。B 预检后修改副本样式，旧码失效，重检显示一项变更，确认更新至 1.0.1。CLI 找回两版、两端绑定和原任务，B 识别旧计划失效，A 读回相同版本历史。另测 CLI 自定义入口登记后 MCP 接续更新。临时台账用后清理。
3. `node .local/toolchain/node_modules/pnpm/bin/pnpm.cjs test` 完整离线回归 81 项通过，含 9A 登录证据回归。已调整 Codex、Python 发现断言与本机分发白名单，本轮未运行这两个外部客户端的联测或安装分发包。

## 接入与保护

- [统一 Skill](../skills/multiplay/SKILL.md)给出目录约定、需求分类和差异告知路径。CLI `requirements --scope canvas2d --needs cross_save,network --json` 与 MCP dev_requirements 返回一致，跨端互通阻断并建议改为独立存档。P0、P1、P2 表示优先级。快照只供定位，未联网核实当前平台规则。
- MCP 启动方指定只存副本的绝对父目录。每个 ID 对应同名直接子目录，要求配置。登记传 `{"projectId":"travel","name":"出行清单","version":"1.0.0"}`，更新传原 ID 和新版本。核对后原参数加 confirm，值取 reviewCode。事务内重读源码、登记、绑定和同名集合，复用现有 register、update 与版本台账。确认码防止预检过时，不能证明本人授权。CLI 保留旧工程显式路径与迁移流程。
- 只读工程，台账另存。由 AI 先选取必要文件复制到空目录，MCP 不代复制或执行命令。专项验证副本变更后原件摘要不变、同名双 ID 分离、旧版本冲突、缺根目录、越界、联接、硬链接、配置未知命令、映射重叠与配置丢失。源码摘要覆盖配置、入口、映射目录内支持的源码、测试和素材。临时、证据、凭证等按目录和文件名过滤，不提供内容级秘密识别。仅用可信副本，避免扫描期间并发替换文件。

## 停止点

协调窗口复算四文件摘要与记录一致，并复核目录限制、事务内重检、旧确认失效、同名与版本恢复用例和离线浏览器脚本。阶段 10 复制上述示例续做雨伞、全部清空、分端适配与独立产物。9B 未执行通用双端构建、官方检查、官方预览、真机、账号操作、安装更新、上传或正式发布。9B 结束时构建工具仍限原阅读样本。
