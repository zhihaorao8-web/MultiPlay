import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { queryKey } from '../dist/status/contracts.js';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const mcp = fileURLToPath(new URL('../dist/mcp.js', import.meta.url));
const ref = 'a'.repeat(24);
const opts = ['--project','book'];
const title = '同名作品';
const registration = ['project','register',...opts,'--name',title];
const status = ['project','status',...opts];
const plan = ['release','plan',...opts];
const binding = { projectId:'book', platform:'xhs', accountRef:'primary', bindingRef:'one', remoteRef:ref };
const bind = ['project','bind',...opts,'--platform','xhs','--account-ref','primary','--binding-ref','one','--remote-ref',ref];

function fixture(t) {
  const base = mkdtempSync(path.join(tmpdir(),'MultiPlay 作品 '));
  t.after(() => rmSync(base, { recursive:true, force:true }));
  const work = path.join(base,'原作 空格');
  const local = path.join(base,'Local');
  mkdirSync(local);
  const home = path.join(local,'MultiPlay');
  const file = path.join(home,'registry.sqlite');
  const env = { LOCALAPPDATA:local, USERPROFILE:base, APPDATA:base,
    ...(process.env.SystemRoot && { SystemRoot:process.env.SystemRoot }) };
  function put(dir, name, contents) {
    const dest = path.join(dir,name);
    mkdirSync(path.dirname(dest), { recursive:true });
    writeFileSync(dest, typeof contents === 'string' ? contents : JSON.stringify(contents));
  }
  put(work,'index.html','<html>fixture</html>');
  const params = ['--permission','--allow-fs-read=*','--allow-fs-write=' + local,cli];
  function run(args, code = 0) {
    const out = spawnSync(process.execPath,[...params,...args,'--json'], {
      env, cwd:base, timeout:12000, windowsHide:true, encoding:'utf8',
    });
    assert.ifError(out.error);
    assert.equal(out.status,code,out.stdout + out.stderr);
    assert.equal(out.stderr,'');
    assert(!out.stdout.includes('private-value') && !out.stdout.includes('原作 空格'));
    const value = JSON.parse(out.stdout);
    return value.data ?? value.error;
  }
  const concurrent = async args => JSON.parse((await promisify(execFile)(process.execPath,
    [...params,...args,'--json'],{env, cwd:base,timeout:12000, windowsHide:true})).stdout).data;
  const register = () => run([...registration,'--path',work,'--version','1.2.0']);
  return { base,work,local,home,file,env,put,run,concurrent,register };
}

test('stable ID, explicit name conflicts, path uniqueness, moved project and manual relocation', t => {
  const f = fixture(t);
  const a = f.register();
  assert(a.created);
  assert(!f.register().created);
  const other = path.join(f.base,'another');
  const second = ['project','register','--project','other','--name',title,'--path'];
  assert.equal(f.run([...second,f.work],2).code,'PROJECT_CONFLICT');
  f.put(other,'index.html','second');
  assert.deepEqual(f.run([...second,other]).sameNameIds,['book']);
  assert.equal(f.run(['project','list']).projects.length,2);
  const moved = path.join(f.base,'moved');
  renameSync(f.work,moved);
  assert(f.run(status,1).issues.includes('PROJECT_MISSING_OR_UNREADABLE'));
  const change = ['project','update',...opts,'--path',moved,'--name','新名字'];
  assert.equal(f.run(change).state,'review');
  assert(!f.run(status,1).available);
  const updated = f.run([...change,'--expected-digest',a.recordedDigest]);
  assert.equal(updated.projectId,'book');
  assert.equal(updated.name,'新名字');
  assert(updated.available);
  assert.equal(f.run(status,1).versions.length,1);
});

test('directory traversal and unknown parameters fail without exposing input or writing to source', t => {
  const f = fixture(t);
  const link = path.join(f.base,'link');
  symlinkSync(f.work,link,'junction');
  assert.equal(f.run([...registration,'--path',link],2).code,'INVALID_PATH');
  assert.equal(f.run([...registration,'--path',f.work,'--entry','../private-value.html'],2).code,'INVALID_PATH');
  assert.equal(f.run([...status,'--command','private-value'],2).code,'INVALID_INPUT');
  assert.deepEqual(readdirSync(f.work),['index.html']);
});

