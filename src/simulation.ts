import { spawn } from 'node:child_process';
import { lstatSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

// Internal integration harness. Not reachable from the CLI or MCP dispatcher.
const request = z.strictObject({
  action: z.enum(['inspect', 'write']),
  directory: z.string().min(1).max(200),
  scenario: z.enum(['success', 'non-json', 'failed', 'wait']),
});
const reply = z.strictObject({ ok: z.boolean() });
const fixture = fileURLToPath(new URL('./simulation-child.js', import.meta.url));
type Outcome = 'OK' | 'INVALID_INPUT' | 'READ_ONLY' | 'INVALID_PATH' | 'TIMEOUT' |
  'CANCELLED' | 'INVALID_RECEIPT' | 'BUSINESS_FAILED' | 'PROCESS_FAILED';

function resolveDirectory(root: string, directory: string) {
  if (!path.isAbsolute(root) || /^[\\/]{2}/.test(root)) return;
  const base = realpathSync.native(root);
  let cwd = base;
  for (const part of directory.split(/[\\/]/)) {
    if (!/^[\p{L}\p{N}_ -]+$/u.test(part) || part !== part.trim()) return;
    cwd = path.join(cwd, part);
    const info = lstatSync(cwd);
    if (info.isSymbolicLink() || !info.isDirectory()) return;
  }
  const relative = path.relative(base, realpathSync.native(cwd));
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return;
  return cwd;
}

export async function simulate(
  root: string, input: unknown, { signal, timeoutMs = 5000 }: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<Outcome> {
  const parsed = request.safeParse(input);
  if (!parsed.success || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) return 'INVALID_INPUT';
  if (parsed.data.action !== 'inspect') return 'READ_ONLY';
  if (signal?.aborted) return 'CANCELLED';
  let cwd;
  try { cwd = resolveDirectory(root, parsed.data.directory); } catch { return 'INVALID_PATH'; }
  if (!cwd) return 'INVALID_PATH';

  return new Promise<Outcome>((resolve) => {
    const child = spawn(process.execPath, [fixture, parsed.data.scenario], {
      cwd, windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'ignore'],
      env: { ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }) },
    });
    let output = '';
    let stopped: Outcome | undefined;
    const stop = (reason: Outcome) => {
      if (stopped) return;
      stopped = reason;
      child.kill();
    };
    const abort = () => stop('CANCELLED');
    const timer = setTimeout(() => stop('TIMEOUT'), timeoutMs);
    signal?.addEventListener('abort', abort, { once: true });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      if (output.length + chunk.length > 4096) stop('INVALID_RECEIPT');
      else output += chunk;
    });
    child.on('error', () => { stopped ??= 'PROCESS_FAILED'; });
    child.once('close', code => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (stopped) return resolve(stopped);
      if (code !== 0) return resolve('PROCESS_FAILED');
      try {
        const value = reply.parse(JSON.parse(output));
        resolve(value.ok ? 'OK' : 'BUSINESS_FAILED');
      } catch {
        resolve('INVALID_RECEIPT');
      }
    });
  });
}
