import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { hash } from '../dist/registry/files.js';
import { effects } from '../dist/delivery-protocol.js';

export const preload=['--import','./test/delivery-host.mjs'];
export function setup(t) {
  const base=mkdtempSync(path.join(tmpdir(),'交付 替身 '));
  t.after(()=>rmSync(base,{recursive:true,force:true}));
  const home=path.join(base,'MultiPlay');
  const root=path.join(home,'delivery-fixture');
  mkdirSync(root,{recursive:true});
  const env={...process.env,MULTIPLAY_REGISTRY_BASE:base,MULTIPLAY_FIXTURE_GRANT:randomUUID(),FAULT:'',
    LOCALAPPDATA:base,USERPROFILE:base,SKILLHUB_UPLOAD_HOME:'',SKILLHUB_UPLOAD_API_BASE:''};
  function put(name,value) {writeFileSync(path.join(base,name),JSON.stringify(value));}
  function make(platform='douyin',update=false,revision='') {
    env.MULTIPLAY_FIXTURE_GRANT=randomUUID();
    const dy=platform==='douyin';
    const bytes=Buffer.from('synthetic-'+platform+revision);
    const jobId=randomUUID();
    const target={projectId:'fiction',platform,environment:'prod',accountRef:'owner',ownerDigest:hash('private-subject'),
      title:'虚构样本',version:'1.2.1',sourceDigest:hash('source'),runId:'a'.repeat(32),packageDigest:hash(bytes),
      operation:update?'update':'create',binding:update?'987654':null,baseVersion:update?'1.2.0':null,
      coverDigest:dy?hash('cover'):null};
    if(revision) Object.assign(target,{version:'1.2.2',sourceDigest:hash(revision),runId:'b'.repeat(32),baseVersion:'1.2.1'});
    const prefix='artifacts/fiction/runs/'+target.runId+'/'+platform+'/';
    mkdirSync(path.join(home,prefix),{recursive:true});
    const file=path.join(home,prefix,dy?'official.zip':'package.zip');
    writeFileSync(file,bytes);
    const row={projectId:'fiction',status:'ok',target:platform,version:target.version,runId:target.runId,
      sourceDigest:target.sourceDigest,packageRef:prefix+'package.zip',bytes:bytes.length,
      kind:dy?'pre-conversion-offline':'h5-offline',artifactDigest:dy?hash('input'):hash(bytes)};
    if(dy) row.official={...row,kind:'official-local',check:'check-pack',cli:'1.3.1',inputDigest:row.artifactDigest,
      packageRef:prefix+'official.zip',artifactDigest:hash(bytes)};
    const work={id:target.binding??'12345678',title:target.title,version:target.baseVersion??'1.2.0',submitted:false,history:[]};
    const inventory={platform,environment:'prod',subject:'private-subject',authorized:true,complete:true,
      tool:dy?'1.3.1':'1.0.7',linked:target.binding,works:update?[work]:[]};
    const sync=()=>{put(platform+'.json',inventory);put(platform+'-row.json',row);};
    sync();
    function grant(action='upload',uploadReceipt=null,patch={}) {
      const g={mode:'fixture',jobId,action,target,expiresAt:new Date(Date.now()+600000).toISOString(),
        effects:action==='reconcile'?['lookup-only']:effects(target,action),uploadReceipt,
        ...(action==='reconcile'?{attempt:cli('status').pendingAttempt}:{}),
        ...(!dy?{gate:'CLI_VERSION_JSON:'+JSON.stringify({status:'current',version:'1.0.7',command:'redapp',env:'prod',tag:'latest'})}:{}),...patch};
      writeFileSync(path.join(root,env.MULTIPLAY_FIXTURE_GRANT+'.access.json'),JSON.stringify(g));
    }
    function cli(action='upload',confirm='',fault='',mode='fixture',host=true) {
      const r=spawnSync(process.execPath,[...(host?preload:[]),'dist/cli.js','platform','delivery','--mode',mode,
        '--job',jobId,'--action',action,...(confirm?['--confirm',confirm]:[]),'--json'],
        {windowsHide:true,encoding:'utf8',env:{...env,FAULT:fault}});
      if(r.status===9) return 'crash';
      assert.doesNotMatch(r.stdout,/private-subject|secret-id|secret-qr|example.invalid|12345678|虚构样本|交付 替身/);
      assert.ok(r.stdout,r.stderr);
      return JSON.parse(r.stdout);
    }
    grant();
    return {jobId,cli,target,grant,inventory,sync,row,work,file};
  }
  const writes=()=>existsSync(path.join(base,'writes'))?
    readFileSync(path.join(base,'writes'),'utf8').trim().split('\n').map(v=>JSON.parse(v)):[];
  return {make,writes,env,base};
}
