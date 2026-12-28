import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { mkdirSync, mkdtempSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { simulate } from '../dist/simulation.js';

const dir = '中文 工程';
const sandbox = mkdtempSync(path.join(tmpdir(), 'multiplay test '));
after(() => rmSync(sandbox, { recursive: true, force: true }));
const root = path.join(sandbox, 'workspace');
mkdirSync(root);
mkdirSync(path.join(root, dir));
const input = { action: 'inspect', directory: dir, scenario: 'success' };

test('only the fixed simulated command can run, with separate stdout and stderr', async () => {
  assert.equal(await simulate(root, input), 'OK');
  for (const extra of [{ command: 'node' }, { args: [] }, { scenario: '--help' }, { action: 'unknown' }]) {
    assert.equal(await simulate(root, { ...input, ...extra }), 'INVALID_INPUT');
  }
  assert.equal(await simulate(root, { ...input, action: 'write' }), 'READ_ONLY');
});

test('reject absolute, escaping, missing and junction paths', async () => {
  const outside = path.join(sandbox, 'outside');
  mkdirSync(outside);
  symlinkSync(outside, path.join(root, 'link'), 'junction');
  for (const directory of ['..', '../escape', 'missing', 'link', dir + '/..', root, 'Z:\\outside', 'a&b']) {
    assert.equal(await simulate(root, { ...input, directory }), 'INVALID_PATH');
  }
});

test('non-JSON and business failure with exit 0 are distinct', async () => {
  assert.equal(await simulate(root, { ...input, scenario: 'non-json' }), 'INVALID_RECEIPT');
  assert.equal(await simulate(root, { ...input, scenario: 'failed' }), 'BUSINESS_FAILED');
});

test('timeout and cancellation wait for child closure', async () => {
  const waiting = { ...input, scenario: 'wait' };
  assert.equal(await simulate(root, waiting, { timeoutMs: 120 }), 'TIMEOUT');
  const ac = new AbortController();
  const task = simulate(root, waiting, { signal: ac.signal });
  setTimeout(() => ac.abort(), 120);
  assert.equal(await task, 'CANCELLED');
  assert.equal(await simulate(root, waiting, { signal: ac.signal }), 'CANCELLED');
});
