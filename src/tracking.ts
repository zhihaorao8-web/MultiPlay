import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { read } from './delivery.js';
import { bytes,verifyProof } from './delivery-proof.js';
import { grant,request } from './delivery-protocol.js';
import { regularFile,windowsHost } from './installations.js';
import { homeDir } from './registry/database.js';
import { hash } from './registry/files.js';
import { digest,ensure,fingerprint,now,Stopped,uuid } from './rehearsal/model.js';
import { Problem,type Receipt,type Run,type Target } from './status/contracts.js';
import { checkAccess,liveRunner,permits } from './status/runtime.js';
import { checkInstallation,readTarget } from './status/service.js';
import { publication,type Outcome } from './status/tracking.js';

const input=grant.shape.target.pick({projectId:true,platform:true,environment:true,accountRef:true,version:true})
  .extend({mode:request.shape.mode,jobId:uuid});
const permit=input.extend({action:z.literal('release_track'),targetDigest:digest,uploadReceipt:digest,access:z.unknown()});
type Input=z.infer<typeof input>;
let host:{mode:'live'}|{mode:'fixture';run:Run}|undefined;
export function enableTracking() {
  ensure(!host,'INVALID_HOST');
  host={mode:'live'};
}
export function attachTrackingFixture(run:Run) {
  ensure(!host && typeof run==='function','INVALID_HOST');
  host={mode:'fixture',run};
}

function snapshot(db:DatabaseSync,root:string,r:Input) {
  const j=read(db,r.jobId);
  ensure(j && j.jobId===r.jobId && j.mode===r.mode && j.upload && !j.pending,'TRACK_JOB_REQUIRED');
  const t=grant.shape.target.parse(j.target);
  ensure(t.projectId===r.projectId && t.platform===r.platform && t.accountRef===r.accountRef &&
    t.environment===r.environment && t.version===r.version && t.accountRef!=='current','TRACK_TARGET_CHANGED');
  verifyProof(root,j,0);
  if(j.preview) verifyProof(root,j,1);
  ensure(j.history.length===(j.preview?2:1),'UNPROVEN');
  const timeline=j.history.map(h=>({source:'delivery',event:h.action,at:h.at,proof:h.receipt}));
  const slot=fingerprint([r.mode,t.platform,t.environment,t.ownerDigest,t.projectId,t.version]);
  const page=db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='page_attempts'").get()?
    db.prepare('SELECT * FROM page_attempts WHERE slot=? AND job=?').get(slot,j.jobId):undefined;
  if(page) {
    ensure(j.preview && (!page.submittedAt || page.openedAt),'UNPROVEN');
    timeline.push({source:'page',event:'requested',at:z.iso.datetime().parse(page.requestedAt),proof:digest.parse(page.review)});
    if(page.openedAt) timeline.push({source:'owner',event:'opened',at:z.iso.datetime().parse(page.openedAt),proof:digest.parse(page.openedProof)});
    if(page.submittedAt) timeline.push({source:'owner',event:'submitted',at:z.iso.datetime().parse(page.submittedAt),proof:digest.parse(page.submittedProof)});
  }
  let last=0;
  for(const e of timeline) {
    ensure(Date.parse(e.at)>=last && Date.parse(e.at)<=Date.now(),'UNPROVEN');
    last=Date.parse(e.at);
  }
  return {t,u:j.upload,timeline,submitted:!!page?.submittedAt,opened:!!page?.openedAt};
}

