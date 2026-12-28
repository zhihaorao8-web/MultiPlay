import { randomUUID } from 'node:crypto';
import { existsSync,mkdirSync,readFileSync,writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { Problem } from './status/contracts.js';
import { homeDir,transaction } from './registry/database.js';
import { hash,localPath } from './registry/files.js';
import { attemptSeal,verifyProof } from './delivery-proof.js';
import { origin } from './delivery-origin.js';
import { ensure,fingerprint,now,Stopped,uuid } from './rehearsal/model.js';
import { checkedPacket,command,confirmed,decode,effects,grant,identity,normalize,preflight,request,verify,
  type Evidence,type Plan,type Request,type Target,type Transport,type Upload } from './delivery-protocol.js';

export interface Job {
  pendingSeal?:string;
  origin?:string;
  consent?:{key:string;authorization:string};
  proofs?:{folder:string;seal:string}[];
  mode?:Request['mode'];
  jobId:string;target:Target;upload:Upload|null;preview:{receipt:string;qrDigest:string;digest:string}|null;
  pending:{attempt:string;plan:Plan;reason:string;at:string;md5:string}|null;
  history:{attempt:string;action:string;at:string;receipt:string}[];
}

// Only a trusted process can install an adapter. There is no environment or client switch to launch a CLI.
interface Host {
  transport:Transport | ((permission:z.infer<typeof grant>,guard:()=>void)=>Transport);
  mode?:Request['mode'];
  packet?:typeof checkedPacket;
}
let host:Host|undefined;
export function attachDeliveryHost(h:Host) {
  const mode=typeof h.transport==='function'?h.mode:h.transport.mode;
  ensure(!host && mode && (!h.packet || mode==='fixture'),'INVALID_HOST');
  host=h;
}
function permission(root:string,r:Request) {
  const key=process.env[r.mode==='fixture'?'MULTIPLAY_FIXTURE_GRANT':'MULTIPLAY_DELIVERY_GRANT'];
  ensure(uuid.safeParse(key).success,'GRANT_REQUIRED');
  const file=localPath(path.join(root,key+'.access.json'));
  ensure(existsSync(file),'GRANT_REVOKED');
  const raw=readFileSync(file);
  const g=grant.parse(JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,'')));
  const ttl=Date.parse(g.expiresAt)-Date.now();
  ensure(ttl>0 && ttl<=900000 && g.mode===r.mode && g.action===r.action && g.jobId===r.jobId,'GRANT_MISMATCH');
  const expected=g.action==='reconcile'?['lookup-only']:effects(g.target,g.action);
  ensure(fingerprint(g.effects)===fingerprint(expected),'EFFECTS_MISMATCH');
  ensure((g.action==='reconcile')===!!g.attempt,'ATTEMPT_REQUIRED');
  return {g,key:fingerprint([key,g.action]),authorization:hash(raw)};
}
function view(mode:Request['mode'],j:Job) {
  const t=j.target;
  return {mode,jobId:j.jobId,platform:t.platform,accountRef:t.accountRef,environment:t.environment,
    projectId:t.projectId,runId:t.runId,version:t.version,operation:t.operation,packageDigest:t.packageDigest,
    targetDigest:fingerprint(t),bindingDigest:t.binding?hash(t.binding):null,
    state:j.pending?'needs_reconciliation':j.preview?'qr_created':j.upload?'uploaded':'ready',
    reason:j.pending?.reason??null,pending:j.pending?.plan.action??null,
    pendingAttempt:j.pending?.attempt??null,
    uploadReceipt:j.upload?.receipt??null,uploadedDigest:j.upload?.digest??null,
    referenceDigest:j.upload?hash(j.upload.ref):null,preview:j.preview,history:j.history};
}
function open(root:string) {
  mkdirSync(root,{recursive:true});
  const db=new DatabaseSync(localPath(path.join(root,'delivery.sqlite')));
  db.exec('PRAGMA busy_timeout=10000; PRAGMA trusted_schema=OFF;'+
    'CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,data TEXT NOT NULL) STRICT;'+
    'CREATE TABLE IF NOT EXISTS grants_used(id TEXT PRIMARY KEY) STRICT;');
  return db;
}
export function read(db:DatabaseSync,id:string):Job|undefined {
  const row=db.prepare('SELECT data FROM jobs WHERE id=?').get(id);
  return row?JSON.parse(String(row.data)):undefined;
}
function save(db:DatabaseSync,j:Job) {
  db.prepare('INSERT OR REPLACE INTO jobs VALUES(?,?)').run(j.jobId,JSON.stringify(j));
}
function conflict(db:DatabaseSync,j:Job) {
  const t=j.target;
  for(const row of db.prepare('SELECT data FROM jobs WHERE id<>?').all(j.jobId)) {
    const other:Job=JSON.parse(String(row.data));
    const o=other.target;
    if(t.platform!==o.platform) continue;
    if(t.projectId===o.projectId && t.runId===o.runId)
      ensure(t.ownerDigest===o.ownerDigest && t.accountRef===o.accountRef,'ACCOUNT_CHANGED');
    if(t.ownerDigest!==o.ownerDigest) continue;
    const same=t.projectId===o.projectId || normalize(t.title)===normalize(o.title)
      || (t.binding && (t.binding===o.binding || (t.platform==='douyin'&&t.binding===other.upload?.ref)));
    ensure(!other.pending,'RECONCILE_ORIGINAL');
    ensure(!(other.upload && (t.packageDigest===o.packageDigest || (same && (t.version===o.version ||
      t.operation==='create')))),'REUSE_ORIGINAL');
  }
}

