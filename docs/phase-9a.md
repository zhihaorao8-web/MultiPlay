# 阶段 9A · 零经验用户平台接入

2026-12-27（UTC+8）。验收对象为当前未提交工作区，未制作或发布 0.3.0。原有 0.2.0 分发包不包含本批功能。

## 首次入口与资料依据

在 [README](../README.md)、[本地安装说明](local-install.md) 或 [统一 Skill](../skills/multiplay/SKILL.md) 进入[首次接入](../skills/multiplay/start.md)。纯文本可直接交给 AI，分发清单包含此文件。AI 负责了解需求、解释条件、起草真实用途和按授权执行官方步骤。本人掌握账号、资料和最终提交。没有新增安装器或代办服务。

- 当日核对[抖音创作指引](https://creator.douyin.com/doubridge/portal/guide)和[安装说明](https://creator.douyin.com/doubridge/interact_bridge_cli/install.md)。第 2 步明确首次安装脚本会打开授权页。执行前须确认安装、打开授权页两项许可，仅准安装且无法分开时暂停。正式版工具和 Skill 一同安装，由本人扫码确认，AI 不代扫码或自动授权。邀请码问卷地址按安装说明引用，未打开填写。识别 status_code 或 code 为 40380，缺少资格字段按异常处理。
- 当日核对[小红书开发文档](https://miniapp-sandbox.xiaohongshu.com/minitool/doc)第 1.1 节。走本人登录后 Builder Hub 的 Agent 管理开发口令，区别于手动上传改写口令。未从公开指引确认独立申请表、通用准入条件或固定安装脚本。创作后台未访问，不能推断所有账号有入口。实际使用前复核官方来源。

## 接口和恢复

- platform_inspect 补充官方指南。platform_status 仍按指定来源只读，新增 access 说明身份、登录、资格和当次读权限。readyFor 只指该范围本次读取成功。小红书本机凭证、线上列表分开，抖音 current 仅限本会话。拒绝、临期、未知和缺授权不推为获批。查询时间见 checkedAt，成功观测时间见 asOf。
- 新增 platform_onboarding 区分本机进度写入与原只读接口。CLI 对应 `node dist/cli.js platform onboarding --platform xhs --environment prod --account-ref sample --reported pending --json`。这是虚构别名示例，省略 reported 即恢复。MCP 使用同名字段 accountRef，默认双端检查，不传别名则不读账号历史。拒绝 current、自填已获批、额外命令、双端合写及抖音 beta 写入。
- 复用台账目录、路径防护、查询键和既有快照解析。独立 onboarding.sqlite 仅存平台、环境、固定别名及范围组合的摘要、最新自述枚举和本机记录时间，不写项目绑定或授权。它不在 registry backup 范围内，换机需另行保留。通过 project_status 找回绑定，未绑定时沿用约定别名。别名不证明身份，换号另用别名。抖音读取 account、小红书读取 list 历史快照，原快照缺失或不匹配会提示。不会自动保存实时回执、发起查询或续权。

## 无资格用户离线走查

| 模拟输入 | 实际结果 |
| --- | --- |
| 新环境无工具、无账号 | 双端均显示缺安装、未查登录，给出官方入口，可继续共享原型 |
| 本人称无资格、未登录、已登录未开通、受限、过期或不明 | 分别返回本人下一步，来源为自述，资格仍未核验 |
| 小红书申请待审核 | CLI 记录，独立 MCP 进程恢复同一时间和状态，提示不重申，抖音仍可独立推进 |
| 更换别名或切到 beta | 不继承原进度 |
| 本人称已收到通知 | MCP 更新后 CLI 读回待复查，未授予上传或预览权限 |
| 有历史成功或错账号快照 | 保留原时间或报告不匹配，均不认定当前有资格 |
| 平台替身返回 40380、小红书本机凭证有效或线上列表为空 | 分别识别未开通、仅本机记录、仅列表读取就绪 |

## 协调复核修正

匹配账号 ID 及返回资格通过仍不足以证明登录。抖音适配器要求登录和资格均为布尔真，模拟回执相应补齐。专项用匹配 ID 分别走账号、列表和绑定任务查询，缺失、空值、字符串或数字登录字段均以 INVALID_RECEIPT 停在 auth。明确未登录、40380 和一般拒绝分别为 NOT_LOGGED_IN、NOT_ENABLED 和 PERMISSION_DENIED。成功对照组才继续对应读取。新手入口、统一 Skill、本地说明和抖音缺安装提示同步说明授权页副作用。

## 验证与缺口

TypeScript 编译后运行 `node --test test/onboarding.test.mjs test/doctor.test.mjs test/status.test.mjs test/adapters.test.mjs`，29 项通过。再运行 `node .local/toolchain/node_modules/pnpm/bin/pnpm.cjs test`，77 项通过，无跳过。stdio 发现 19 个工具。仅使用临时目录、合成回执和本机替身，未重新运行 Codex 与 Python 外部客户端、分发安装或真人可用性测试。

本批未操作真实平台工具、账号、申请、个人信息、上传、扫码、真机、发布页、投稿或送审。上述真实步骤及小红书本人后台具体条件均待另行授权核验。

协调窗口复核通过 9A 离线范围。已核对登录字段缺失时阻断后续读取的代码与测试，以及首次安装和授权页的许可说明。真实准入和新包安装保留待验，后续进入 9B。