async function track(r:Input,signal:AbortSignal) {
  ensure(host && host.mode===r.mode,'TRACK_DISABLED');
  const root=path.join(homeDir(),'delivery-'+r.mode);
  const file=regularFile(root,'delivery.sqlite');
  ensure(file && file.info.nlink===1,'NO_LOCAL_LEDGER');
  const db=new DatabaseSync(file.full,{readOnly:true});
  try {
    db.exec('PRAGMA trusted_schema=OFF');
    const original=snapshot(db,root,r);
    const {t,u,timeline,submitted,opened}=original;
    const q:Target={platform:t.platform,environment:t.environment,source:'live',scope:'bound',
      accountRef:t.accountRef,bindingRef:t.projectId};
    const readPermit=()=>bytes(root,r.jobId+'.track.json',8192);
    const raw=readPermit();
    const p=permit.parse(JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,'')));
    ensure((Object.keys(r) as (keyof Input)[]).every(k=>r[k]===p[k]) &&
      p.targetDigest===fingerprint(t) && p.uploadReceipt===u.receipt,'TRACK_GRANT_CHANGED');
    const access=checkAccess(q,p.access);
    ensure(access.binding && hash(access.account)===t.ownerDigest && access.account!=='current' &&
      (access.platform==='douyin'?access.binding===u.ref && (!t.binding || t.binding===u.ref):
        access.source==='thirdAgent' && (!t.binding || access.binding===t.binding)),'TRACK_BINDING_CHANGED');
    const start=Date.now();
    const guard=()=>{
      ensure(!signal.aborted && Date.now()>=start && Date.now()-start<120000 &&
        Date.parse(access.expiresAt)-start<=900000 && raw.equals(readPermit()),'TRACK_GRANT_CHANGED');
      checkAccess(q,p.access);
      return p.access;
    };
    guard();
    const local=windowsHost();
    if(host.mode==='live') checkInstallation(local,q);
    const transport=host.mode==='fixture'?host.run:liveRunner(local,q,p.access,signal,guard);
    let receipt:Receipt|undefined;
    const run:Run=async args=>{
      guard();
      ensure(permits(q,access,args),'TRACK_SCOPE');
      const reply=await transport(args);
      guard();
      if(args[0]==='status') receipt=reply;
      return reply;
    };
    const result=await readTarget(q,p.access,run);
    if(t.platform==='douyin') await readTarget({...q,scope:'account'},p.access,run);
    const row=result.items[0];
    ensure(receipt && row && result.coverage==='complete' && result.items.length===1,'UNPROVEN');
    let state:Outcome=publication(t,u,row,receipt);
    if(state==='unsubmitted' && submitted) state='unknown';
    ensure(fingerprint(snapshot(db,root,r))===fingerprint(original),'TRACK_JOB_CHANGED');
    guard();
    const simulated=r.mode==='fixture';
    const observedAt=now();
    timeline.push({source:simulated?'fixture':'official',event:state,at:observedAt,proof:fingerprint(receipt)});
    const facts={uploaded:true,waitingOwner:opened && !submitted && state==='unsubmitted',ownerSubmitted:submitted,
      reviewing:state==='reviewing',rejected:state==='rejected',approved:state==='approved',
      online:state==='online',unknown:state==='unknown'};
    const next=state==='rejected'?['本人核对同版官方驳回意见并脱敏','修改独立副本，升版重建并另行授权交付',
      '两系统重新扫码、反馈、本人确认，复核新资料并另行授权交接','仅本人在官网操作']:
      state==='unknown'?['停止，向本人核实原任务和同版官方证据，不重发']:
      state==='unsubmitted'?['由本人核对原页面及提交情况，不自动打开或重发']:
      state==='online'?['本人核实公开展示']:['等待同版官方结果，按授权复查'];
    return {operation:'release_track',...r,simulated,observedAt,packageDigest:t.packageDigest,
      bindingDigest:hash(access.binding),state,facts,timeline,next};
  } finally {db.close();}
}

export const trackingTool={name:'release_track',description:'按原交付任务、固定账号、作品版本单独授权只读查询。默认关闭，不提交或重试。',
  inputSchema:{...z.toJSONSchema(input,{target:'draft-7'}),type:'object' as const},
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:true}};
export async function trackingCall(raw:unknown,signal=new AbortController().signal) {
  try {
    const parsed=input.safeParse(raw);
    ensure(parsed.success,'INVALID_INPUT');
    const data=await track(parsed.data,signal);
    return {isError:false,content:[{type:'text' as const,text:JSON.stringify(data)}],structuredContent:data};
  } catch(e) {
    const code=e instanceof Problem?e.code:e instanceof Stopped?e.message:'TRACK_UNPROVEN';
    const data={state:'unknown',error:{code},next:['停止，核实身份、授权及原任务，不重发']};
    return {isError:true,content:[{type:'text' as const,text:JSON.stringify(data)}],structuredContent:data};
  }
}
export async function trackingCli(args:string[]) {
  let raw:unknown;
  try {if(args.length===1) raw=JSON.parse(args[0]!);} catch {}
  const result=await trackingCall(raw);
  console.log(JSON.stringify(result.structuredContent));
  if(result.isError) process.exitCode=2;
}