function finish(db:DatabaseSync,root:string,j:Job,e:Evidence|null) {
  const {attempt,plan,md5}=j.pending!;
  return transaction(db,()=>{
    const current=read(db,j.jobId)!;
    if(current.pending?.attempt!==attempt) return current;
    try {
      ensure(e,'OUTCOME_UNKNOWN');
      // Keep even ambiguous receipts private. Never overwrite previous evidence on lookup.
      const folder=randomUUID();
      const dir=localPath(path.join(root,attempt,folder));
      mkdirSync(dir,{recursive:true});
      writeFileSync(path.join(dir,'reply.json'),JSON.stringify(e.reply),{flag:'wx'});
      if(e.qr) writeFileSync(path.join(dir,'preview.png'),e.qr,{flag:'wx'});
      if(e.archive) writeFileSync(path.join(dir,'archive.zip'),e.archive,{flag:'wx'});
      const proof=decode(plan,attempt,e,md5);
      if(proof.ref!==undefined) current.upload=proof;
      else current.preview=proof;
      current.history.push({attempt,action:plan.action,at:now(),receipt:proof.receipt});
      (current.proofs??=[]).push({folder,seal:fingerprint([current.mode,current.jobId,current.origin,
        current.target,current.history.at(-1),proof,folder])});
      current.pending=null;
      delete current.pendingSeal;
    } catch(err) {
      current.pending!.reason=err instanceof Stopped?err.message:'INVALID_EVIDENCE';
    }
    save(db,current);
    return current;
  });
}
async function execute(r:Request) {
  ensure(!r.confirm || r.action==='upload'||r.action==='preview','INVALID_INPUT');
  const root=localPath(path.join(homeDir(),r.mode==='fixture'?'delivery-fixture':'delivery-live'));
  if(r.action!=='status') ensure(host && (typeof host.transport==='function'?host.mode:host.transport.mode)===r.mode,'TRANSPORT_DISABLED');
  else ensure(existsSync(path.join(root,'delivery.sqlite')),'JOB_NOT_FOUND');
  const db=open(root);
  try {
    const prior=read(db,r.jobId);
    if(r.action==='status') {
      ensure(prior,'JOB_NOT_FOUND');
      return view(r.mode,prior);
    }
    const {transport:factory,packet=checkedPacket}=host!;
    const {g,key,authorization}=permission(root,r);
    const guard=()=>{
      const current=permission(root,r);
      ensure(current.key===key && current.authorization===authorization,'GRANT_CHANGED');
    };
    const transport=typeof factory==='function'?factory(g,guard):factory;
    ensure(transport.mode===r.mode,'TRANSPORT_DISABLED');
    const t=g.target;
    const j:Job=prior??{mode:r.mode,target:t,jobId:r.jobId,upload:null,preview:null,pending:null,history:[]};
    ensure((!j.mode && r.mode==='fixture') || j.mode===r.mode,'MODE_MISMATCH');
    ensure(fingerprint(t)===fingerprint(j.target) && g.uploadReceipt===(j.upload?.receipt??null),'PLAN_CHANGED');
    if(j.upload) verifyProof(root,j,0);
    if(j.preview) verifyProof(root,j,1);
    if(g.action==='reconcile') {
      ensure(j.pending,'NOT_PENDING');
      ensure(j.pendingSeal===attemptSeal(j),'ATTEMPT_UNPROVEN');
      const {plan,attempt}=j.pending;
      ensure(g.attempt===attempt,'ATTEMPT_CHANGED');
      guard();
      transaction(db,()=>{
        ensure(read(db,j.jobId)?.pending?.attempt===attempt,'JOB_CHANGED');
        ensure(db.prepare('INSERT OR IGNORE INTO grants_used VALUES(?)').run(key).changes===1,'GRANT_USED');
      });
      const found=await transport.lookup(plan,attempt).catch(()=>null);
      guard();
      return view(r.mode,finish(db,root,j,found));
    }
    ensure(!j.pending,'RECONCILE_ORIGINAL');
    if(j[g.action]) return view(r.mode,j);
    ensure(g.action==='upload'||j.upload,'UPLOAD_REQUIRED');
    conflict(db,j);
    const bytes=await packet(t);
    const location=origin(t,r.mode);
    ensure(!prior || prior.origin===location || (!prior.origin && r.mode==='fixture'),'ORIGIN_CHANGED');
    ensure(hash(bytes.bytes)===t.packageDigest,'PACKAGE_CHANGED');
    const cmd=command(t,j.upload);
    guard();
    // Verify redapp's actual gateway before making even a list request.
    const dryRun=t.platform==='xhs'?await preflight(transport,t,bytes,cmd):null;
    const inventory=identity(t,await transport.inspect(t,j.upload??undefined));
    verify(t,inventory,j.upload??undefined);
    const planHash=dryRun??await preflight(transport,t,bytes,cmd);
    const plan:Plan={jobId:j.jobId,action:g.action,target:t,upload:j.upload,command:confirmed(cmd,t,planHash),
      existingIds:inventory.works.map(w=>w.id),planHash};
    guard();
    const reviewCode=fingerprint([key,authorization,plan,inventory,bytes.md5,location]);
    if(!r.confirm) return {...view(r.mode,j),effects:g.effects,reviewCode};
    ensure(r.confirm===reviewCode,'CONFIRM_CHANGED');
    const fresh=await packet(t);
    ensure(hash(fresh.bytes)===t.packageDigest && fresh.md5===bytes.md5,'PACKAGE_CHANGED');
    const snapshot=identity(t,await transport.inspect(t,j.upload??undefined));
    verify(t,snapshot,j.upload??undefined);
    ensure(fingerprint(snapshot)===fingerprint(inventory),'PLAN_CHANGED');
    const attempt=randomUUID();
    transaction(db,()=>{
      ensure(JSON.stringify(read(db,j.jobId))===JSON.stringify(prior),'JOB_CHANGED');
      conflict(db,j);
      guard();
      ensure(location===origin(t,r.mode),'ORIGIN_CHANGED');
      j.origin=location;
      j.consent={key,authorization};
      ensure(db.prepare('INSERT OR IGNORE INTO grants_used VALUES(?)').run(key).changes===1,'GRANT_USED');
      j.pending={attempt,plan,at:now(),reason:'INTERRUPTED_OR_RUNNING',md5:fresh.md5};
      j.pendingSeal=attemptSeal(j);
      save(db,j);
    });
    let response:Evidence|null=null;
    try { guard(); response=await transport.send(plan,fresh,attempt); } catch { /* Never retry a write. */ }
    return view(r.mode,finish(db,root,j,response));
  } finally { db.close(); }
}
export const deliveryTool={name:'platform_delivery',
  description:'单端上传、本人预览及原任务核对。需要隔离的一次授权和受信适配器。默认禁用外部执行。status 仅读本机。',
  inputSchema:{...z.toJSONSchema(request,{target:'draft-7'}),type:'object' as const},
  annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false,openWorldHint:true}};
export async function deliveryCall(input:unknown) {
  try {
    const r=request.safeParse(input);
    ensure(r.success,'INVALID_INPUT');
    const data=await execute(r.data);
    return {isError:data.state==='needs_reconciliation',content:[{type:'text' as const,text:JSON.stringify(data)}],structuredContent:data};
  } catch(e) {
    const code=e instanceof Stopped?e.message:e instanceof Problem?e.code:'DELIVERY_BLOCKED';
    return {isError:true,content:[{type:'text' as const,text:code}],structuredContent:{error:code}};
  }
}
export async function deliveryCli(args:string[]) {
  let input:unknown;
  try {
    const option={type:'string',multiple:true} as const;
    const {values:v}=parseArgs({args,options:{mode:option,action:option,job:option,confirm:option,json:{type:'boolean',multiple:true}}});
    if(!args.includes('--') && Object.values(v).every(a=>a.length===1))
      input={mode:v.mode?.[0],jobId:v.job?.[0],action:v.action?.[0],confirm:v.confirm?.[0]};
  } catch { /* strict request parser reports INVALID_INPUT */ }
  const response=await deliveryCall(input);
  console.log(JSON.stringify(response.structuredContent));
  if(response.isError) process.exitCode=2;
}
