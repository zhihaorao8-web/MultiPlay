import { z } from 'zod';
import { asCode, complete, event, fail, id, item, type Item, type ReadResult, type Receipt, type Run, type Target } from './contracts.js';

export function checkGate(line: string, environment: Target['environment']) {
  let info;
  try { info = event({ exit: 0, stdout: line, stderr: '' }, 'CLI_VERSION_JSON'); }
  catch { fail('VERSION_GATE'); }
  const schema = z.object({
    status: z.enum(['current', 'installed', 'updated']), version: z.literal('1.0.7'),
    command: z.literal('redapp'), env: z.literal(environment),
    tag: environment === 'prod' ? z.literal('latest') : z.enum(['latest', 'beta']),
  });
  if (!schema.safeParse(info).success) fail('VERSION_GATE');
}

function decode(r: Receipt, command: string) {
  const obj = event(r, 'RESULT_JSON');
  if (obj.status === 'error') {
    if (obj.code === 'NEED_LOGIN' || (obj.code === 'AUTH_REQUIRED' && /^HTTP 401\b/.test(String(obj.message)))) {
      fail('NOT_LOGGED_IN');
    }
    if (obj.code === 'AUTH_REQUIRED' || obj.code === 'PERMISSION_DENIED') fail('PERMISSION_DENIED');
    if (obj.code === 'INVALID_ARGS') fail('UNSUPPORTED');
    fail('QUERY_FAILED');
  }
  if (r.exit !== 0 || obj.success === false) fail('QUERY_FAILED');
  if (obj.status !== 'ok' || obj.command !== command) fail('INVALID_RECEIPT');
  const payload = command === 'whoami' ? obj.credentials : obj.data;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) fail('INVALID_RECEIPT');
  return payload as Record<string, unknown>;
}

const states = ['未发布', '审核中', '已发布', '未通过', '已下架'] as const;
const audits = ['历史版本', '未知', '审核中', '审核通过', '审核驳回', '创作者撤回'] as const;
function appItem(q: Target, raw: unknown, expected?: string) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('INVALID_RECEIPT');
  const app = raw as Record<string, unknown>;
  const remote = id(app.appId ?? (q.scope === 'history' ? expected : undefined));
  if (expected && expected !== remote) fail('TARGET_MISMATCH');
  const row = item(q, remote, app.version);
  if (typeof app.status === 'number') row.status = states[app.status] ?? '未知';
  if (typeof app.auditStatus === 'number') row.audit = audits[app.auditStatus + 1] ?? '未知';
  return { remote, row };
}

export interface XhsAccess {
  account: string;
  source: string;
  binding?: string | undefined;
  gate: string;
}

// Compare titles in memory only. Even a unique title does not authorize a binding.
export async function reviewXhs(q:Target,access:XhsAccess,runList:Run,runConfig:Run,title:string) {
  if (q.platform!=='xhs' || q.scope!=='list' || q.bindingRef || access.binding || !title.trim()) fail('AUTHORIZATION_REQUIRED');
  const {read}=session(q,access,runList);
  const names=new Map<string,string>();
  const normalize=(s:string)=>s.normalize('NFKC').replace(/[\s《》]/gu,'').toLowerCase();
  const expected=normalize(title);
  if (!expected) fail('TARGET_MISMATCH');
  const records=await list(q,read,(raw,remote)=>{
    const app=raw as Record<string,unknown>;
    const name=app.appName??app.name;
    if (typeof name!=='string' || !normalize(name)) fail('INVALID_RECEIPT');
    const value=normalize(name);
    const ref=item(q,remote,null).ref;
    if (names.has(ref) && names.get(ref)!==value) fail('PAGE_INCOMPLETE');
    names.set(ref,value);
  });
  if (records.coverage!=='complete') fail(records.issues[0]??'PAGE_INCOMPLETE');
  const matches=records.items.filter(row=>names.get(row.ref)===expected);
  const config=await read('config',[],runConfig);
  function options(value:unknown) {
    if (!Array.isArray(value) || value.length>256) fail('INVALID_RECEIPT');
    return value.map(raw=>{
      const parsed=z.object({code:z.union([z.string(),z.number().int()])}).safeParse(raw);
      if (!parsed.success) fail('INVALID_RECEIPT');
      const code=String(parsed.data.code);
      if (!/^[a-zA-Z0-9_.-]{1,48}$/.test(code)) fail('INVALID_RECEIPT');
      const label=raw.name??raw.label??raw.title;
      return {code,label:typeof label==='string' && /^[\p{Script=Han}A-Za-z0-9、/（）· &-]{1,32}$/u.test(label)?label:null};
    });
  }
  const rules=config.configs as Record<string,unknown>|undefined;
  const allowed=(v:unknown)=>v==='true'?true:v==='false'?false:null;
  return {platform:'xhs',environment:q.environment,asOf:new Date().toISOString(),
    identity:'consistent',coverage:records.coverage,total:records.items.length,matches,
    categories:options(config.categories),authorizations:options(config.authorizations),
    advanced:config.advancedAbilityOptions===undefined?null:options(config.advancedAbilityOptions),
    paid:allowed(rules?.canSetPaid),reward:allowed(rules?.canSetReward)};
}

