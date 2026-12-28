import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFile,spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { execute } from '../dist/rehearsal/service.js';

const cli=path.resolve('dist/cli.js');
function sandbox(t) {
  const dir=mkdtempSync(path.join(tmpdir(),'模拟发布 '));
  const saved=process.env.LOCALAPPDATA;
  process.env.LOCALAPPDATA=dir;
  t.after(()=>{
    if (saved===undefined) delete process.env.LOCALAPPDATA;
    else process.env.LOCALAPPDATA=saved;
    rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  });
  return {LOCALAPPDATA:dir,...(process.env.SystemRoot?{SystemRoot:process.env.SystemRoot}:{})};
}
const command=async (...args)=>JSON.parse((await promisify(execFile)(process.execPath,[cli,...args,'--json'],
  {windowsHide:true,timeout:20000})).stdout);
const simulate=(fixture,targets)=>execute('simulate',{fixture,targets});
const event=(jobId,event)=>execute('event',{jobId,event});
const control=(jobId,action)=>execute('control',{jobId,action});
const status=async jobId=>(await execute('status',{jobId})).jobs[0];
async function write(action,scope) {
  const plan=await execute(action,scope);
  assert.equal(plan.confirmation,'required');
  return execute(action,{...scope,confirm:plan.reviewCode});
}
async function race(action,releaseId) {
  const {reviewCode,checks}=await execute(action,{releaseId});
  assert(reviewCode);
  assert.equal(checks[1].protocol.dryRun,true);
  const agent=()=>command('release',action,'--release',releaseId,'--confirm',reviewCode);
  await Promise.all([agent(),agent()]);
  const result=await agent();
  assert.equal(result.confirmation,'reused');
  assert.deepEqual(result.jobs.map(j=>j.received[action]),[1,1]);
  assert(result.jobs.every(j=>j.receipts[action] && !j.intent));
  return result.jobs;
}

test('two CLI agents share a batch across sessions, QR, feedback, web handoff and review stay distinct',async t=>{
  sandbox(t);
  const {releaseId,jobs:[dy,xhs]}=await command('release','simulate','--fixture','parallel');
  assert.equal((await simulate('parallel',['xhs','douyin'])).releaseId,releaseId);
  await race('upload',releaseId);
  await race('preview',releaseId);
  await assert.rejects(event(dy.jobId,'pass'),/FEEDBACK_BLOCKED/);
  for (const j of [dy,xhs]) {
    await event(j.jobId,'scan');
    assert.equal((await status(j.jobId)).next,'feedback');
    assert.equal((await execute('submit',{jobId:j.jobId})).reviewCode,null);
    await event(j.jobId,'pass');
  }
  const [a,b]=await race('submit',releaseId);
  assert.equal(a.next,'web-posted');
  assert.equal(a.review,'none');
  assert.equal(b.review,'none');
  assert.equal(b.next,'web-posted');
  await assert.rejects(event(xhs.jobId,'reviewing'),/NOT_SUBMITTED/);
  await event(xhs.jobId,'web-posted');
  assert.equal(b.uploadedDigest,b.previewDigest);
  await assert.rejects(event(dy.jobId,'approve'),/NOT_IN_REVIEW/);
  await event(dy.jobId,'web-posted');
  await event(dy.jobId,'reviewing');
  await event(dy.jobId,'reject');
  await event(xhs.jobId,'approve');
  assert.equal((await status(xhs.jobId)).review,'approved');
  await event(xhs.jobId,'live');
  const after=await execute('resume',{releaseId});
  assert.deepEqual(after.jobs.map(j=>[j.review,j.received.submit]),[['rejected',1],['live',1]]);
  assert.equal(after.jobs[0].next,'revise');
});

test('opt-in third adapter uses the shared workflow and never automatically submits',async t=>{
  sandbox(t);
  const {releaseId,jobs}=await simulate('third',['sandbox','douyin','xhs']);
  assert.deepEqual(jobs.map(j=>j.input.platform),['douyin','xhs','sandbox']);
  assert.equal(new Set(jobs.map(j=>j.sourceDigest)).size,1);
  await write('upload',{releaseId});
  await write('preview',{releaseId});
  for (const j of jobs) {
    await event(j.jobId,'scan');
    await event(j.jobId,'pass');
  }
  const result=await write('submit',{releaseId});
  assert(result.checks.every(c=>c.protocol.manualWeb && c.protocol.automaticSubmission===false));
  for(const j of result.jobs) {
    assert.equal(j.next,'web-posted');
    assert.equal(j.review,'none');
    assert.equal(j.receipts.submit.result,'web-handoff');
  }
  const third=jobs[2].jobId;
  await event(third,'account');
  await assert.rejects(event(third,'web-posted'),/STALE_PLAN/);
  assert.equal((await status(third)).review,'none');
});

