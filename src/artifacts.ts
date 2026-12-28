import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { platforms } from './contracts.js';
import { homeDir, openDatabase } from './registry/database.js';
import { buildSource } from './registry/projects.js';
import { failure } from './registry/contracts.js';
import { localPath } from './registry/files.js';
import path from 'node:path';

const root = fileURLToPath(new URL('../',import.meta.url));
const fields = {
  projectId:z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/).refine(s=>!/^(con|prn|aux|nul|com\d|lpt\d)$/.test(s)),
  targets:z.array(z.enum(platforms)).min(1).max(2).optional(),
  sourceDigest:z.string().regex(/^[0-9a-f]{64}$/).optional(),
};
const buildInput = z.strictObject(fields);
const existing = buildInput.extend({runId:z.string().regex(/^[a-f0-9]{32}$/).optional()});
export const batchInput=existing.pick({projectId:true,runId:true}).required();
const operations = {
  build: [buildInput,'生成分端离线 ZIP 和报告。Canvas 经进程单独授权可另存官方检查和打包结果，不上传。'],
  check: [existing,'离线核对当前候选 ZIP、源码和报告摘要。拒绝过期批次。'],
  preview: [existing,'复核后提供独立离线预览入口。旧阅读工程仅按授权执行原模拟器自检。'],
} as const;
export type Action = keyof typeof operations;
export const artifactTools = (Object.keys(operations) as Action[]).map(action => ({
  name:'project_'+action,description:operations[action][1],
  inputSchema:{...z.toJSONSchema(operations[action][0],{target:'draft-7'}),type:'object' as const},
  annotations:{ readOnlyHint:action==='check', destructiveHint:false,
    idempotentHint:action==='check',openWorldHint:action!=='check' },
}));

const result = z.object({
  target:z.enum(platforms),status:z.enum(['ok','blocked']),code:z.string().optional(),
  runId:z.string().nullish(),artifactDigest:z.string().optional(),bytes:z.number().optional(),
  reportRef:z.string().optional(),packageRef:z.string().optional(),
  official:z.object({packageRef:z.string().optional(),artifactDigest:z.string().optional(),
    evidenceRef:z.string().optional()}).passthrough().optional(),
  evidence:z.object({ref:z.string()}).passthrough().optional(),
}).passthrough();

export async function artifacts(action:Action,input:unknown,signal?:AbortSignal) {
  const parsed = operations[action][0].parse(input);
  const targets = platforms.filter(p => !parsed.targets || parsed.targets.includes(p));
  const reader = parsed.projectId==='reader-demo';
  async function execute(extra:object,canvas=false) {
    const runner = reader?'reader_build':canvas?'canvas_build':'project_build';
    const output = await new Promise<string>((resolve,reject) => {
      const child = execFile('python',['-I','-B','scripts/'+runner+'.py',process.execPath],
        {cwd:root,windowsHide:true,timeout:480000,maxBuffer:1024*1024,signal},
        (err,stdout) => err ? reject(err) : resolve(stdout));
      child.stdin?.on('error',()=>{});
      child.stdin?.end(JSON.stringify({...parsed,operation:action,targets,...extra}));
    });
    return result.array().parse(JSON.parse(output));
  }
  const blocked = (code:string)=>targets.map(target=>result.parse({target,status:'blocked',code}));
  async function registered() {
    const home = homeDir();
    const db = await openDatabase(home);
    try {
      const data = buildSource(db,parsed.projectId);
      const {source,recorded,version} = data;
      if (source.digest!==recorded || parsed.sourceDigest && parsed.sourceDigest!==recorded)
        return blocked('SOURCE_CHANGED');
      const output = localPath(path.join(home,'artifacts',parsed.projectId));
      if (!path.relative(source.dir,output).startsWith('..'+path.sep) &&
          !path.isAbsolute(path.relative(source.dir,output))) return blocked('INVALID_PATH');
      const dy = source.config!.directories.douyin;
      const canvas = source.files.some(([name])=>name===dy+'/openplay.json');
      const results = await execute({source,version,allowed:data.targets,output},canvas);
      if (JSON.stringify(data)!==JSON.stringify(buildSource(db,parsed.projectId))) return blocked('SOURCE_CHANGED');
      return results;
    } catch (e) { return blocked(failure(e).error.code); }
    finally { db.close(); }
  }
  const results = reader ? await execute({}) : await registered();
  if (results.map(r=>r.target).join()!==targets.join()) throw Error('Invalid response');
  const size = results.filter(r=>r.status==='ok').length;
  const status = size===results.length?'ok':size?'partial':'error';
  const report = { schemaVersion:1,operation:'project_'+action,projectId:parsed.projectId,status,results };
  const text = results.map(r => [
    (r.target==='douyin'?'抖音小站':'小红书小工具')+' · '+(r.status==='ok'?'通过':'阻断 '+r.code),
    r.runId && '批次 '+r.runId,
    r.kind && '离线候选 · '+r.kind+' · 不可直接上传',
    r.artifactDigest && 'SHA-256 '+r.artifactDigest,
    r.packageRef && r.packageRef+' · '+r.bytes+' B',r.reportRef,r.evidence?.ref,
    r.official?.packageRef && '官方 check/pack · 未上传 · '+r.official.packageRef+
      '\nSHA-256 '+r.official.artifactDigest+'\n'+r.official.evidenceRef,
  ].filter(Boolean).join('\n')).join('\n');
  return { isError:status==='error',content:[{type:'text' as const,text}],structuredContent:report };
}

export async function artifactCli(args:string[]) {
  const string = {type:'string',multiple:true} as const;
  const {values} = parseArgs({args:args.slice(1),strict:true,allowPositionals:false,options:{
    project:string,targets:string,run:string,'source-digest':string,json:{type:'boolean',multiple:true},
  }});
  if (args.includes('--') || Object.values(values).some(v=>v.length!==1)) throw Error();
  const response = await artifacts(args[0] as Action,{
    projectId:values.project?.[0],targets:values.targets?.[0]?.split(','),
    ...(values.run?{runId:values.run[0]}:{}),sourceDigest:values['source-digest']?.[0],
  });
  console.log(values.json?JSON.stringify(response.structuredContent):response.content[0]!.text);
  process.exitCode = response.isError?2:response.structuredContent.status==='ok'?0:1;
}
