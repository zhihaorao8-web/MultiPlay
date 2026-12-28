import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { regularFile, type Host } from '../installations.js';
import { fail, identifier, Problem, type Code, type Receipt, type Run, type Target } from './contracts.js';

// Only trusted, local configuration can authorize a remote read. Neither MCP
// nor a CLI flag may set these fields. Never accept a path from a request.
export function loadPrivate(host: Host, q: Target, kind: 'access' | 'snapshot'): unknown {
  const invalid = kind === 'access' ? 'AUTHORIZATION_REQUIRED' : 'SNAPSHOT_INVALID';
  const missing = kind === 'access' ? 'AUTHORIZATION_REQUIRED' : 'SNAPSHOT_MISSING';
  if (!host.local || !q.accountRef) fail(missing);
  const filename = [q.platform, q.environment, q.accountRef, q.scope, q.bindingRef, kind, 'json']
    .filter(Boolean).join('.');
  try {
    const file = regularFile(host.local, 'MultiPlay', filename);
    if (!file) fail(missing);
    if (file.info.size > (kind === 'access' ? 8192 : 512 * 1024)) fail(invalid);
    return JSON.parse(readFileSync(file.full, 'utf8').replace(/^\uFEFF/, ''));
  } catch (err) {
    if (err instanceof Problem) throw err;
    fail(invalid);
  }
}

const base = z.strictObject({
  account: identifier,
  binding: identifier.optional(),
  expiresAt: z.iso.datetime({ offset: true }),
});
const accessSchema = z.discriminatedUnion('platform', [
  base.extend({ platform: z.literal('douyin'), allowAutoUpdate: z.boolean() }),
  base.extend({
    platform: z.literal('xhs'), allowTelemetry: z.boolean(),
    source: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/),
    gate: z.string().max(2048),
  }),
]);

export function checkAccess(q: Target|ConfigTarget, raw: unknown) {
  const parsed = accessSchema.safeParse(raw);
  if (!parsed.success || parsed.data.platform !== q.platform ||
      Boolean(parsed.data.binding) !== Boolean(q.bindingRef) ||
      Date.parse(parsed.data.expiresAt) <= Date.now()) fail('AUTHORIZATION_REQUIRED');
  const grant = parsed.data;
  if (grant.platform === 'douyin') {
    if (!grant.allowAutoUpdate) fail('UPDATE_CONSENT_REQUIRED');
  } else {
    if (!grant.allowTelemetry) fail('TELEMETRY_CONSENT_REQUIRED');
  }
  return grant;
}

export function execute(executable: string, args: readonly string[], cwd: string, signal: AbortSignal): Promise<Receipt> {
  if (signal.aborted) fail('CANCELLED');
  const env: NodeJS.ProcessEnv = {};
  for (const key of ['SystemRoot', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'TEMP', 'TMP']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      cwd, env, windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '', stderr = '';
    let stopped: Code | undefined;
    const stop = (code: Code) => {
      if (stopped) return;
      stopped = code;
      child.kill();
    };
    const cancel = () => stop('CANCELLED');
    const timer = setTimeout(() => stop('TIMEOUT'), 35_000);
    signal.addEventListener('abort', cancel, { once: true });
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8');
      stream.on('data', (chunk: string) => {
        if (stopped) return;
        if (stdout.length + stderr.length + chunk.length > 1024 * 1024) return stop('INVALID_RECEIPT');
        if (stream === child.stdout) stdout += chunk;
        else stderr += chunk;
        if (/(?:^|\n)\s*PROMPT:/.test(stream === child.stdout ? stdout : stderr)) stop('INTERACTION_REQUIRED');
      });
      stream.on('error', () => stop('QUERY_FAILED'));
    }
    child.once('error', () => { stopped ??= 'QUERY_FAILED'; });
    child.once('close', exit => {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      if (stopped) reject(new Problem(stopped));
      else resolve({ exit: exit ?? -1, stdout, stderr });
    });
  });
}

