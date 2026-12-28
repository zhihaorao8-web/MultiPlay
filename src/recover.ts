import { DatabaseSync } from 'node:sqlite';
import { attemptSeal,bytes,verifyProof } from './delivery-proof.js';
import path from 'node:path';
import { z } from 'zod';
import { grant,request,normalize,type Request } from './delivery-protocol.js';
import type { Job } from './delivery.js';
import { origin } from './delivery-origin.js';
import { regularFile } from './installations.js';
import { mobileCandidate } from './mobile-candidate.js';
import { phoneSnapshot } from './mobile.js';
import { homeDir } from './registry/database.js';
import { hash } from './registry/files.js';
import { digest,ensure,fingerprint,Stopped,uuid } from './rehearsal/model.js';

const target=grant.shape.target;
const schema=z.strictObject({mode:request.shape.mode,projectId:target.shape.projectId.optional(),
  title:target.shape.title.optional(),choice:digest.optional(),
  select:z.strictObject({douyin:digest.optional(),xhs:digest.optional()}).optional()});
type Mode=Request['mode'];

// A grant describes intent, never the currently logged-in identity. No authorization is restored.
function consent(root:string,mode:Mode,j:Job) {
  const key=process.env[mode==='fixture'?'MULTIPLAY_FIXTURE_GRANT':'MULTIPLAY_DELIVERY_GRANT'];
  if(!key) return 'GRANT_REQUIRED';
  try {
    const raw=bytes(root,uuid.parse(key)+'.access.json');
    const value=JSON.parse(raw.toString().replace(/^\uFEFF/,''));
    if(value.target?.environment!==j.target.environment) return 'ENVIRONMENT_CHANGED';
    const g=grant.parse(value);
    if(g.mode!==mode || g.jobId!==j.jobId) return 'GRANT_OTHER_JOB';
    if(g.target.ownerDigest!==j.target.ownerDigest || g.target.accountRef!==j.target.accountRef) return 'ACCOUNT_CHANGED';
    if(fingerprint(g.target)!==fingerprint(j.target)) return 'TARGET_CHANGED';
    if(Date.parse(g.expiresAt)<=Date.now()) return 'GRANT_EXPIRED';
    return j.consent?.key===fingerprint([key,g.action]) && j.consent.authorization===hash(raw)?
      'HISTORICAL_ONLY':'GRANT_CHANGED';
  } catch {return 'GRANT_REVOKED_OR_INVALID';}
}

export function inspectDelivery(db:DatabaseSync,root:string,mode:Mode,j:Job,purpose:'recovery'|'page'='recovery') {
  const t=j.target;
  const blockers:string[]=[];
  const authorization=purpose==='recovery'?consent(root,mode,j):'NOT_REUSED';
  let uploadReceipt=null,previewReceipt=null,phones=null;
  const candidate=mobileCandidate(t);
  if(!candidate) blockers.push('PACKAGE_OR_BATCH_CHANGED');
  try {ensure(j.origin===origin(t,mode),'ORIGIN_CHANGED');}
  catch {blockers.push('PATH_OR_SOURCE_UNPROVEN');}
  try {
    ensure(j.mode===mode,'MODE_MISMATCH');
    if(j.upload) uploadReceipt=verifyProof(root,j,0);
    if(j.preview && uploadReceipt) previewReceipt=verifyProof(root,j,1);
    ensure(j.history.length===Number(!!j.upload)+Number(!!j.preview) && (!j.preview||uploadReceipt) &&
      (!!j.upload || j.pending),'HISTORY_CHANGED');
  } catch {blockers.push('EVIDENCE_UNPROVEN');}
  let pendingAttempt=null;
  if(j.pending) {
    blockers.push('RECONCILE_ORIGINAL');
    const {attempt,plan}=j.pending;
    if(j.pendingSeal===attemptSeal(j) && uuid.safeParse(attempt).success && plan?.jobId===j.jobId &&
      fingerprint(plan.target)===fingerprint(t) && plan.action===(j.upload?'preview':'upload') &&
      fingerprint(plan.upload)===fingerprint(j.upload)) pendingAttempt=attempt;
    else blockers.push('ATTEMPT_UNPROVEN');
  }
  if(previewReceipt && !blockers.length) {
    try {
      const phone=(os:'android'|'ios')=>phoneSnapshot(db,{mode,jobId:j.jobId,platform:t.platform,
        version:t.version,uploadedDigest:t.packageDigest,os},purpose==='page');
      phones={android:phone('android'),ios:phone('ios')};
    } catch {blockers.push('MOBILE_UNPROVEN');}
  }
  const next=blockers.length?(pendingAttempt && blockers.length===1?'AUTHORIZE_ORIGINAL_LOOKUP_ONLY':'STOP_AND_VERIFY'):
    phones?'REVIEW_PHONE_RESULTS':'VERIFY_OWNER_BEFORE_PREVIEW';
  return {platform:t.platform,accountRef:t.accountRef,environment:t.environment,jobId:j.jobId,version:t.version,
    packageDigest:t.packageDigest,currentRunId:candidate?.runId??null,uploadedDigest:uploadReceipt?t.packageDigest:null,
    uploadReceipt,previewReceipt,phones,pendingAttempt,authorization,identity:'NOT_CHECKED_OFFLINE',
    state:j.pending?'needs_reconciliation':blockers.length?'blocked':previewReceipt?'qr_created':'uploaded',
    blockers:[...blockers,authorization,'CURRENT_IDENTITY_REQUIRED'],next};
}