test('source and version history, stale inputs, candidate changes and cross-process plan recovery', t => {
  const f = fixture(t);
  const first = f.register();
  const one = f.run(plan,1);
  assert(one.targets.every(r => r.gaps.includes('BUILD_REQUIRED') && r.gaps.includes('MISSING_BINDING')));
  assert.deepEqual(one.allowedActions,['plan']);
  f.put(f.work,'.douyin-interact-bridge-cli/state.json','private-value');
  f.put(f.work,'credentials.json','private-value');
  f.put(f.work,'dist/package.zip','ignored');
  assert.deepEqual(f.run(plan,1),one);
  const recall = ['release','status','--task',one.taskId];
  assert(!f.run(recall,1).stale);
  f.put(f.home,`candidates/book/${one.sourceDigest}/xhs/package.zip`,'not a verified package');
  assert(f.run(recall,1).changes.includes('MATERIALS_CHANGED'));
  const next = f.run(plan,1);
  assert.equal(next.targets[1].build,'candidate_unverified');
  assert.notEqual(next.taskId,one.taskId);
  f.put(f.work,'index.html','<html>V2</html>');
  f.put(f.work,'assets/one.js','placeholder');
  assert(f.run(recall,1).changes.includes('SOURCE_CHANGED'));
  assert.equal(f.run([...plan,'--source-digest',first.recordedDigest],2).code,'SOURCE_CHANGED');
  const d = f.run(status,1);
  assert.deepEqual(d.diff,{added:1,changed:1,removed:0});
  const update = ['project','update',...opts,'--expected-digest',d.sourceDigest,'--version'];
  assert.equal(f.run([...update,'1.2.0'],2).code,'VERSION_CONFLICT');
  f.run([...update,'1.10.0']);
  assert.deepEqual(f.run(status,1).versions.map(v=>v.version),['1.10.0','1.2.0']);
  assert.equal(f.run(plan,1).targets[1].build,'pending');
});

test('binding review is exact, supports multiple volumes/accounts, and never merges by title', t => {
  const f = fixture(t);
  f.register();
  const preview = f.run(bind);
  assert.equal(preview.state,'review');
  assert.equal(f.run(status,1).platforms[1].bindings.length,0);
  assert.equal(f.run([...bind,'--volume','part2','--confirm',preview.reviewCode],2).code,'REVIEW_CHANGED');
  f.run([...bind,'--confirm',preview.reviewCode]);
  const second = bind.map(v => v === 'one' ? 'two' : v === ref ? 'b'.repeat(24) : v);
  assert.equal(f.run(second,2).code,'BINDING_CONFLICT');
  const volume = [...second,'--volume','part2'];
  f.run([...volume,'--confirm',f.run(volume).reviewCode]);
  assert(f.run([...status,'--account-ref','other'],1).platforms[1].issues.includes('ACCOUNT_CHANGED'));
  const alt = bind.map(v => v === 'primary' ? 'other' : v);
  f.run([...alt,'--confirm',f.run(alt).reviewCode]);
  const both = f.run(status,1).platforms[1];
  assert.equal(both.bindings.length,3);
  assert(both.issues.includes('ACCOUNT_SELECTION_REQUIRED'));
  assert.equal(f.run([...plan,'--account-ref','primary'],1).targets[1].bindings.length,2);
  assert.equal(f.run(bind.map(v => v === 'primary' ? 'current' : v),2).code,'INVALID_INPUT');

  const other = path.join(f.base,'another');
  f.put(other,'index.html','another account, same title');
  f.run(['project','register','--project','other','--name',title,'--path',other]);
  const sameTitle = bind.map(v => v === 'book' ? 'other' : v === 'primary' ? 'third' : v);
  f.run([...sameTitle,'--confirm',f.run(sameTitle).reviewCode]);
  const separate = f.run(['project','status','--project','other'],1);
  assert.deepEqual(separate.sameNameIds,['book']);
  assert.deepEqual(separate.platforms[1].bindings.map(b => b.accountRef),['third']);
  const original = f.run([...plan,'--account-ref','third'],1);
  assert(original.issues.includes('DUPLICATE_TITLE'));
  assert(original.targets[1].gaps.includes('ACCOUNT_CHANGED'));
  assert.deepEqual(original.targets[1].bindings,[]);
});

test('bound snapshot uses platform, scope, account and ref with numeric version ordering; no live fallback', t => {
  const f = fixture(t);
  f.register();
  f.run([...bind,'--confirm',f.run(bind).reviewCode]);
  const key = queryKey({ ...binding, environment:'prod', scope:'bound' });
  const item = { ref, version:'1.10.0', status:'审核中', submission:'未知', audit:'审核中' };
  const timestamp = '2001-05-01T00:00:00.000Z';
  const snap = {schemaVersion:1,operation:'platform_status',requestedSource:'live',results:[{
    platform:'xhs',scope:'bound',queryKey:key,source:'live',environment:'prod',asOf:timestamp,
    state:'ok',coverage:'complete',nextPage:null,items:[item],issues:[],debug:'private-value',
  }]};
  const filename = 'xhs.prod.primary.bound.one.snapshot.json';
  f.put(f.home,filename,snap);
  const report = f.run(status,1);
  const remote = report.platforms[1].bindings[0].remote;
  assert.equal(remote.asOf,timestamp);
  assert.equal(remote.comparison,'remote_newer');
  const task = f.run(plan,1);
  assert(task.targets[1].gaps.includes('REMOTE_NEWER'));
  item.ref = 'f'.repeat(24);
  f.put(f.home,filename,snap);
  assert(f.run(status,1).platforms[1].issues.includes('BINDING_MISMATCH'));
  assert(f.run(['release','status','--task',task.taskId],1).changes.includes('BINDING_OR_SNAPSHOT_CHANGED'));
});

