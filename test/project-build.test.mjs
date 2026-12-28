import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { scan } from '../dist/registry/files.js';

function fixture(t) {
  const base = mkdtempSync(path.join(tmpdir(),'双端 验证 '));
  const work = path.join(base,'copy');
  const env = {...process.env,LOCALAPPDATA:base,MULTIPLAY_OFFICIAL_BUILD:'',MULTIPLAY_DOUYIN_LOCAL:''};
  cpSync('samples/travel-dual',work,{recursive:true});
  t.after(()=>rmSync(base,{recursive:true,force:true}));
  function cli(...args) {
    const r = spawnSync(process.execPath,['dist/cli.js',...args,'--json'],{env,windowsHide:true,encoding:'utf8'});
    assert.ifError(r.error);
    assert(!r.stdout.includes('双端 验证'));
    return JSON.parse(r.stdout);
  }
  const put = (name,value)=>writeFileSync(path.join(work,name),value);
  const register = ()=>assert.equal(cli('project','register','--project','demo','--name','清单','--version','2.3.4','--path',work).status,'ok');
  return {env,work,put,register,cli,run:(action,...args)=>cli(action,'--project','demo',...args),
    file:ref=>path.join(base,'MultiPlay',ref)};
}

test('MCP builds registered custom ID, CLI and MCP recheck, preview, reject superseded and replaced ZIPs',async t=>{
  const {env,register,run,file,put,cli} = fixture(t);
  assert.equal(run('build').results[0].code,'PROJECT_NOT_FOUND');
  register();
  const client = new Client({name:'test',version:'1'});
  await client.connect(new StdioClientTransport({command:process.execPath,args:['dist/mcp.js'],env}));
  t.after(()=>client.close());
  const call = (action,args={})=>client.callTool({name:'project_'+action,arguments:{projectId:'demo',...args}});
  for (const args of [{path:'elsewhere'},{command:'run'},{official:true}]) assert((await call('build',args)).isError);
  const build = (await call('build')).structuredContent;
  assert.equal(build.status,'ok',JSON.stringify(build));
  const [dy,xhs] = build.results;
  assert.equal(dy.sourceDigest,xhs.sourceDigest);
  assert.notEqual(dy.artifactDigest,xhs.artifactDigest);
  assert.equal(dy.uploadable,false);
  assert.deepEqual(run('check').results,build.results);
  assert.deepEqual((await call('check')).structuredContent.results,build.results);
  for (const result of (await call('preview')).structuredContent.results) {
    const html = readFileSync(file(result.evidence.ref),'utf8');
    assert(html.includes('src/'+result.target+'/boot.js'));
    const report = JSON.parse(readFileSync(file(result.reportRef)));
    assert(!Object.keys(report.files).some(name=>name.includes(result.target==='xhs'?'douyin':'xhs')));
  }
  const next = run('build','--targets','douyin').results[0];
  assert.equal(dy.artifactDigest,next.artifactDigest);
  assert.equal(run('check','--run',dy.runId).results[0].code,'SUPERSEDED');
  cpSync(file(xhs.packageRef),file(next.packageRef));
  assert.equal(run('preview').status,'partial');
  writeFileSync(file(xhs.reportRef),'{}');
  assert.equal(run('check').results[1].code,'REPORT_CHANGED');
  put('app/list.js','throw Error()');
  assert.equal(run('check').results[0].code,'SOURCE_CHANGED');
  assert.equal(run('build').results[0].code,'SOURCE_CHANGED');
  assert.equal(cli('build','--project','demo','--path','no').status,'error');
});

test('missing asset blocks only one side, preserves other on disk and rejects stale preview',t=>{
  const {register,run,put,file} = fixture(t);
  put('src/douyin/image.css','body {background:url(missing.png)}');
  register();
  const built = run('build');
  assert.equal(built.status,'partial');
  assert.equal(built.results[0].code,'REFERENCE_MISSING');
  assert(readFileSync(file(built.results[1].packageRef)).length);
  assert.equal(run('preview').results[1].status,'ok');
  put('app/credentials.json','{}');
  assert.equal(run('build').results[1].code,'INVALID_PATH');
});

test('configured entry, sensitive content, traversal and uncompressed limit',t=>{
  const {work,register,put,run} = fixture(t);
  put('start.html',readFileSync(path.join(work,'index.html')));
  put('multiplay.json',JSON.stringify({schemaVersion:1,entry:'start.html',directories:{shared:'app'}}));
  put('src/xhs/big.png',Buffer.alloc(30*1024**2));
  put('src/douyin/data.js','const password="fictional";');
  register();
  assert.deepEqual(run('build').results.map(r=>r.code),['SENSITIVE_CONTENT','UNPACKED_LIMIT']);
  put('multiplay.json',JSON.stringify({schemaVersion:1,entry:'../index.html'}));
  assert.equal(run('build').results[0].code,'CONFIG_INVALID');
  put('multiplay.json',JSON.stringify({schemaVersion:1,command:'run'}));
  assert.equal(run('build').results[0].code,'CONFIG_INVALID');
  assert.equal(scan('samples/travel-list').digest,'f73984dd2886ae741f68e4e0bfc6505aca63fe57f1e6c706922fb725460f0cff');
});

test('unchanged 9B H5 copy builds from mapped directory and lowers unsupported syntax only for XHS',t=>{
  const {work,cli,run,file} = fixture(t);
  const copy = path.join(path.dirname(work),'baseline');
  cpSync('samples/travel-list',copy,{recursive:true});
  assert.equal(cli('project','register','--project','demo','--name','原清单','--path',copy).status,'ok');
  const built = run('build');
  assert.equal(built.status,'ok',JSON.stringify(built));
  const [dy,xhs] = built.results.map(r=>JSON.parse(readFileSync(file(r.reportRef))));
  assert.notEqual(dy.files['app/list.js'],xhs.files['app/list.js']);
  assert.equal(dy.sourceDigest,xhs.sourceDigest);
  assert.equal(scan(copy).digest,scan('samples/travel-list').digest);
});

test('official tool contracts use isolated doubles only',()=>{
  const r = spawnSync('python',['-I','-B','test/project_build_test.py'],{encoding:'utf8',windowsHide:true});
  assert.equal(r.status,0,r.stderr);
});
