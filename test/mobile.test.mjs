import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync,mkdtempSync,rmSync,writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { hash } from '../dist/registry/files.js';
import { mobileCall } from '../dist/mobile.js';
import { formProgram } from '../dist/mobile-dialog.js';
import { selectBuild } from './mobile-artifact.mjs';
import childProcess,{spawnSync} from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';

function sandbox(t) {
  const base=mkdtempSync(path.join(tmpdir(),'手机 替身 '));
  const old=process.env.MULTIPLAY_REGISTRY_BASE;
  process.env.MULTIPLAY_REGISTRY_BASE=base;
  t.after(()=>{
    if(old===undefined) delete process.env.MULTIPLAY_REGISTRY_BASE;
    else process.env.MULTIPLAY_REGISTRY_BASE=old;
    rmSync(base,{recursive:true,force:true});
  });
  const home=path.join(base,'MultiPlay');
  function seed(platform='douyin',version='1.2.1',mode='fixture') {
    const root=path.join(home,'delivery-'+mode);
    mkdirSync(root,{recursive:true});
    const write=new DatabaseSync(path.join(root,'delivery.sqlite'));
    write.exec('CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,data TEXT NOT NULL) STRICT');
    write.close();
    const jobId=randomUUID(),bytes=platform+version,uploadedDigest=hash(bytes);
    const target={platform,version,projectId:'fiction',environment:'prod',accountRef:'owner',ownerDigest:hash('owner'),
      sourceDigest:hash('source'),runId:jobId.replaceAll('-',''),title:'虚构',operation:'create',binding:null,
      baseVersion:null,coverDigest:null,packageDigest:uploadedDigest};
    const folder=path.join(home,'artifacts','fiction','runs',target.runId,platform);
    mkdirSync(folder,{recursive:true});
    const replace=value=>writeFileSync(path.join(folder,platform==='douyin'?'official.zip':'package.zip'),value);
    const build=(data=bytes,patch={})=>selectBuild(home,{...target,runId:randomUUID().replaceAll('-',''),
      sourceDigest:hash('new source'),...patch},data);
    const selected=selectBuild(home,target,bytes);
    const j={target,jobId,mode,pending:null,upload:{receipt:hash('u'),ref:'fake',digest:uploadedDigest},
      preview:{receipt:hash('p'),qrDigest:hash('fake'),digest:uploadedDigest},
      history:['upload','preview'].map(action=>({action,attempt:randomUUID(),at:new Date().toISOString(),receipt:hash(action[0])}))};
    const save=()=>{
      const conn=new DatabaseSync(path.join(root,'delivery.sqlite'));
      try {conn.prepare('INSERT OR REPLACE INTO jobs VALUES(?,?)').run(jobId,JSON.stringify(j));}
      finally {conn.close();}
    };
    save();
    const call=(args={})=>mobileCall({mode,jobId,platform,version,uploadedDigest,os:'android',action:'status',...args}).structuredContent;
    return {j,save,call,replace,bytes,build,selected};
  }
  return seed;
}
const passes=Object.fromEntries(['launch','layoutSafeArea','touch','business','restore','lifecycle','platformInteraction',
  'exception','permissionDenied'].map(k=>[k,{result:'pass'}]));
