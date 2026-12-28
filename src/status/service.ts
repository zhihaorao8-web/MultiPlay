import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { platforms } from '../contracts.js';
import { findTool, windowsHost, type Host } from '../installations.js';
import {
  asCode, fail, itemSchema, messages, queryKey, statusInput,
  type Code, type ReadResult, type Run, type Target,
} from './contracts.js';
import { demo } from './demo.js';
import { douyinRead } from './douyin.js';
import { checkAccess, liveRunner, loadPrivate, localAccess, type GrantReader } from './runtime.js';
import { xhsRead } from './xhs.js';

type Source = Target['source'];
type State = 'local' | 'ok' | 'empty' | 'partial' | 'blocked' | 'failed';
const failures = new Set<Code>(['INVALID_RECEIPT', 'QUERY_FAILED', 'TIMEOUT', 'CANCELLED', 'SNAPSHOT_INVALID', 'TARGET_MISMATCH']);

function result(q: Target, source: Source, state: State, data: ReadResult, asOf: string | null) {
  const range = q.scope === 'list' ? (q.platform === 'douyin' ? 'uploaded' : 'account')
    : q.scope === 'account' ? 'identity' : 'binding';
  const success = state === 'ok' || state === 'empty';
  const live = source === 'live' && success;
  const localLogin = q.source === 'live' && source === 'local' && success && q.scope === 'account' && q.platform === 'xhs';
  const listed = live && q.scope === 'list';
  const issue = (code: Code) => q.source === 'live' && data.issues.includes(code);
  const access = {
    identity: live || localLogin ? (q.accountRef === 'current' ? 'session_only' : 'matched') : 'unchecked',
    login: live ? 'verified' : localLogin ? 'local_record' : issue('NOT_LOGGED_IN') ? 'signed_out_or_expiring' : 'unchecked',
    eligibility: live && q.platform === 'douyin' ? 'enabled' : issue('NOT_ENABLED') ? 'not_enabled'
      : issue('PERMISSION_DENIED') ? 'access_denied' : 'unknown',
    permissions: {list:listed ? 'verified' : 'unchecked', upload:'unchecked', preview:'unchecked'},
    readyFor: live ? q.scope : null, authorized:false,
  };
  return {
    platform: q.platform, environment: q.environment, scope: q.scope, range, access,
    source, state, asOf, queryKey: queryKey(q),
    ...data, issues: data.issues.map(code => ({ code, next: messages[code] })),
  };
}

function stateFor(q: Target, data: ReadResult): State {
  if (data.coverage !== 'complete' || data.issues.length) return 'partial';
  return data.items.length || q.scope === 'account' ? 'ok' : 'empty';
}

// Accept only prior successful CLI live reports. Reconstruct every public field
// instead of echoing the contents of a file supplied by another session.
export function snapshot(q: Target, host: Host) {
  const report = z.object({
    schemaVersion: z.literal(1), operation: z.literal('platform_status'), requestedSource: z.literal('live'),
    results: z.array(z.object({ platform: z.enum(platforms) }).passthrough()).max(2),
  }).safeParse(loadPrivate(host, q, 'snapshot'));
  if (!report.success) fail('SNAPSHOT_INVALID');
  const candidates = report.data.results.filter(row => row.platform === q.platform);
  const check = z.object({
    source: z.literal('live'), environment: z.literal(q.environment), scope: z.literal(q.scope),
    queryKey: z.literal(queryKey(q)), asOf: z.iso.datetime(),
    state: z.enum(['ok', 'empty', 'partial']),
    coverage: z.enum(['complete', 'partial', 'unknown']),
    nextPage: z.number().int().min(1).max(51).nullable(),
    items: z.array(itemSchema).max(1000),
    issues: z.array(z.object({ code: z.enum(messagesKeys()) })).max(4),
  }).safeParse(candidates[0]);
  if (candidates.length !== 1 || !check.success || Date.parse(check.data.asOf) > Date.now()) fail('SNAPSHOT_INVALID');
  const { items, coverage, nextPage, issues, asOf, state } = check.data;
  const data = { items, coverage, nextPage, issues: issues.map(i => i.code) };
  if (stateFor(q, data) !== state ||
      (q.scope === 'bound' && items.length !== 1) ||
      (q.scope === 'account' && items.length !== 0) ||
      (q.platform === 'douyin' && q.scope === 'list' && coverage !== 'unknown')) fail('SNAPSHOT_INVALID');
  return result(q, 'snapshot', state, data, asOf);
}
function messagesKeys() { return Object.keys(messages) as [Code, ...Code[]]; }

