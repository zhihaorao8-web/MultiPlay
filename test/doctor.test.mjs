import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { inspect } from '../dist/inspect.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const name = 'platform_inspect';
const dy = 'douyin-interact-bridge-cli';
const sample = 'sensitive-sample';
const permissions = ['--permission', '--allow-fs-read=*'];

function fixture(t) {
  const dir = mkdtempSync(path.join(tmpdir(), '多平台 ' + sample + ' '));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const host = {
    profile: dir, local: path.join(dir, 'Local'), roaming: path.join(dir, 'Roaming'), path: '',
  };
  const exe = path.join(host.local, 'Programs', dy, dy + '.exe');
  const record = path.join(dir, '.agents/skills/douyin-interact-bridge-skill/VERSION');
  const mini = path.join(host.roaming, 'npm');
  const app = path.join(host.local, 'redapp-cli/npm');
  function file(p, content = 'fixture') {
    mkdirSync(path.dirname(p), { recursive: true });
    writeFileSync(p, content);
    return p;
  }
  function pkg(prefix, id, name, version, entry) {
    file(path.join(prefix, id + '.cmd'), 'exit /b 77');
    const base = path.join(prefix, 'node_modules', name);
    file(path.join(base, entry));
    return file(path.join(base, 'package.json'), JSON.stringify({
      name, version, bin: { [id]: './' + entry }, privateValue: sample,
    }));
  }
  function populate() {
    file(exe);
    file(record, '1.3.1');
    host.path = [path.dirname(exe), mini].join(path.delimiter);
    pkg(mini, 'redminitool', '@skillbuilder/minitool-cli', '0.2.2', 'bin/redminitool.js');
    return pkg(app, 'redapp', 'redskillhub-upload', '1.0.7', 'cli/redapp/index.mjs');
  }
  const env = () => ({
    LOCALAPPDATA: host.local, APPDATA: host.roaming, USERPROFILE: host.profile, PATH: host.path,
    ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }),
  });
  function cli(...args) {
    const r = spawnSync(process.execPath, [...permissions, path.join(root, 'dist/cli.js'), ...args], {
      cwd: dir, env: env(), timeout: 10000, windowsHide: true, encoding: 'utf8',
    });
    assert.ifError(r.error);
    assert.equal(r.stderr, '');
    assert(!r.stdout.includes(sample));
    return { code: r.status, data: JSON.parse(r.stdout) };
  }
  return { dir, host, env, cli, exe, record, mini, app, file, populate };
}

const stable = ({ requestId, checkedAt, ...data }) => {
  assert.match(requestId, /^[0-9a-f-]{36}$/);
  assert.equal(new Date(checkedAt).toISOString(), checkedAt);
  return data;
};

test('empty host reports missing tools, not an empty account', t => {
  const f = fixture(t);
  const r = f.cli('doctor', '--json');
  assert.equal(r.code, 1);
  assert.equal(r.data.status, 'partial');
  for (const p of r.data.results) {
    assert(p.issues.some(i => i.code === 'TOOL_MISSING'));
    assert(p.capabilities.every(c => c.execution === 'blocked' && c.support === 'unknown'));
  }
});

test('known packages outside PATH are identified without launching shims', t => {
  const f = fixture(t);
  f.populate();
  const r = f.cli('doctor', '--targets=xhs', '--json');
  assert.equal(r.code, 0);
  const [xhs] = r.data.results;
  assert.deepEqual(xhs.tools.map(tool => [tool.id, tool.location, tool.version]), [
    ['redminitool', 'path', '0.2.2'], ['redapp', 'configured', '1.0.7'],
  ]);
  assert.deepEqual(xhs.capabilities.filter(c => c.action === 'list').map(c => c.support),
    ['unsupported', 'documented']);
  assert(xhs.capabilities.every(c => c.execution === 'blocked'));
});

test('stale Skill record never becomes a CLI version', t => {
  const f = fixture(t);
  f.populate();
  utimesSync(f.record, 100, 100);
  const [dy] = inspect({ targets: ['douyin'] }, f.host).results;
  assert.equal(dy.tools[0].version, null);
  assert.equal(dy.tools[0].skillVersion, '1.3.1');
  assert(dy.issues.some(i => i.code === 'STALE_RECORD'));
  assert(dy.capabilities.every(c => c.support === 'unknown'));
});