function approve(call,os='android') {
  const start=call({os});
  assert.equal(start.state,'fixture_qr_created');
  const scan=call({os,action:'scan',revision:start.revision});
  const feedback=call({os,action:'feedback',revision:scan.revision,feedback:passes});
  const end=call({os,action:'confirm',revision:feedback.revision});
  assert.equal(end.state,'fixture_confirmed');
  assert.equal(end.ownerConfirmed,false);
  return end;
}
test('partial checks, failure reasons, separate systems and feedback revoke approval',t=>{
  const {call}=sandbox(t)();
  const {revision}=call();
  assert.equal(call({action:'feedback',revision,feedback:passes}).error,'SCAN_REQUIRED');
  const scan=call({action:'scan',revision});
  assert.equal(call({action:'scan',revision}).error,'REVISION_CHANGED');
  const record=feedback=>call({action:'feedback',revision:scan.revision,feedback});
  assert.equal(record({touch:{result:null}}).error,'REASON_REQUIRED');
  assert.equal(record({touch:{result:'fail'}}).error,'REASON_REQUIRED');
  const part=record({touch:{result:'fail',reason:'遮挡'},restore:{result:null,reason:'还未重启'}});
  assert.deepEqual(part.checks.launch,{result:null,reason:'未测试'});
  assert.equal(part.checks.restore.reason,'还未重启');
  assert.equal(call({action:'confirm',revision:part.revision}).error,'PASS_REQUIRED');
  const all=call({action:'feedback',revision:part.revision,feedback:passes});
  const end=call({action:'confirm',revision:all.revision});
  assert.equal(end.state,'fixture_confirmed');
  assert.equal(call({os:'ios'}).state,'fixture_qr_created');
  assert.equal(call({action:'feedback',revision:end.revision,feedback:{touch:{result:'fail',reason:'再次遮挡'}}}).state,'fixture_feedback');
});
test('changed bytes invalidate both OS even after restore, other platform unaffected',t=>{
  const seed=sandbox(t),dy=seed(),red=seed('xhs');
  approve(dy.call);approve(dy.call,'ios');
  const x=approve(red.call);
  dy.replace('changed');
  assert.equal(dy.call().error,'EVIDENCE_CHANGED');
  dy.replace(dy.bytes);
  assert.equal(dy.call({os:'ios'}).state,'fixture_invalidated');
  assert.equal(dy.call().state,'fixture_invalidated');
  assert.deepEqual(red.call(),x);
});
test('new version supersedes only matching project platform and owner',t=>{
  const seed=sandbox(t),old=seed();
  approve(old.call);
  const next=seed('douyin','1.2.2');
  assert.equal(old.call().state,'fixture_invalidated');
  assert.equal(next.call().state,'fixture_qr_created');
});
test('wrong job, digest, version, platform, pending task and missing or altered preview fail closed',t=>{
  const {call,j,save}=sandbox(t)();
  for(const args of [{version:'1.2.2'},{uploadedDigest:hash('other')},{platform:'xhs'}])
    assert.equal(call(args).error,'UPLOAD_MISMATCH');
  assert.equal(call({jobId:randomUUID()}).error,'JOB_NOT_FOUND');
  assert.equal(call({ownerConfirmed:true}).error,'INVALID_INPUT');
  j.pending={};save();assert.equal(call().error,'RECONCILE_ORIGINAL');
  j.pending=null;j.preview.receipt=hash('other');save();assert.equal(call().error,'HISTORY_MISMATCH');
  j.preview=null;save();assert.equal(call().error,'PREVIEW_REQUIRED');
});
test('synthetic live-shaped rows cannot self-attest or import fixture evidence',t=>{
  const {call,j,save}=sandbox(t)('xhs','1.2.1','live');
  assert.equal(call({action:'scan',revision:call().revision}).error,'OWNER_REQUIRED');
  j.mode='fixture';save();
  assert.equal(call().error,'MODE_UNPROVEN');
});
test('a replaced preview cannot reuse the prior revision or its feedback',t=>{
  const {call,j,save}=sandbox(t)();
  const end=approve(call);
  j.preview.qrDigest=hash('replacement');save();
  assert.equal(call().error,'EVIDENCE_CHANGED');
  assert.equal(call({action:'scan',revision:end.revision}).error,'REVISION_CHANGED');
  const fresh=call({action:'scan',revision:call().revision});
  assert.equal(fresh.checks.launch.result,null);
  assert.equal(call({action:'confirm',revision:fresh.revision}).error,'PASS_REQUIRED');
});

