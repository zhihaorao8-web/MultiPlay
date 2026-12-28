import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { isDeepStrictEqual } from 'node:util';

const root = process.argv[3] ? path.resolve(process.argv[3]) : fileURLToPath(new URL('../', import.meta.url));
const entry = path.join(root, 'dist/mcp.js');
assert(existsSync(entry), 'Run build first');
const env = {};
for (const k of ['PATH', 'APPDATA', 'LOCALAPPDATA', 'USERPROFILE', 'SystemRoot',
  'TEMP', 'TMP', 'PATHEXT', 'COMSPEC', 'ProgramFiles', 'ProgramData']) {
  if (process.env[k]) env[k] = process.env[k];
}
const codex = process.argv[2] || path.join(env.APPDATA, 'npm/node_modules/@openai/codex/bin/codex.js');
assert(path.isAbsolute(codex) && existsSync(codex), 'Pass the absolute path of the Codex CLI entry point');
if (process.argv[3]) {
  // The ZIP smoke test supplies a disposable home and never starts a model turn.
  env.HTTP_PROXY = env.HTTPS_PROXY = env.ALL_PROXY = 'http://127.0.0.1:1';
  env.HOME = env.USERPROFILE;
}
const isJS = codex.endsWith('.js');
const cli = spawnSync(process.execPath, [path.join(root, 'dist/cli.js'), 'doctor', '--json'],
  { env, encoding: 'utf8', timeout: 10000, windowsHide: true });
assert([0, 1].includes(cli.status), 'CLI inspection failed');
const expected = JSON.parse(cli.stdout);
const cache = path.join(process.argv[3] ? env.USERPROFILE : root, '.local');
mkdirSync(cache, { recursive: true });
const home = mkdtempSync(path.join(cache, 'codex-check-'));
env.CODEX_HOME = home;
cpSync(path.join(root, 'skills/multiplay'), path.join(home, 'skills/multiplay'), { recursive: true });
cpSync(path.join(root, 'skills/multiplay-doctor'), path.join(home, 'skills/multiplay-doctor'), { recursive: true });
cpSync(path.join(root, 'skills/multiplay-reader'), path.join(home, 'skills/multiplay-reader'), { recursive: true });
writeFileSync(path.join(home, 'config.toml'), `
check_for_update_on_startup = false
[analytics]
enabled = false
[mcp_servers.multiplay]
command = ${JSON.stringify(process.execPath)}
args = [${JSON.stringify(entry)}]
env_vars = ["APPDATA", "LOCALAPPDATA", "USERPROFILE", "PATH"]
`, { flag: 'wx' });

const app = spawn(isJS ? process.execPath : codex, [...(isJS ? [codex] : []), 'app-server'], {
  env, cwd: home, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, shell: false,
});
const output = createInterface({ input: app.stdout });
const closed = once(app, 'close');
let id = 0;
const pending = new Map();
function send(data) { app.stdin.write(JSON.stringify(data) + '\n'); }
output.on('line', line => {
  const message = JSON.parse(line);
  if (message.method || !pending.has(message.id)) return;
  pending.get(message.id)(message);
});
output.on('close', () => {
  for (const done of pending.values()) done({ error: { code: 'closed' } });
});
function request(method, params) {
  return new Promise((resolve, reject) => {
    const key = ++id;
    const timer = setTimeout(() => {
      pending.delete(key);
      reject(new Error(method + ' timed out'));
    }, 30000);
    pending.set(key, ({ result, error }) => {
      clearTimeout(timer);
      pending.delete(key);
      if (error) reject(new Error(method + ' failed (' + error.code + ')'));
      else resolve(result);
    });
    send({ id: key, method, params });
  });
}

