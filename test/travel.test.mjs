import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { scan } from '../dist/registry/files.js';

const original = path.resolve('samples/travel-list');
const projectId = 'travel';
const input = { projectId, name:'出行清单', version:'1.0.0' };
const register = 'project_register', update = 'project_update';

function fixture(t) {
  const base = mkdtempSync(path.join(tmpdir(),'清单 副本 '));
  t.after(()=>rmSync(base,{force:true,recursive:true}));
  const root = path.join(base,'workspace');
  const work = path.join(root,projectId);
  cpSync(original,work,{recursive:true,errorOnExist:true,force:false});
  const env = {LOCALAPPDATA:base,APPDATA:base,USERPROFILE:base,MULTIPLAY_PROJECTS:root,
    ...(process.env.SystemRoot && {SystemRoot:process.env.SystemRoot})};
  const cli = (...args)=>{
    const r = spawnSync(process.execPath,['dist/cli.js',...args,'--json'],{encoding:'utf8',windowsHide:true,env});
    assert.ifError(r.error);
    assert([0,1].includes(r.status),r.stdout+r.stderr);
    const data = JSON.parse(r.stdout);
    return data.data ?? data;
  };
  async function connect(name,settings=env) {
    const client = new Client({name,version:'1'});
    await client.connect(new StdioClientTransport({command:process.execPath,args:['dist/mcp.js'],env:settings}));
    t.after(()=>client.close());
    return async (name,args={},error)=>{
      const r = await client.callTool({name,arguments:args});
      assert(!JSON.stringify(r).includes('清单 副本'));
      if (error) {
        assert(r.isError);
        assert(r.content[0].text.startsWith(error),r.content[0].text);
        return;
      }
      assert(!r.isError,r.content[0].text);
      return r.structuredContent.data ?? r.structuredContent;
    };
  }
  return {root,work,env,cli,connect};
}

test('new travel copy across MCP servers and CLI preserves identity, bindings, plan and versions',async t=>{
  const {work,root,cli,connect} = fixture(t);
  const initial = scan(original);
  const a = await connect('author');
  const review = await a(register,input);
  assert.equal(review.state,'review');
  assert.equal(review.sourceDigest,initial.digest);
  assert.deepEqual(cli('project','list').projects,[]);
  await a(register,{...input,name:'改名',confirm:review.reviewCode},'REVIEW_CHANGED');
  assert((await a(register,{...input,confirm:review.reviewCode})).created);
  await a(register,input,'PROJECT_CONFLICT');
  for (const platform of ['douyin','xhs']) {
    const args = ['project','bind','--project',projectId,'--platform',platform,'--account-ref','demo',
      '--binding-ref','demo','--remote-ref','a'.repeat(24)];
    cli(...args,'--confirm',cli(...args).reviewCode);
  }
  const plan = await a('release_plan',{projectId});
  const b = await connect('editor');
  const next = {projectId,version:'1.0.1'};
  const before = await b(update,next);
  writeFileSync(path.join(work,'app/style.css'),'body { color: teal }');
  await b(update,{...next,confirm:before.reviewCode},'REVIEW_CHANGED');
  const preview = await b(update,next);
  assert.equal(preview.diff.changed,1);
  assert.equal((await b(update,{...next,confirm:preview.reviewCode})).state,'updated');
  const status = cli('project','status','--project',projectId);
  assert.deepEqual(status.versions.map(v=>v.version),['1.0.1','1.0.0']);
  assert.equal(status.sourceDigest,preview.sourceDigest);
  assert.equal(status.config.directories.shared,'app');
  assert(status.platforms.every(p=>p.bindings[0].bindingRef==='demo'));
  assert.equal(status.tasks[0].taskId,plan.taskId);
  assert((await b('release_status',{taskId:plan.taskId})).stale);
  assert.deepEqual((await a('project_status',{projectId})).versions,status.versions);
  await a(update,{projectId,version:'1.0.0'},'VERSION_CONFLICT');
  cpSync(original,path.join(root,'other'),{recursive:true});
  const other = {...input,projectId:'other'};
  const collision = await b(register,other);
  assert.deepEqual(collision.sameNameIds,[projectId]);
  await b(register,{...other,confirm:collision.reviewCode});
  assert.deepEqual((await a('project_status',{projectId})).sameNameIds,['other']);
  assert.equal(scan(original).digest,initial.digest);
  rmSync(path.join(work,'multiplay.json'));
  await a(update,next,'CONFIG_INVALID');
  assert.equal((await a('project_status',{projectId})).sourceDigest,null);
});