test('two concurrent CLI writers create only one project and one confirmed binding', async t => {
  const f = fixture(t);
  const args = [...registration,'--path',f.work];
  const rows = await Promise.all([f.concurrent(args),f.concurrent(args)]);
  assert.equal(rows.filter(r => r.created).length,1);
  const request = [...bind,'--confirm',f.run(bind).reviewCode];
  await Promise.all([f.concurrent(request), f.concurrent(request)]);
  const report = f.run(status,1);
  assert.equal(report.platforms[1].bindings.length,1);
  assert.equal(report.versions.length,1);
});

test('database restore rehearses, saves rollback, and leaves a corrupt backup unapplied', t => {
  const f = fixture(t);
  const first = f.register();
  const task = f.run(plan,1);
  const {backupId} = f.run(['registry','backup']);
  f.run(['project','update',...opts,'--name','变更后','--expected-digest',first.recordedDigest]);
  const request = ['registry','restore','--backup',backupId];
  assert.equal(f.run(request).state,'review');
  assert.equal(f.run(status,1).name,'变更后');
  const restored = f.run([...request,'--confirm',backupId]);
  assert.equal(restored.state,'restored');
  assert.equal(f.run(status,1).name,title);
  assert.equal(f.run(['release','status','--task',task.taskId],1).name,title);
  f.run(['registry','restore','--backup',restored.rollbackId,'--confirm',restored.rollbackId]);
  assert.equal(f.run(status,1).name,'变更后');
  f.put(f.home,'backups/'+backupId+'.sqlite','broken');
  assert.equal(f.run([...request,'--confirm',backupId],2).code,'BACKUP_INVALID');
  assert.equal(f.run(status,1).name,'变更后');
});

test('schema 1 is backed up before migration, and newer schemas are refused', t => {
  const f = fixture(t);
  f.register();
  const db = new DatabaseSync(f.file);
  db.exec('DROP TABLE plans; DROP TABLE bindings; PRAGMA user_version=1');
  db.close();
  assert.equal(f.run(status,1).name,title);
  const backups = readdirSync(path.join(f.home,'backups')).filter(p => !p.startsWith('verified-') && p.endsWith('.sqlite'));
  assert.equal(backups.length,1);
  const old = new DatabaseSync(path.join(f.home,'backups',backups[0]), {readOnly:true});
  assert.equal(old.prepare('PRAGMA user_version').get().user_version,1);
  old.close();
  const current = new DatabaseSync(f.file);
  assert.equal(current.prepare('PRAGMA user_version').get().user_version,2);
  current.exec('PRAGMA user_version=99');
  current.close();
  assert.equal(f.run(status,2).code,'DB_INVALID');
});

test('MCP asks the host before binding, CLI and new sessions share plans without network or child execution', async t => {
  const f = fixture(t);
  f.register();
  let approval = false;
  let asked = 0;
  async function connect() {
    const transport = new StdioClientTransport({
      command:process.execPath, args:['--permission','--allow-fs-read=*','--allow-fs-write='+f.local,mcp],
      cwd:f.base, env:f.env, stderr:'pipe',
    });
    const client = new Client({ name:'fixture',version:'1' }, { capabilities:{ elicitation:{ form:{} } } });
    client.setRequestHandler(ElicitRequestSchema, async ({ params }) => {
      asked++;
      assert(params.message.includes(binding.remoteRef));
      return approval ? { action:'accept', content:{ approved:true } } : { action:'decline' };
    });
    await client.connect(transport);
    return client;
  }
  const c = await connect();
  let saved;
  try {
    const call = (name, args) => c.callTool({ name, arguments:args });
    const bad = await call('project_bind', { ...binding, confirm:'0'.repeat(64) });
    assert.equal(bad.isError,true);
    assert.equal(asked,0);
    const preview = await call('project_bind',binding);
    assert.equal(preview.structuredContent.data.state,'review');
    assert.equal(f.run(status,1).platforms[1].bindings.length,0);
    approval=true;
    const applied = await call('project_bind',binding);
    assert.equal(applied.structuredContent.data.state,'bound');
    assert.equal(asked,2);
    saved = (await call('release_plan',{projectId:'book'})).structuredContent.data;
    assert.deepEqual(f.run(plan,1),saved);
    assert.equal((await call('release_plan',{projectId:'book',source:'live'})).isError,true);
    assert.equal((await call('project_status',{projectId:'book',path:'private-value'})).isError,true);
    assert(!JSON.stringify(saved).includes('原作 空格'));
  } finally { await c.close(); }
  const other = await connect();
  try {
    const result = await other.callTool({name:'release_status',arguments:{taskId:saved.taskId}});
    assert.equal(result.structuredContent.data.stale,false);
    assert.deepEqual(result.structuredContent.data.targets,saved.targets);
    const project = await other.callTool({name:'project_status',arguments:{projectId:'book'}});
    assert.equal(project.structuredContent.data.platforms[1].bindings[0].remoteRef,ref);
  } finally { await other.close(); }
});
