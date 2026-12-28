import { existsSync,mkdirSync,readFileSync,writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { findTool,regularFile,windowsHost } from './installations.js';
import { execute } from './status/runtime.js';
import { event,id,json,type Receipt,type Target as Query } from './status/contracts.js';
import { checkGate,list,session } from './status/xhs.js';
import { homeDir } from './registry/database.js';
import { hash,localPath } from './registry/files.js';
import { ensure,fingerprint,uuid } from './rehearsal/model.js';
import { command,confirmed,grant,normalize,type Plan,type Transport,type Upload } from './delivery-protocol.js';

type Permit=z.infer<typeof grant>;
type Run=typeof execute;
const receipt=z.strictObject({exit:z.number().int(),stdout:z.string(),stderr:z.string()});
const source='thirdAgent';
const read=(directory:string,name:string,limit=12*1024*1024)=>{
  const file=regularFile(directory,name);
  ensure(file && file.info.nlink===1 && file.info.size<=limit,'EVIDENCE_MISSING');
  return readFileSync(file.full);
};
function pin(folder:string,name:string,bytes:Buffer) {
  const file=localPath(path.join(folder,name));
  if(!existsSync(file)) writeFileSync(file,bytes,{flag:'wx'});
  ensure(read(folder,name).equals(bytes),'INPUT_CHANGED');
  return file;
}
function dyResult(r:Receipt) {
  const data=json(r.stdout);
  ensure(r.exit===0 && data.ok===true && !data.error && data.success!==false &&
    (!data.errors || (Array.isArray(data.errors)&&!data.errors.length)),'DOUYIN_QUERY_FAILED');
  return data;
}

// Only the live preload supplies the real runner. A replaced executor always uses fixture storage.
export function officialTransport(g:Permit,guard:()=>void,runner?:Run):Transport {
  return processAdapter(g,guard,runner);
}

type PageRead=Pick<Permit,'mode'|'jobId'|'target'|'uploadReceipt'|'gate'> & {action:'page-read'};
export function pageInventory(g:PageRead,upload:Upload,guard:()=>void,runner?:Run) {
  return processAdapter(g,guard,runner).inspect(g.target,upload);
}
function processAdapter(g:Permit|PageRead,guard:()=>void,runner?:Run):Transport {
  const mode=runner?'fixture':'live';
  ensure(mode===g.mode,'TRANSPORT_DISABLED');
  const run=runner??execute;
  const host=windowsHost();
  const t=g.target;
  const dy=t.platform==='douyin';
  const folder=localPath(path.join(homeDir(),'delivery-'+mode,'process',uuid.parse(g.jobId)));
  const signal=new AbortController().signal;
  const working=()=>{ localPath(folder); mkdirSync(folder,{recursive:true}); };
  function invoke(args:readonly string[],cwd=folder,qr?:string) {
    guard();
    if(g.action==='page-read') ensure((dy?['version','auth','status']:['whoami','list','status','history'])
      .includes(args[0]!),'PROCESS_NOT_ALLOWED');
    ensure(g.action!=='reconcile' && host.local && host.profile && (runner || process.platform==='win32'),'PROCESS_NOT_ALLOWED');
    localPath(cwd);
    if(dy) {
      const tool=regularFile(host.local,'Programs','douyin-interact-bridge-cli','douyin-interact-bridge-cli.exe');
      ensure(tool && ['version','auth','status','real-device-preview'].includes(args[0]!), 'DOUYIN_TOOL_BLOCKED');
      return run(tool.full,args,cwd,signal);
    }
    ensure(!process.env.SKILLHUB_UPLOAD_HOME && !process.env.SKILLHUB_UPLOAD_API_BASE &&
      Number(process.versions.node.split('.')[0])>=26,'XHS_ENVIRONMENT_BLOCKED');
    checkGate(g.gate??'','prod');
    ensure(findTool(host,'redapp').gaps.length===0,'VERSION_GATE');
    const entry=regularFile(host.local,'redapp-cli/npm/node_modules/redskillhub-upload/cli/redapp/index.mjs');
    ensure(entry && args.includes('--agent') && ['whoami','list','status','history','upload','preview'].includes(args[0]!),
      'XHS_TOOL_BLOCKED');
    const flags=['--permission','--allow-fs-read='+path.resolve(path.dirname(entry.full),'../..'),
      '--allow-fs-read='+localPath(path.join(host.profile,'.skillhub-upload','credentials.json'))];
    if(args[0]!=='whoami' && !args.includes('--dry-run')) flags.push('--allow-net');
    if(args.includes('--file')) flags.push('--allow-fs-read='+args[args.indexOf('--file')+1]);
    if(qr) flags.push('--allow-fs-read='+qr,'--allow-fs-write='+qr);
    guard();
    return run(process.execPath,[...flags,entry.full,...args],cwd,signal);
  }
  async function xhsOwner() {
    const response=await invoke(['whoami','--agent']);
    const data=event(response,'RESULT_JSON');
    ensure(response.exit===0 && data.command==='whoami' && data.status==='ok' && data.success!==false,'IDENTITY_UNVERIFIED');
    const credentials=z.object({loggedIn:z.literal(true),openId:z.string(),expireTimeMs:z.union([z.number().int(),z.string().regex(/^\d{13}$/)])})
      .safeParse(data.credentials);
    ensure(credentials.success && Number(credentials.data.expireTimeMs)>Date.now()+360000 &&
      hash(credentials.data.openId)===t.ownerDigest,'IDENTITY_UNVERIFIED');
    return credentials.data.openId;
  }
  async function inspectXhs() {
    const subject=await xhsOwner();
    const q:Query={platform:'xhs',environment:'prod',source:'live',scope:'list',accountRef:t.accountRef};
    const api=session(q,{source,account:subject,gate:g.gate!},args=>invoke(args));
    const works=new Map<string,{id:string;title:string;version:string;submitted:boolean;history:string[]}>();
    const pages=await list(q,api.read,(raw,key)=>{
      const app=z.object({appName:z.string().optional(),name:z.string().optional(),version:z.string(),
        status:z.number().int().min(0).max(4)}).parse(raw);
      const title=app.appName??app.name;
      ensure(title && !works.has(key),'XHS_LIST_UNVERIFIED');
      works.set(key,{id:key,title,version:app.version,submitted:app.status===1,history:[]});
    });
    ensure(pages.coverage==='complete','XHS_LIST_UNVERIFIED');
    if(t.binding) {
      const work=works.get(t.binding);
      ensure(work,'BINDING_CHANGED');
      const args=['--app-id',t.binding];
      const current=await api.read('status',args);
      ensure(id(current.appId)===work.id && current.version===work.version &&
        (current.appName??current.name)===work.title && [0,2,3,4].includes(Number(current.status)) &&
        typeof current.status==='number' && !work.submitted,'TARGET_CONFLICT');
      const history=await api.read('history',args);
      ensure((history.appId===undefined || id(history.appId)===work.id) && Array.isArray(history.versions),'XHS_HISTORY_UNVERIFIED');
      work.history=history.versions.map(row=>{
        ensure(row && (row.appId===undefined || id(row.appId)===work.id) && typeof row.version==='string' &&
          [-1,0,2,3,4].includes(row.auditStatus),'XHS_HISTORY_UNVERIFIED');
        return row.version;
      });
    }
    return {platform:t.platform,environment:'prod',subject,authorized:true,complete:true,tool:'1.0.7',
      linked:t.binding,works:[...works.values()]};
  }
  async function inspectDy(upload?:Upload) {
    // 1.3.1 upload takes a directory and can repackage it. Never issue a speculative write.
    ensure((g.action==='preview' || g.action==='page-read') && upload,'EXACT_ARCHIVE_REQUIRED');
    ensure(upload.receipt===g.uploadReceipt && upload.digest===t.packageDigest &&
      /^\d{1,24}$/.test(upload.ref) && (!t.binding || t.binding===upload.ref),'BINDING_CHANGED');
    const version=dyResult(await invoke(['version','--json']));
    ensure(version.channel==='release' && version.version==='1.3.1','VERSION_GATE');
    const auth=dyResult(await invoke(['auth','status','--require-access','--json']));
    ensure(auth.user_id!==undefined || auth.open_id!==undefined,'IDENTITY_UNVERIFIED');
    const subject=id(auth.user_id??auth.open_id);
    ensure(auth.logged_in===true && auth.access_granted===true && hash(subject)===t.ownerDigest,'IDENTITY_UNVERIFIED');
    const result=dyResult(await invoke(['status','--task',upload.ref,'--json']));
    const task=z.object({task_id:z.string(),title:z.string(),version:z.string(),
      stage_text:z.literal('处理成功'),publish_status_text:z.literal('未投稿')}).safeParse(result.task);
    ensure(task.success && task.data.task_id===upload.ref && (result.task_id===undefined || result.task_id===upload.ref) &&
      task.data.version===t.version && normalize(task.data.title)===normalize(t.title),'TARGET_CONFLICT');
    // Coverage is restricted to this exact uploaded task, never used for new drafts.
    return {platform:t.platform,environment:'prod',subject,authorized:true,complete:true,tool:'1.3.1',
      linked:upload.ref,works:[{id:upload.ref,title:task.data.title,version:t.version,submitted:false,history:[]}]};
  }
  function input(bytes:Buffer,body?:object) {
    ensure(hash(bytes)===t.packageDigest,'PACKAGE_CHANGED');
    return body?pin(folder,'preview.json',Buffer.from(JSON.stringify(body))):pin(folder,'package.zip',bytes);
  }
  const attemptDir=(attempt:string)=>localPath(path.join(folder,uuid.parse(attempt)));
  function recover(plan:Plan,attempt:string) {
    guard();
    const dir=attemptDir(attempt);
    const saved=z.strictObject({attempt:uuid,plan:z.string(),reply:receipt}).parse(
      JSON.parse(read(dir,'result.json').toString('utf8')));
    ensure(saved.attempt===attempt && saved.plan===fingerprint(plan),'RECEIPT_MISMATCH');
    const reply=saved.reply;
    const result={attempt,planHash:plan.planHash,reply};
    if(plan.action==='upload') return {...result,archive:read(dir,'archive.zip')};
    const data=dy?dyResult(reply):event(reply,'RESULT_JSON').data;
    const name=dy?z.object({qr_path:z.string()}).parse(data).qr_path:
      z.object({qrCodePath:z.string()}).parse(data).qrCodePath;
    const file=localPath(path.resolve(dir,name));
    ensure(path.dirname(file)===dir && (dy?file.endsWith('.png'):file===path.join(dir,'preview.png')),'QR_PATH_CHANGED');
    return {...result,qr:read(dir,path.basename(file),4*1024*1024)};
  }
  return {
    mode,
    async inspect(_,upload) {
      guard(); working();
      return dy?inspectDy(upload):inspectXhs();
    },
    async prepare(cmd,packet) {
      ensure(!dy,'EXACT_ARCHIVE_REQUIRED');
      guard(); working();
      await xhsOwner();
      const file=input(packet.bytes,cmd.body);
      const args=cmd.body?['preview','--source',source,'--file',file,'--agent','--dry-run']:
        ['upload','--file',file,'--type','pkg','--agent','--dry-run'];
      ensure(args[0]===g.action,'GRANT_MISMATCH');
      return invoke(args);
    },
    async send(plan,packet,attempt) {
      guard();
      const spec=confirmed(command(t,plan.upload),t,plan.planHash);
      ensure(plan.jobId===g.jobId && plan.action===g.action && fingerprint(plan.target)===fingerprint(t) &&
        fingerprint(spec)===fingerprint(plan.command) && (plan.upload?.receipt??null)===g.uploadReceipt,'PLAN_CHANGED');
      const dir=attemptDir(attempt);
      mkdirSync(dir);
      let reply:Receipt;
      if(dy) {
        await inspectDy(plan.upload??undefined);
        reply=await invoke(['real-device-preview',plan.upload!.ref,'--mode','preview','--json'],dir);
      } else {
        await xhsOwner();
        const file=input(packet.bytes,spec.body);
        const qr=spec.body?localPath(path.join(dir,'preview.png')):undefined;
        if(!spec.body) pin(dir,'archive.zip',read(folder,'package.zip'));
        const args=spec.body?['preview','--source',source,'--file',file,'--agent','--confirm',plan.planHash,'--qr-out',qr!]:
          ['upload','--file',file,'--type','pkg','--agent','--confirm',plan.planHash];
        reply=await invoke(args,folder,qr);
      }
      // Persist the exact raw response before returning across the transaction boundary.
      writeFileSync(localPath(path.join(dir,'result.json')),JSON.stringify({attempt,plan:fingerprint(plan),reply}),{flag:'wx'});
      return recover(plan,attempt);
    },
    async lookup(plan,attempt) {
      ensure(g.action==='reconcile' && g.attempt===attempt && plan.jobId===g.jobId &&
        fingerprint(plan.target)===fingerprint(t),'ATTEMPT_CHANGED');
      // Neither platform documents an attempt-key query for a lost upload/QR response.
      return recover(plan,attempt);
    },
  };
}