export function checkInstallation(host: Host, q: Target) {
  const found = findTool(host, q.platform === 'xhs' ? 'redapp' : 'douyin-interact-bridge-cli');
  if (found.gaps.includes('TOOL_MISSING')) fail('TOOL_MISSING');
  if (found.gaps.includes('INSTALL_INVALID')) fail('INSTALL_INVALID');
  if (found.gaps.includes('VERSION_INCOMPATIBLE')) fail('VERSION_GATE');
  return found.tool;
}

export async function readTarget(q: Target, raw: unknown, run: Run): Promise<ReadResult> {
  const access = checkAccess(q, raw);
  return access.platform === 'douyin' ? douyinRead(q, access.account, access.binding, run)
    : xhsRead(q, access, run);
}

async function queryOne(q: Target, host: Host, signal: AbortSignal, readGrant: GrantReader) {
  let source: Source = q.source === 'live' ? 'local' : q.source;
  const noItems: ReadResult = { items: [], coverage: 'not_applicable', nextPage: null, issues: [] };
  try {
    if (q.platform === 'douyin' && (q.environment === 'beta' || q.scope === 'history')) fail('UNSUPPORTED');
    if (q.source === 'snapshot') return snapshot(q, host);
    let data: ReadResult;
    if (q.source === 'demo') {
      const sample = demo(q);
      data = await readTarget(q, sample.access, sample.run);
    } else {
      const tool = checkInstallation(host, q);
      if (q.source === 'local') return {
        ...result(q, 'local', 'local', noItems, new Date().toISOString()), tool,
      };
      const raw = readGrant(host, q);
      const transport = liveRunner(host, q, raw, signal, readGrant);
      data = await readTarget(q, raw, async args => {
        const receipt = await transport(args);
        // redapp whoami only reads local credentials. It never establishes
        // that the service has accepted a request for this account.
        if (args[0] !== 'whoami') source = 'live';
        return receipt;
      });
    }
    return result(q, source, stateFor(q, data), data, new Date().toISOString());
  } catch (err) {
    const code = asCode(err);
    return result(q, source, failures.has(code) ? 'failed' : 'blocked',
      { ...noItems, coverage: 'unknown', issues: [code] }, null);
  }
}

export async function platformStatus(input: unknown, signal = new AbortController().signal, host = windowsHost(), readGrant = localAccess) {
  const q = statusInput.parse(input);
  const selected = platforms.filter(p => q.platform === 'all' || q.platform === p);
  const results = await Promise.all(selected.map(platform => queryOne({ ...q, platform }, host, signal, readGrant)));
  const status: 'ok' | 'partial' | 'error' = results.every(r => r.state === 'failed') ? 'error'
    : results.some(r => ['partial', 'failed', 'blocked'].includes(r.state)) ? 'partial' : 'ok';
  return {
    schemaVersion: 1, operation: 'platform_status', requestId: randomUUID(),
    checkedAt: new Date().toISOString(), requestedSource: q.source, status, results,
  };
}

export function describeStatus(report: Awaited<ReturnType<typeof platformStatus>>) {
  const sources = { local: '本机安装', demo: '模拟数据', live: '平台工具', snapshot: '历史快照' };
  const lines = ['MultiPlay 只读查询 · ' + report.status + ' · 请求来源 ' + report.requestedSource];
  for (const r of report.results) {
    const title = r.platform === 'xhs' ? '小红书小工具' : '抖音小站';
    lines.push([title, r.environment, r.scope, sources[r.source], r.asOf].filter(Boolean).join(' · '));
    if ('tool' in r) {
      lines.push('  ' + r.tool.id + ' · ' + (r.tool.version ?? '版本待核') + '，未查询账号或作品。');
    } else if (r.state === 'blocked' || r.state === 'failed') {
      lines.push(r.state === 'failed' ? '  查询失败' : '  查询受阻');
    } else if (r.scope === 'account' && r.source === 'snapshot') {
      lines.push('  历史账号记录，当前资格及权限需重新核验。');
    } else if (r.scope === 'account' && r.source === 'demo') {
      lines.push('  模拟账号，不代表真实登录或资格。');
    } else if (r.scope === 'account') {
      lines.push(r.platform === 'xhs' ? '  已核对本机登录记录，未验证线上权限。' : '  已核对当前会话的登录及资格，未查询作品。');
    } else {
      lines.push('  ' + (r.state === 'empty' ? '已完整查询，结果为空' : '已返回 ' + r.items.length +
        ' 条，' + (r.coverage === 'complete' ? '范围内完整' : '不保证完整')));
      for (const row of r.items) {
        lines.push('  ' + [row.ref, row.version, row.status,
          r.platform === 'douyin' ? row.submission : row.audit].filter(Boolean).join(' · '));
      }
    }
    for (const issue of r.issues) lines.push('  ' + issue.code + ' · ' + issue.next);
  }
  return lines.join('\n');
}
