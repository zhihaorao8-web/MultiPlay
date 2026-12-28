import { randomUUID } from 'node:crypto';
import { lstatSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { read } from './delivery.js';
import { pageInventory } from './delivery-process.js';
import { grant,identity,request,verify } from './delivery-protocol.js';
import { regularFile } from './installations.js';
import { nativeDialog } from './mobile-dialog.js';
import { localPath } from './registry/files.js';
import { materials,notice,portal,prompt } from './page-materials.js';
import { inspectDelivery } from './recover.js';
import { homeDir,transaction } from './registry/database.js';
import { digest,ensure,fingerprint,now,Stopped,uuid } from './rehearsal/model.js';
import { execute } from './status/runtime.js';

const target=grant.shape.target;
const input=target.pick({projectId:true,platform:true,version:true}).extend({
  mode:request.shape.mode,jobId:uuid,confirm:digest.optional(),status:z.boolean().optional(),
  witness:z.enum(['opened','submitted']).optional(),
});
type Input=z.infer<typeof input>;
type Host={dialog:(data:string)=>string;runner?:typeof execute};
let host:Host|undefined;
// A substituted process always selects the fixture ledger. No client can install a host.
export function attachPageFixture(value:Required<Host>) {
  ensure(!host && typeof value.runner==='function','INVALID_HOST');
  host=Object.freeze({...value});
}
export function enablePageDesktop() {
  ensure(!host,'INVALID_HOST');
  host=Object.freeze({dialog:(data:string)=>nativeDialog(data)});
}
function job(db:DatabaseSync,r:Input) {
  const j=read(db,r.jobId);
  ensure(j && j.jobId===r.jobId && j.mode===r.mode,'PAGE_JOB_REQUIRED');
  const t=target.parse(j.target);
  ensure(t.platform===r.platform && t.projectId===r.projectId && t.version===r.version,'PAGE_TARGET_CHANGED');
  return {...j,target:t};
}
function previous(db:DatabaseSync,slot:string,jobId?:string) {
  if(!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='page_attempts'").get()) return null;
  if(jobId) ensure(!db.prepare('SELECT 1 FROM page_attempts WHERE slot=? AND job<>?').get(slot,jobId),'PAGE_OTHER_JOB');
  return db.prepare('SELECT requestedAt,launcher,openedAt,submittedAt FROM page_attempts WHERE slot=?').get(slot)??null;
}
// A later, independent owner report. No platform process, page or status query is available here.
function recordOwnerReport(db:DatabaseSync,r:Input,slot:string,signal:AbortSignal) {
  const prior=previous(db,slot,r.jobId);
  const opened=r.witness==='opened';
  ensure(prior && (opened?!prior.openedAt:prior.openedAt && !prior.submittedAt),'PAGE_REPORT_ORDER');
  const j=job(db,r);
  ensure(host && j.upload && !signal.aborted,'PAGE_AUTH_REQUIRED');
  const issued=Date.now();
  const challenge=fingerprint([randomUUID(),issued,slot,r.jobId,r.witness,prior]);
  const decision=opened?'我已亲眼看到对应官方页面打开':'我已亲自在官方网页提交这个作品版本';
  const text=['仅记录本人口述，绝不会打开页面或提交。未完成或不确定请拒绝。',
    r.platform+' · '+r.projectId+' · '+j.target.accountRef+' · '+r.version,
    '任务 '+r.jobId,'实传包 '+j.upload.digest,'原请求 '+prior.requestedAt,decision].join('\r\n');
  const reply=host.dialog(JSON.stringify({caption:'MultiPlay · 本人补记交接结果',decision,text,challenge}));
  const elapsed=Date.now()-issued;
  ensure(reply===challenge && elapsed>=0 && elapsed<120000 && !signal.aborted,'OWNER_DECLINED');
  return transaction(db,()=>{
    ensure(fingerprint(job(db,r))===fingerprint(j) && fingerprint(previous(db,slot,r.jobId))===fingerprint(prior),
      'PAGE_AUTH_CHANGED');
    db.prepare(opened?'UPDATE page_attempts SET openedAt=?,openedProof=? WHERE slot=?':
      'UPDATE page_attempts SET submittedAt=?,submittedProof=? WHERE slot=?').run(now(),challenge,slot);
    return previous(db,slot,r.jobId);
  });
}
function snapshot(db:DatabaseSync,r:Input,root:string) {
  const j=job(db,r);
  const t=j.target,u=j.upload;
  ensure(u && j.preview && !j.pending,'PAGE_DELIVERY_REQUIRED');
  const checked=inspectDelivery(db,root,r.mode,j,'page');
  ensure(checked.state==='qr_created' && checked.uploadReceipt===u.receipt && checked.previewReceipt===j.preview.receipt &&
    checked.uploadedDigest===t.packageDigest && checked.phones,'PAGE_DELIVERY_UNPROVEN');
  const revisions=(['android','ios'] as const).map(os=>{
    const phone=checked.phones![os];
    ensure((r.mode==='live'?phone.ownerConfirmed:phone.state==='fixture_confirmed') &&
      Object.values(phone.checks).every(result=>result==='pass'),'PAGE_PHONE_REQUIRED');
    return digest.parse(phone.revision);
  });
  ensure(!db.prepare(`SELECT 1 FROM jobs WHERE id<>? AND json_extract(data,'$.pending') IS NOT NULL
    AND json_extract(data,'$.target.platform')=? AND json_extract(data,'$.target.ownerDigest')=?`)
    .get(r.jobId,t.platform,t.ownerDigest),'RECONCILE_ORIGINAL');
  const pack=materials(path.join(root,'pages',r.jobId),t,u);
  return {t,u,pack,reviewCode:fingerprint([j,revisions,pack.seal])};
}
function destination(platform:Input['platform'],directory:string|undefined,version:string) {
  if(platform==='xhs') {
    const file=regularFile((host?.runner?process.env.MULTIPLAY_REGISTRY_BASE:process.env.SystemRoot)??'','explorer.exe');
    ensure(file,'BROWSER_UNAVAILABLE');
    return {file:file.full,args:[portal],name:'creator-portal'};
  }
  const file=regularFile(process.env.LOCALAPPDATA??'','Programs','douyin-interact-bridge-cli','douyin-interact-bridge-cli.exe');
  ensure(file && directory,'TOOL_MISSING');
  return {file:file.full,args:['publish',directory,'--version',version,'--json'],name:'versioned-page'};
}
async function handoff(db:DatabaseSync,r:Input,root:string,signal:AbortSignal) {
  const {target:t}=job(db,r);
  const simulated=r.mode==='fixture';
  // One slot per release, even if the same package was uploaded again under another local job.
  const slot=fingerprint([r.mode,t.platform,t.environment,t.ownerDigest,t.projectId,t.version]);
  const common={operation:'release_page',mode:r.mode,simulated,jobId:r.jobId,projectId:t.projectId,
    platform:t.platform,accountRef:t.accountRef,version:t.version,manualWeb:true,notice:notice(t),
    observationSource:simulated?'fixture':'owner_report'};
  if(r.witness) return {...common,state:simulated?'fixture_owner_report':'owner_report',
    evidence:recordOwnerReport(db,r,slot,signal)};
  const prior=previous(db,slot,r.jobId);
  if(r.status) return {...common,state:prior?'attempted':'no_request',evidence:prior};
  ensure(!prior,'PAGE_ALREADY_ATTEMPTED');
  const initial=transaction(db,()=>snapshot(db,r,root));
  const {u,pack,reviewCode}=initial;
  const summary={...common,uploadedDigest:u.digest,materialsDigest:pack.seal};
  if(!r.confirm) return {...summary,state:'review',reviewCode};
  ensure(r.confirm===reviewCode && !signal.aborted,'PAGE_CONFIRM_INVALID');
  ensure(host && (host.runner?'fixture':'live')===r.mode,'PAGE_AUTH_REQUIRED');
  const {dialog,runner}=host;
  const issued=Date.now();
  const challenge=fingerprint([randomUUID(),issued,reviewCode]);
  const guard=()=>{
    const current=Date.now();
    ensure(!signal.aborted && current>=issued && current-issued<120000 && current<pack.expires,'PAGE_AUTH_EXPIRED');
    ensure(!previous(db,slot),'PAGE_ALREADY_ATTEMPTED');
    ensure(materials(path.join(root,'pages',r.jobId),t,u).seal===pack.seal,'PAGE_AUTH_CHANGED');
  };
  const recheck=()=>{ensure(snapshot(db,r,root).reviewCode===reviewCode,'PAGE_AUTH_CHANGED');guard();};
  ensure(dialog(prompt(t,u,r.jobId,pack,challenge))===challenge,'OWNER_DECLINED');
  transaction(db,recheck);
  const inventory=await pageInventory({mode:r.mode,action:'page-read',jobId:r.jobId,target:t,
    uploadReceipt:u.receipt,gate:pack.m.gate},u,guard,runner);
  verify(t,inventory,u);
  const current=identity(t,inventory);
  if(current.linked) ensure(current.works.find(w=>w.id===current.linked)?.title===t.title,'PAGE_TARGET_CHANGED');
  const dest=destination(t.platform,pack.m.directory,t.version);
  const requestedAt=transaction(db,()=>{
    recheck();
    db.exec("CREATE TABLE IF NOT EXISTS page_attempts (slot TEXT PRIMARY KEY, job TEXT, review TEXT, witness TEXT UNIQUE, requestedAt TEXT, launcher TEXT, openedAt TEXT, submittedAt TEXT, openedProof TEXT UNIQUE, submittedProof TEXT UNIQUE) STRICT");
    const at=now();
    db.prepare("INSERT INTO page_attempts VALUES(?,?,?,?,?,'unknown',NULL,NULL,NULL,NULL)").run(slot,r.jobId,reviewCode,challenge,at);
    return at;
  });
  // Commit the reservation before process creation. Never infer a visible window from an exit code.
  try {
    const reply=await (runner??execute)(dest.file,dest.args,path.dirname(dest.file),signal);
    if(t.platform==='douyin') {
      const url=new URL(JSON.parse(reply.stdout).url);
      ensure(reply.exit===7 && url.origin==='https://creator.douyin.com' && !url.username && !url.password,'PAGE_OUTCOME_UNKNOWN');
    } else ensure(reply.exit===0,'PAGE_OUTCOME_UNKNOWN');
    db.prepare("UPDATE page_attempts SET launcher='acknowledged' WHERE slot=?").run(slot);
  } catch {throw new Stopped('PAGE_OUTCOME_UNKNOWN');}
  return {...summary,state:simulated?'fixture_waiting_user':'waiting_user',destination:dest.name,
    evidence:{requestedAt,launcher:'acknowledged',openedAt:null,submittedAt:null}};
}
export const pageTool={name:'release_page',inputSchema:{...z.toJSONSchema(input,{target:'draft-7'}),type:'object' as const},
  description:'按原交付任务核对双系统本人验收与资料。confirm 只复核计划，另需本人在受信窗口逐次授权。仅请求打开官方页即停，小红书由本人选择作品。status 只查本机。witness 仅经本人另行确认补记打开或提交。',
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:true}};
export async function pageCall(raw:unknown,signal=new AbortController().signal) {
  try {
    const parsed=input.safeParse(raw);
    if(!parsed.success && !host) throw new Stopped('PAGE_AUTH_REQUIRED');
    ensure(parsed.success && [parsed.data.status,parsed.data.confirm,parsed.data.witness].filter(Boolean).length<=1,'INVALID_INPUT');
    const r=parsed.data;
    if(!r.status) ensure(host && (host.runner?'fixture':'live')===r.mode,'PAGE_AUTH_REQUIRED');
    const root=path.join(homeDir(),'delivery-'+r.mode);
    const file=regularFile(root,'delivery.sqlite');
    ensure(file && file.info.nlink===1,'NO_LOCAL_LEDGER');
    const db=new DatabaseSync(file.full,{readOnly:!!r.status});
    let lock:DatabaseSync|undefined;
    try {
      db.exec('PRAGMA busy_timeout=5000; PRAGMA trusted_schema=OFF');
      // Serialize native prompts across clients without holding a write lock on delivery or phone data.
      // SQLite releases this separate lock on process exit, including an interrupted dialog.
      if(r.confirm || r.witness) {
        const mutex=localPath(path.join(root,'page-dialog.sqlite'));
        // An untouched SQLite lock file is normally zero bytes.
        const info=lstatSync(mutex,{throwIfNoEntry:false});
        ensure(!info || (info.isFile() && info.nlink===1),'PAGE_LOCKED');
        lock=new DatabaseSync(mutex);
        try {lock.exec('PRAGMA busy_timeout=0; BEGIN IMMEDIATE');}
        catch {throw new Stopped('PAGE_LOCKED');}
      }
      const data=await handoff(db,r,root,signal);
      return {isError:false,content:[{type:'text' as const,text:JSON.stringify(data)}],structuredContent:data};
    } finally {lock?.close();db.close();}
  } catch(e) {
    const code=e instanceof Stopped?e.message:'PAGE_CHECK_FAILED';
    return {isError:true,content:[{type:'text' as const,text:code}],structuredContent:{status:'error',error:{code}}};
  }
}
export async function pageCli(args:string[]) {
  const option={type:'string',multiple:true} as const;
  const flag={type:'boolean',multiple:true} as const;
  let value:unknown;
  try {
    const {values:v}=parseArgs({args,strict:true,allowPositionals:false,options:{
      mode:option,job:option,platform:option,project:option,version:option,confirm:option,witness:option,json:flag,status:flag}});
    if(!args.includes('--') && Object.values(v).every(a=>a.length===1))
      value={mode:v.mode?.[0],jobId:v.job?.[0],platform:v.platform?.[0],projectId:v.project?.[0],
        version:v.version?.[0],confirm:v.confirm?.[0],status:v.status?.[0],witness:v.witness?.[0]};
  } catch { /* common validation below */ }
  const result=await pageCall(value);
  console.log(args.includes('--json')?JSON.stringify(result.structuredContent):result.content[0]!.text);
  if(result.isError) process.exitCode=2;
}