test('all plan fields checked, stale confirmations and cross-selection replay denied',async t=>{
  sandbox(t);
  for (const key of ['package','account','cover','asset','metadata','source','permissions','version','target','environment','revoke']) {
    const {releaseId,jobs:[j,k]}=await simulate('mutate-'+key);
    const {reviewCode}=await execute('upload',{releaseId});
    assert.equal((await execute('upload',{jobId:j.jobId,confirm:reviewCode})).confirmation,'invalid');
    await event(j.jobId,key);
    const stale=await execute('upload',{releaseId,confirm:reviewCode});
    assert.equal(stale.confirmation,'invalid');
    assert.deepEqual(stale.jobs.map(v=>v.received.upload),[0,0]);
    assert(stale.jobs[0].changedFields.includes(key==='revoke'?'revoked':key in j.input?key:key+'Digest'));
    const updated=await simulate('mutate-'+key);
    assert.notEqual(updated.jobs[0].planId,j.planId);
    assert.equal(updated.jobs[1].jobId,k.jobId);
    if (key==='revoke') assert.equal(updated.jobs[0].next,'permission_revoked');
  }
});

test('unknown outcome holds target lock across versions, cancellation and repeated recovery',async t=>{
  sandbox(t);
  const {jobs:[j]}=await simulate('hidden');
  const scope={jobId:j.jobId};
  await event(j.jobId,'opaque');
  await write('upload',scope);
  for (let n=0;n<2;n++) {
    const [v]=(await execute('resume',scope)).jobs;
    assert.equal(v.state,'needs_reconciliation');
    assert.equal(v.received.upload,1);
    assert.equal((await execute('upload',scope)).reviewCode,null);
  }
  await control(j.jobId,'cancel');
  await event(j.jobId,'package');
  const {jobs:[other]}=await simulate('hidden');
  assert.equal(other.blockedBy,j.jobId);
  assert.equal(other.received.upload,0);
  await event(j.jobId,'reveal');
  const [found]=(await control(j.jobId,'reconcile')).jobs;
  assert.equal(found.state,'cancelled');
  assert.equal(found.receipts.upload.result,'uploaded');
  assert.equal((await status(other.jobId)).next,'upload');
});

test('interactive prompt stops before acceptance, resuming needs a fresh confirmation',async t=>{
  sandbox(t);
  const {jobs:[{jobId}]}=await simulate('prompt',['xhs']);
  const {reviewCode}=await execute('upload',{jobId});
  await event(jobId,'prompt');
  const {jobs:[paused]}=await execute('upload',{jobId,confirm:reviewCode});
  assert.equal(paused.state,'paused');
  assert.equal(paused.received.upload,0);
  await execute('resume',{jobId});
  assert.equal((await execute('upload',{jobId,confirm:reviewCode})).confirmation,'invalid');
  assert.equal((await write('upload',{jobId})).jobs[0].received.upload,1);
});

test('two agents and one lost receipt only reconcile that job, never repeat its successful sibling',async t=>{
  sandbox(t);
  const {releaseId,jobs:[a,b]}=await simulate('parallel-loss');
  await event(a.jobId,'lost');
  const {reviewCode}=await execute('upload',{releaseId});
  const agent=()=>command('release','upload','--release',releaseId,'--confirm',reviewCode);
  await Promise.all([agent(),agent()]);
  const before=await status(b.jobId);
  assert.equal((await status(a.jobId)).state,'needs_reconciliation');
  const {jobs}=await command('release','resume','--release',releaseId);
  assert.deepEqual(jobs.map(j=>j.received.upload),[1,1]);
  assert.deepEqual(jobs[1],before);
  assert.equal(jobs[0].next,'preview');
});

test('only pre-accept failure retries, successful sibling stays unchanged',async t=>{
  sandbox(t);
  const {releaseId,jobs:[a,b]}=await simulate('partial');
  await event(b.jobId,'refused');
  const first=await write('upload',{releaseId});
  assert.deepEqual(first.jobs.map(j=>[j.received.upload,j.state]),[[1,'ready'],[0,'failed']]);
  const after=await command('release','resume','--job',b.jobId);
  assert.equal(after.jobs[0].received.upload,1);
  assert.equal(after.jobs[0].history.filter(h=>h.event==='reserved').length,2);
  await execute('resume',{releaseId});
  assert.deepEqual(await status(a.jobId),first.jobs[0]);
  assert.equal((await status(b.jobId)).received.upload,1);
});