test('MCP rejects arbitrary paths, unconfigured roots, links, unsafe mappings and commands',async t=>{
  const {work,root,env,connect} = fixture(t);
  const call = await connect('safety');
  const locked = await connect('locked',{...env,MULTIPLAY_PROJECTS:''});
  await locked(register,input,'WORKSPACE_REQUIRED');
  for (const extra of [{path:original},{entry:'index.html'},{command:'build'},{projectId:'../travel'}])
    for (const op of [register,update]) await call(op,{...input,...extra},'INVALID_INPUT');
  symlinkSync(original,path.join(root,'linked'),'junction');
  await call(register,{...input,projectId:'linked'},'INVALID_PATH');
  const file = path.join(work,'multiplay.json');
  for (const config of [{command:'build'},{entry:'../index.html'},...['../app','C:/app','app','app/sub','evidence','credentials','missing'].map(
    assets=>({directories:{shared:'app',assets}}))]) {
    writeFileSync(file,JSON.stringify({schemaVersion:1,...config}));
    await call(register,input,'CONFIG_INVALID');
  }
  writeFileSync(file,JSON.stringify({schemaVersion:1,directories:{shared:'app'}}));
  linkSync(path.join(work,'index.html'),path.join(work,'app/linked.html'));
  await call(register,input,'INVALID_PATH');
});

test('only mapped source and tests affect configured snapshots, requirements match CLI',async t=>{
  const {work,cli,connect} = fixture(t);
  const call = await connect('reviewer');
  const initial = scan(work);
  for (const name of ['credentials.json','app/token.json','scratch.js','app/tmp/test.js','evidence/test.json']) {
    const file = path.join(work,name);
    mkdirSync(path.dirname(file),{recursive:true});
    writeFileSync(file,'ignored');
  }
  assert.equal(scan(work).digest,initial.digest);
  for (const dir of ['src/douyin','src/xhs','tests','assets']) {
    mkdirSync(path.join(work,dir),{recursive:true});
    writeFileSync(path.join(work,dir,'test.js'),'throw Error()');
  }
  assert.equal((await call(register,input)).diff.added,initial.files.length+4);
  const needs = ['cross_save','network'];
  const dev = await call('dev_requirements',{scope:'canvas2d',needs});
  assert.deepEqual(dev,cli('requirements','--scope','canvas2d','--needs',needs.join(',')));
  assert.equal(dev.status,'blocked');
  assert.match(dev.common.join(' '),/独立存档/);
  assert.equal((await call('dev_requirements',{scope:'threejs'})).priority,'P2');
  assert.equal((await call('dev_requirements',{scope:'creation'})).priority,'P1');
  assert.equal((await call('dev_requirements',{scope:'reader'})).scope,'reader');
});

test('requirements CLI and MCP distinguish platform-specific free text and shared blockers',async t=>{
  const {cli,connect} = fixture(t);
  const call = await connect('planner');
  async function compare(targets,needs,scope='h5') {
    const args = ['requirements','--scope',scope];
    if (targets) args.push('--targets',targets.join(','));
    if (needs) args.push('--needs',needs.join(','));
    const data = await call('dev_requirements',{targets,needs,scope});
    assert.deepEqual(data,cli(...args));
    return data;
  }
  const free = ['free_text'];
  const both = await compare(undefined,free);
  assert.equal(both.status,'partial');
  assert.deepEqual(both.results.map(r=>[r.platform,r.status,r.blockedNeeds]),
    [['douyin','blocked',free],['xhs','review',[]]]);
  assert.match(both.results[0].checks.join(''),/Feed 和详情.*粘贴.*自绘键盘.*点选.*同意/);
  assert.match(both.results[1].checks.join(''),/独立评估.*软键盘/);
  assert.equal((await compare(['douyin'],free,'canvas2d')).status,'blocked');
  const xhs = await compare(['xhs'],free);
  assert.equal(xhs.status,'review');
  assert.doesNotMatch(JSON.stringify(xhs),/抖音|点选/);
  const plain = await compare();
  assert.equal(plain.status,'review');
  assert(plain.results.every(r=>!r.blockedNeeds.length));
  assert.match(plain.results[0].checks.join(''),/禁止业务自由文本/);
  const mixed = await compare(['douyin','xhs'],[...free,'cross_save','native_plugin','network','export','webgl']);
  assert.equal(mixed.status,'blocked');
  assert.deepEqual(mixed.results.map(r=>r.blockedNeeds),
    [['cross_save','native_plugin','free_text'],['cross_save','native_plugin']]);
  assert.doesNotMatch(mixed.guidance,/仅抖音/);
  assert.equal((await compare(undefined,undefined,'reader')).status,'ok');
});

test('CLI registration resolves a custom entry and MCP follows the same registered copy',async t=>{
  const {work,cli,connect} = fixture(t);
  const entry = 'app/list.js';
  writeFileSync(path.join(work,'multiplay.json'),JSON.stringify({schemaVersion:1,entry,directories:{shared:'app'}}));
  const result = cli('project','register','--project',projectId,'--name',input.name,'--path',work);
  assert.equal(result.entry,entry);
  const call = await connect('continuation');
  const change = {projectId,version:'2.0.0'};
  const review = await call(update,change);
  assert.equal(review.sourceDigest,result.recordedDigest);
  const changed = await call(update,{...change,confirm:review.reviewCode});
  assert.equal(changed.version,'2.0.0');
});
