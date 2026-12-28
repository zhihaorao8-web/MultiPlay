import path from 'node:path';
import { z } from 'zod';
import { bytes } from './delivery-proof.js';
import type { Target,Upload } from './delivery-protocol.js';
import { hash,localPath } from './registry/files.js';
import { digest,ensure,fingerprint } from './rehearsal/model.js';

const line=z.string().trim().min(1).max(500).regex(/^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}「」]+$/u);
const schema=z.strictObject({
  targetDigest:digest,uploadReceipt:digest,title:line,description:line,details:line,coverDigest:digest,
  expiresAt:z.iso.datetime({offset:true}),
  gate:z.string().max(2048).optional(),
  directory:z.string().optional(),styleEvidenceDigest:digest.optional(),
});
function image(root:string,name:string,expected:string) {
  const data=bytes(root,name,8*1024*1024);
  ensure(hash(data)===expected && data.length>24 && data.subarray(0,8).toString('hex')==='89504e470d0a1a0a' &&
    data.subarray(12,16).toString()==='IHDR' && [16,20].every(i=>data.readUInt32BE(i)>0 && data.readUInt32BE(i)<=8192),
    'PAGE_IMAGE_CHANGED');
  return data.toString('base64');
}
export function materials(root:string,t:Target,u:Upload) {
  const raw=bytes(root,'materials.json',16384);
  const m=schema.parse(JSON.parse(raw.toString().replace(/^\uFEFF/,'')));
  const expires=Date.parse(m.expiresAt);
  ensure(expires>Date.now() && expires<=Date.now()+900000,'PAGE_AUTH_EXPIRED');
  ensure(m.targetDigest===fingerprint(t) && m.uploadReceipt===u.receipt && m.title===t.title,'PAGE_TARGET_CHANGED');
  const images=[image(root,'cover.png',m.coverDigest)];
  let stateDigest=null;
  if(t.platform==='douyin') {
    ensure(m.coverDigest===t.coverDigest && m.directory && path.isAbsolute(m.directory) && !m.gate &&
      m.styleEvidenceDigest && m.styleEvidenceDigest!==m.coverDigest,'STYLE_EVIDENCE_REQUIRED');
    images.push(image(root,'style.png',m.styleEvidenceDigest));
    const rawState=bytes(path.join(localPath(m.directory),'.douyin-interact-bridge-cli'),'state.json',1048576);
    const state=JSON.parse(rawState.toString());
    ensure(state.task_id===u.ref && state.last_upload?.version===t.version &&
      state.last_upload?.platform==='mobile' && state.last_upload?.package_sha256===t.packageDigest,'PAGE_TARGET_CHANGED');
    stateDigest=hash(rawState);
  } else ensure(m.gate && !m.directory && !m.styleEvidenceDigest,'PAGE_MATERIALS_INVALID');
  return {m,images,expires,seal:fingerprint([hash(raw),stateDigest])};
}
export const portal='https://creator.xiaohongshu.com/new/red-app';
export function notice(t:Target) {
  return (t.platform==='xhs'?'仅打开小红书通用创作入口，请本人选择对应作品并核对版本。':'仅请求打开抖音同版投稿页。')+
    '请本人核对网页账号、作品、实传包及资料。发布、投稿或送审只由本人点击。';
}
export function prompt(t:Target,u:Upload,jobId:string,pack:ReturnType<typeof materials>,challenge:string) {
  const {m,images}=pack;
  const dy=t.platform==='douyin';
  const text=[
    notice(t),'本次允许查询本人账号、权限和作品状态，核对通过后只打开一次。'+
      (dy?'官方工具可能自动更新。':'工具可能发送遥测。'),
    '正式环境 · '+t.accountRef+' · '+t.projectId+' · '+t.version,
    '账号摘要 '+t.ownerDigest,'任务 '+jobId,'上传标识 '+u.ref,'原作品 '+(t.binding??'新建'),
    '实传 SHA-256 '+u.digest,'Android 和 iOS 均经本人确认，九项反馈均通过。',
    '标题「'+m.title+'」','简介「'+m.description+'」','资料「'+m.details+'」',
    '右上为封面 '+m.coverDigest,
    ...(dy?['右下须为该任务、版本的官方首屏样式通过凭据。仅有阶段号、截图不清或无法核对，请拒绝。']:[]),
    '本次最迟有效至 '+m.expiresAt+'，两分钟内决定。关闭或拒绝不打开。',
  ].join('\r\n');
  const decision=dy?'本人已核实资料及同版首屏审核通过，授权本次查询并仅打开投稿页':
    '本人已核实资料，授权本次查询并仅打开通用入口，由我选择作品';
  return JSON.stringify({caption:'MultiPlay · 本人授权打开官方页面',text,images,decision,challenge});
}
