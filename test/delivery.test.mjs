import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cpSync,mkdirSync,readFileSync,writeFileSync,existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { verify } from '../dist/delivery-protocol.js';
import { selectBuild } from './mobile-artifact.mjs';

import { setup,preload } from './delivery-setup.mjs';
function installStubs(env,base) {
  env.TEST_PROCESS='yes';
  const stub=(name,value='not executable')=>{
    const file=path.join(base,name);
    mkdirSync(path.dirname(file),{recursive:true});writeFileSync(file,value);
  };
  stub('Programs/douyin-interact-bridge-cli/douyin-interact-bridge-cli.exe');
  stub('redapp-cli/npm/redapp.cmd');
  stub('redapp-cli/npm/node_modules/redskillhub-upload/package.json',JSON.stringify({
    name:'redskillhub-upload',version:'1.0.7',bin:{redapp:'cli/redapp/index.mjs'}}));
  stub('redapp-cli/npm/node_modules/redskillhub-upload/cli/redapp/index.mjs');
  return ()=>readFileSync(path.join(base,'process-log'),'utf8').trim().split('\n').map(line=>JSON.parse(line));
}
test('official process adapter checks XHS inventory, pinned ZIP, source, preview JSON and raw stdout',t=>{
  const {make,writes,env,base}=setup(t);
  const log=installStubs(env,base);
  const {cli,grant,jobId}=make('xhs',true);
  assert.equal(cli('upload','','gateway').error,'XHS_PLAN_UNVERIFIED');
  assert(log().every(r=>!r.argv.includes('--allow-net')));
  assert.equal(cli('upload','','other').error,'IDENTITY_UNVERIFIED');
  const done=cli('upload',cli().reviewCode);
  assert.equal(done.state,'uploaded',JSON.stringify(done));
  grant('preview',done.uploadReceipt);
  const preview=cli('preview',cli('preview').reviewCode);
  assert.equal(preview.state,'qr_created',JSON.stringify(preview));
  const folder=path.join(base,'MultiPlay','delivery-fixture','process',jobId);
  const calls=log();
  for(const {program,argv,cwd,args} of calls) {
    assert.equal(program,process.execPath);
    assert.equal(cwd,folder);
    assert(argv.includes('--permission'));
    assert(argv.includes(path.join(base,'redapp-cli/npm/node_modules/redskillhub-upload/cli/redapp/index.mjs')));
    assert(args.includes('--agent') && !args.includes('--api-base') && !args.includes('--env'));
    assert.equal(argv.includes('--allow-net'),args[0]!=='whoami'&&!args.includes('--dry-run'));
  }
  assert(calls.some(r=>r.args[0]==='history'&&r.args.includes('987654')));
  const [a,b]=writes();
  assert.equal(writes().length,2);
  assert.deepEqual(a.args.slice(0,6),['upload','--file',path.join(folder,'package.zip'),'--type','pkg','--agent']);
  assert.deepEqual(b.args.slice(0,6),['preview','--source','thirdAgent','--file',path.join(folder,'preview.json'),'--agent']);
  assert.equal(JSON.parse(readFileSync(b.args[4])).pkgFileId,'secret-id');
  assert.equal(b.args.at(-1),path.join(folder,preview.history[1].attempt,'preview.png'));
});
test('official adapter never follows returned QR paths outside the reserved attempt',t=>{
  const {make,writes,env,base}=setup(t);
  installStubs(env,base);
  const {cli,grant}=make('xhs');
  const done=cli('upload',cli().reviewCode);
  grant('preview',done.uploadReceipt);
  const result=cli('preview',cli('preview').reviewCode,'outside');
  assert.equal(result.state,'needs_reconciliation');
  assert.equal(cli('preview').error,'RECONCILE_ORIGINAL');
  assert.equal(writes().length,2);
});
test('official Douyin refuses directory upload, queries a known task and limits preview to that owner/version',t=>{
  const {make,env,base,writes}=setup(t);
  const log=installStubs(env,base);
  const {cli,grant}=make();
  assert.equal(cli().error,'EXACT_ARCHIVE_REQUIRED');
  assert(!existsSync(path.join(base,'process-log')));
  // Only the fixture ledger can seed an already verified upload in this offline test.
  env.TEST_PROCESS='no';
  const done=cli('upload',cli().reviewCode);
  env.TEST_PROCESS='yes';
  grant('preview',done.uploadReceipt);
  assert.equal(cli('preview','','posted').error,'TARGET_CONFLICT');
  assert.equal(cli('preview',cli('preview').reviewCode).state,'qr_created');
  assert.deepEqual(writes()[1].args,['real-device-preview','12345678','--mode','preview','--json']);
  assert(log().every(r=>r.program===path.join(base,'Programs/douyin-interact-bridge-cli/douyin-interact-bridge-cli.exe') &&
    ['version','auth','status','real-device-preview'].includes(r.args[0])));
});
test('same key reformat, swapped target, expiry and revocation invalidate authorization during confirmation',t=>{
  const {make,env,base,writes}=setup(t);
  installStubs(env,base);
  const {cli,grant}=make('xhs');
  const file=path.join(base,'MultiPlay','delivery-fixture',env.MULTIPLAY_FIXTURE_GRANT+'.access.json');
  const code=cli().reviewCode;
  writeFileSync(file,readFileSync(file,'utf8')+'\n');
  assert.equal(cli('upload',code).error,'CONFIRM_CHANGED');
  for(const [fault,error] of [['change','GRANT_CHANGED'],['expire','GRANT_MISMATCH'],['revoke','GRANT_REVOKED']]) {
    grant();
    assert.equal(cli('upload',cli().reviewCode,fault).error,error);
  }
  assert.equal(writes().length,0);
});
for(const fault of ['lost','progress','after']) test('process recovery only accepts original persisted evidence: '+fault,t=>{
  const {make,env,base,writes}=setup(t);
  const log=installStubs(env,base);
  const {cli,grant}=make('xhs');
  const result=cli('upload',cli().reviewCode,fault);
  assert.equal(result.state,'needs_reconciliation');
  const count=log().length;
  grant('reconcile',null,{attempt:randomUUID()});
  assert.equal(cli('reconcile').error,'ATTEMPT_CHANGED');
  grant('reconcile',null,{expiresAt:new Date(0).toISOString()});
  assert.equal(cli('reconcile').error,'GRANT_MISMATCH');
  grant('reconcile',null,{effects:['file-upload']});
  assert.equal(cli('reconcile').error,'EFFECTS_MISMATCH');
  grant('reconcile');
  assert.equal(cli('reconcile').state,fault==='after'?'uploaded':'needs_reconciliation');
  assert.equal(cli('reconcile').error,fault==='after'?'PLAN_CHANGED':'GRANT_USED');
  assert.equal(log().length,count);
  assert.equal(writes().length,1);
});
test('registered fictional project uses project_check and rejects changed XHS ZIP and superseded batch',t=>{
  const {make,env,base,writes}=setup(t);
  const {cli,target,grant}=make('xhs');
  const copy=path.join(base,'fiction');
  cpSync('samples/travel-dual',copy,{recursive:true});
  env.MULTIPLAY_OFFICIAL_BUILD='';
  env.CHECK_LOCAL='yes';
  const local=(...args)=>JSON.parse(spawnSync(process.execPath,['dist/cli.js',...args,'--json'],
    {env,encoding:'utf8',windowsHide:true}).stdout);
  assert.equal(local('project','register','--project','fiction','--name','虚构样本','--version','1.2.1','--path',copy).status,'ok');
  const build=()=>local('build','--project','fiction','--targets','xhs').results[0];
  const row=build();
  assert.equal(row.status,'ok');
  Object.assign(target,{sourceDigest:row.sourceDigest,packageDigest:row.artifactDigest,runId:row.runId});
  grant();
  const review=cli();
  assert.equal(review.state,'ready');
  writeFileSync(path.join(base,'MultiPlay',row.packageRef),'changed');
  assert.equal(cli('upload',review.reviewCode).error,'STALE_BATCH');
  assert.equal(build().status,'ok');
  assert.equal(cli().error,'STALE_BATCH');
  assert.equal(writes().length,0);
});
test('CLI creates a draft, MCP recovers and previews the same task with separate consent',async t=>{
  const {make,writes,env}=setup(t);
  const {cli,jobId,grant,inventory,sync,work,target}=make();
  assert.equal(cli('upload','','','live').error,'TRANSPORT_DISABLED');
  assert.equal(cli('upload','','','fixture',false).error,'TRANSPORT_DISABLED');
  const review=cli();
  assert.equal(review.state,'ready');
  const done=cli('upload',review.reviewCode);
  assert.equal(done.state,'uploaded');
  assert.equal(cli('status','','','live').error,'JOB_NOT_FOUND');
  assert.equal(cli('preview').error,'GRANT_MISMATCH');
  inventory.linked=work.id;
  inventory.works=[{...work,version:'1.2.1'}];sync();
  grant('preview',done.uploadReceipt);
  assert.equal(cli('preview',review.reviewCode).error,'CONFIRM_CHANGED');
  const client=new Client({name:'test',version:'1'});
  await client.connect(new StdioClientTransport({command:process.execPath,args:[...preload,'dist/mcp.js'],env}));
  t.after(()=>client.close());
  const call=async(action,extra={})=>(await client.callTool({name:'platform_delivery',
    arguments:{mode:'fixture',action,jobId,...extra}})).structuredContent;
  assert.deepEqual(await call('status'),done);
  assert.equal((await call('preview',{command:'submit'})).error,'INVALID_INPUT');
  const preview=await call('preview');
  const result=await call('preview',{confirm:preview.reviewCode});
  assert.equal(result.state,'qr_created');
  assert.equal(result.preview.digest,done.uploadedDigest);
  assert.equal(result.preview.qrDigest.length,64);
  assert.deepEqual(cli('status'),result);
  selectBuild(path.join(env.MULTIPLAY_REGISTRY_BASE,'MultiPlay'),target,'synthetic-douyin');
  const phone={mode:'fixture',jobId,platform:'douyin',version:'1.2.1',uploadedDigest:result.uploadedDigest,os:'ios'};
  const mobile=async args=>(await client.callTool({name:'platform_mobile',arguments:{...phone,...args}})).structuredContent;
  const qr=await mobile({action:'status'});
  assert.equal(qr.state,'fixture_qr_created');
  const scan=spawnSync(process.execPath,['dist/cli.js','platform','mobile',
    JSON.stringify({...phone,action:'scan',revision:qr.revision})],{windowsHide:true,encoding:'utf8',env});
  assert.equal(scan.status,0,scan.stdout+scan.stderr);
  assert.deepEqual(await mobile({action:'status'}),JSON.parse(scan.stdout));
  assert.equal((await mobile({action:'status'})).state,'fixture_scanned');
  assert.deepEqual(writes().map(x=>x.args[0]),['upload','real-device-preview']);
});
test('XHS update uses dry-run hash, file reference and MD5, never creates a new app',t=>{
  const {make,writes}=setup(t);
  const {cli,grant}=make('xhs',true);
  assert.equal(cli('upload','','size').error,'PREFLIGHT_CHANGED');
  const done=cli('upload',cli().reviewCode);
  assert.equal(done.state,'uploaded');
  grant('preview',done.uploadReceipt);
  assert.equal(cli('preview',cli('preview').reviewCode).state,'qr_created');
  const [a,b]=writes();
  assert(!a.args.includes('--source'));
  assert(a.args.includes('--confirm') && b.args.includes('--confirm') && b.args.includes('--qr-out'));
  assert.equal(b.body.pkgFileId,'secret-id');
  assert.equal(b.body.md5.length,32);
  assert.equal(b.body.version,'1.2.1');
});
test('lost receipt freezes across processes and jobs, lookup restores only original attempt, independent end survives',t=>{
  const {make,writes}=setup(t);
  const a=make();
  const lost=a.cli('upload',a.cli().reviewCode,'lost');
  assert.equal(lost.state,'needs_reconciliation');
  assert.equal(a.cli('status').reason,'OUTCOME_UNKNOWN');
  assert.equal(a.cli().error,'RECONCILE_ORIGINAL');
  assert.equal(make().cli().error,'RECONCILE_ORIGINAL');
  const b=make('xhs');
  assert.equal(b.cli('upload',b.cli().reviewCode).state,'uploaded');
  a.grant('reconcile');
  assert.equal(a.cli('reconcile').state,'uploaded');
  assert.equal(make().cli().error,'REUSE_ORIGINAL');
  assert.equal(b.cli('status').state,'uploaded');
  assert.equal(writes().length,2);
});
test('abrupt termination retains reservation and lookup cannot infer success',t=>{
  const {make,writes}=setup(t);
  const {cli,grant}=make('douyin',true);
  assert.equal(cli('upload',cli().reviewCode,'crash'),'crash');
  assert.equal(cli('status').reason,'INTERRUPTED_OR_RUNNING');
  grant('reconcile');
  assert.equal(cli('reconcile').state,'needs_reconciliation');
  assert.equal(writes().length,1);
});
test('rejects stale batches, conversion input, unsafe repack, changed bytes and mismatched effects',t=>{
  const {make,writes}=setup(t);
  const {cli,row,sync,grant,file}=make();
  grant('upload',null,{effects:[]});
  assert.equal(cli().error,'EFFECTS_MISMATCH');
  grant();
  assert.equal(cli('upload','','repack').error,'EXACT_ARCHIVE_REQUIRED');
  const review=cli();
  const official=row.official;
  delete row.official;sync();
  assert.equal(cli().error,'DELIVERY_BLOCKED');
  row.official=official;row.runId='0'.repeat(32);sync();
  assert.equal(cli().error,'STALE_BATCH');
  row.runId=official.runId;sync();
  writeFileSync(file,'tampered');
  assert.equal(cli('upload',review.reviewCode).error,'PACKAGE_CHANGED');
  assert.equal(writes().length,0);
});
test('account, environment, title, binding, submitted work and version conflicts block before any write',t=>{
  const {make,writes}=setup(t);
  for(const platform of ['douyin','xhs']) {
    const {target,inventory,work}=make(platform,true);
    verify(target,inventory);
    for(const changes of [{subject:'other'},{authorized:false},{complete:false},{environment:'beta'},{linked:'999'},
      {works:[{...work,submitted:true}]},{works:[{...work,history:['1.2.1']}]},{works:[{...work,version:'1.2.2'}]},
      {works:[work,{...work,id:'444'}]}]) assert.throws(()=>verify(target,{...inventory,...changes}));
    assert.throws(()=>verify({...target,operation:'create',baseVersion:null,binding:null},{...inventory,linked:null}),/TITLE_CONFLICT/);
  }
  assert.equal(writes().length,0);
});
for(const fault of ['wrong','bad','noqr']) test('unproven evidence stays frozen: '+fault,t=>{
  const {make,writes}=setup(t);
  const {cli,grant}=make('xhs');
  const preview=fault==='noqr';
  if(preview) grant('preview',cli('upload',cli().reviewCode).uploadReceipt);
  const action=preview?'preview':'upload';
  const result=cli(action,cli(action).reviewCode,fault);
  assert.equal(result.state,'needs_reconciliation');
  assert.equal(cli(action).error,'RECONCILE_ORIGINAL');
  assert.equal(writes().length,preview?2:1);

});
