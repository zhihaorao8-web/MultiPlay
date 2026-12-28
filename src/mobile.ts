import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { read,type Job } from './delivery.js';
import { mobileCandidate } from './mobile-candidate.js';
import { grant,request } from './delivery-protocol.js';
import { homeDir,transaction } from './registry/database.js';
import { localPath } from './registry/files.js';
import { digest,ensure,fingerprint,now,Stopped,uuid } from './rehearsal/model.js';

const checks=['launch','layoutSafeArea','touch','business','restore','lifecycle','platformInteraction','exception','permissionDenied'] as const;
const item=z.strictObject({result:z.enum(['pass','fail']).nullable(),
  reason:z.string().trim().min(1).max(160).regex(/^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}「」]+$/u).optional()});
const input=z.strictObject({
  mode:request.shape.mode,jobId:uuid,platform:grant.shape.target.shape.platform,
  version:grant.shape.target.shape.version,uploadedDigest:digest,os:z.enum(['android','ios']),
  action:z.enum(['status','scan','feedback','confirm']),revision:digest.optional(),
  feedback:z.partialRecord(z.enum(checks),item).optional(),
});
type Input=z.infer<typeof input>;
type RecordItem=z.infer<typeof item>;
type Sheet=Record<string,RecordItem>;
interface Entry {
  state:'scanned'|'feedback'|'confirmed'|'invalidated';at:string;sheet:Sheet;previous:string;proof:string|null;
  runId:string|null;selection:string|null;
}