test('progress alone, malformed reply and timeout need explicit reconciliation',async t=>{
  sandbox(t);
  await Promise.all(['lost','invalid','timeout'].map(async fault=>{
    const {jobs:[{jobId}]}=await simulate(fault,['xhs']);
    await event(jobId,fault);
    const [j]=(await write('upload',{jobId})).jobs;
    assert.equal(j.state,'needs_reconciliation');
    assert.equal(j.uploadedDigest,null);
    const [recovered]=(await execute('resume',{jobId})).jobs;
    assert.equal(recovered.received.upload,1);
    assert.equal(recovered.next,'preview');
  }));
});

test('kill this test client after platform commit, recover from an independent CLI',async t=>{
  const env=sandbox(t);
  const {jobs:[{jobId}]}=await simulate('crash',['douyin']);
  await event(jobId,'delay');
  const {reviewCode}=await execute('upload',{jobId});
  const child=spawn(process.execPath,[cli,'release','upload','--job',jobId,'--confirm',reviewCode],
    {env,windowsHide:true,stdio:'ignore'});
  const closed=once(child,'close');
  const deadline=Date.now()+10000;
  while (!(await status(jobId)).received.upload && Date.now()<deadline) await sleep(40);
  assert.equal((await status(jobId)).state,'running');
  assert(child.kill());
  await closed;
  const [j]=(await command('release','resume','--job',jobId)).jobs;
  assert.equal(j.next,'preview');
  assert.equal(j.received.upload,1);
  assert.equal(j.history.at(-1).event,'reconciled');
});

test('pause, skip, cancel, refused preview feedback and digest uncertainty gate later actions',async t=>{
  sandbox(t);
  const {releaseId,jobs:[a,b]}=await simulate('controls');
  await control(a.jobId,'pause');
  await control(b.jobId,'skip');
  assert.equal((await execute('upload',{releaseId})).reviewCode,null);
  await execute('resume',{jobId:a.jobId});
  await write('upload',{releaseId});
  assert.equal((await status(b.jobId)).received.upload,0);
  await write('preview',{releaseId});
  await event(a.jobId,'scan');
  await event(a.jobId,'decline');
  assert.equal((await execute('submit',{releaseId})).reviewCode,null);
  await control(a.jobId,'cancel');
  assert.equal((await status(a.jobId)).state,'cancelled');
  for (const [action,fault] of [['upload','unknown-digest'],['preview','wrong-digest']]) {
    const {jobs:[{jobId}]}=await simulate(fault);
    if (action==='preview') await write('upload',{jobId});
    await event(jobId,fault);
    const [j]=(await write(action,{jobId})).jobs;
    assert.equal(j.state,'blocked');
    assert.equal(j.next,action==='upload'?'upload_unproven':'preview_mismatch');
    assert.equal((await execute('submit',{jobId})).reviewCode,null);
  }
});

test('new MCP session reads CLI jobs and reconciles without an event injection tool',async t=>{
  const env=sandbox(t);
  async function session() {
    const client=new Client({name:'test',version:'1'});
    await client.connect(new StdioClientTransport({command:process.execPath,args:[path.resolve('dist/mcp.js')],env}));
    t.after(()=>client.close());
    return (name,args)=>client.callTool({name:'release_'+name,arguments:args});
  }
  const call=await session();
  const {releaseId,jobs:[{jobId}]}=(await call('simulate',{fixture:'mcp',targets:['xhs']})).structuredContent;
  for (const args of [{releaseId,jobId},{jobId,environment:'prod'},{jobId,command:'upload'},{taskId:jobId,jobId}])
    assert.equal((await call('status',args)).isError,true);
  assert.equal((await call('event',{jobId,event:'pass'})).isError,true);
  await command('simulate','event','--job',jobId,'--event','lost');
  const {reviewCode}=(await call('upload',{jobId})).structuredContent;
  const result=await call('upload',{jobId,confirm:reviewCode});
  assert.equal(result.structuredContent.jobs[0].state,'needs_reconciliation');
  const next=await session();
  const recovered=(await next('resume',{jobId})).structuredContent;
  assert.equal(recovered.jobs[0].received.upload,1);
  assert.deepEqual(recovered,await command('release','status','--job',jobId));
});