function recover(r:z.infer<typeof schema>) {
  ensure(!r.select || r.choice,'INVALID_INPUT');
  const root=path.join(homeDir(),'delivery-'+r.mode);
  const file=regularFile(root,'delivery.sqlite');
  ensure(file && file.info.nlink===1,'NO_LOCAL_LEDGER');
  const db=new DatabaseSync(file.full,{readOnly:true});
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA trusted_schema=OFF; BEGIN');
    const groups=new Map<string,Job[]>();
    for(const row of db.prepare('SELECT id,data FROM jobs ORDER BY id').all()) {
      const j:Job=JSON.parse(String(row.data));
      ensure(j.mode===r.mode && uuid.safeParse(j.jobId).success && j.jobId===row.id,'MODE_OR_JOB_UNPROVEN');
      const t=target.parse(j.target);
      if(r.projectId && t.projectId!==r.projectId) continue;
      const key=fingerprint([r.mode,t.projectId,t.runId,t.sourceDigest]);
      if(!groups.has(key)) groups.set(key,[]);
      groups.get(key)!.push(j);
    }
    const batches=[...groups.values()].filter(group=>!r.title || group.some(j=>normalize(j.target.title)===normalize(r.title!)))
      .map(group=>{
        const {projectId,runId,sourceDigest}=group[0]!.target;
        const choice=fingerprint([r.mode,projectId,runId,sourceDigest,group.map(j=>[j.jobId,j.target])]);
        const ends=group.map(({target:t})=>({platform:t.platform,version:t.version,accountRef:t.accountRef,
          packagePrefix:t.packageDigest.slice(0,12)}));
        return {group,summary:{choice,projectId,runId,ends}};
      }).filter(b=>!r.choice || b.summary.choice===r.choice);
    ensure(batches.length,r.choice?'CHOICE_CHANGED':'NO_MATCHING_BATCH');
    const base={mode:r.mode,simulated:r.mode==='fixture',authorized:false,readOnly:true};
    if(batches.length>1) return {...base,state:'choose',choices:batches.map(b=>b.summary)};
    const {group,summary}=batches[0]!;
    const platforms=(['douyin','xhs'] as const).map(platform=>{
      const selected=r.select?.[platform];
      const ref=(j:Job)=>fingerprint([summary.choice,j.jobId]);
      const jobs=group.filter(j=>j.target.platform===platform && (!selected || ref(j)===selected));
      ensure(!selected || (r.choice && jobs.length===1),'CHOICE_CHANGED');
      if(!jobs.length) return {platform,state:'missing',next:'VERIFY_ORIGINAL_RECORD'};
      if(jobs.length>1) return {platform,state:'ambiguous',next:'VERIFY_ORIGINAL_RECORD',
        choices:jobs.map(j=>({accountRef:j.target.accountRef,version:j.target.version,localRef:ref(j)}))};
      try {return inspectDelivery(db,root,r.mode,jobs[0]!);}
      catch {return {platform,state:'blocked',next:'STOP_AND_VERIFY',blockers:['INVALID_LOCAL_RECORD']};}
    });
    return {...base,state:'snapshot',...summary,platforms};
  } finally {db.close();}
}
export const recoverTool={name:'platform_recover',description:'只读找回本机交付批次。可按工程或作品名查找，多批次由本人选择。不会续权、联网或重发。',
  inputSchema:{...z.toJSONSchema(schema,{target:'draft-7'}),type:'object' as const},
  annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}};
export function recoverCall(value:unknown) {
  try {
    const parsed=schema.safeParse(value);
    ensure(parsed.success,'INVALID_INPUT');
    const data=recover(parsed.data);
    return {content:[{type:'text' as const,text:JSON.stringify(data)}],structuredContent:data,isError:false};
  } catch(e) {
    const error=e instanceof Stopped?e.message:'RECOVERY_BLOCKED';
    return {content:[{type:'text' as const,text:error}],structuredContent:{error},isError:true};
  }
}
export function recoverCli(args:string[]) {
  let value:unknown;
  try {if(args.length===1) value=JSON.parse(args[0]!);} catch {}
  const result=recoverCall(value);
  console.log(JSON.stringify(result.structuredContent));
  if(result.isError) process.exitCode=2;
}
