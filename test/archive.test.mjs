import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { hash,scan } from '../dist/registry/files.js';
import { mobileCandidate } from '../dist/mobile-candidate.js';

// Only a disposable copy sees this SDK and pack stub. The app, artifact check and archive path stay unchanged.
const stub=String.raw`
def fake_dy(command,work,code):
    if command=='check':
        return dict(ok=True)
    assert command=='pack'
    dest=work/'.douyin-interact-bridge-cli/douyin-interact-content.zip'
    dest.parent.mkdir()
    with zipfile.ZipFile(dest,'x') as z:
        for name in ('game.js','game.json','project.config.json','detail/game.js'):
            z.writestr(zipfile.ZipInfo(name),'{}')
        z.writestr(zipfile.ZipInfo('dy-build-meta.json'),json.dumps(dict(engine='h5-canvas',
            cli_version='1.3.1',sdk_version='3.0.0',sdk_sha256=SDK_HASH[:12],h5_adapter_version='fixture')))
    return dict(ok=True,zip=str(dest),sha256=sha(dest.read_bytes()))
base.official.dy_gate=lambda:None
base.official.dy=fake_dy
`;
function fixture(t) {
  mkdirSync('.local',{recursive:true});
  const root=mkdtempSync(path.resolve('.local','归档 测试-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const home=path.join(root,'MultiPlay');
  const copy=path.join(root,'copy');
  const put=(name,data)=>{
    const file=path.join(root,name);
    mkdirSync(path.dirname(file),{recursive:true});writeFileSync(file,data);
  };
  cpSync('dist',path.join(root,'dist'),{recursive:true});
  cpSync('samples/travel-canvas-v2',copy,{recursive:true});
  for(const name of ['project_build','reader_build','reader_zip']) put('scripts/'+name+'.py',readFileSync('scripts/'+name+'.py'));
  put('node_modules/typescript/package.json','{"version":"fixture"}');
  const sdk='/* fake */';
  put('.local/runtime/douyin/3.0.0/douyin-interact-bridge-sdk.js',sdk);
  const runner=readFileSync('scripts/canvas_build.py','utf8').replace(/SDK_HASH = '[a-f0-9]+'/,"SDK_HASH = '"+hash(sdk)+"'")
    .replace("if __name__=='__main__':",stub+"\nif __name__=='__main__':");
  assert.ok(runner.includes('base.official.dy=fake_dy'));
  put('scripts/canvas_build.py',runner);
  const env={...process.env,MULTIPLAY_REGISTRY_BASE:root,LOCALAPPDATA:root,MULTIPLAY_OFFICIAL_BUILD:''};
  function cli(...args) {
    const r=spawnSync(process.execPath,['dist/cli.js',...args,'--json'],{cwd:root,env,encoding:'utf8',windowsHide:true});
    assert.ok(r.stdout,r.stderr);
    assert(!r.stdout.includes('归档 测试'));
    return JSON.parse(r.stdout);
  }
  assert.equal(cli('project','register','--project','sample','--name','虚构','--version','1.2.1','--path',copy).status,'ok');
  const build=(official=true)=>{
    env.MULTIPLAY_OFFICIAL_BUILD=official?'sample:douyin:'+scan(copy).digest:'';
    const row=cli('build','--project','sample','--targets','douyin').results[0];
    env.MULTIPLAY_OFFICIAL_BUILD='';
    assert.equal(row.status,'ok',JSON.stringify(row));
    return row;
  };
  const row=build();
  const pin=(code,run=row.runId)=>cli('archive','--project','sample','--run',run,...(code?['--confirm',code]:[]));
  const file=ref=>path.join(home,ref);
  return {root,copy,home,env,cli,build,row,pin,file};
}
test('CLI reviews, MCP pins, a fresh process reuses verified ZIP with no delivery authority',async t=>{
  const {root,row,pin,env,file,cli,home}=fixture(t);
  const preview=pin();
  assert.equal(preview.status,'review',JSON.stringify(preview));
  assert(!existsSync(path.join(home,'archives')));
  assert.equal(pin(row.artifactDigest).error.code,'ARCHIVE_CONFIRM_CHANGED');
  const client=new Client({name:'archive-test',version:'1'});
  await client.connect(new StdioClientTransport({command:process.execPath,args:[path.join(root,'dist/mcp.js')],env}));
  t.after(()=>client.close());
  const call=extra=>client.callTool({name:'project_archive',arguments:{projectId:'sample',runId:row.runId,...extra}});
  assert.equal((await call({path:row.packageRef})).isError,true);
  const fixed=(await call({confirm:preview.reviewCode})).structuredContent;
  assert.equal(fixed.status,'pinned',JSON.stringify(fixed));
  assert.equal(fixed.uploadAuthorized,false);
  assert.equal(fixed.uploaded,false);
  assert.equal(hash(readFileSync(file(fixed.manifestRef))),preview.reviewCode);
  assert.deepEqual(readFileSync(file(fixed.packageRef)),readFileSync(file(row.official.packageRef)));
  assert.notEqual(fixed.packageDigest,row.artifactDigest);
  assert.deepEqual(pin(),fixed);
  assert.deepEqual((await call({})).structuredContent,fixed);
  assert.equal(cli('platform','delivery','--mode','live','--job',randomUUID(),'--action','upload',
    '--confirm',preview.reviewCode).error,'TRANSPORT_DISABLED');
  assert(!existsSync(path.join(home,'delivery-live')));
});
test('pinned archive and manifest cannot be overwritten or silently repaired',t=>{
  const {pin,file,row}=fixture(t);
  const fixed=pin(pin().reviewCode);
  for(const name of [fixed.packageRef,fixed.manifestRef]) {
    const original=readFileSync(file(name));
    writeFileSync(file(name),'modified');
    assert.equal(pin(fixed.reviewCode).error.code,'ARCHIVE_CHANGED');
    assert.equal(readFileSync(file(name),'utf8'),'modified');
    writeFileSync(file(name),original);
  }
  writeFileSync(file(row.official.evidenceRef),'{}');
  assert.equal(pin().error.code,'BATCH_CHECK_FAILED');
});
test('wrong or superseded batches, identical new ZIP, conversion input and source changes reject reuse',t=>{
  const {pin,build,copy,row,root}=fixture(t);
  const old=process.env.MULTIPLAY_REGISTRY_BASE;
  process.env.MULTIPLAY_REGISTRY_BASE=root;
  t.after(()=>{
    if(old===undefined) delete process.env.MULTIPLAY_REGISTRY_BASE;
    else process.env.MULTIPLAY_REGISTRY_BASE=old;
  });
  const selected=()=>mobileCandidate({...row,platform:'douyin',packageDigest:row.official.artifactDigest});
  assert.equal(selected()?.runId,row.runId);
  const previous=pin(pin().reviewCode);
  assert.equal(pin(undefined,'0'.repeat(32)).error.code,'BATCH_CHECK_FAILED');
  const next=build();
  assert.equal(next.official.artifactDigest,row.official.artifactDigest);
  assert.equal(selected()?.runId,next.runId);
  assert.equal(pin(previous.reviewCode,next.runId).error.code,'ARCHIVE_CONFIRM_CHANGED');
  assert.equal(pin().error.code,'BATCH_CHECK_FAILED');
  const input=build(false);
  assert.equal(selected(),null);
  assert.equal(pin(undefined,input.runId).error.code,'OFFICIAL_REQUIRED');
  writeFileSync(path.join(copy,'app/list.js'),'// changed');
  assert.equal(pin(undefined,input.runId).error.code,'BATCH_CHECK_FAILED');
});
test('ZIP timestamp-only change invalidates prior review even with matching regenerated checks',t=>{
  const {pin,row,file}=fixture(t);
  const first=pin();
  const zip=readFileSync(file(row.official.packageRef));
  const central=zip.indexOf(Buffer.from('504b0102','hex'));
  assert(central>0);
  zip.writeUInt16LE(1,10);
  zip.writeUInt16LE(1,central+12);
  writeFileSync(file(row.official.packageRef),zip);
  assert.equal(pin().error.code,'BATCH_CHECK_FAILED');
  for(const ref of [row.official.evidenceRef,row.reportRef]) {
    const updated=readFileSync(file(ref),'utf8').replace(row.official.artifactDigest,hash(zip));
    writeFileSync(file(ref),updated);
    if(ref===row.reportRef) writeFileSync(file(ref.replace('report.json','report.sha256')),hash(updated));
  }
  const next=pin();
  assert.equal(next.status,'review',JSON.stringify(next));
  assert.notEqual(next.reviewCode,first.reviewCode);
  assert.equal(pin(first.reviewCode).error.code,'ARCHIVE_CONFIRM_CHANGED');
});
