---
name: multiplay-reader
description: 在 MultiPlay 独立副本中开发或复核抖音小站和小红书小工具的双端互动阅读样本，适用于共享对白、剧情分支、画面、平台入口、存档和能力降级回归。
---

## 开始前

先确定作品 ID、改动范围、目标和验收方式。查 `project_status` 核对登记和源码差异。用户只要求检查时不改剧情。保留原工程，只在指定副本操作。若同名、基线变化或用户未指定要改哪段，先澄清影响改动的部分。上传、预览、打开发布页分别核对授权。最终送审或投稿由用户本人在官方页面完成。

使用 `dev_requirements` 指定 scope=reader 或 `node dist/cli.js requirements --scope reader --json` 取得分端规范快照。对比 `platform_inspect`、本机 SDK、Skill 版本与实际文档修订。快照只供定位。按项目约定保留官方 Skill，不改写、不自动升级，版本不合时指出影响的动作。

## 官方规范召回

- 抖音小站读取本机 `douyin-interact-bridge-skill/SKILL.md` 及 `VERSION`，按任务读 references 下的 container.md、dy.md、sdk.md 和工程类型声明。核对 Feed、详情入口、生命周期、避让区和云存档。启动 CLI 可能自动更新，本地剧情检查不启动它。
- 小红书先读取项目 minitool-cli 和 minitool-h5-builder。核对锁定的来源、环境和版本后，在对应 Skill 项目执行 `redminitool skill check --skill minitool-cli minitool-h5-builder --json`。若任务涉及创作发布，重新确定组合和宿主底栏归属，阅读样本不添加发布功能。
- 每次开发先执行 `redminitool docs topics --json` 并阅读当次目录。按实际环境和返回的键用 `redminitool docs get <相关专题ID...> --json` 召回改写、脚本兼容、资源、首屏和涉及的 API。核对版本、调用条件、返回值及失败表现。记录环境、命令、Skill 版本、目录和正文修订。无法读取时标注未复核的能力，不推定最新。无需为查公开规范运行 redapp。

## 开发与验收

在 MultiPlay 仓库根目录按 docs/phase-4.md 准备副本。只在 `.local/phase4/shared` 改共享内容，通用接口在 `samples/reader`，平台特有逻辑只进对应子目录。`prepare` 会刷新两端开发目录。`probe` 只供原基线的临时对白回归。

用同一序列分别实测首个选择、试读停顿、进入详情、回看、重选、重读、存档恢复和失败降级。核对静态首屏、字体和点击区。对照原版逐节点核对结局。报告真实改动、复用范围、分端成本、未测设备和阻塞项。不要把浏览器模拟结果用作上传或发布依据。

## 本地候选包

按 docs/phase-5.md 使用 `project_build`、`project_check`、`project_preview`。仅处理 reader-demo 独立副本。先确认平台工具副作用的授权，遇到重新登录、升级或扫码要求按本次范围停止。区分台账摘要与构建快照摘要。保存 runId、sourceDigest 和各端 artifactDigest，检查与预览指定同一批次。遇单端失败分别报告，禁止替换为旧包。抖音保留官方转换输出，小红书模拟器只读取已校验 ZIP 解压件。原作变化时保留原状，说明本次候选适用的已审基线。
