import { z } from 'zod';

export const platforms = ['douyin', 'xhs'] as const;
export type Platform = (typeof platforms)[number];
export const inspectInput = z.strictObject({
  targets: z.array(z.enum(platforms)).min(1).max(32).optional(),
});

export const invalidInput = '可选参数 targets 只允许 douyin 和 xhs，指定时须提供 1 至 32 项。';

export type ToolId = 'douyin-interact-bridge-cli' | 'redminitool' | 'redapp';
export interface Tool {
  id: ToolId;
  location: 'path' | 'configured' | 'missing' | 'unknown';
  version: string | null;
  evidence: 'file' | 'manifest' | 'none';
  skillVersion?: string;
}

export const issues = {
  TOOL_MISSING: '在已知安装位置未找到工具，请核对本机安装。',
  INSTALL_INVALID: '安装清单、启动文件或路径异常，请核对安装来源。',
  VERSION_INCOMPATIBLE: '该版本不在已核对的范围内，请复核其命令协议。',
  VERSION_UNKNOWN: '未核实 CLI 版本，Skill 版本不能代替 CLI 版本。',
  STALE_RECORD: 'Skill 记录早于程序文件，请重新核对版本。',
  AUTO_UPDATE_RISK: '启动抖音工具可能自动更新，本次未运行。',
  TELEMETRY_RISK: '帮助命令也可能读取登录信息和上报，本次未运行。',
  AUTH_NOT_CHECKED: '未检查登录、账号权限或线上作品。',
} as const;

export type IssueCode = keyof typeof issues;
export interface Result {
  guide: string;
  platform: Platform;
  tools: Tool[];
  capabilities: {
    action: 'list' | 'requirements' | 'check' | 'preview' | 'upload' | 'submit';
    tool: ToolId;
    support: 'documented' | 'unknown' | 'unsupported';
    scope: 'account' | 'uploaded' | 'project' | 'docs';
    coverage: 'unknown' | 'not_applicable';
    execution: 'blocked';
  }[];
  issues: { tool?: ToolId; code: IssueCode; next: string }[];
}

export interface Report {
  schemaVersion: 1;
  operation: 'platform_inspect';
  requestId: string;
  checkedAt: string;
  status: 'ok' | 'partial' | 'error';
  results: Result[];
}
