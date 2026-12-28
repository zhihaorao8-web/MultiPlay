import { existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,renameSync,writeFileSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual,parseArgs } from 'node:util';
import { z } from 'zod';
import { artifacts,batchInput } from './artifacts.js';
import { selectPacket } from './delivery-protocol.js';
import { regularFile } from './installations.js';
import { digest,ensure,Stopped } from './rehearsal/model.js';
import { homeDir } from './registry/database.js';
import { hash,localPath } from './registry/files.js';

const input=batchInput.extend({confirm:digest.optional()});
const join=(...parts:string[])=>localPath(path.join(...parts));
function bytes(dir:string,name:string,limit=4*1024*1024) {
  const f=regularFile(dir,name);
  ensure(f && f.info.nlink===1 && f.info.size<=limit,'ARCHIVE_FILE_INVALID');
  return readFileSync(f.full);
}
async function candidate(projectId:string,runId:string) {
  ensure(projectId!=='reader-demo','UNSUPPORTED_PROJECT');
  const check=await artifacts('check',{projectId,runId,targets:['douyin']});
  const row=check.structuredContent.results[0]!;
  ensure(row.status==='ok' && row.runId===runId,'BATCH_CHECK_FAILED');
  const prefix='artifacts/'+projectId+'/runs/'+runId+'/douyin/';
  const official=row.official;
  ensure(official && official.evidenceRef===prefix+'official.json' && row.reportRef===prefix+'report.json' &&
    row.kind==='pre-conversion-offline','OFFICIAL_REQUIRED');
  const version=z.string().regex(/^\d+\.\d+\.\d+$/).parse(row.version);
  const sourceDigest=digest.parse(row.sourceDigest);
  const packageDigest=digest.parse(official.artifactDigest);
  const {bytes:zip}=selectPacket({platform:'douyin',projectId,runId,version,sourceDigest,packageDigest},row);
  const source=join(homeDir(),prefix);
  const evidence=bytes(source,'official.json');
  const report=bytes(source,'report.json');
  const {files,...proof}=JSON.parse(evidence.toString('utf8'));
  const {files:inputs,manifest,...record}=JSON.parse(report.toString('utf8'));
  const {reportRef,packageRef,...checked}=row;
  ensure(isDeepStrictEqual(proof,official) && isDeepStrictEqual(record,checked) && files && inputs && manifest &&
    hash(report)===bytes(source,'report.sha256',64).toString() &&
    bytes(source,'official.zip',128*1024*1024).equals(zip),'EVIDENCE_CHANGED');
  const summary={schemaVersion:1,purpose:'local-handoff',platform:'douyin',projectId,version,runId,sourceDigest,
    packageDigest,bytes:zip.length,file:'official.zip',inputDigest:official.inputDigest,
    check:official.check,cli:official.cli,sdk:official.sdk,adapter:official.adapter,
    reportRef,reportDigest:hash(report),evidenceRef:official.evidenceRef,evidenceDigest:hash(evidence),
    uploadAuthorized:false,uploaded:false};
  const content=Buffer.from(JSON.stringify(summary,null,2)+'\n');
  return {summary,content,zip,reviewCode:hash(content)};
}
async function archive(raw:unknown) {
  const {projectId,runId,confirm}=input.parse(raw);
  const {summary,content,zip,reviewCode}=await candidate(projectId,runId);
  ensure(!confirm || confirm===reviewCode,'ARCHIVE_CONFIRM_CHANGED');
  const parent=join(homeDir(),'archives','douyin',projectId);
  const batch=join(parent,runId);
  const folder=join(batch,summary.packageDigest);
  const prefix=['archives','douyin',projectId,runId,summary.packageDigest].join('/')+'/';
  const result={...summary,reviewCode};
  if(!existsSync(batch)) {
    if(!confirm) return {...result,status:'review' as const};
    mkdirSync(parent,{recursive:true});
    // Publish both files as a single directory. Never repair or overwrite an existing pin.
    const staging=mkdtempSync(path.join(parent,'.pending-'));
    const destination=join(staging,summary.packageDigest);
    mkdirSync(destination);
    writeFileSync(join(destination,'official.zip'),zip,{flag:'wx'});
    writeFileSync(join(destination,'manifest.json'),content,{flag:'wx'});
    ensure(hash(bytes(destination,'official.zip',128*1024*1024))===summary.packageDigest &&
      bytes(destination,'manifest.json').equals(content),'ARCHIVE_COPY_FAILED');
    renameSync(staging,batch);
  }
  ensure(isDeepStrictEqual(readdirSync(batch),[summary.packageDigest]) &&
    isDeepStrictEqual(readdirSync(folder).sort(),['manifest.json','official.zip']) &&
    bytes(folder,'manifest.json').equals(content) &&
    bytes(folder,'official.zip',128*1024*1024).equals(zip),'ARCHIVE_CHANGED');
  const marker=bytes(join(homeDir(),'artifacts',projectId),'current-douyin.json',512);
  ensure(JSON.parse(marker.toString('utf8')).runId===runId,'BATCH_CHECK_FAILED');
  return {...result,status:'pinned' as const,packageRef:prefix+'official.zip',manifestRef:prefix+'manifest.json'};
}
export const archiveTool={name:'project_archive',
  description:'离线复核指定抖音批次。首次用 reviewCode 确认本地固定，后续核对同一 ZIP 和清单。无上传授权和平台操作。',
  inputSchema:{...z.toJSONSchema(input,{target:'draft-7'}),type:'object' as const},
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}};
export async function archiveCall(raw:unknown) {
  try {
    const data=await archive(raw);
    const text=['抖音 · 仅本地，未上传',data.projectId,data.version,data.runId,'SHA-256 '+data.packageDigest,
      data.status==='review'?'固定本地副本请核对后传 confirm '+data.reviewCode:
        '已核对固定包 '+data.packageRef+'\n清单 '+data.manifestRef].join('\n');
    return {isError:false,content:[{type:'text' as const,text}],structuredContent:data};
  } catch(e) {
    const code=e instanceof Stopped?e.message:e instanceof z.ZodError?'INVALID_INPUT':'ARCHIVE_BLOCKED';
    return {isError:true,content:[{type:'text' as const,text:code}],structuredContent:{status:'error',error:{code}}};
  }
}
export async function archiveCli(args:string[]) {
  const option={type:'string',multiple:true} as const;
  let input:unknown;
  try {
    const {values:v}=parseArgs({args,options:{project:option,run:option,confirm:option,json:{type:'boolean',multiple:true}}});
    if(!args.includes('--') && Object.values(v).every(a=>a.length===1))
      input={projectId:v.project?.[0],runId:v.run?.[0],confirm:v.confirm?.[0]};
  } catch { /* The same strict parser rejects invalid CLI and MCP input. */ }
  const response=await archiveCall(input);
  console.log(args.includes('--json')?JSON.stringify(response.structuredContent):response.content[0]!.text);
  if(response.isError) process.exitCode=2;
}