test('changed or malformed packages fail closed, preserving the other result', t => {
  const f = fixture(t);
  const p = f.populate();
  f.file(p, JSON.stringify({ name: 'redskillhub-upload', version: '9.9.9', bin: { redapp: 'cli/redapp/index.mjs' } }));
  const xhs = inspect({ targets: ['xhs'] }, f.host).results[0];
  assert(xhs.issues.some(i => i.code === 'VERSION_INCOMPATIBLE'));
  for (const text of ['{', sample.repeat(10000), JSON.stringify({ name: sample, version: sample })]) {
    f.file(p, text);
    const r = inspect({}, f.host);
    assert(!JSON.stringify(r).includes(sample));
    assert.equal(r.results[0].tools[0].location, 'path');
    assert(r.results[1].issues.some(i => i.code === 'INSTALL_INVALID'));
  }
});

test('reject UNC, relative and linked install locations without following them', t => {
  const f = fixture(t);
  const dest = path.join(f.dir, 'elsewhere');
  mkdirSync(dest);
  symlinkSync(dest, f.host.local, 'junction');
  for (const local of [f.host.local, '../other', '\\\\example.invalid\\share']) {
    const report = inspect({ targets: ['douyin'] }, { ...f.host, local });
    assert.equal(report.status, 'error');
    assert.equal(report.results[0].issues[0].code, 'INSTALL_INVALID');
  }
});

test('CLI refuses unexpected arguments without echoing them', t => {
  const f = fixture(t);
  for (const args of [
    ['release'], ['doctor', '--targets', ''], ['doctor', '--targets', 'xhs,'],
    ['doctor', '--targets', sample], ['doctor', '--targets=xhs', '--targets=xhs'],
    ['doctor', '--path', sample], ['doctor', '--confirm'], ['doctor', '--json'],
  ]) {
    const r = f.cli(...args, '--json');
    assert.equal(r.code, 2);
    assert.equal(r.data.error.code, 'INVALID_INPUT');
  }
});

test('stdio discovery, CLI parity, input rejection and redaction under Node permissions', async t => {
  const f = fixture(t);
  f.populate();
  const transport = new StdioClientTransport({
    command: process.execPath, args: [...permissions, path.join(root, 'dist/mcp.js')],
    env: f.env(), cwd: f.dir, stderr: 'pipe',
  });
  let logs = '';
  transport.stderr.on('data', d => { logs += d; });
  const client = new Client({ name: 'local-test', version: '1' });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(tool => tool.name).sort(), ['dev_requirements', 'platform_delivery', name, 'platform_mobile', 'platform_onboarding', 'platform_recover', 'platform_status', 'project_archive', 'project_bind',
      'project_build','project_check','project_list','project_preview','project_register','project_status','project_update','release_control','release_page','release_plan',
      'release_preview','release_resume','release_simulate','release_status','release_submit','release_track','release_upload']);
    for (const tool of ['project_build','project_check','project_preview']) {
      const denied = await client.callTool({name:tool,arguments:{projectId:'reader-demo',command:'upload'}});
      assert.equal(denied.isError,true);
    }
    assert.equal(tools[0].annotations.readOnlyHint, true);
    assert.equal(tools[0].inputSchema.additionalProperties, false);
    const dev = await client.callTool({name:'dev_requirements',arguments:{targets:['xhs','xhs']}});
    assert.deepEqual(dev.structuredContent.results.map(r => r.platform),['xhs']);
    assert.equal(dev.structuredContent.source,'snapshot');
    assert.equal(dev.structuredContent.refreshRequired,true);
    assert((await client.callTool({name:'dev_requirements',arguments:{source:'live'}})).isError);
    for (const targets of [undefined, ['xhs', 'douyin', 'xhs'], ['douyin'], ['xhs']]) {
      const r = await client.callTool({ name, arguments: targets ? { targets } : {} });
      assert.equal(r.isError, false);
      assert(!JSON.stringify(r).includes(sample));
      const args = targets ? ['--targets', targets.join(',')] : [];
      const cli = f.cli('doctor', ...args, '--json');
      assert.deepEqual(stable(r.structuredContent), stable(cli.data));
      if (!targets || targets.length > 1) assert.deepEqual(cli.data.results.map(p => p.platform), ['douyin', 'xhs']);
    }
    for (const input of [
      { targets: [] }, { targets: [sample] }, { targets: 'xhs' }, { targets: Array(33).fill('xhs') },
      { path: sample }, { authorized: true }, { command: sample }, { targets: null },
    ]) {
      const r = await client.callTool({ name, arguments: input });
      assert.equal(r.isError, true);
      assert(!JSON.stringify(r).includes(sample));
    }
    const denied = await client.callTool({ name: 'release_upload', arguments: {} });
    assert.equal(denied.isError, true);
  } finally {
    await client.close();
  }
  assert.equal(logs, '');
});
