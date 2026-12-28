import { z } from 'zod';
import { complete, fail, id, item, json, type Receipt, type Run, type Target, type ReadResult } from './contracts.js';

function decode(receipt: Receipt) {
  const { exit, stdout } = receipt;
  if (exit === 4) fail('NOT_LOGGED_IN');
  if (exit === 7) fail('INTERACTION_REQUIRED');
  if (exit === 3) fail('VERSION_GATE');
  if (exit === 2) fail('UNSUPPORTED');
  if (exit !== 0 && !stdout.trim()) fail('QUERY_FAILED');
  const result = json(stdout);
  if (result.logged_in === false) fail('NOT_LOGGED_IN');
  if ([result.status_code, result.code].some(code => code === '40380' || code === 40380)) fail('NOT_ENABLED');
  if (result.access_granted === false) fail('PERMISSION_DENIED');
  if (exit !== 0 || result.ok === false || result.error || result.success === false ||
      (Array.isArray(result.errors) && result.errors.length > 0)) fail('QUERY_FAILED');
  return result;
}

function taskItem(q: Target, raw: unknown, expected?: string) {
  const parsed = z.object({
    task_id: z.unknown(), version: z.unknown(), stage_text: z.string().optional(),
    publish_status_text: z.string().optional(),
  }).safeParse(raw);
  if (!parsed.success) fail('INVALID_RECEIPT');
  const task = parsed.data;
  const key = id(task.task_id);
  if (expected && key !== expected) fail('TARGET_MISMATCH');
  const row = item(q, key, task.version);
  row.status = z.enum(['待上传', '已上传，等待处理', '处理中', '处理成功', '处理失败'])
    .safeParse(task.stage_text).data ?? '未知';
  row.submission = z.enum(['未投稿', '待提交', '已投稿']).safeParse(task.publish_status_text).data ?? '未知';
  return row;
}

export async function douyinRead(q: Target, account: string, binding: string | undefined, run: Run): Promise<ReadResult> {
  if (q.environment !== 'prod' || q.scope === 'history') fail('UNSUPPORTED');
  const version = decode(await run(['version', '--json']));
  if (version.version !== '1.3.1' || version.channel !== 'release') fail('VERSION_GATE');
  const help = decode(await run(['--help-json']));
  if (help.version !== version.version || !Array.isArray(help.commands)) fail('VERSION_GATE');
  const commands = new Map<string, string[]>();
  for (const c of help.commands) {
    if (c?.implemented !== true || c.writes !== false || !Array.isArray(c.path)) continue;
    commands.set(c.path.join(' '), Array.isArray(c.flags) ? c.flags.map((f: { name?: string }) => f?.name) : []);
  }
  const op = q.scope === 'bound' ? 'status' : q.scope;
  if (!commands.get('auth status')?.includes('--require-access') ||
      (op !== 'account' && !commands.has(op)) ||
      (op === 'status' && !commands.get(op)?.includes('--task'))) fail('UNSUPPORTED');

  const auth = decode(await run(['auth', 'status', '--require-access', '--json']));
  if (auth.logged_in !== true || auth.access_granted !== true) fail('INVALID_RECEIPT');
  // 1.3.1 exposes eligibility but no stable subject. Only the explicit
  // current-session alias can use that weaker evidence.
  const identity = auth.user_id ?? auth.open_id;
  const current = q.accountRef === 'current' && account === 'current';
  if (!current && ((typeof identity !== 'string' && !Number.isSafeInteger(identity)) ||
      String(identity) !== account)) fail('IDENTITY_UNVERIFIED');
  if (op === 'account') return complete();
  if (op === 'status') {
    const target = id(binding);
    const data = decode(await run(['status', '--task', target, '--json']));
    if (!data.task || typeof data.task !== 'object' || Array.isArray(data.task)) fail('INVALID_RECEIPT');
    if (data.task_id !== undefined && id(data.task_id) !== target) fail('TARGET_MISMATCH');
    const task = { task_id: data.task_id, version: data.version, publish_status_text: data.publish_status_text, ...data.task };
    return complete([taskItem(q, task, target)]);
  }
  const data = decode(await run(['list', '--json']));
  if (!Array.isArray(data.tasks)) fail('INVALID_RECEIPT');
  const items = data.tasks.map(t => taskItem(q, t));
  return {
    items: [...new Map(items.map(t => [t.ref, t])).values()],
    coverage: 'unknown', nextPage: null, issues: ['COVERAGE_UNKNOWN'],
  };
}