// Check the entire final argv at the process boundary, independently of the
// adapters. In particular, a list grant cannot be reused for a detail request.
// Only the internal release review can request config. It is not a platform_status
// scope and is never granted by a list or account authorization.
type ConfigTarget = Omit<Target,'scope'|'platform'> & {scope:'config';platform:'xhs'};
export function permits(q: Target|ConfigTarget, grant: ReturnType<typeof checkAccess>, args: readonly string[]) {
  const match = (...expected: string[]) =>
    args.length === expected.length && expected.every((s, i) => args[i] === s);
  if (q.platform !== grant.platform) return false;
  if (grant.platform === 'douyin') {
    if (q.environment !== 'prod' || q.scope === 'history') return false;
    return match('version', '--json') || match('--help-json') ||
      match('auth', 'status', '--require-access', '--json') ||
      (q.scope === 'list' && match('list', '--json')) ||
      (q.scope === 'bound' && !!grant.binding && match('status', '--task', grant.binding, '--json'));
  }
  const tail = q.environment === 'beta' ? ['--env', 'beta', '--agent'] : ['--agent'];
  if (match('whoami', ...tail)) return true;
  if (q.scope === 'config') return match('config','--source',grant.source,...tail);
  if (q.scope === 'list') {
    const page = args[4];
    return !!page && /^([1-9]|[1-4]\d|50)$/.test(page) &&
      match('list', '--source', grant.source, '--page-num', page, '--page-size', '20', ...tail);
  }
  return (q.scope === 'bound' || q.scope === 'history') && !!grant.binding &&
    match(q.scope === 'bound' ? 'status' : 'history', '--source', grant.source, '--app-id', grant.binding, ...tail);
}

export type GrantReader = (host: Host, q: Target) => unknown;
export const localAccess: GrantReader = (host, q) => loadPrivate(host, q, 'access');

export function liveRunner(host: Host, q: Target, raw: unknown, signal: AbortSignal, readGrant: GrantReader): Run {
  return scopedRunner(host,q,raw,signal,()=>readGrant(host,q));
}

export function configRunner(host:Host,q:ConfigTarget,raw:unknown,signal:AbortSignal,readGrant:()=>unknown):Run {
  if (q.scope!=='config' || q.platform!=='xhs' || q.bindingRef) fail('AUTHORIZATION_REQUIRED');
  return scopedRunner(host,q,raw,signal,readGrant);
}

function scopedRunner(host:Host,q:Target|ConfigTarget,raw:unknown,signal:AbortSignal,readGrant:()=>unknown):Run {
  if (!host.local || process.platform !== 'win32') fail('UNSUPPORTED');
  const local = host.local;
  const deadline = Date.now() + 120_000;
  return async args => {
    if (signal.aborted) fail('CANCELLED');
    if (Date.now() >= deadline) fail('TIMEOUT');
    const current = readGrant();
    if (!permits(q, checkAccess(q, current), args)) fail('AUTHORIZATION_REQUIRED');
    if (JSON.stringify(raw) !== JSON.stringify(current)) fail('AUTHORIZATION_REQUIRED');
    if (q.platform === 'douyin') {
      const exe = regularFile(local, 'Programs', 'douyin-interact-bridge-cli', 'douyin-interact-bridge-cli.exe');
      if (!exe) fail('TOOL_MISSING');
      return execute(exe.full, args, path.dirname(exe.full), signal);
    }
    if (process.env.SKILLHUB_UPLOAD_HOME || process.env.SKILLHUB_UPLOAD_API_BASE) fail('IDENTITY_UNVERIFIED');
    const file = regularFile(local, 'redapp-cli/npm/node_modules/redskillhub-upload/cli/redapp/index.mjs');
    if (!file) fail('TOOL_MISSING');
    if (!host.profile || Number(process.versions.node.split('.')[0]) < 26) fail('UNSUPPORTED');
    const loginFile = path.join(host.profile, '.skillhub-upload', q.environment === 'beta' ? 'beta' : '', 'credentials.json');
    const packageDir = path.resolve(path.dirname(file.full), '../..');
    const permissions = ['--permission', '--allow-fs-read=' + packageDir, '--allow-fs-read=' + loginFile];
    if (args[0] !== 'whoami') permissions.push('--allow-net');
    return execute(process.execPath, [...permissions, file.full, ...args], path.dirname(file.full), signal);
  };
}
