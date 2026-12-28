# 作品台账和本地计划

## 登记与更新

在本机 CLI 指定工程目录。下面的 `$projectDir` 需设为用户选定的本机路径。默认入口是 `index.html`，默认登记双端。可用 `--entry`、`--targets 'douyin,xhs'` 和 `--version 1.0.0` 调整。作品 ID 以小写字母开头，可含小写字母、数字、下划线和短横线，最长 40 个字符。

```powershell
.\multiplay project register --project reader-demo --name '阅读示例' --path $projectDir
.\multiplay project status --project reader-demo --json
```

- 相同登记可重复执行。不同 ID 不能抢占同一目录。允许同名，按 `sameNameIds` 核对 ID，不按标题合并。多个会话共用同一台账，写事务串行，遇 `DB_BUSY` 时稍后重查。
- 工程或入口无法读取时保留记录。工程迁移后按原 ID 用 `project update --project reader-demo --path $newDir` 预览。改名、切换入口、登记新版本也用 update。核对新名称、路径参数、版本与差异后，在原命令追加 `--expected-digest` 和预览中的完整 `sourceDigest` 才写入。摘要有变时重新检查。
- 源码有变化且更新时未指定版本，新记录的版本留空。已登记的版本号不能另指其他源码。`versions` 按登记时间倒序保留摘要与版本，`diff` 统计当前与上次登记相比的新增、变更和删除文件数。
- 摘要覆盖入口、相对路径和[源码及资源白名单](../src/registry/files.ts)内的文件内容。排除依赖、构建输出、敏感文件名和除 `.dy` 外的隐藏项。拒绝越界入口、符号链接和目录联接，最多 1 万个文件、单文件 128 MiB、合计 512 MiB。摘要用于比较，不能还原源码。

## 人工绑定与版本比较

使用已核对的稳定账号别名和授权回执中对应作品的 24 位小写十六进制引用。以下为预览模板，变量只在本机赋值。不要输入凭证、原始账号 ID 或用 `current` 代替稳定账号。

```powershell
.\multiplay project bind --project reader-demo --platform xhs --environment prod --account-ref $accountAlias --binding-ref $workAlias --remote-ref $workRef --volume main
```

用户确认作品、平台、环境、账号、分册和远端引用后，在同一命令追加 `--confirm` 和返回的 `reviewCode`。核对码用于检测变更，CLI 依赖操作者真实核对。MCP 通过客户端表单请求确认，拒绝或缺少表单支持均不写入新绑定。绑定只写本机，不创建远端作品，不覆盖冲突关联。不同分册使用各自的 `--volume` 和作品别名。

默认环境为 prod。小红书可选 beta。多个账号时用 `--account-ref` 指定，两个平台别名不同时按目标分别生成计划。账号变化提示来自指定别名与本机登记的比较，未检查实时登录身份。仅从同平台、环境、账号及绑定的 bound 快照读取历史状态，展示 `asOf`。远端引用不符、快照缺失或版本不可比时结果为未知。三段数字版本逐段比较，版本号相同也不能证明文件内容一致。

## 跨会话重读

```powershell
.\multiplay release plan --project reader-demo --targets 'douyin,xhs' --json
.\multiplay release status --task $taskId --json
```

计划可用 `--source-digest` 锁定指定源码。保存结果中的 `data.taskId`，或从 `project status --json` 的 `data.tasks` 找回最近 20 条任务。换会话后用同一 Windows 用户重读。计划内容一致时复用任务。若 `stale` 为真，`changes` 表示过期原因，返回的仍是原清单。重新生成计划查看当前缺项。

计划只检查 `%LOCALAPPDATA%\MultiPlay\candidates\<projectId>\<sourceDigest>\<platform>\` 目录内的 `package.zip`、`cover.png` 或 `cover.jpg`、`metadata.json`，另查抖音 `first-screen.png` 或小红书 `icon.png`。缺包显示待构建。非空候选文件只记录摘要，不验证格式、来源和平台适用性。材料齐全也只到 `awaiting_review`。允许动作只有 `plan`，不会调用平台、登录、构建、上传或送审。

Codex 可调用 `project_list`、`project_status`、`project_bind`、`release_plan`、`release_status`。使用 `projectId`、`taskId` 等驼峰参数，`targets` 用数组。指定工程路径、备份和恢复仅开放给本机 CLI。CLI 的 `--json` 提供结构化结果，退出 0 表示请求已处理，仍须区分预览和写入。退出 1 表示存在缺项或计划已过期，退出 2 表示请求失败。

## 备份、恢复与回退

台账位于 `%LOCALAPPDATA%\MultiPlay\registry.sqlite`，备份在同目录的 `backups` 下。备份包含本机目录、文件清单、版本、绑定及计划，请私下保管。源码、候选材料、独立平台快照和凭证不随台账恢复。

1. 执行 `.\multiplay registry backup --json`，保存 `data.backupId`。在线备份会校验应用标识、版本、表名、完整性和外键。首次打开旧版 v1 台账时先备份，在副本演练升级后迁移至 v2。拒绝未知新版本。
2. 暂停其他写入者。将待恢复的 ID 设为 `$backupId`，运行 `.\multiplay registry restore --backup $backupId --json`。此步在独立副本演练，核对四张表的记录数，原备份保留。`verified-*.sqlite` 为演练副本。
3. 确认要以备份替换本机台账后，执行 `.\multiplay registry restore --backup $backupId --confirm $backupId --json`。程序先保存当前台账，再在事务中替换并校验。记录返回的 `rollbackId`。若要撤销恢复，用该 ID 重复步骤 2 和 3。
4. 复查作品、绑定、源码差异和历史计划。若当前库已损坏无法打开，先关闭全部连接，完整保全数据库及同名 `-wal`、`-shm` 文件，隔离损坏文件后再在新库上演练恢复。不要直接覆盖运行中的数据库。
