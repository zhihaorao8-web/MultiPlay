# MultiPlay 调研笔记 · 用同一套 CLI 和 MCP 管理多平台作品

2026-12-26　|　调研范围为公开 GitHub 源码和本次对话已核验的本机工具。没有执行第三方脚本或线上发布。以下接口和测试是设计建议。

## 结论

建议先做一个纵向验证。让命令行与 AI 都能找到《阅读示例》，识别抖音与小红书各自的本机工具，读出项目绑定状态，并为同一份源码生成两条独立的本地发布计划。先证明结果一致、状态可恢复、不会误发，再接入平台写操作。暂不统一编辑器或重写渲染引擎。

## 一、直接相关的国内项目

### guohuiyuan/toy-publish　同一作品的多端发布资料和回执

- [作品清单](https://github.com/guohuiyuan/toy-publish/blob/5f22c8d1a6d8ee30b994efbc7c96d78817148026/publish.example.json#L1-L26)按平台保存包路径、标题、封面、图标和类目等信息。[命令入口](https://github.com/guohuiyuan/toy-publish/blob/5f22c8d1a6d8ee30b994efbc7c96d78817148026/scripts/upload.py#L97-L190)一次选择一个平台。默认本地检查，显式操作才进入上传。它面向已生成的 ZIP，没有承担统一源码编译。
- [回执复用](https://github.com/guohuiyuan/toy-publish/blob/5f22c8d1a6d8ee30b994efbc7c96d78817148026/scripts/xiaohongshu.py#L214-L238)按账号上下文、动作和输入摘要区分请求。请求前独占创建 pending 记录，已有完整回执时复用，遇到未确认的操作则停止核对。[上传与提交](https://github.com/guohuiyuan/toy-publish/blob/5f22c8d1a6d8ee30b994efbc7c96d78817148026/scripts/xiaohongshu.py#L291-L328)进一步区分包、图片、预览与提审。不可把“已有上传记录”解释为已上线。
- [测试用例](https://github.com/guohuiyuan/toy-publish/blob/5f22c8d1a6d8ee30b994efbc7c96d78817148026/scripts/test_xiaohongshu.py#L120-L190)覆盖跨页重名、回执中断、重复提交、版本顺序和隐私字段。建议复用这套测试思路。
- **兼容边界**　[仓库说明](https://github.com/guohuiyuan/toy-publish/blob/5f22c8d1a6d8ee30b994efbc7c96d78817148026/README.md#L37-L57)使用特定管理版 redminitool。当前工作流已锁定 redminitool 0.2.2 承担文档与 Skill，redapp 1.0.7 承担管理。保留双入口，按本机能力识别命令。不能把该示例的 --yes 直接翻译成 redapp 的确认。仓库标注 AGPL v3，本次只研究设计。

### guohuiyuan/go-quiz　共享输入，按目标分开生成

- [批量任务解析](https://github.com/guohuiyuan/go-quiz/blob/d6db7007b3ad271a2f49715cba9254b3cac1988c/packages.go#L13-L66)以平台和题库 ID 形成任务，按平台选择导出路径。[小红书分册](https://github.com/guohuiyuan/go-quiz/blob/d6db7007b3ad271a2f49715cba9254b3cac1988c/packages.go#L106-L161)按整份试卷分组并检查打包体积，必要时生成多个包。
- [同一题型的端差异](https://github.com/guohuiyuan/go-quiz/blob/d6db7007b3ad271a2f49715cba9254b3cac1988c/README.md#L77-L80)显示，抖音使用 Canvas 并改变部分答题交互，小红书保留输入能力。共同部分可以是数据、规则和渲染函数。完整 UI 的复用率需实测。单个作品在一个平台可能产生多个产物，产物与远端作品应分表记录。拆成多个公开作品仍需用户选择。

### bilibili/toy　把预览确认落实在代码里

- 该项目提供 Skill 和 DSH 插件。它是 Agent 工具封装的参考，未将 DSH 插件视为 MCP Server。[准备与送审工具](https://github.com/bilibili/toy/blob/1b6fbef8845586907626de4625c57fb095c4e37e/dsh/packages/toy/src/tools.js#L443-L590)分别处理准备与确认。
- [准备阶段](https://github.com/bilibili/toy/blob/1b6fbef8845586907626de4625c57fb095c4e37e/dsh/packages/toy/src/host/service.js#L930-L985)记录包和配图指纹。[提交阶段](https://github.com/bilibili/toy/blob/1b6fbef8845586907626de4625c57fb095c4e37e/dsh/packages/toy/src/host/service.js#L1033-L1085)重新检查内容、取用一次性请求并区分明确未提交与结果未知。建议连同目标账号、应用 ID、元数据和权限一起绑定，任一项变化后重新预览或确认。
- 该原则可用于多个 Agent 协作。批准应来自用户交互或可信宿主，不能由模型自行填一个 confirmed=true 生成。

### 小红书构建与文档

- [wenyuanw/xhs-minitool 的模板脚本](https://github.com/wenyuanw/xhs-minitool/blob/main/packages/create-minitool/template/package.json#L7-L19)将 Vite 构建、打包、严格校验、文档索引分开。[产物检查](https://github.com/wenyuanw/xhs-minitool/blob/main/packages/minitool-validate/scripts/validate_xhs_tool.py#L487-L592)针对实际输出目录，适合做本地问题定位。社区校验不能替代官方容器和真机测试。
- [red-minitool/minitool-public-skill](https://github.com/red-minitool/minitool-public-skill/blob/97fb0ff8328d02c1db15f51d493bde0c7dff23c0/README.md#L1-L32)把按需安装的指引和实际 CLI 操作分开。建议保存每次任务使用的 Skill 版本、来源、文档修订和产物摘要。不要把平台规则永久写死在提示词里。

## 二、CLI 与 MCP 的源代码阅读路线

| 项目 | 实现证据 | 给 MultiPlay 的建议 |
|---|---|---|
| Firebase | [CLI 列应用](https://github.com/firebase/firebase-tools/blob/5ec8c693bb236abd77891a30ef0197343b74c400/src/commands/apps-list.ts#L35-L61)和[MCP 列应用](https://github.com/firebase/firebase-tools/blob/5ec8c693bb236abd77891a30ef0197343b74c400/src/mcp/tools/core/list_apps.ts#L6-L40)均调用 listFirebaseApps。[工具定义](https://github.com/firebase/firebase-tools/blob/5ec8c693bb236abd77891a30ef0197343b74c400/src/mcp/tool.ts#L52-L80)从 Zod 转成 JSON Schema，[服务入口](https://github.com/firebase/firebase-tools/blob/5ec8c693bb236abd77891a30ef0197343b74c400/src/mcp/index.ts#L386-L422)统一做前置校验 | 共享业务函数与结构化结果。CLI 处理参数、表格、退出码，MCP 处理工具发现、输入校验和协议。[测试](https://github.com/firebase/firebase-tools/blob/5ec8c693bb236abd77891a30ef0197343b74c400/src/mcp/index.spec.ts#L68-L154)覆盖调用参数和启动时机 |
| GitHub MCP Server | [服务配置](https://github.com/github/github-mcp-server/blob/abadc771cdadacb4de16dc59dd8faf748ee82ab6/pkg/github/server.go#L34-L80)支持工具组、单工具、排除列表及只读模式 | 默认启用查询和计划功能。服务执行时再检查授权。发布工具只按需要开放 |
| Expo EAS CLI | [分平台创建提交上下文](https://github.com/expo/eas-cli/blob/47075ab39c0ad2835930030de606ca983f7d6110/packages/eas-cli/src/commands/submit.ts#L142-L198)按平台组装配置并汇总结果，[多端参数约束](https://github.com/expo/eas-cli/blob/47075ab39c0ad2835930030de606ca983f7d6110/packages/eas-cli/src/commands/submit.ts#L240-L256)限制单产物参数混入全平台提交 | 一次操作生成多个独立任务，各自绑定包及回执。部分失败时保留已完成项 |
| Taro | [注册平台并修改构建资源](https://github.com/NervJS/taro-plugin-platform-xhs/blob/49994d25d5d85a0e6ba64504566a05e452e59e8d/src/index.ts#L22-L46) | 学习插件接口。该插件面向小红书小程序，不能直接当作小红书小工具构建器 |
| cli2mcp | [帮助发现和命令桥接](https://github.com/RonieNeubauer/cli2mcp/blob/main/src/server.ts#L36-L96)根据帮助信息构造工具并组装命令行 | 利用帮助做版本差异检测。发布写操作显式列出可用动作及参数，避免向模型开放任意命令执行 |
| Postiz Agent | [平台连接与设置查询](https://github.com/gitroomhq/postiz-agent/blob/main/src/commands/integrations.ts#L4-L51)、[平台配置传入](https://github.com/gitroomhq/postiz-agent/blob/main/src/commands/posts.ts#L112-L141) | 先定位账号连接和平台要求，再组装字段。社交帖子与小工具版本送审属于不同业务 |
| unified-publish-mcp | [平台注册表](https://github.com/Lesleyshi1015/unified-publish-mcp/blob/main/src/unified_publish_mcp/core/registry.py#L24-L70)、[批量发布循环](https://github.com/Lesleyshi1015/unified-publish-mcp/blob/main/src/unified_publish_mcp/server.py#L99-L142) | 参考按平台分发和逐项返回。循环本身无法解决进程中断后的回执恢复 |

## 三、建议验证的最小接口

| CLI（拟议） | MCP（拟议） | 业务结果 |
|---|---|---|
| multiplay doctor --json | platform_inspect | 实际路径、版本、可用命令、缺失项和检查时间 |
| multiplay projects list --json | project_list | 本地工程、目标平台与已知绑定，避免混入私密文件 |
| multiplay status --project reader-demo --json | project_status | 分平台列出来源、状态、查询范围和不确定项 |
| multiplay release plan --project reader-demo --targets douyin,xhs --json | release_plan | 本地生成预检结果和所需材料，禁止隐式登录、上传和提交 |

CLI 与 MCP 各自调用同一个核心服务。平台插件只调用官方支持的指定程序，逐项解析真实回执。抖音按已知工程或任务 ID 查询时，返回范围标为“已绑定作品”。小红书按账号列表分页读取时，保留是否读完全部页的标记。查询失败、未绑定、缺少列举能力和确实零条要分别表示。此前对话中小红书查询为空，不能推导出其他平台也为空。

### 一次发布如何跨会话恢复

1. 一个批次关联一个源码版本，为各平台分别记录目标账号、环境、作品 ID、包摘要、素材与元数据摘要、动作、平台任务 ID 和最近一次已确认状态。
2. 同一账号同一作品的同一操作先独占登记。另一个 Agent 同时发起时返回已有任务。操作前先校验当前登录账号与计划是否相符。
3. 已上传、待扫码、待人工投稿、已送审、已上线分开记录。只有官方回执能推进相应状态。任务超时进入待核实，先查远端。没有查询能力时提示人工核对。
4. CLI 与 MCP 分进程时使用同一份本地持久记录。凭证留在官方 CLI，跨 Agent 只共享可脱敏的任务状态。日志和标准输出分开，避免子进程输出破坏 stdio MCP 消息。

### 首轮测试建议

- 用模拟的官方 CLI 回执验证 CLI 与 MCP 输入相同，核心数据相同。模拟工具只接触合成数据。
- 一端没有登录，另一端已登录。计划逐项返回，不触发扫码，不把缺失操作当作空列表。
- 两个 Agent 同时发起同一动作，模拟远端只收到一次。模拟上传成功后回执丢失，重启只核对状态。
- 预览后改包、换封面、换账号或调整权限，旧计划必须失效。
- 对《阅读示例》单独验证剧情与素材复用、两端独立入口、存档和安全区，记录真实可复用范围。先完成本地验证，再按授权安排真机和平台操作。

*证据范围*　指向提交哈希的链接均按该提交重新读取过并比对内容。其余链接指向分支，后续可能变化。未安装、运行或验证第三方项目的线上发布效果。
