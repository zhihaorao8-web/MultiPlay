import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { tmpdir } from 'node:os';

// Use a new synthetic ledger on every run. Print only the fields needed for review.
process.env.LOCALAPPDATA=mkdtempSync(path.join(tmpdir(),'multiplay-review-'));
const {execute}=await import('../dist/rehearsal/service.js');
const cli=fileURLToPath(new URL('../dist/cli.js',import.meta.url));
const lines=['# 阶段 6 双端模拟记录','','由 `node scripts/rehearse.mjs` 在全新模拟库生成。每行是一端的操作后状态。次数为平台累计接收的上传、预览、发布页交接请求。两端都由用户本人提交。记录不含原始回执、路径或账号。','',
  '| 场景与步骤 | 平台 | 状态 | 下一步 | 审核 | 接收次数 | 最近事件 |',
  '|---|---|---|---|---|---|---|'];
function show(label,report) {
  for (const j of report.jobs) {
    const r=j.received;
    lines.push(`| ${label} | ${j.input.platform} | ${j.state} | ${j.next} | ${j.review} | ${r.upload}/${r.preview}/${r.submit} | ${j.history.at(-1).event} |`);
  }
}
const event=(jobId,event)=>execute('event',{jobId,event});
const init=await execute('simulate',{fixture:'review'});
const {releaseId,jobs:[dy,xhs]}=init;
const read=()=>execute('status',{releaseId});
show('建立批次',init);
async function race(action,label) {
  const {reviewCode}=await execute(action,{releaseId});
  assert(reviewCode);
  const send=()=>promisify(execFile)(process.execPath,[cli,'release',action,'--release',releaseId,
    '--confirm',reviewCode,'--json'],{windowsHide:true,timeout:20000});
  await Promise.all([send(),send()]);
  const result=await read();
  show(label,result);
  assert.deepEqual(result.jobs.map(j=>j.received[action]),[1,1]);
}
await event(xhs.jobId,'opaque');
await race('upload','并发上传，单端丢回执');
show('核对时仍不可见',await execute('resume',{releaseId}));
await event(xhs.jobId,'reveal');
show('仅恢复小红书',await execute('resume',{jobId:xhs.jobId}));
await race('preview','并发申请预览');
for (const j of [dy,xhs]) show('模拟扫码',await event(j.jobId,'scan'));
for (const j of [dy,xhs]) show('确认预览通过',await event(j.jobId,'pass'));
await race('submit','并发打开发布页');
for (const j of [dy,xhs]) show('模拟用户本人提交',await event(j.jobId,'web-posted'));
for (const j of [dy,xhs]) show('审核中',await event(j.jobId,'reviewing'));
show('驳回',await event(dy.jobId,'reject'));
show('通过',await event(xhs.jobId,'approve'));
show('上线',await event(xhs.jobId,'live'));
const final=await execute('resume',{releaseId});
show('再次恢复',final);
for (const j of final.jobs) assert.deepEqual(j.received,{upload:1,preview:1,submit:1});
for (const [key,label] of [['package','改包'],['account','换账号'],['revoke','撤销权限']]) {
  const {jobs:[{jobId}]}=await execute('simulate',{fixture:key,targets:['douyin']});
  const {reviewCode}=await execute('upload',{jobId});
  await event(jobId,key);
  const result=await execute('upload',{jobId,confirm:reviewCode});
  assert.equal(result.confirmation,'invalid');
  assert.equal(result.jobs[0].received.upload,0);
  show(label+'后提交旧确认',result);
}
const partial=await execute('simulate',{fixture:'partial'});
await event(partial.jobs[1].jobId,'refused');
const scope={releaseId:partial.releaseId};
const plan=await execute('upload',scope);
const before=await execute('upload',{...scope,confirm:plan.reviewCode});
show('受理前拒绝',before);
const after=await execute('resume',scope);
show('恢复失败端',after);
assert.deepEqual(after.jobs[0],before.jobs[0]);
assert.equal(after.jobs[1].received.upload,1);
console.log(lines.join('\n'));
