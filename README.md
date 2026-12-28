![MultiPlay · 一份业务逻辑，双端独立体验](docs/multiplay.svg)

<p align="center"><a href="#一句话部署"><b>一句话部署</b></a>　·　<a href="docs/quick-start.md">快速开始</a>　·　<a href="skills/multiplay/start.md">平台资格</a>　·　<a href="docs/local-install.md">安装指南</a>　·　<a href="skills/multiplay/SKILL.md">AI 操作指南</a></p>

**MultiPlay** 让你用自然语言和 AI 一起开发抖音小站互动内容与小红书小工具。你描述想法，AI 维护共享逻辑，分别处理两端的界面、构建和验收。可以先在本机看效果，再决定是否上传。

## 一句话部署

在 **Windows** 上，点击下方代码框右上角的复制按钮，把整段话发给能操作本机的 AI 编程助手。无需自己敲命令，也无需先申请平台资格。

```text
请在我的 Windows 电脑上部署 https://github.com/zhihaorao8-web/MultiPlay，
先检查环境并复用已有工具，经我同意后在独立目录获取源码、安装依赖并构建，
按 README 和 docs/local-install.md 的「跨客户端」说明为当前助手接入 MCP 和三项 Skill，
验证工具可用后帮我打开 samples/travel-list/index.html，不覆盖旧配置，不登录平台、不上传、不发布。
```

**怎样知道部署成功？** 让助手列出已发现的 `project_list`、`project_build` 和 `platform_recover`，再在清单里添加一把雨伞，刷新后检查它是否还在。

仓库公开可读，获取源码无需 GitHub 令牌。也可以[下载源码 ZIP](https://github.com/zhihaorao8-web/MultiPlay/archive/refs/heads/main.zip)，解压后让助手使用本地目录。已有安装包请用[安装包专用提示词](docs/quick-start.md)。

## 第一次做双端作品

把下面这段话发给能读取本仓库的 AI 助手。还没装工具、没有平台资格也可以开始。

> 我想做一个可勾选物品的清单，同时适配抖音和小红书。我没有开发经验，请先看 skills/multiplay/start.md，告诉我从哪里申请、现在能做什么。先给我看本地效果，不安装、不登录、不上传。

| 你的起点 | 从这里开始 |
| --- | --- |
| 不知道申请入口 | [查看双端资格与申请指引](skills/multiplay/start.md) |
| 有自己的网页或作品 | 让助手先复制工程，在副本上修改 |
| 想先看一个例子 | [下载仓库后打开清单模板](templates/packing-list/index.html)，或阅读[双端示例源码](samples/travel-canvas-v2) |
| 想换 AI 客户端继续 | [配置本机 CLI 与 MCP](docs/local-install.md)，再让助手读取项目进度 |

## 两个平台如何适配

同一份业务逻辑可以配合不同的输入方式。比如添加物品时，两端共用去重规则，界面则按平台能力分别设计。

| | 抖音小站 | 小红书小工具 |
| --- | --- | --- |
| 添加物品 | Canvas 分类点选、快捷添加 | H5 自定义输入、快捷添加 |
| 本机验证 | 条件满足后检查和打包 | 本地试打包与预览 |
| 手机验收 | Android 和 iOS 分开记录 | Android 和 iOS 分开记录 |

本地预览无法替代真机验收。无法保证使用已核对的原包时，抖音目录上传保持关闭。

## 换一个窗口，接着做

可以直接把这些话发给接入 MultiPlay 的助手。使用同一台电脑上的同一份台账即可，不用记任务编号。

| 想做什么 | 可以这样说 |
| --- | --- |
| 找回进度 | 帮我找回上次的项目。两端分别做到哪一步了？只查本机，不重新上传。 |
| 反馈手机问题 | 抖音安卓版有个按钮点不到。请记录这个问题，保留小红书的验收结果。 |
| 核对版本 | 改完后请告诉我哪份包变了，哪些项目需要重新测。先别打开发布页。 |

恢复时会检查本机证据。找回任务不会恢复旧授权。结果不确定时，助手会保留原任务，避免重复发送。缺少同版实传和预览记录时，手机验收保持待验。

## 正式发布由本人操作

只有你明确授权后，AI 才能请求打开对应平台的官方页面，随后停下。请亲自核对账号、作品和版本，并决定是否点击发布、投稿或送审。本人交接流程分别记录打开请求、本人看到页面和本人提交。

## 从源码运行

Windows 开发环境使用 Node.js 26、pnpm 10.34.10 和 Python 3.12。在仓库根目录执行以下命令。

```powershell
pnpm install --frozen-lockfile --ignore-scripts
pnpm run build
node dist/cli.js --help
pnpm test
```

源码功能可能领先本地安装包。请以当前客户端发现的工具为准。平台资格、登录和上传需要分别确认。
