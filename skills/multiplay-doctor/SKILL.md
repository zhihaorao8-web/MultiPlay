---
name: multiplay-doctor
description: 使用 MultiPlay 检查 Windows 上抖音小站和小红书小工具的安装、作品台账、绑定、版本差异、双端发布缺项和历史计划，按授权只读查询账号及平台记录。
---

## 作品与计划

用户问“只检查《阅读示例》还缺什么”时，先用 `project_list` 匹配名称，同名时请用户按 ID 选择。用 `project_status` 读取 projectId 对应的源码差异、绑定和快照时间，再用 `release_plan` 传 projectId 及当前可读的 sourceDigest。默认覆盖登记的目标。逐端列出缺项、待构建状态、审批步骤及 taskId。仅写本地计划，不发起平台查询、构建或发布。

换会话用 `release_status` 传 taskId。若 stale 为真，保留原清单并解释变化，重新规划后再报告当前缺项。区分未知与没有，缺绑定时不推断平台是否已存在作品。

仅按用户明确要求登记或更新指定目录，使用本机 CLI。绑定须逐项核对作品 ID、平台、环境、账号别名、分册和远端引用。`project_bind` 需用户在客户端明确接受，不支持交互时只展示预览，不代填确认码。详见仓库 docs/phase-3.md。

## 本机安装检查

调用 MultiPlay 的 `platform_inspect`。默认传 `{}`，单查抖音用 `{"targets":["douyin"]}`，单查小红书用 `{"targets":["xhs"]}`。只传目标，拒绝透传路径、命令、账号或授权标记。

工具不可用时，若在已构建的 MultiPlay 仓库根目录，可用 `node dist/cli.js doctor --json`。单端加 `--targets xhs` 或 `--targets douyin`。退出码 1 仍有部分结果，2 表示错误。没有可用入口时说明缺口，不代为安装或调用平台 CLI。

按平台列出已找到的工具、版本依据、缺项和下一步。独立安装不等于缺失。Skill 版本不能当作抖音程序版本。文档记载的能力尚未实测，账号、权限、作品数量及审核状态均未检查。不要为补充信息而触发登录、自动更新或发布。

## 只读查询

使用 `platform_status` 或 `node dist/cli.js platform status`。默认 local 仅查安装。demo 为合成演示，snapshot 为历史快照，live 才申请实时查询。分端说明来源、时间、范围、条数和缺口，不自动切换来源。

仅在用户明确指定平台、账号、环境、动作与可接受副作用，且已有对应授权时使用 live。输入 platform（douyin / xhs / all）、environment（prod / beta）、source、accountRef 和 scope（account / list / bound / history）。后两种范围另需 bindingRef。使用本地别名，不传账号标识、凭证或路径。current 仅代表本次明确指定的当前会话。不得代写授权文件或替换账号。

遇到授权不足、过期或交互请求时停下，报告原因。抖音列表只表示已返回的上传记录。小红书只在 coverage 为 complete 且 state 为 empty 时报告查询范围内无作品。未查到快照、权限失败、分页中断均不等于空列表。不要把处理成功、已投稿或审核通过推断为上线。
