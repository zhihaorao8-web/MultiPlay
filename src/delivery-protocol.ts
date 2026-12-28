import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { artifacts } from './artifacts.js';
import { homeDir } from './registry/database.js';
import { hash,localPath } from './registry/files.js';
import { digest,ensure,fingerprint,uuid } from './rehearsal/model.js';
import { event,type Receipt } from './status/contracts.js';
import { protocolFor } from './rehearsal/adapters.js';

const alias=z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/);
const version=z.string().regex(/^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/);
const remote=z.string().regex(/^[a-zA-Z0-9_-]{1,96}$/);
export const request=z.strictObject({
  mode:z.enum(['fixture','live']),jobId:uuid,action:z.enum(['status','upload','preview','reconcile']),
  confirm:digest.optional(),
});
export type Request=z.infer<typeof request>;
export const grant=z.strictObject({
  mode:request.shape.mode,jobId:uuid,action:z.enum(['upload','preview','reconcile']),
  expiresAt:z.iso.datetime({offset:true}),effects:z.array(z.string()),
  target:z.strictObject({
    projectId:alias,platform:z.enum(['douyin','xhs']),environment:z.literal('prod'),accountRef:alias,
    ownerDigest:digest,title:z.string().trim().min(1).max(30),version,sourceDigest:digest,
    runId:z.string().regex(/^[a-f0-9]{32}$/),packageDigest:digest,
    operation:z.enum(['create','update']),binding:remote.nullable(),baseVersion:version.nullable(),
    coverDigest:digest.nullable(),
  }),
  uploadReceipt:digest.nullable(),
  attempt:uuid.optional(),gate:z.string().max(2048).optional(),
});
export type Target=z.infer<typeof grant>['target'];
export type Action='upload'|'preview';
export interface Upload {ref:string;digest:string;md5:string;receipt:string}
export interface Packet {bytes:Buffer;md5:string}
export const inventory=z.strictObject({
  platform:z.enum(['douyin','xhs']),environment:z.literal('prod'),subject:remote,
  authorized:z.literal(true),complete:z.literal(true),tool:z.string(),
  linked:remote.nullable(),works:z.array(z.strictObject({
    id:remote,title:z.string().trim().min(1),version,submitted:z.boolean(),history:z.array(version),
  })),
});
export function effects(t:Target,a:Action) {
  if(a==='preview') return t.platform==='douyin'?['owner-preview','tool-auto-update']:
    ['independent-preview','qr-file','version-gate','possible-login','telemetry','usage-notice-reviewed'];
  return t.platform==='douyin'?[t.operation+'-draft','cover','style-check','tool-auto-update']:
    ['file-upload','version-gate','possible-login','telemetry'];
}
export function identity(t:Target,raw:unknown) {
  const s=inventory.parse(raw);
  const dy=t.platform==='douyin';
  ensure(s.platform===t.platform && s.environment===t.environment && s.tool===(dy?'1.3.1':'1.0.7') &&
    s.subject!=='current' && hash(s.subject)===t.ownerDigest,'IDENTITY_UNVERIFIED');
  return s;
}
export const normalize=(v:string)=>v.normalize('NFKC').replace(/[\s《》]/gu,'').toLowerCase();
export function verify(t:Target,raw:unknown,upload?:Upload) {
  const s=identity(t,raw);
  const dy=t.platform==='douyin';
  ensure(dy===!!t.coverDigest && (dy || t.title.length<=14),'METADATA_CHANGED');
  const create=t.operation==='create';
  ensure(create?(!t.binding&&!t.baseVersion):!!(t.binding&&t.baseVersion),'BINDING_REQUIRED');
  const id=dy&&upload?upload.ref:t.binding;
  ensure(s.linked===id && (!dy||!id||/^\d{1,24}$/.test(id)),'BINDING_CHANGED');
  const name=normalize(t.title);
  ensure(name && !s.works.some(w=>normalize(w.title)===name && w.id!==id),'TITLE_CONFLICT');
  if(!id) return;
  const matches=s.works.filter(w=>w.id===id);
  const w=matches[0];
  ensure(matches.length===1 && w && normalize(w.title)===name && !w.submitted,'TARGET_CONFLICT');
  if(dy&&upload) ensure(w.version===t.version,'VERSION_CONFLICT');
  else {
    const parts=(v:string)=>v.split('.').map(n=>n.padStart(8,'0')).join('');
    ensure(w.version===t.baseVersion && [w.version,...w.history].every(v=>parts(v)<parts(t.version)),'VERSION_CONFLICT');
  }
}