export function session(q:Target,access:XhsAccess,run:Run) {
  checkGate(access.gate, q.environment);
  const common = q.environment === 'beta' ? ['--env', 'beta', '--agent'] : ['--agent'];
  let subject: string | undefined = q.accountRef === 'current' && access.account === 'current'
    ? undefined : access.account;
  async function identity() {
    const info = decode(await run(['whoami', ...common]), 'whoami');
    if (info.loggedIn === false) fail('NOT_LOGGED_IN');
    if (info.loggedIn !== true || typeof info.openId !== 'string' || !info.openId ||
        (subject !== undefined && info.openId !== subject)) {
      fail('IDENTITY_UNVERIFIED');
    }
    subject ??= info.openId;
    // The installed CLI starts login within its five-minute refresh window.
    const expiry = typeof info.expireTimeMs === 'string' && /^\d{13}$/.test(info.expireTimeMs)
      ? Number(info.expireTimeMs) : info.expireTimeMs;
    if (typeof expiry !== 'number' || !Number.isSafeInteger(expiry) || expiry <= Date.now() + 360_000) {
      fail('NOT_LOGGED_IN');
    }
  }
  async function read(command: 'list' | 'status' | 'history' | 'config', args: string[], send:Run=run) {
    await identity();
    const data = decode(await send([command, '--source', access.source, ...args, ...common]), command);
    await identity();
    return data;
  }
  return {identity,read};
}

export async function xhsRead(q: Target, access: XhsAccess, run: Run): Promise<ReadResult> {
  const {identity,read}=session(q,access,run);
  if (q.scope === 'account') {
    await identity();
    return complete();
  }
  if (q.scope !== 'list') {
    const target = id(access.binding);
    const history = q.scope === 'history';
    const data = await read(history ? 'history' : 'status', ['--app-id', target]);
    if (data.appId !== undefined && id(data.appId) !== target) fail('TARGET_MISMATCH');
    if (!history) return complete([appItem(q, data, target).row]);
    if (!Array.isArray(data.versions)) fail('INVALID_RECEIPT');
    return complete(data.versions.map(v => appItem(q, v, target).row));
  }

  return list(q,read);
}

export async function list(q:Target,read:ReturnType<typeof session>['read'],
    observe?:(app:unknown,remote:string)=>void):Promise<ReadResult> {
  const items = new Map<string, Item>();
  let total: number | undefined;
  let page = 1;
  try {
    for (; page <= 50; page++) {
      const data = await read('list', ['--page-num', String(page), '--page-size', '20']);
      if (!Array.isArray(data.apps) || data.apps.length > 20 ||
          typeof data.total !== 'number' || !Number.isSafeInteger(data.total) || data.total < 0) fail('INVALID_RECEIPT');
      total ??= data.total;
      if (total !== data.total) fail('PAGE_INCOMPLETE');
      const previous = items.size;
      // Validate the entire page before merging. Never mix in a malformed page.
      const rows = data.apps.map(app => appItem(q, app));
      const distinct = new Set([...items.keys(), ...rows.map(r => r.remote)]);
      if (distinct.size > total) fail('PAGE_INCOMPLETE');
      for (const [index,{remote,row}] of rows.entries()) {
        observe?.(data.apps[index],remote);
        items.set(remote,row);
      }
      if (items.size === total) return complete([...items.values()]);
      if (items.size === previous) fail('PAGE_INCOMPLETE');
    }
    fail('PAGE_INCOMPLETE');
  } catch (error) {
    const issue = asCode(error);
    if (issue === 'IDENTITY_UNVERIFIED' || (!items.size && issue !== 'PAGE_INCOMPLETE')) throw error;
    return {
      items: [...items.values()], coverage: 'partial', nextPage: page,
      issues: [issue],
    };
  }
}