test('unuploaded per-platform build leaves old ZIP in place and preserves identical XHS approval',t=>{
  const seed=sandbox(t),dy=seed(),red=seed('xhs');
  const old=approve(dy.call);approve(dy.call,'ios');
  const x=approve(red.call);
  dy.build('corrected-douyin');
  red.build();
  assert.equal(dy.call({action:'feedback',revision:old.revision,feedback:passes}).error,'EVIDENCE_CHANGED');
  assert.equal(dy.call({os:'ios'}).state,'fixture_invalidated');
  const current=red.call();
  assert.equal(current.state,'fixture_confirmed');
  assert.notEqual(current.currentRunId,x.currentRunId);
  assert.equal(current.recordedRunId,x.currentRunId);
  assert.equal(current.at,x.at);
  assert.equal(red.call({action:'feedback',revision:x.revision,feedback:passes}).error,'REVISION_CHANGED');
  assert.deepEqual(red.call(),current);
  dy.build();
  assert.equal(dy.call().state,'fixture_invalidated');
  assert.equal(dy.call().error,undefined);
  red.build(red.bytes,{version:'1.2.2'});
  assert.equal(red.call().error,'EVIDENCE_CHANGED');
});
test('missing, malformed or incomplete build evidence cannot carry an old result',t=>{
  const dy=sandbox(t)();
  approve(dy.call);
  const stop=()=>assert.equal(dy.call().error,'EVIDENCE_CHANGED');
  writeFileSync(dy.selected.marker,'{"runId":"../"}');stop();
  dy.build().put('report.sha256','0'.repeat(64));stop();
  dy.build().put('official.json','{}');stop();
  dy.build().put('package.zip','wrong conversion');stop();
  dy.build().put('official.zip','wrong output');stop();
  writeFileSync(dy.selected.marker,JSON.stringify({runId:'f'.repeat(32)}));stop();
  rmSync(dy.selected.marker);stop();
  dy.build();
  assert.equal(dy.call().state,'fixture_invalidated');
});
test('Windows dialog script parses without executing it',{skip:process.platform!=='win32'},()=>{
  const r=spawnSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    ['-NoProfile','-NonInteractive','-Command',
      '$ErrorActionPreference="Stop"; $null=[scriptblock]::Create([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())))'],
    {input:Buffer.from(formProgram).toString('base64'),windowsHide:true,encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);
});
test('trusted preload uses the native dialog boundary, rejects stale, refused and reused answers',
  {skip:process.platform!=='win32'},async t=>{
  const seed=sandbox(t),live=seed('xhs','1.2.1','live');
  const {call,j}=live;
  const dialogs=[];
  let respond=()=>'', failure=false;
  const fake=t.mock.method(childProcess,'spawnSync',(exe,args,opts)=>{
    assert.match(exe,/WindowsPowerShell/);
    assert.equal(Buffer.from(args.at(-1),'base64').toString('utf16le'),formProgram);
    assert.equal(opts.timeout,120000);
    const ui=JSON.parse(Buffer.from(opts.input,'base64').toString());
    dialogs.push(ui);
    return {status:failure?1:0,stdout:respond(ui)};
  });
  syncBuiltinESMExports();
  t.after(()=>{fake.mock.restore();syncBuiltinESMExports();});
  assert.equal(spawnSync,fake);
  await import('../dist/mobile-live.js');
  const start=call();
  const scan=()=>call({action:'scan',revision:start.revision});
  assert.equal(scan().error,'OWNER_DECLINED');
  assert.match(dialogs[0].decision,/扫码/);
  for(const value of ['小红书','Android','1.2.1',j.jobId,j.target.packageDigest,'布局和安全区','拒绝权限'])
    assert.ok(dialogs[0].text.includes(value));
  failure=true;
  assert.equal(scan().error,'OWNER_UI_UNAVAILABLE');
  failure=false;
  respond=()=>dialogs[0].challenge;
  assert.equal(scan().error,'OWNER_WITNESS_INVALID');
  const actualNow=Date.now;
  respond=ui=>{Date.now=()=>actualNow()+121000;return ui.challenge;};
  try {assert.equal(scan().error,'OWNER_WITNESS_INVALID');} finally {Date.now=actualNow;}
  assert.deepEqual(call(),start);
  respond=ui=>ui.challenge;
  const scanned=scan();
  assert.equal(scanned.state,'scanned');
  const used=dialogs.at(-1).challenge;
  const feedback=()=>call({action:'feedback',revision:scanned.revision,feedback:passes});
  respond=()=>used;
  assert.equal(feedback().error,'OWNER_WITNESS_INVALID');
  assert.equal(call({action:'feedback',revision:scanned.revision,feedback:{touch:{result:'fail',reason:'说明\n伪造'}}}).error,'INVALID_INPUT');
  respond=ui=>ui.challenge;
  const sheet=feedback();
  assert.equal(sheet.state,'feedback');
  assert.equal(sheet.ownerConfirmed,false);
  assert.match(dialogs.at(-1).decision,/保存本次反馈/);
  assert.match(dialogs.at(-1).text,/触摸　通过/);
  const confirm=()=>call({action:'confirm',revision:sheet.revision});
  respond=()=>'';
  assert.equal(confirm().error,'OWNER_DECLINED');
  assert.deepEqual(call(),sheet);
  respond=ui=>ui.challenge;
  assert.equal(confirm().ownerConfirmed,true);
  assert.match(dialogs.at(-1).decision,/亲自体验/);
  assert.equal(confirm().error,'REVISION_CHANGED');
  const n=dialogs.length;
  approve(seed().call);
  assert.equal(dialogs.length,n);
  const ios=call({os:'ios'});
  respond=ui=>{live.build('changed-during-dialog');return ui.challenge;};
  assert.equal(call({os:'ios',action:'scan',revision:ios.revision}).error,'CANDIDATE_CHANGED');
  assert.match(dialogs.at(-1).text,/iOS/);
  live.build();
  assert.equal(call().ownerConfirmed,true);
  const db=new DatabaseSync(path.join(process.env.MULTIPLAY_REGISTRY_BASE,'MultiPlay','delivery-live','delivery.sqlite'));
  try {
    db.prepare('UPDATE mobile_used SET event=?').run(hash('other operation'));
  } finally {db.close();}
  assert.equal(call().ownerConfirmed,false);
  assert.equal(call().state,'invalidated');
});