try {
  await request('initialize', {
    clientInfo: { name: 'multiplay-check', title: 'MultiPlay', version: '0.2.0' },
    capabilities: { experimentalApi: true },
  });
  send({ method: 'initialized', params: {} });
  const skills = await request('skills/list', { cwds: [home], forceReload: true });
  assert(skills.data.some(d => d.skills.some(s => s.name === 'multiplay-doctor' && s.enabled)));
  assert(skills.data.some(d => d.skills.some(s => s.name === 'multiplay-reader' && s.enabled)));
  assert(skills.data.some(d => d.skills.some(s => s.name === 'multiplay' && s.enabled)));
  console.log('Codex skills/list: multiplay, multiplay-doctor, multiplay-reader');
  const { thread } = await request('thread/start', {
    cwd: home, ephemeral: true, approvalPolicy: 'never', sandbox: 'read-only',
  });
  const { data } = await request('mcpServerStatus/list', { threadId: thread.id, serverName: 'multiplay' });
  const server = data.find(s => s.name === 'multiplay');
  const names = ['dev_requirements', 'platform_delivery', 'platform_inspect', 'platform_mobile', 'platform_onboarding', 'platform_recover', 'platform_status', 'project_archive', 'project_bind', 'project_build',
    'project_check','project_list','project_preview','project_register','project_status','project_update','release_control','release_page','release_plan',
    'release_preview','release_resume','release_simulate','release_status','release_submit','release_track','release_upload'];
  assert.deepEqual(Object.keys(server?.tools ?? {}).sort(), names);
  console.log('Codex mcpServerStatus/list:', names.join(', '));
  const dev = await request('mcpServer/tool/call', {
    threadId: thread.id, server: 'multiplay', tool: 'dev_requirements', arguments: {},
  });
  const spec = spawnSync(process.execPath,[path.join(root,'dist/cli.js'),'requirements','--json'],
    { env,encoding:'utf8',timeout:10000,windowsHide:true });
  assert.equal(spec.status,0);
  assert.deepEqual(dev.structuredContent,JSON.parse(spec.stdout));
  console.log('Codex dev_requirements = CLI: snapshot');
  const reply = await request('mcpServer/tool/call', {
    threadId: thread.id, server: 'multiplay', tool: 'platform_inspect', arguments: {},
  });
  assert(!reply.isError && reply.structuredContent, 'Codex MCP call failed');
  const stable = ({ requestId, checkedAt, ...fields }) => fields;
  assert.deepEqual(stable(reply.structuredContent), stable(expected));
  console.log('Codex mcpServer/tool/call = CLI:', expected.status);
  console.log(reply.content[0].text);
  for (const source of ['local', 'demo']) {
    const response = await request('mcpServer/tool/call', {
      threadId: thread.id, server: 'multiplay', tool: 'platform_status', arguments: { source },
    });
    assert(!response.isError && response.structuredContent, 'Codex platform_status failed');
    const check = spawnSync(process.execPath, [path.join(root, 'dist/cli.js'), 'platform', 'status',
      '--source', source, '--json'], { env, encoding: 'utf8', timeout: 10000, windowsHide: true });
    assert([0, 1].includes(check.status));
    const normalize = report => ({
      ...stable(report), results: report.results.map(({ asOf, ...rest }) => rest),
    });
    assert.deepEqual(normalize(response.structuredContent), normalize(JSON.parse(check.stdout)));
    console.log('Codex platform_status = CLI:', source);
    console.log(response.content[0].text);
  }
  const projectId = process.env.MULTIPLAY_CHECK_PROJECT;
  if (process.env.MULTIPLAY_CHECK_SIMULATION==='1') {
    const call = async (tool,args)=>{
      const r=await request('mcpServer/tool/call',{threadId:thread.id,server:'multiplay',tool,arguments:args});
      assert(!r.isError && r.structuredContent,tool);
      return r.structuredContent;
    };
    const {releaseId}=await call('release_simulate',{fixture:'codex-simulation'});
    console.log('Synthetic releaseId',releaseId);
    const review=await call('release_upload',{releaseId});
    assert.equal(review.confirmation,'required');
    const report=await call('release_status',{releaseId});
    const out=spawnSync(process.execPath,[path.join(root,'dist/cli.js'),'release','status','--release',releaseId,'--json'],
      {env,encoding:'utf8',timeout:10000,windowsHide:true});
    assert.equal(out.status,0);
    assert.deepEqual(JSON.parse(out.stdout),report);
    console.log('Codex release simulation = CLI: 2 jobs');
  }
  if (process.env.MULTIPLAY_CHECK_RUN) {
    const runId = process.env.MULTIPLAY_CHECK_RUN;
    assert(/^[a-f0-9]{32}$/.test(runId));
    const args = { projectId:'reader-demo',runId };
    const reply = await request('mcpServer/tool/call', {
      threadId:thread.id, server:'multiplay',tool:'project_check',arguments:args,
    });
    const cliReport = spawnSync(process.execPath,[path.join(root,'dist/cli.js'),'check',
      '--project',args.projectId,'--run',runId,'--json'],{env,encoding:'utf8',timeout:20000,windowsHide:true});
    assert.equal(cliReport.status,0);
    assert(isDeepStrictEqual(reply.structuredContent,JSON.parse(cliReport.stdout)));
    console.log('Codex project_check = CLI: both ZIPs');
  }
  if (projectId) {
    assert(/^[a-z][a-z0-9_-]{0,39}$/.test(projectId));
    const call = async (tool, args) => {
      const response = await request('mcpServer/tool/call', {
        threadId: thread.id, server: 'multiplay', tool, arguments: args,
      });
      assert(!response.isError && response.structuredContent, 'Codex registry call failed');
      return response.structuredContent.data;
    };
    const projects = await call('project_list', {});
    assert(projects.projects.some(row => row.projectId === projectId));
    const status = await call('project_status', { projectId });
    const plan = await call('release_plan', { projectId, sourceDigest: status.sourceDigest });
    const loaded = await call('release_status', { taskId: plan.taskId });
    assert(!loaded.stale && loaded.sourceDigest === status.sourceDigest);
    const read = spawnSync(process.execPath, [path.join(root, 'dist/cli.js'), 'release', 'status',
      '--task', plan.taskId, '--json'], { env, encoding: 'utf8', timeout: 10000, windowsHide: true });
    assert([0, 1].includes(read.status));
    assert(isDeepStrictEqual(loaded, JSON.parse(read.stdout).data));
    console.log('Codex project list/status + plan = independent CLI recall:', plan.targets.length, 'targets');
  }
} finally {
  app.stdin.end();
  const timer = setTimeout(() => app.kill(), 4000);
  try { await closed; } finally { clearTimeout(timer); }
}
