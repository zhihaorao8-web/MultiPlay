import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { artifacts } from '../dist/artifacts.js';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { readerCandidate } from '../dist/registry/reader.js';
import { hash, scan } from '../dist/registry/files.js';

test('plan only links a verified batch to the corresponding original and shared files',t => {
  const base = mkdtempSync(path.join(tmpdir(),'multiplay-sample-'));
  t.after(()=>rmSync(base,{recursive:true,force:true}));
  const put = (dir,name,data) => {
    mkdirSync(dir,{recursive:true});
    writeFileSync(path.join(dir,name),typeof data==='string'?data:JSON.stringify(data));
  };
  const runId = 'a'.repeat(32);
  const original = path.join(base,'.local/phase4/original/games/reader-demo');
  const shared = path.join(base,'.local/phase4/shared');
  const home = path.join(base,'.local/phase5');
  const run = path.join(home,'runs',runId);
  const target = path.join(run,'xhs');
  put(original,'index.html','sample');
  put(original,'story.js','first');
  put(shared,'story.js','first');
  put(home,'current-xhs.json',{runId});
  const files = {'shared/story.js':hash('first')};
  const sourceDigest = hash(JSON.stringify(files));
  put(run,'manifest.json',{sourceDigest,files});
  put(target,'package.zip','fictional');
  put(target,'report.json',{status:'ok',target:'xhs',runId,sourceDigest,artifactDigest:hash('fictional')});
  const read = () => readerCandidate('reader-demo',scan(original,'index.html').digest,'xhs',base);
  assert.equal(read().artifactDigest,hash('fictional'));
  put(original,'story.js','newer');
  assert.equal(read(),null);
  put(original,'story.js','first');
  put(shared,'story.js','changed');
  assert.equal(read(),null);
  put(shared,'story.js','first');
  put(target,'package.zip','other');
  assert.equal(read(),null);
  put(home,'current-xhs.json',{runId:'b'.repeat(32)});
  assert.equal(read(),null);
});

test('reader ZIP and failed batch injection suite',() => {
  const tests = spawnSync('python',['-I','-B','test/reader_zip_test.py',process.execPath],
    {encoding:'utf8',timeout:30000,windowsHide:true});
  assert.ifError(tests.error);
  assert.equal(tests.status,0,tests.stderr);
});

test('reader operations reject arbitrary project paths, IDs, tool settings and stale build arguments',async () => {
  const projectId = 'reader-demo';
  for (const payload of [{projectId:'../other'},{projectId,path:'other'},{projectId,targets:['prod']},
    {projectId,allowUpdate:true},{projectId,runId:'a'.repeat(32)}]) {
    await assert.rejects(artifacts('build',payload),{name:'ZodError'});
  }
  await assert.rejects(artifacts('preview',{projectId,runId:'../'}),{name:'ZodError'});
});
