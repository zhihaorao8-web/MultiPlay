import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Platform } from '../contracts.js';

const alias = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/);
export const statusInput = z.strictObject({
  platform: z.enum(['all', 'douyin', 'xhs']).default('all'),
  environment: z.enum(['prod', 'beta']).default('prod'),
  source: z.enum(['local', 'snapshot', 'live', 'demo']).default('local'),
  scope: z.enum(['account', 'list', 'bound', 'history']).default('list'),
  accountRef: alias.optional(),
  bindingRef: alias.optional(),
}).refine(q => (q.scope === 'bound' || q.scope === 'history') === !!q.bindingRef)
  .refine(q => q.source === 'local' || q.source === 'demo' || !!q.accountRef);
export type Query = z.infer<typeof statusInput>;
export type Target = Query & { platform: Platform };

export const messages = {
  TOOL_MISSING: '未找到管理工具。开发文档工具不能代替管理工具。',
  INSTALL_INVALID: '安装文件异常或位置不可信。',
  UNSUPPORTED: '当前平台或版本不支持该环境或范围。',
  AUTHORIZATION_REQUIRED: '缺少本机针对本次范围的有效授权，未启动平台工具。',
  UPDATE_CONSENT_REQUIRED: '启动抖音工具可能自动更新，需先确认。',
  TELEMETRY_CONSENT_REQUIRED: 'redapp 可能记录与上报命令事件，需先确认。',
  VERSION_GATE: '工具版本、环境或命令协议未通过核对。',
  NOT_LOGGED_IN: '未登录或凭证已临近过期，未继续查询。',
  NOT_ENABLED: '平台提示尚未开通抖音小站。本人按官方邀请码指引申请，已申请则等待通知后复查。',
  PERMISSION_DENIED: '缺少平台资格或访问权限。',
  INTERACTION_REQUIRED: '需要用户交互，已停止，未继续登录。',
  IDENTITY_UNVERIFIED: '无法核实当前账号或账号已变化，停止查询。',
  TARGET_MISMATCH: '返回的对象与指定绑定不一致。',
  INVALID_RECEIPT: '回执不完整或格式异常。',
  QUERY_FAILED: '平台查询失败。',
  TIMEOUT: '平台命令超时。',
  CANCELLED: '已取消查询。',
  PAGE_INCOMPLETE: '分页重复、总数变化或超出上限，仅保留已核实的条目。',
  COVERAGE_UNKNOWN: '只展示已返回的上传记录，无法确认是否完整。',
  SNAPSHOT_MISSING: '没有对应范围的本机快照。',
  SNAPSHOT_INVALID: '快照来源、范围、时间或格式不匹配。',
} as const;
export type Code = keyof typeof messages;
export class Problem extends Error {
  constructor(readonly code: Code) { super(code); }
}
export function fail(code: Code): never { throw new Problem(code); }
export function asCode(error: unknown): Code {
  return error instanceof Problem ? error.code : 'QUERY_FAILED';
}

export const identifier = z.union([
  z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/),
  z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).transform(String),
]);
export function id(value: unknown) {
  const parsed = identifier.safeParse(value);
  if (!parsed.success) fail('INVALID_RECEIPT');
  return parsed.data;
}

export function digest(...values: string[]) {
  return createHash('sha256').update(JSON.stringify(values)).digest('hex').slice(0, 24);
}

export function queryKey(q: Target) {
  return digest(q.platform, q.environment, q.accountRef ?? '', q.scope, q.bindingRef ?? '');
}

export const itemSchema = z.strictObject({
  ref: z.string().regex(/^[a-f0-9]{24}$/),
  version: z.string().regex(/^\d{1,8}(\.\d{1,8}){0,3}$/).nullable(),
  status: z.enum(['待上传', '已上传，等待处理', '处理中', '处理成功', '处理失败',
    '未发布', '审核中', '已发布', '未通过', '已下架', '未知']),
  submission: z.enum(['未投稿', '待提交', '已投稿', '未知']),
  audit: z.enum(['历史版本', '审核中', '审核通过', '审核驳回', '创作者撤回', '未知']),
});
export type Item = z.infer<typeof itemSchema>;
export function item(q: Target, remote: string, version: unknown): Item {
  const value = typeof version === 'string' || typeof version === 'number' ? String(version) : '';
  return {
    ref: digest(q.platform, q.environment, q.accountRef ?? '', remote),
    version: /^\d{1,8}(\.\d{1,8}){0,3}$/.test(value) ? value : null,
    status: '未知', submission: '未知', audit: '未知',
  };
}

export interface ReadResult {
  items: Item[];
  coverage: 'complete' | 'partial' | 'unknown' | 'not_applicable';
  nextPage: number | null;
  issues: Code[];
}
export const complete = (items: Item[] = []): ReadResult =>
  ({ items, coverage: 'complete', nextPage: null, issues: [] });

export type Receipt = { exit: number; stdout: string; stderr: string };
export type Run = (args: readonly string[]) => Promise<Receipt>;
export function json(text: string) {
  try {
    const obj = JSON.parse(text);
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) return obj as Record<string, unknown>;
  } catch { /* Do not propagate raw parsing errors. */ }
  return fail('INVALID_RECEIPT');
}

export function event(receipt: Receipt, prefix: string) {
  const lines = [receipt.stdout, receipt.stderr].join('\n').split(/\r?\n/).map(s => s.trim());
  if (lines.some(s => s.startsWith('PROMPT:'))) fail('INTERACTION_REQUIRED');
  const matches = lines.filter(s => s.startsWith(prefix + ':'));
  if (matches.length !== 1) fail('INVALID_RECEIPT');
  return json(matches[0]!.slice(prefix.length + 1));
}
