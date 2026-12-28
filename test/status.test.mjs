import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { platformStatus } from '../dist/status/service.js';
import { demo } from '../dist/status/demo.js';

const secret = 'private-fixture-data';
const root = fileURLToPath(new URL('../', import.meta.url));
function fixture(t) {
  const dir = mkdtempSync(path.join(tmpdir(), '状态 ' + secret + ' '));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const host = { local: dir, roaming: dir, profile: dir, path: '' };
  function put(name, text) {
    const p = path.join(dir, name);
    mkdirSync(path.dirname(p), { recursive: true });
    writeFileSync(p, typeof text === 'string' ? text : JSON.stringify(text));
  }
  const env = { LOCALAPPDATA: dir, APPDATA: dir, USERPROFILE: dir,
    ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }) };
  const query = q => platformStatus(q, undefined, host);
  function install() {
    put('redapp-cli/npm/redapp.cmd', 'fake');
    const base = 'redapp-cli/npm/node_modules/redskillhub-upload/';
    put(base + 'package.json', { name:'redskillhub-upload', version:'1.0.7', bin:{ redapp:'cli/redapp/index.mjs' } });
    put(base + 'cli/redapp/index.mjs', [
      "const op = process.argv[2];",
      "const body = op === 'whoami' ? {credentials:{loggedIn:true,openId:'demo-user',expireTimeMs:String(Date.now()+1000000)}} :",
      "  {data:{apps:[],total:0}};",
      "console.log('RESULT_JSON:'+JSON.stringify({status:'ok',command:op,...body}));",
    ].join('\n'));
  }
  return { dir, env, query, put, install };
}

test('local, missing, unsupported and unapproved states remain distinct with zero fallback', async t => {
  const f = fixture(t);
  f.install();
  const local = await f.query({});
  assert.deepEqual(local.results.map(r => r.state), ['blocked','local']);
  assert.equal(local.results[0].issues[0].code, 'TOOL_MISSING');
  const live = await f.query({ platform:'xhs', source:'live', accountRef:'current' });
  assert.equal(live.results[0].issues[0].code, 'AUTHORIZATION_REQUIRED');
  assert.equal(live.results[0].source, 'local');
  const pair = await f.query({ environment:'beta', source:'demo' });
  assert.equal(pair.results[0].issues[0].code, 'UNSUPPORTED');
  assert.equal(pair.results[1].items.length, 3);
  assert.equal(pair.status, 'partial');
  const one = await f.query({ platform:'douyin', scope:'bound', bindingRef:'sample', source:'demo' });
  assert.equal(one.results[0].range, 'binding');
  assert.equal(one.results[0].coverage, 'complete');
});

test('synthetic official process accepts only scoped grants and writes nothing to the platform', {
  skip: process.platform !== 'win32' || Number(process.versions.node.split('.')[0]) < 26,
}, async t => {
  const f = fixture(t);
  f.install();
  const grant = demo({ platform:'xhs', environment:'prod' }).access;
  f.put('MultiPlay/xhs.prod.sample.list.access.json', grant);
  const input = { platform:'xhs', source:'live', accountRef:'sample' };
  const res = await f.query(input);
  assert.equal(res.results[0].state, 'empty');
  assert.equal(res.results[0].source, 'live');
  assert.equal(res.results[0].access.readyFor,'list');
  assert.equal(res.results[0].access.permissions.upload,'unchecked');
  assert.equal(res.results[0].access.eligibility,'unknown');
  assert.equal(res.results[0].access.identity,'matched');
  assert.equal(res.results[0].access.authorized,false);
  for (const change of [{ accountRef:'different' }, { scope:'account' }, { environment:'beta' }]) {
    const denied = await f.query({ ...input, ...change });
    assert.equal(denied.results[0].issues[0].code, 'AUTHORIZATION_REQUIRED');
  }
  f.put('MultiPlay/xhs.prod.sample.account.access.json', grant);
  const local = (await f.query({...input,scope:'account'})).results[0];
  assert.equal(local.access.login,'local_record');
  assert.equal(local.access.readyFor,null);
  assert.equal(local.access.eligibility,'unknown');
  f.put('redapp-cli/npm/node_modules/redskillhub-upload/cli/redapp/index.mjs',
    "console.error('PROMPT:private-fixture-data');setTimeout(()=>{},60000)");
  const prompt = await f.query(input);
  assert.equal(prompt.results[0].issues[0].code, 'INTERACTION_REQUIRED');
  assert(!JSON.stringify(prompt).includes(secret));
});

