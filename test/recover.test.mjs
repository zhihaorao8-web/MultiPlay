import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync,execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { cpSync,readFileSync,writeFileSync,unlinkSync,renameSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { hash } from '../dist/registry/files.js';
import { setup,preload } from './delivery-setup.mjs';
import { selectBuild } from './mobile-artifact.mjs';

function kit(t) {
  const s=setup(t);
  const {env,base}=s;
  const home=path.join(base,'MultiPlay');
  const root=path.join(home,'delivery-fixture');
  const db=path.join(root,'delivery.sqlite');
  const cli=(...args)=>{
    const r=spawnSync(process.execPath,['dist/cli.js',...args],{env,encoding:'utf8',windowsHide:true});
    assert.ok(r.stdout,r.stderr);
    return JSON.parse(r.stdout);
  };
  const recover=(extra={})=>cli('platform','recover',JSON.stringify({mode:'fixture',...extra}));
  const make=(platform)=>{
    const a=s.make(platform);
    selectBuild(home,a.target,'synthetic-'+platform);
    return a;
  };
  async function mcp(extra={}) {
    const c=new Client({name:'restart',version:'1'});
    await c.connect(new StdioClientTransport({command:process.execPath,args:['dist/mcp.js'],env}));
    try {
      const r=await c.callTool({name:'platform_recover',arguments:{mode:'fixture',...extra}});
      assert.doesNotMatch(JSON.stringify(r),/secret-|private-subject|12345678|虚构样本|交付 替身|example.invalid/);
      return r.structuredContent;
    } finally {await c.close();}
  }
  return {...s,make,home,root,db,cli,recover,mcp};
}
test('CLI crash and XHS preview in one batch, two fresh MCPs recover phones without writes',async t=>{
  const {make,cli,recover,mcp,writes,db}=kit(t);
  const a=make('douyin');
  assert.equal(a.cli('upload',a.cli().reviewCode,'crash'),'crash');
  const b=make('xhs');
  const done=b.cli('upload',b.cli().reviewCode);
  b.grant('preview',done.uploadReceipt);
  assert.equal(b.cli('preview',b.cli('preview').reviewCode).state,'qr_created');
  const phone=(action,revision)=>cli('platform','mobile',JSON.stringify({mode:'fixture',platform:'xhs',
    jobId:b.jobId,version:b.target.version,uploadedDigest:b.target.packageDigest,os:'ios',action,revision}));
  assert.equal(phone('scan',phone('status').revision).state,'fixture_scanned');
  const before=hash(readFileSync(db));
  const r=recover({title:'虚构样本'});
  assert.equal(r.state,'snapshot',JSON.stringify(r));
  assert.equal(r.authorized,false);
  assert.equal(r.platforms[0].pendingAttempt,a.cli('status').pendingAttempt);
  assert.equal(r.platforms[1].uploadReceipt,done.uploadReceipt);
  assert.equal(r.platforms[1].phones.ios.state,'fixture_scanned');
  assert.equal(r.platforms[1].phones.android.state,'fixture_qr_created');
  for(const other of await Promise.all([mcp(),mcp({choice:r.choice})])) assert.deepEqual(other,r);
  assert.equal(hash(readFileSync(db)),before);
  assert.equal(recover({mode:'live'}).error,'NO_LOCAL_LEDGER');
  assert.equal(recover({action:'upload'}).error,'INVALID_INPUT');
  a.grant('reconcile');
  assert.equal(a.cli('reconcile').state,'needs_reconciliation');
  assert.equal(recover().platforms[1].uploadReceipt,done.uploadReceipt);
  assert.equal(writes().length,3);
});
test('same alias different owner, environment change, revocation, ZIP and receipt damage',async t=>{
  const {make,mcp,recover,env,root,db,writes}=kit(t);
  const a=make('douyin');
  const done=a.cli('upload',a.cli().reviewCode);
  assert.equal(recover().platforms[0].authorization,'HISTORICAL_ONLY');
  a.grant('upload',null,{target:{...a.target,ownerDigest:hash('another')}});
  assert.equal((await mcp()).platforms[0].authorization,'ACCOUNT_CHANGED');
  a.grant('upload',null,{target:{...a.target,environment:'test'}});
  assert.equal(recover().platforms[0].authorization,'ENVIRONMENT_CHANGED');
  unlinkSync(path.join(root,env.MULTIPLAY_FIXTURE_GRANT+'.access.json'));
  assert.equal(recover().platforms[0].authorization,'GRANT_REVOKED_OR_INVALID');
  writeFileSync(a.file,'changed');
  assert.ok(recover().platforms[0].blockers.includes('PACKAGE_OR_BATCH_CHANGED'));
  writeFileSync(a.file,'synthetic-douyin');
  const conn=new DatabaseSync(db,{readOnly:true});
  const j=JSON.parse(conn.prepare('SELECT data FROM jobs').get().data);
  conn.close();
  unlinkSync(path.join(root,done.history[0].attempt,j.proofs[0].folder,'reply.json'));
  const end=(await mcp()).platforms[0];
  assert.equal(end.uploadReceipt,null);
  assert.equal(end.state,'blocked');
  assert.equal(writes().length,1);
});
test('registered project directory moved, same source at changed registry location',t=>{
  const {make,base,home,cli,env,recover,writes}=kit(t);
  const a=make('xhs');
  const copy=path.join(base,'fiction');
  cpSync('samples/travel-dual',copy,{recursive:true});
  env.MULTIPLAY_OFFICIAL_BUILD='';
  env.CHECK_LOCAL='yes';
  assert.equal(cli('project','register','--project','fiction','--name','demo','--version','1.2.1','--path',copy,'--json').status,'ok');
  const row=cli('build','--project','fiction','--targets','xhs','--json').results[0];
  Object.assign(a.target,{sourceDigest:row.sourceDigest,packageDigest:row.artifactDigest,runId:row.runId});
  a.grant();
  assert.equal(a.cli('upload',a.cli().reviewCode).state,'uploaded');
  assert.equal(recover().platforms[1].state,'uploaded');
  const moved=copy+'-moved';
  renameSync(copy,moved);
  const conn=new DatabaseSync(path.join(home,'registry.sqlite'));
  conn.prepare('UPDATE projects SET directory=?,pathKey=?').run(moved,process.platform==='win32'?moved.toLowerCase():moved);
  conn.close();
  assert.ok(recover().platforms[1].blockers.includes('PATH_OR_SOURCE_UNPROVEN'));
  assert.equal(writes().length,1);
});
test('concurrent confirmations reserve once, lost reply only recovered by original lookup',async t=>{
  const {make,env,recover,mcp,writes}=kit(t);
  const a=make('xhs');
  const code=a.cli().reviewCode;
  const attempt=()=>promisify(execFile)(process.execPath,[...preload,'dist/cli.js','platform','delivery','--mode','fixture',
    '--action','upload','--job',a.jobId,'--confirm',code,'--json'],{env:{...env,FAULT:'lost'},windowsHide:true});
  await Promise.allSettled([attempt(),attempt()]);
  assert.equal(writes().length,1);
  assert.equal((await mcp()).platforms[1].next,'AUTHORIZE_ORIGINAL_LOOKUP_ONLY');
  assert.equal(a.cli().error,'RECONCILE_ORIGINAL');
  a.grant('reconcile');
  const done=a.cli('reconcile');
  assert.equal(done.state,'uploaded');
  assert.equal(recover().platforms[1].uploadReceipt,done.uploadReceipt);
  assert.equal(writes().length,1);
});
test('different batches under one title require explicit stable selection',async t=>{
  const {make,home,mcp,recover,writes}=kit(t);
  const a=make('douyin');
  a.cli('upload',a.cli().reviewCode,'timeout');
  const b=make('xhs');
  b.target.runId=b.row.runId='b'.repeat(32);
  b.row.packageRef=b.row.packageRef.replace('a'.repeat(32),b.target.runId);
  selectBuild(home,b.target,'synthetic-xhs');
  b.sync();b.grant();
  assert.equal(b.cli('upload',b.cli().reviewCode).state,'uploaded');
  const r=await mcp({title:'虚构样本'});
  assert.equal(r.state,'choose');
  assert.equal(r.choices.length,2);
  for(const c of r.choices) assert.equal(recover({choice:c.choice}).runId,c.runId);
  assert.equal(recover({choice:hash('old')}).error,'CHOICE_CHANGED');
  assert.equal(writes().length,2);
});

test('copied mode, altered pending attempt and owner switch cannot resume a write',async t=>{
  const {make,home,root,db,writes,recover,mcp}=kit(t);
  const a=make('douyin');
  a.cli('upload',a.cli().reviewCode,'timeout');
  cpSync(root,path.join(home,'delivery-live'),{recursive:true});
  assert.equal((await mcp({mode:'live'})).error,'MODE_OR_JOB_UNPROVEN');
  const b=make('douyin');
  b.target.ownerDigest=hash('other');
  b.grant();
  assert.equal(b.cli().error,'ACCOUNT_CHANGED');
  const conn=new DatabaseSync(db);
  const j=JSON.parse(conn.prepare('SELECT data FROM jobs').get().data);
  j.pending.attempt=b.jobId;
  conn.prepare('UPDATE jobs SET data=?').run(JSON.stringify(j));
  conn.close();
  assert.equal(recover().platforms[0].pendingAttempt,null);
  a.grant('reconcile');
  assert.equal(a.cli('reconcile').error,'ATTEMPT_UNPROVEN');
  assert.equal(writes().length,1);
});
test('missing archive prevents a new preview even with a grant',t=>{
  const {make,root,db,writes}=kit(t);
  const a=make('xhs');
  const done=a.cli('upload',a.cli().reviewCode);
  const conn=new DatabaseSync(db,{readOnly:true});
  const j=JSON.parse(conn.prepare('SELECT data FROM jobs').get().data);
  conn.close();
  unlinkSync(path.join(root,done.history[0].attempt,j.proofs[0].folder,'archive.zip'));
  a.grant('preview',done.uploadReceipt);
  assert.equal(a.cli('preview').error,'MISSING_EVIDENCE');
  assert.equal(writes().length,1);
});
