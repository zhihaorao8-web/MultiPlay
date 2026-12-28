// Works on a fresh checkout with Node alone. No platform tools or network.
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
function read(file) {
  return readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n').trim();
}

function notes(file) {
  const text = read(file);
  const phase = /^# 阶段 (\d+[A-Z]?)(?=\s)/u.exec(text)?.[1];
  if (!phase) throw Error(file + ' 缺少“# 阶段 X”标题');
  for (const [, link] of text.matchAll(/\]\(([^)]+)\)/g)) {
    if (/^(https?:|#)/i.test(link)) continue;
    const target = path.resolve(root, path.dirname(file), link.split('#')[0]);
    const relative = path.relative(root, target);
    if (relative.startsWith('..') || path.isAbsolute(relative) ||
        !statSync(target, { throwIfNoEntry: false })?.isFile()) {
      throw Error(file + ' 含失效或越界的本地链接');
    }
  }
  return { text, phase };
}

function excerpt(phase) {
  const version = parseInt(phase, 10) < 9 ? '0.1' : '0.2';
  const plan = read('docs/MultiPlay-development-plan-v' + version + '.md');
  // Stage 7 uses one table row per batch. Other stages have their own sections.
  if (/^7[A-Z]$/.test(phase)) {
    const row = plan.split('\n').find(line => line.split('|')[1]?.trim() === phase);
    if (row) return row;
  } else {
    const section = plan.split(/(?=^#{2,3} )/m)
      .find(part => part.match(/^### 阶段 (\d+[A-Z]?)\s/u)?.[1] === phase);
    if (section) return section.trim();
  }
  throw Error('开发计划中找不到阶段 ' + phase);
}

function gitSummary() {
  const git = (...args) => execFileSync('git', ['--no-optional-locks', ...args], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true,
  }).trimEnd();
  try {
    // A copied folder may sit under an unrelated checkout.
    if (git('rev-parse', '--show-prefix')) return '当前目录不是仓库根目录，Git 状态待核实。';
    const [branch, ...changes] = git('status', '--short', '--branch', '--untracked-files=normal').split('\n');
    return [branch, 'HEAD ' + git('rev-parse', '--short', 'HEAD'),
      '工作区变更 ' + changes.length + ' 项', '跟踪分支仅为本地记录'].join(' · ');
  } catch {
    return 'Git 状态不可用。提交及同步情况待核实。';
  }
}

try {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 1 || args[0] !== '--check')) {
    throw Error('用法 node scripts/handoff.mjs [--check]');
  }
  const status = notes('docs/STATUS.md');
  const handoff = notes('docs/HANDOFF.md');
  if (status.phase !== handoff.phase) throw Error('STATUS 与 HANDOFF 的当前阶段不一致');
  const headings = [...handoff.text.matchAll(/^## (?:下一批 (\d+[A-Z]?)|后续待定)$/gmu)];
  if (headings.length !== 1) throw Error('HANDOFF 需有一个“## 下一批 X”或“## 后续待定”标题');
  const next = headings[0][1];
  if (next === status.phase) throw Error('下一批与当前阶段相同');
  const sections = [status.phase, next].filter(Boolean).map(excerpt);
  if (args.length) {
    console.log('交接检查通过 · 当前 ' + status.phase + ' · 后续 ' + (next ?? '待定'));
  } else {
    console.log([gitSummary(), status.text, handoff.text, '## 计划摘录（仅供核对，执行范围以用户授权为准）',
      ...sections].join('\n\n'));
  }
} catch (error) {
  console.error(error.code ? '无法读取交接文件，请检查仓库与文件权限。' : error.message);
  process.exitCode = 1;
}