export function selectPacket(t:Pick<Target,'projectId'|'platform'|'runId'|'version'|'sourceDigest'|'packageDigest'>,
  row:Record<string,unknown>) {
  const dy=t.platform==='douyin';
  const prefix='artifacts/'+t.projectId+'/runs/'+t.runId+'/'+t.platform+'/';
  ensure(row.status==='ok' && row.target===t.platform && row.runId===t.runId && row.projectId===t.projectId &&
    row.sourceDigest===t.sourceDigest && row.version===t.version && row.packageRef===prefix+'package.zip','STALE_BATCH');
  const p=dy?z.object({kind:z.literal('official-local'),check:z.literal('check-pack'),cli:z.literal('1.3.1'),
    projectId: z.literal(t.projectId),runId:z.literal(t.runId),sourceDigest:z.literal(t.sourceDigest),
    version:z.literal(t.version),inputDigest:digest,packageRef:z.literal(prefix+'official.zip'),
    artifactDigest:digest,bytes:z.number()}).parse(row.official):row;
  ensure(dy?(p.inputDigest===row.artifactDigest && p.artifactDigest!==row.artifactDigest):row.kind==='h5-offline',
    'WRONG_PACKAGE');
  const bytes=readFileSync(localPath(path.join(homeDir(),prefix,dy?'official.zip':'package.zip')));
  ensure(bytes.length===p.bytes && hash(bytes)===p.artifactDigest && p.artifactDigest===t.packageDigest,'PACKAGE_CHANGED');
  return {bytes,md5:createHash('md5').update(bytes).digest('hex')};
}
export async function checkedPacket(t:Target) {
  ensure(t.projectId!=='reader-demo','UNSUPPORTED_PROJECT');
  const check=await artifacts('check',{projectId:t.projectId,targets:[t.platform],runId:t.runId,sourceDigest:t.sourceDigest});
  return selectPacket(t,check.structuredContent.results[0]!);
}

