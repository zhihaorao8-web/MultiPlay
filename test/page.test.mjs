import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync,execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync,mkdirSync,readFileSync,writeFileSync,unlinkSync } from 'node:fs';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { setup } from './delivery-setup.mjs';
import { selectBuild } from './mobile-artifact.mjs';
import { mobileCall } from '../dist/mobile.js';
import { hash } from '../dist/registry/files.js';

import { trackingTests } from './tracking-cases.mjs';
trackingTests(kit);
function kit(t,platform='xhs',context=setup(t),revision='') {
  const {base,make}=context;
  const home=path.join(base,'MultiPlay');
  const old=process.env.MULTIPLAY_REGISTRY_BASE;
  process.env.MULTIPLAY_REGISTRY_BASE=base;
  t.after(()=>{if(old===undefined) delete process.env.MULTIPLAY_REGISTRY_BASE; else process.env.MULTIPLAY_REGISTRY_BASE=old;});
  const put=(name,data='stub')=>{
    const file=path.join(base,name);
    mkdirSync(path.dirname(file),{recursive:true});
    writeFileSync(file,data);
    return file;
  };
  put('explorer.exe');
  put('Programs/douyin-interact-bridge-cli/douyin-interact-bridge-cli.exe');
  put('redapp-cli/npm/redapp.cmd');
  put('redapp-cli/npm/node_modules/redskillhub-upload/package.json',JSON.stringify({
    name:'redskillhub-upload',version:'1.0.7',bin:{redapp:'cli/redapp/index.mjs'}}));
  put('redapp-cli/npm/node_modules/redskillhub-upload/cli/redapp/index.mjs');
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');
  const style=Buffer.concat([png,Buffer.from('style')]);
  const dy=platform==='douyin';
  const a=make(platform,true,revision);
  const {target,jobId}=a;
  const env={...context.env,TEST_PAGE_VERSION:target.version};
  if(dy) target.coverDigest=hash(png);
  a.grant();
  selectBuild(home,target,'synthetic-'+platform+revision);
  const done=a.cli('upload',a.cli().reviewCode);
  assert.equal(done.state,'uploaded',JSON.stringify(done));
  if(dy) {a.work.version=target.version;a.sync();}
  a.grant('preview',done.uploadReceipt);
  assert.equal(a.cli('preview',a.cli('preview').reviewCode).state,'qr_created');
  const req={mode:'fixture',jobId,platform,projectId:target.projectId,version:target.version};
  const phone=(os,action='status',feedback)=>{
    const fields={mode:req.mode,jobId,platform,version:target.version,uploadedDigest:target.packageDigest,os};
    const revision=action==='status'?undefined:phone(os).revision;
    const r=mobileCall({...fields,action,feedback,revision});
    assert.equal(r.isError,false,JSON.stringify(r));
    return r.structuredContent;
  };
  function accept(os) {
    const sheet=phone(os,'scan').checks;
    phone(os,'feedback',Object.fromEntries(Object.keys(sheet).map(k=>[k,{result:'pass'}])));
    assert.equal(phone(os,'confirm').state,'fixture_confirmed');
  }
  const folder='MultiPlay/delivery-fixture/pages/'+jobId+'/';
  const directory=path.join(base,'隔离 工程'+revision);
  put('隔离 工程'+revision+'/.douyin-interact-bridge-cli/state.json',JSON.stringify({task_id:target.binding,
    last_upload:{platform:'mobile',version:target.version,package_sha256:target.packageDigest}}));
  const coverFile=put(folder+'cover.png',png);
  const styleFile=put(folder+'style.png',style);
  const data={title:target.title,description:'虚构简介',details:'资料示例',coverDigest:hash(png),
    expiresAt:new Date(Date.now()+600000).toISOString(),targetDigest:done.targetDigest,uploadReceipt:done.uploadReceipt,
    ...(dy?{directory,styleEvidenceDigest:hash(style)}:
      {gate:'CLI_VERSION_JSON:'+JSON.stringify({status:'current',version:'1.0.7',command:'redapp',env:'prod',tag:'latest'})})};
  const change=extra=>put(folder+'materials.json',JSON.stringify({...data,...extra}));
  change({});
  const preload=['--import','./test/page-host.mjs'];
  const args=['dist/cli.js','release','page','--mode','fixture','--job',jobId,'--project','fiction','--platform',platform,'--version',target.version,'--json'];
  const cli=(confirm,fault='',host=true)=>{
    const r=spawnSync(process.execPath,[...(host?preload:[]),...args,...(confirm==='status'?['--status']:confirm?['--confirm',confirm]:[])],
      {env:{...env,FAULT:fault},windowsHide:true,encoding:'utf8'});
    if(r.status===9) return 'crash';
    assert.ok(r.stdout,r.stderr);
    assert.doesNotMatch(r.stdout,/虚构简介|private-subject|secret-id|987654|交付 替身|虚构样本/);
    return JSON.parse(r.stdout);
  };
  const mcp=async extra=>{
    const c=new Client({name:'page',version:'1'});
    await c.connect(new StdioClientTransport({command:process.execPath,args:[...preload,'dist/mcp.js'],env}));
    try {return (await c.callTool({name:'release_page',arguments:{...req,...extra}})).structuredContent;}
    finally {await c.close();}
  };
  const log=name=>existsSync(path.join(base,name))?readFileSync(path.join(base,name),'utf8').trim().split('\n').map(JSON.parse):[];
  const parallel=confirm=>promisify(execFile)(process.execPath,[...preload,...args,'--confirm',confirm],{env,windowsHide:true});
  return {a,env,accept,phone,cli,mcp,change,coverFile,styleFile,log,parallel,directory,put,done,req,data};
}
for(const p of ['douyin','xhs']) test(p+' isolated CLI and MCP share review and one durable request',async t=>{
  const {accept,cli,mcp,log,parallel,directory}=kit(t,p);
  accept('ios');accept('android');
  const plan=cli();
  assert.equal(plan.state,'review',JSON.stringify(plan));
  assert.deepEqual(await mcp({}),plan);
  assert.equal(log('dialogs').length,0);
  assert.equal(log('process-log').length,0);
  const results=await Promise.allSettled([parallel(plan.reviewCode),parallel(plan.reviewCode)]);
  assert.equal(results.filter(v=>v.status==='fulfilled').length,1,JSON.stringify(results));
  const result=JSON.parse(results.find(v=>v.status==='fulfilled').value.stdout);
  assert.equal(result.state,'fixture_waiting_user');
  assert.equal(result.evidence.openedAt,null);
  assert.equal(result.evidence.submittedAt,null);
  assert.equal(log('dialogs').length,1);
  assert.deepEqual((await mcp({status:true})).evidence,result.evidence);
  const count=log('process-log').length;
  assert.equal((await mcp({witness:'submitted'})).error.code,'PAGE_REPORT_ORDER');
  const opened=await mcp({witness:'opened'});
  assert.ok(opened.evidence.openedAt);
  assert.equal(opened.evidence.submittedAt,null);
  assert.ok((await mcp({witness:'submitted'})).evidence.submittedAt);
  assert.equal((await mcp({witness:'submitted'})).error.code,'PAGE_REPORT_ORDER');
  assert.equal(log('process-log').length,count);
  assert.equal(cli(plan.reviewCode).error.code,'PAGE_ALREADY_ATTEMPTED');
  const opens=log('opens');
  assert.equal(opens.length,1);
  assert.deepEqual(opens[0].args,p==='xhs'?['https://creator.xiaohongshu.com/new/red-app']:
    ['publish',directory,'--version','1.2.1','--json']);
  assert.ok(log('process-log').every(v=>['version','auth','whoami','list','status','history'].includes(v.args[0])));
  assert.equal(log('dialogs')[0].count,p==='xhs'?1:2);
  if(p==='xhs') assert.match(result.notice,/本人选择/);
});
test('old self-asserted grants, untrusted clients and wrong mode cannot opt in',async t=>{
  const {env,cli,mcp,log,put}=kit(t);
  const key=env.MULTIPLAY_PAGE_GRANT='11111111-1111-4111-8111-111111111111';
  put('MultiPlay/pages/'+key+'.access.json',JSON.stringify({previewPassed:true,materialsChecked:true,stylePassed:true}));
  assert.equal(cli(null,'',false).error.code,'PAGE_AUTH_REQUIRED');
  for(const extra of [{mode:'live'},{authorized:true},{materialsChecked:true},{url:'https://example.invalid'},{jobId:undefined}])
    assert.ok((await mcp(extra)).error);
  assert.equal(log('dialogs').length,0);
  assert.equal(log('process-log').length,0);
});
test('both phones, current feedback and candidate bytes are required',t=>{
  const {cli,phone,accept,a,log}=kit(t);
  accept('android');
  assert.equal(cli().error.code,'PAGE_PHONE_REQUIRED');
  accept('ios');
  const code=cli().reviewCode;
  phone('ios','feedback',{launch:{result:'fail',reason:'启动异常'}});
  assert.equal(cli(code).error.code,'PAGE_PHONE_REQUIRED');
  phone('ios','feedback',{launch:{result:'pass'}});
  phone('ios','confirm');
  assert.equal(cli(code).error.code,'PAGE_CONFIRM_INVALID');
  writeFileSync(a.file,'swapped');
  assert.equal(cli().error.code,'PAGE_DELIVERY_UNPROVEN');
  assert.equal(log('opens').length,0);
});
test('expiry, refusal, wrong identity and replacement while owner dialog is open',t=>{
  const {cli,accept,change,log}=kit(t);
  accept('ios');accept('android');
  const code=cli().reviewCode;
  change({expiresAt:new Date(0).toISOString()});
  assert.equal(cli(code).error.code,'PAGE_AUTH_EXPIRED');
  change({});
  for(const [fault,error] of [['decline','OWNER_DECLINED'],['expireDialog','PAGE_AUTH_EXPIRED'],['other','IDENTITY_UNVERIFIED'],['swap','PAGE_DELIVERY_UNPROVEN']])
    assert.equal(cli(code,fault).error.code,error);
  assert.equal(log('opens').length,0);
});
test('task, access, cover, description, style and review code are independent gates',t=>{
  const {cli,accept,change,log,coverFile,styleFile}=kit(t,'douyin');
  accept('ios');accept('android');
  const code=cli().reviewCode;
  for(const patch of [{title:'替换'},{description:''},{details:''},{styleEvidenceDigest:undefined},{description:'改变'},{uploadReceipt:hash('other')}]) {
    change(patch);
    assert.ok(cli(code).error);
  }
  change({});
  assert.equal(cli(code,'denied').error.code,'IDENTITY_UNVERIFIED');
  assert.equal(cli(code,'posted').error.code,'TARGET_CONFLICT');
  const original=readFileSync(coverFile);
  writeFileSync(coverFile,'changed');
  assert.equal(cli(code).error.code,'PAGE_IMAGE_CHANGED');
  writeFileSync(coverFile,original);
  unlinkSync(styleFile);
  assert.ok(cli(code).error);
  assert.equal(log('opens').length,0);
});
for(const fault of ['unknown','crash']) test(fault+' freezes before launch and can be inspected without an enabled host',t=>{
  const {cli,accept,log}=kit(t);
  accept('ios');accept('android');
  const code=cli().reviewCode;
  const r=cli(code,fault);
  assert.equal(r==='crash'?r:r.error.code,fault==='crash'?'crash':'PAGE_OUTCOME_UNKNOWN');
  const {evidence}=cli('status','',false);
  assert.ok(evidence.requestedAt);
  assert.equal(evidence.launcher,'unknown');
  assert.equal(evidence.openedAt,null);
  assert.equal(evidence.submittedAt,null);
  assert.equal(cli(code).error.code,'PAGE_ALREADY_ATTEMPTED');
  assert.equal(log('opens').length,1);
});