// Only an embedded, trusted owner interface can attest a live event. No CLI flag or MCP argument.
export type OwnerPrompt=Readonly<Pick<Input,'jobId'|'os'|'platform'|'version'|'uploadedDigest'> & {
  action:Exclude<Input['action'],'status'>;projectId:string;accountRef:string;runId:string;
  sheet:Sheet;changed:string[];challenge:string;
}>;
type Witness=(event:OwnerPrompt)=>string;
let witness:Witness|undefined;
export function attachOwnerWitness(fn:Witness) {
  ensure(!witness,'INVALID_HOST');
  witness=fn;
}
function execute(r:Input) {
  ensure((r.action==='feedback')===!!r.feedback && (r.action==='status')===!r.revision,'INVALID_INPUT');
  if(r.feedback) {
    ensure(Object.keys(r.feedback).length,'INVALID_INPUT');
    for(const v of Object.values(r.feedback)) ensure(v.result==='pass'||v.reason,'REASON_REQUIRED');
  }
  const file=localPath(path.join(homeDir(),'delivery-'+r.mode,'delivery.sqlite'));
  ensure(existsSync(file),'JOB_NOT_FOUND');
  const db=new DatabaseSync(file);
  try {
    db.exec('PRAGMA busy_timeout=10000; PRAGMA trusted_schema=OFF');
    return transaction(db,()=>{
      return assess(db,r,false);
    });
  } finally {db.close();}
}
// Recovery runs inside a read-only delivery snapshot. Never create tables or invalidate history.
export function phoneSnapshot(db:DatabaseSync,r:Pick<Input,'mode'|'jobId'|'platform'|'version'|'uploadedDigest'|'os'>,includeRevision=false) {
  const result=assess(db,{...r,action:'status'},true);
  const state=z.enum(['qr_created','scanned','feedback','confirmed','invalidated']).parse(result.state.replace(/^fixture_/,''));
  return {state:result.simulated?'fixture_'+state:state,ownerConfirmed:result.ownerConfirmed,
    ...(includeRevision?{revision:result.revision}:{}),
    checks:Object.fromEntries(checks.map(k=>[k,item.parse(result.checks[k]).result]))};
}
function assess(db:DatabaseSync,r:Input,snapshot:boolean) {
  const j=read(db,r.jobId);
  ensure(j && j.jobId===r.jobId,'JOB_NOT_FOUND');
  ensure(j.mode===r.mode || (!j.mode && r.mode==='fixture'),'MODE_UNPROVEN');
  ensure(!j.pending,'RECONCILE_ORIGINAL');
  const t=grant.shape.target.parse(j.target);
  const u=j.upload,p=j.preview;
  ensure(u && u.digest===t.packageDigest && t.platform===r.platform && t.version===r.version &&
    r.uploadedDigest===u.digest,'UPLOAD_MISMATCH');
  ensure(p && p.digest===u.digest && digest.safeParse(p.qrDigest).success,'PREVIEW_REQUIRED');
  ensure(j.history.length===2 && j.history[0]?.attempt!==j.history[1]?.attempt &&
    [u,p].every((v,i)=>digest.safeParse(v.receipt).success && uuid.safeParse(j.history[i]?.attempt).success &&
      z.iso.datetime().safeParse(j.history[i]?.at).success &&
      j.history[i]?.action===(i?'preview':'upload') && j.history[i]?.receipt===v.receipt),'HISTORY_MISMATCH');
  const key=fingerprint([r.mode,r.jobId,r.os]);
  const evidence=fingerprint([key,t,u,p,j.history]);
  if(!snapshot) db.exec('CREATE TABLE IF NOT EXISTS mobile_events (id INTEGER PRIMARY KEY, slot TEXT, evidence TEXT, data TEXT) STRICT');
  if(!snapshot && r.mode==='live') db.exec('CREATE TABLE IF NOT EXISTS mobile_used (challenge TEXT PRIMARY KEY, event TEXT NOT NULL) STRICT');
  const row=snapshot && !db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='mobile_events'").get()?undefined:db.prepare('SELECT evidence,data FROM mobile_events WHERE slot=? ORDER BY id DESC LIMIT 1').get(key);
  let last:Entry|undefined=row?JSON.parse(String(row.data)):undefined;
  const candidate=mobileCandidate(t);
  let revision=fingerprint([evidence,candidate?.selection,last??null]);
  const append=(state:Entry['state'],sheet:Sheet,proof:string|null)=>{
    last={state,sheet,proof,previous:revision,at:now(),runId:candidate?.runId??null,selection:candidate?.selection??null};
    if(proof) ensure(db.prepare('INSERT OR IGNORE INTO mobile_used VALUES(?,?)')
      .run(proof,fingerprint([evidence,last])).changes===1,'OWNER_WITNESS_USED');
    db.prepare('INSERT INTO mobile_events(slot,evidence,data) VALUES(?,?,?)').run(key,evidence,JSON.stringify(last));
    revision=fingerprint([evidence,candidate?.selection,last]);
  };
  const empty:Sheet=Object.fromEntries(checks.map(k=>[k,{result:null,reason:'未测试'}]));
  const replaced=db.prepare('SELECT data FROM jobs WHERE id<>?').all(r.jobId).some(row=>{
    const other:Job=JSON.parse(String(row.data));
    const b=other.target;
    return b.platform===t.platform && b.ownerDigest===t.ownerDigest && b.environment===t.environment &&
      (b.projectId===t.projectId || (b.binding && (b.binding===t.binding || b.binding===u.ref))) &&
      other.upload && other.history[0]!.at>=j.history[0]!.at &&
      (b.version!==t.version || b.packageDigest!==t.packageDigest);
  });
  const unproven=r.mode==='live' && last && last.state!=='invalidated' &&
    (!last.proof || !db.prepare('SELECT 1 FROM mobile_used WHERE challenge=? AND event=?')
      .get(last.proof,fingerprint([evidence,last])));
  const stale=replaced || !candidate || unproven || (row && row.evidence!==evidence);
  if(stale && snapshot) throw new Stopped('EVIDENCE_CHANGED');
  if(stale) {
    if(last?.state!=='invalidated') append('invalidated',empty,null);
    // Both systems used the same bytes. A later restore must not revive the sibling approval.
    const sibling=fingerprint([r.mode,r.jobId,r.os==='android'?'ios':'android']);
    const other=db.prepare('SELECT evidence,data FROM mobile_events WHERE slot=? ORDER BY id DESC LIMIT 1').get(sibling);
    if(other) {
      const entry:Entry=JSON.parse(String(other.data));
      if(entry.state!=='invalidated') {
        const invalid:Entry={state:'invalidated',sheet:empty,proof:null,runId:null,selection:null,
          previous:fingerprint([other.evidence,entry.selection,entry]),at:now()};
        db.prepare('INSERT INTO mobile_events(slot,evidence,data) VALUES(?,?,?)').run(sibling,String(other.evidence),JSON.stringify(invalid));
      }
    }
  }
  if(r.action!=='status' && !stale) {
    ensure(r.revision===revision,'REVISION_CHANGED');
    const sheet={...(last?.sheet??empty),...r.feedback};
    if(r.action==='scan') ensure(!last || last.state==='invalidated','ALREADY_SCANNED');
    else if(r.action==='feedback') ensure(last && last.state!=='invalidated','SCAN_REQUIRED');
    else ensure(last?.state==='feedback' && checks.every(k=>sheet[k]?.result==='pass'),'PASS_REQUIRED');
    let proof=null;
    if(r.mode==='live') {
      ensure(witness,'OWNER_REQUIRED');
      const issued=Date.now();
      const challenge=fingerprint([randomUUID(),issued,r.action,revision,sheet,r.feedback]);
      const answer=witness(Object.freeze({action:r.action,jobId:r.jobId,os:r.os,platform:t.platform,
        version:t.version,uploadedDigest:u.digest,runId:candidate!.runId,projectId:t.projectId,
        accountRef:t.accountRef,sheet:structuredClone(sheet),changed:Object.keys(r.feedback??{}),challenge}));
      const elapsed=Date.now()-issued;
      ensure(elapsed>=0 && elapsed<120000 && answer===challenge,'OWNER_WITNESS_INVALID');
      proof=challenge;
    }
    ensure(mobileCandidate(t)?.selection===candidate!.selection,'CANDIDATE_CHANGED');
    append(r.action==='scan'?'scanned':r.action==='feedback'?'feedback':'confirmed',sheet,proof);
  }
  const simulated=r.mode==='fixture';
  const state=last?.state??'qr_created';
  return {mode:r.mode,simulated,jobId:r.jobId,platform:t.platform,version:t.version,uploadedDigest:u.digest,
    os:r.os,state:simulated?'fixture_'+state:state,ownerConfirmed:!simulated && state==='confirmed' && !!last?.proof,
    revision,currentRunId:candidate?.runId??null,recordedRunId:last?.runId??null,checks:last?.sheet??empty,at:last?.at??null,
    ...(stale?{error:'EVIDENCE_CHANGED'}:{})};
}
export const mobileTool={name:'platform_mobile',description:'按原平台任务和手机系统记录扫码、反馈、本人验收。替身无效，状态复核可作废过期记录。',
  inputSchema:{...z.toJSONSchema(input,{target:'draft-7'}),type:'object' as const},
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false}};
export function mobileCall(value:unknown) {
  try {
    const r=input.safeParse(value);
    ensure(r.success,'INVALID_INPUT');
    const data=execute(r.data);
    return {isError:!!data.error,content:[{type:'text' as const,text:JSON.stringify(data)}],structuredContent:data};
  } catch(e) {
    const error=e instanceof Stopped?e.message:'MOBILE_BLOCKED';
    return {isError:true,content:[{type:'text' as const,text:error}],structuredContent:{error}};
  }
}
export function mobileCli(args:string[]) {
  let value:unknown;
  try {if(args.length===1) value=JSON.parse(args[0]!);} catch { /* invalid input */ }
  const result=mobileCall(value);
  console.log(JSON.stringify(result.structuredContent));
  if(result.isError) process.exitCode=2;
}
