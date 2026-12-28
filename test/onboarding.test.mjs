import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { queryKey } from '../dist/status/contracts.js';

const root = fileURLToPath(new URL('../dist/', import.meta.url));
function setup(t) {
  const dir = mkdtempSync(path.join(tmpdir(), '接入 test '));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const env = {USERPROFILE:dir, LOCALAPPDATA:dir, APPDATA:dir, PATH:'', SystemRoot:process.env.SystemRoot};
  const cli = (...args) => {
    const p = spawnSync(process.execPath,[path.join(root,'cli.js'),'platform','onboarding','--json',...args],
      {env,encoding:'utf8',cwd:dir,windowsHide:true});
    assert.equal(p.status,0,p.stdout+p.stderr);
    return JSON.parse(p.stdout);
  };
  return {dir,env,cli};
}

test('offline onboarding without installations or account, no implicit login', t => {
  const {cli} = setup(t);
  const data = cli();
  assert.equal(data.results.length,2);
  for (const r of data.results) {
    assert.equal(r.installation.state,'missing');
    assert.equal(r.login,'unchecked');
    assert.equal(r.report,null);
    assert.equal(r.authorized,false);
    assert.match(r.guide,/^https:/);
  }
  assert.match(data.results.find(r=>r.platform==='douyin').next,/首次安装会打开授权页.*两项许可.*暂停/);
  assert.match(data.continuation,/本地原型/);
});

test('CLI to MCP handoff, per-account and environment isolation, self-reports cannot approve', async t => {
  const {cli,env,dir} = setup(t);
  const base = {platform:'xhs',accountRef:'sample'};
  const first = cli('--platform','xhs','--account-ref','sample','--reported','pending').results[0];
  const client = new Client({name:'offline',version:'1'});
  try {
    await client.connect(new StdioClientTransport({command:process.execPath,args:[path.join(root,'mcp.js')],env,cwd:dir,stderr:'pipe'}));
    const call = args => client.callTool({name:'platform_onboarding',arguments:args});
    const pair = (await call({accountRef:'sample'})).structuredContent;
    assert.equal(pair.results[0].report,null);
    assert.deepEqual(pair.results[1].report,first.report);
    assert.match(pair.results[1].next,/不重复申请/);
    for (const change of [{environment:'beta'},{accountRef:'another'}]) {
      assert.equal((await call({...base,...change})).structuredContent.results[0].report,null);
    }
    for (const reported of ['unavailable','signed_out','logged_in_no_access','restricted','expired','unknown','notified']) {
      const row = (await call({...base,reported})).structuredContent.results[0];
      assert.equal(row.report.state,reported);
      assert.equal(row.report.source,'self_report');
      assert.equal(row.report.verified,false);
      assert.equal(row.eligibility,'unchecked');
      assert.equal(row.permissions.upload,'unchecked');
      assert.equal(row.authorized,false);
      assert.ok(row.next);
    }
    for (const change of [{reported:'enabled'},{source:'live'},{accountRef:'current'},{verified:true},
      {platform:'all',reported:'pending'},{platform:'douyin',environment:'beta',reported:'pending'}]) {
      assert.equal((await call({...base,...change})).isError,true);
    }
    assert.equal(cli('--platform','xhs','--account-ref','sample').results[0].report.state,'notified');
  } finally { await client.close(); }
});

test('matching historical eligibility never enables current account, invalid snapshot isolated', t => {
  const {dir,cli} = setup(t);
  const q = {platform:'douyin',environment:'prod',scope:'account',accountRef:'sample'};
  const asOf = '2001-01-01T00:00:00.000Z';
  const row = {...q,source:'live',queryKey:queryKey(q),state:'ok',coverage:'complete',asOf,
    items:[],issues:[],nextPage:null,secret:'private-fixture'};
  mkdirSync(path.join(dir,'MultiPlay'));
  const save = () => writeFileSync(path.join(dir,'MultiPlay/douyin.prod.sample.account.snapshot.json'),
    JSON.stringify({operation:'platform_status',schemaVersion:1,requestedSource:'live',results:[row]}));
  save();
  const read = () => cli('--account-ref','sample').results[0];
  const found = read();
  assert.equal(found.history.asOf,asOf);
  assert.equal(found.eligibility,'unchecked');
  assert.equal(found.authorized,false);
  assert.ok(!JSON.stringify(found).includes('private-fixture'));
  row.queryKey = queryKey({...q,accountRef:'another'});
  save();
  assert.equal(read().history.issue,'SNAPSHOT_INVALID');
});
