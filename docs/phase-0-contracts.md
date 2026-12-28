# 阶段 0 · 接口草案与脱敏测试设计

2026-12-26 · [阶段结论](phase-0.md) · [平台依据](phase-0-platforms.md)

以下保留阶段 0 协议草案，实装差异和验收见[阶段 1](phase-1.md)。平台 ID 固定为 `douyin`（小站）和 `xhs`（小红书小工具）。

## 首个可验收调用

阶段 1 只开放 `multiplay doctor --targets douyin,xhs --json` 和 `platform_inspect`。两者调用同一函数。MCP 输入如下，省略 targets 时检查两端，去重后按上述顺序输出。拒绝空数组、未知目标、额外字段、路径、任意命令和授权开关。

```json
{"targets":["douyin","xhs"]}
```

**默认只做静态检查。** 只查可信安装目录、文件存在性、包清单及本地版本记录。路径在本机解析，不回显绝对路径。区分未找到、PATH 缺失但存在独立安装、记录过期和无法核实。无登录、更新、子进程执行平台命令、网络或项目写入。需要行为验证时单列缺口。以下为合成示例，时间和编号均为占位值。

```json
{
  "schemaVersion": 1,
  "operation": "platform_inspect",
  "requestId": "fixture-001",
  "checkedAt": "2000-01-01T00:00:00Z",
  "status": "partial",
  "results": [
    {
      "platform": "douyin",
      "tools": [
        {"id": "douyin-interact-bridge-cli", "location": "path", "version": null, "evidence": "file"}
      ],
      "capabilities": [
        {"action": "list", "support": "documented", "scope": "uploaded", "coverage": "unknown", "execution": "blocked"}
      ],
      "issues": [{"code": "AUTO_UPDATE_RISK", "next": "在允许更新的环境核对命令帮助"}]
    },
    {
      "platform": "xhs",
      "tools": [
        {"id": "redminitool", "location": "path", "version": "0.2.2", "evidence": "manifest"},
        {"id": "redapp", "location": "configured", "version": "1.0.7", "evidence": "manifest"}
      ],
      "capabilities": [
        {"action": "list", "support": "documented", "scope": "account", "coverage": "unknown", "execution": "blocked"}
      ],
      "issues": [{"code": "AUTH_NOT_CHECKED", "next": "按已授权账号和环境另行核对"}]
    }
  ]
}
```

- `status` 描述本次检查，`ok / partial / error` 分别为检查完整、部分缺口、无法提供结果。CLI 退出码建议 0 / 1 / 2，参数错误也用 2。平台退出码独立解析。MCP 参数错误按工具协议返回，不包装成空数据。
- `support` 为 `verified / documented / unsupported / unknown`。仅在对应操作实测后使用 verified。`execution` 为 `allowed / blocked`，由服务端按本次授权计算，不能由调用者指定。`coverage` 为 `complete / partial / unknown / not_applicable`，独立描述数据范围。
- CLI 的 stdout 只写一份 JSON，诊断进 stderr。MCP 的 structuredContent 返回同一对象，文本摘要不得增加额外事实。对比时仅剔除 requestId、checkedAt。只输出允许字段，原始回执、来源值、二维码、登录标识、完整路径和环境变量不进入日志或错误。

## 后续预留接口

| 阶段 | CLI → MCP | 最小输入和语义 |
|---|---|---|
| 2 | `platform status` → `platform_status` | platform、environment、accountRef、scope，查询指定对象再给 bindingRef。返回 source（local / snapshot / live）、asOf、coverage、nextPage、items、issues。账号来源在本机映射。未授权登录时禁止触发自动登录 |
| 3 | `project list / status / bind` → `project_list / project_status / project_bind` | 稳定 projectId，绑定另含 platform、environment、accountRef、remoteRef。允许一对多。只有 bind 核对后写本机，禁止按标题合并 |
| 3 | `release plan` → `release_plan` | projectId、targets、sourceDigest。逐端给出缺项、版本、拟执行动作和确认点。仅本地计算，不调用平台 dry-run |
| 4–5 | `requirements`、`build / check / preview` → `dev_requirements`、`project_build / project_check / project_preview` | 固定快照，产物带 target、artifactDigest、toolVersions、reportRef。区分浏览器、模拟器和手机。构建不上传 |
| 6–7 | `release upload / preview / submit / status / resume` → 对应 `release_*` | releaseId、jobId 和不可变计划引用。服务端校验独立授权。记录 sourceDigest、previewDigest、uploadedDigest 及一致性证据，未知时留空。只恢复未完成端 |

## 合成样本与断言

后续用独立模拟程序固定 stdout、stderr、退出码、延迟和调用计数。输入只用虚构工程、账号别名、保留域名和生成的微型材料。真实回执若需转为测试数据，先在本机按字段白名单重新构造并人工检查。以下为测试设计，未算作实现通过。

| 编号 | 合成输入或故障 | 预期 |
|---|---|---|
| 01 | 同一安装清单分别进 CLI 与 MCP，另传未知字段 `command` | 正常结果一致，错误输入拒绝。平台进程、网络、项目写入计数全为 0 |
| 02 | PATH 缺 redapp 但指定前缀有安装。另测缺包、版本不兼容、仅有 Skill 版 redminitool | 分别为独立安装、TOOL_MISSING、VERSION_INCOMPATIBLE、UNSUPPORTED。禁止自动修复 |
| 03 | 假 CLI 输出非 JSON，或退出 0 同时 stderr 报业务错误，或等待超时、取消 | 分类为 INVALID_RECEIPT、业务失败、TIMEOUT、CANCELLED。成功端结果仍在，没有悬挂进程 |
| 04 | 抖音返回 4、资格不足、7、6 带已有任务，另测 tasks 仅一页 | 分开标记未登录、无资格、待人工、待核对。列表完整性未知。绝不自动登录或重发 |
| 05 | 小红书两页分别有 A、B 和 B、C，总数 3。另测第二页失败、重复页、完整返回 0 项 | 去重后 3 项。失败或不前进时保留前页并标 partial。仅成功且覆盖完整才可报空 |
| 06 | PROMPT、进度 100、缺少最终回执，另测返回 submitted | 等待交互或结果未知，不能报告成功。submitted 只到送审 |
| 07 | 同名不同账号，A 账号的两个分册。计划后换账号、改封面或临时重打包 | 不按标题归并。旧确认失效。实传包摘要未知时不得显示完全一致 |
| 08 | 两个写者争同一任务，上传后丢回执，另一平台成功。换进程后恢复 | 同目标互斥，先查原任务。无法判断则冻结。已成功端新增上传次数为 0 |
| 09 | 错误嵌套虚构凭证、私有路径、扫码链接和换行，构造越界路径与目录联接 | 两种入口及日志均无敏感值。拒绝越界，子进程启动数为 0 |
| 10 | 纯合成三节点剧情，分叉到两个结局。改一句对白，返回、重试并恢复存档 | 同选择同结局，两端显示同一改动，各端独立存档。先跑合成用例，再对经确认的独立副本回归 |
