import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/handoff.mjs', import.meta.url));
const run = (file, ...args) => spawnSync(process.execPath, [file, ...args], {
  cwd: tmpdir(), encoding:'utf8', windowsHide:true, timeout:10000,
});

function fixture(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'MultiPlay 交接 '));
  t.after(() => rmSync(root, {recursive:true, force:true}));
  mkdirSync(path.join(root, 'scripts'));
  mkdirSync(path.join(root, 'docs'));
  const entry = path.join(root, 'scripts/handoff.mjs');
  copyFileSync(script, entry);
  const write = (file, text) => writeFileSync(path.join(root, 'docs', file), text);
  write('STATUS.md', '# 阶段 7A · 待审核\n[交接](HANDOFF.md)');
  write('HANDOFF.md', '# 阶段 7A 交接\r\n## 下一批 7B\r\n');
  write('MultiPlay-development-plan-v0.1.md', [
    '### 阶段 7　联调', '| 7A | 只读 | 待核对 |', '| 7B | 上传 | 待授权 |',
    '| 7C | 不相关内容 | 停止 |', '### 阶段 8　分发', '下一阶段说明', '## 其他', '不相关内容',
  ].join('\r\n'));
  return {write, entry};
}

test('tracked handoff documents agree with the plan and local links resolve', () => {
  const result = run(script, '--check');
  assert.equal(result.status, 0, result.stderr);
});

test('a checkout with only notes and Node prints just the two relevant plan entries', t => {
  const {entry, write} = fixture(t);
  const result = run(entry);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /只读/);
  assert.match(result.stdout, /待授权/);
  assert.doesNotMatch(result.stdout, /不相关内容|下一阶段说明/);
  write('HANDOFF.md', '# 阶段 7A 交接\n## 下一批 8');
  assert.match(run(entry).stdout, /下一阶段说明/);
  write('HANDOFF.md', '# 阶段 7A 交接\n## 后续待定');
  assert.doesNotMatch(run(entry).stdout, /下一阶段说明|待授权/);
});

test('inconsistent stages, unknown batches, duplicate headings and broken links fail the check', t => {
  const {entry, write} = fixture(t);
  for (const text of [
    '# 阶段 7B 交接\n## 下一批 7C',
    '# 阶段 7A 交接\n## 下一批 7Z',
    '# 阶段 7A 交接\n## 下一批 7B\n## 后续待定',
    '# 阶段 7A 交接\n## 下一批 7B\n[报告](absent.md)',
  ]) {
    write('HANDOFF.md', text);
    assert.equal(run(entry,'--check').status, 1);
  }
});

test('handoff spans plan versions and selects only the requested lettered sections', t => {
  const {entry, write} = fixture(t);
  write('MultiPlay-development-plan-v0.2.md', [
    '### 阶段 9A　接入', '引导申请', '### 阶段 9B　工程', '登记工程',
    '### 阶段 10　构建', '双端构建', '### 阶段 11A　上传', '核对版本',
  ].join('\n'));
  for (const [current, next, expected, excluded] of [
    ['8', '9A', /下一阶段说明[\s\S]*引导申请/, /登记工程/],
    ['9A', '9B', /引导申请[\s\S]*登记工程/, /双端构建/],
    ['10', '11A', /双端构建[\s\S]*核对版本/, /登记工程/],
  ]) {
    write('STATUS.md', '# 阶段 ' + current + ' · 复核');
    write('HANDOFF.md', '# 阶段 ' + current + ' 交接\n## 下一批 ' + next);
    const result = run(entry);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, expected);
    assert.doesNotMatch(result.stdout, excluded);
  }
});