// A trusted host supplies the transport. No executable, path, URL or argument list comes from MCP.
export interface Plan {
  jobId:string;action:Action;target:Target;upload:Upload|null;
  existingIds:string[];
  command:ReturnType<typeof command>;planHash:string;
}
export interface Evidence {
  attempt:string;planHash:string;reply:Receipt;archive?:Buffer;qr?:Buffer;
}
export interface Transport {
  mode:Request['mode'];
  inspect(t:Target,upload?:Upload):Promise<unknown>;
  prepare(cmd:ReturnType<typeof command>,packet:Packet,target:Target):Promise<Receipt>;
  send(plan:Plan,packet:Packet,attempt:string):Promise<Evidence>;
  lookup(plan:Plan,attempt:string):Promise<Evidence|null>;
}
export function command(t:Target,upload:Upload|null) {
  const op=protocolFor(t.platform,upload?'preview':'upload').command;
  if(t.platform==='douyin') return upload?
    {args:[op,upload.ref,'--mode','preview','--json']}:
    {args:[op,'<isolated-project>','--title',t.title,'--cover','<verified-cover>','--json'],
      requiredArchive:t.packageDigest,cover:t.coverDigest};
  return upload?{args:[op,'--source','thirdAgent','--file','<preview.json>','--agent'],
    body:{pkgFileId:upload.ref,md5:upload.md5,appName:t.title,version:t.version},qrOut:true}:
    {args:[op,'--file','<package.zip>','--type','pkg','--agent']};
}
export async function preflight(adapter:Transport,t:Target,packet:Packet,cmd:ReturnType<typeof command>) {
  const dy=t.platform==='douyin';
  if(dy && !cmd.requiredArchive) return fingerprint(cmd);
  const check=await adapter.prepare(dy?{...cmd,args:['pack','<isolated-project>','--json']}:
    {...cmd,args:[...cmd.args,'--dry-run']},packet,t);
  ensure(check.exit===0,'PREFLIGHT_FAILED');
  if(dy) {
    const pack=JSON.parse(check.stdout);
    // The directory upload protocol cannot pin an archive. Only synthetic hosts may model it.
    ensure(adapter.mode==='fixture' && pack.ok===true && pack.sha256===t.packageDigest,'EXACT_ARCHIVE_REQUIRED');
    return fingerprint([cmd,pack.sha256]);
  }
  const result=event(check,'RESULT_JSON');
  const plan=z.object({planHash:digest,account:z.string().min(1),payload:z.record(z.string(),z.unknown()),
    environment:z.literal('prod'),apiBase:z.literal('https://edith.xiaohongshu.com'),
    command:z.literal(cmd.args[0]!),source:z.string().optional()}).safeParse(result.plan);
  ensure(plan.success,'XHS_PLAN_UNVERIFIED');
  const {payload,account,source,planHash}=plan.data;
  ensure(result.status==='dry_run' && (result.command===undefined || result.command===cmd.args[0]) && hash(account)===t.ownerDigest,
    'PREFLIGHT_FAILED');
  const body=cmd.body;
  ensure(body?(source??payload.source)==='thirdAgent' && (payload.source===undefined || payload.source==='thirdAgent') &&
    Object.entries(body).every(([k,v])=>payload[k]===v):
    payload.sha256===t.packageDigest && payload.md5===packet.md5 && payload.size===packet.bytes.length,'PREFLIGHT_CHANGED');
  return planHash;
}
export function confirmed(cmd:ReturnType<typeof command>,t:Target,planHash:string) {
  if(t.platform==='douyin') return cmd;
  return {...cmd,args:[...cmd.args,'--confirm',planHash,...(cmd.qrOut?['--qr-out','<fresh.png>']:[])]};
}
export function decode(p:Plan,attempt:string,e:Evidence,md5:string) {
  const {target:t,upload}=p;
  ensure(e.attempt===attempt && e.planHash===p.planHash && e.reply.exit===0 &&
    !/^\s*PROMPT:/m.test(e.reply.stderr),'RECEIPT_MISMATCH');
  const dy=t.platform==='douyin';
  const raw=dy?JSON.parse(e.reply.stdout):event(e.reply,'RESULT_JSON');
  ensure(raw && !raw.error && raw.success!==false && (!raw.errors || (Array.isArray(raw.errors)&&!raw.errors.length)) &&
    (dy?raw.ok===true:raw.status==='ok' && raw.command===p.action),'INVALID_RECEIPT');
  const data=dy?raw:raw.data;
  const receipt=fingerprint(e.reply);
  if(dy) ensure(data.version===t.version && /^\d{1,24}$/.test(z.string().parse(data.task_id)) &&
    (upload || t.binding || !p.existingIds.includes(data.task_id)) &&
    (!t.binding || data.task_id===t.binding) && (upload?data.task_id===upload.ref:data.title===t.title),
    'TARGET_MISMATCH');
  if(!upload) {
    ensure(e.archive && hash(e.archive)===t.packageDigest,'ARCHIVE_MISMATCH');
    if(dy) ensure(data.package_sha256===t.packageDigest,'DIGEST_MISMATCH');
    else ensure(data.sha256===t.packageDigest && data.md5===md5 && data.size===e.archive.length &&
      typeof data.fileId==='string' && /^[\w./-]{1,512}$/.test(data.fileId),'DIGEST_MISMATCH');
    return {receipt,ref:String(dy?data.task_id:data.fileId),digest:t.packageDigest,md5};
  }
  if(!dy) ensure((data.pkgFileId===undefined || data.pkgFileId===upload.ref) &&
    (data.md5===undefined || data.md5===upload.md5) && (data.version===undefined || data.version===t.version),
    'TARGET_MISMATCH');
  ensure(e.qr && e.qr.length>8 && e.qr.subarray(0,8).toString('hex')==='89504e470d0a1a0a' &&
    (dy?!!data.qr_path:!!data.qrCodePath && !data.qrError && /^https:\/\//.test(data.previewUrl)),
    'QR_UNPROVEN');
  return {receipt,qrDigest:hash(e.qr),digest:upload.digest};
}