test('snapshot retains observation time, strips unknown fields and rejects stale scope or demo origins', async t => {
  const f = fixture(t);
  const q = { platform:'xhs', source:'snapshot', accountRef:'sample' };
  const report = await f.query({ ...q, source:'demo' });
  const filename = 'MultiPlay/xhs.prod.sample.list.snapshot.json';
  const missing = await f.query(q);
  assert.equal(missing.results[0].issues[0].code, 'SNAPSHOT_MISSING');
  f.put(filename, report);
  assert.equal((await f.query(q)).results[0].issues[0].code, 'SNAPSHOT_INVALID');
  report.requestedSource = 'live';
  const [r] = report.results;
  r.source = 'live';
  r.asOf = '2001-01-01T00:00:00.000Z';
  r.debug = secret;
  f.put(filename, report);
  const historical = await f.query(q);
  assert.equal(historical.results[0].source, 'snapshot');
  assert.equal(historical.results[0].asOf, r.asOf);
  assert.equal(historical.results[0].items.length, 3);
  assert(!JSON.stringify(historical).includes(secret));
  f.put(filename.replace('.sample.', '.other.'), report);
  assert.equal((await f.query({ ...q, accountRef:'other' })).results[0].issues[0].code, 'SNAPSHOT_INVALID');
  r.items[0].status = secret;
  f.put(filename, report);
  assert.equal((await f.query(q)).results[0].issues[0].code, 'SNAPSHOT_INVALID');
});

test('CLI and MCP status agree offline and reject arbitrary identity, command and permission input', async t => {
  const f = fixture(t);
  f.install();
  const flags = ['--permission','--allow-fs-read=*'];
  const cli = args => {
    const r = spawnSync(process.execPath, [...flags, path.join(root, 'dist/cli.js'), 'platform','status', ...args, '--json'],
      { cwd:f.dir, env:f.env, windowsHide:true, encoding:'utf8', timeout:8000 });
    assert.ifError(r.error);
    assert.equal(r.stderr,'');
    assert(!r.stdout.includes(secret));
    return { code:r.status, data: JSON.parse(r.stdout) };
  };
  const transport = new StdioClientTransport({ command:process.execPath, args:[...flags,path.join(root,'dist/mcp.js')],
    cwd:f.dir, env:f.env, stderr:'pipe' });
  let logs = '';
  transport.stderr.on('data', b => { logs += b; });
  const client = new Client({ name:'synthetic', version:'1' });
  try {
    await client.connect(transport);
    const call = args => client.callTool({ name:'platform_status', arguments:args });
    for (const source of ['local','demo','live','snapshot']) {
      const mcp = await call({ source, accountRef:'sample' });
      const c = cli(['--source',source,'--account-ref','sample']);
      const stable = report => report.results.map(({ asOf, ...r }) => r);
      assert.deepEqual(stable(mcp.structuredContent), stable(c.data));
      assert(!JSON.stringify(mcp).includes(secret));
    }
    for (const value of [{ command:secret },{ accountRef:'../bad' },{ source:'live' }, { source:'snapshot' },
      { allowAutoUpdate:true }, { scope:'bound' }, { scope:'list', bindingRef:'extra' }, { environment:'custom' },
      { scope:'submit' }, { platform:'other' }, { scope:'history' }, { grant:secret }]) {
      const r = await call(value);
      assert.equal(r.isError, true);
      assert(!JSON.stringify(r).includes(secret));
    }
    for (const opts of [['--source','live'],['--account-ref','../bad'],['--scope','bound'],['--api-base',secret],
      ['--platform','xhs','--platform','douyin'],['--command',secret]]) {
      assert.equal(cli(opts).code,2);
    }
  } finally {
    await client.close();
  }
  assert.equal(logs, '');
});
