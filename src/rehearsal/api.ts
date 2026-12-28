import { parseArgs } from 'node:util';
import { z } from 'zod';
import { schemas,Stopped,uuid,type Operation } from './model.js';
import { execute } from './service.js';

const descriptions={
  simulate:'用虚构样本名建立或重读模拟批次，返回 releaseId 和各端 jobId。',
  upload:'模拟上传。先查看检查结果，再以 confirm 确认本次范围。',
  preview:'模拟申请扫码预览，扫码与用户反馈分开记录。',
  submit:'仅模拟打开官方发布页，等待用户本人操作。不会替用户提交。',
  control:'按 jobId 暂停、跳过、取消或核对模拟任务。',
  resume:'恢复模拟任务。先核对未决动作，仅重试明确未受理的失败动作。',
  status:'传 taskId 查原本机计划，或传 releaseId、jobId 之一查模拟进度和下一步。',
};
const status=z.strictObject({taskId:uuid.optional(),releaseId:uuid.optional(),jobId:uuid.optional()});
export const simulationTools=Object.entries(descriptions).map(([key,description])=>{
  const schema=key==='status'?status:schemas[key as keyof typeof descriptions];
  return {name:'release_'+key,description:'本机模拟，不访问真实平台。'+description,
    inputSchema:{...z.toJSONSchema(schema,{target:'draft-7'}),type:'object' as const},
    annotations:{readOnlyHint:key==='status',destructiveHint:false,openWorldHint:false,idempotentHint:key==='status'||key==='simulate'}};
});

function describe(data:Awaited<ReturnType<typeof execute>>) {
  return ['本机模拟 '+(data.releaseId??data.jobId),
    ...data.jobs.map(j=>[j.input.platform,j.jobId,j.state,'下一步 '+j.next,
      j.input.environment,j.input.account,j.input.target,j.input.version,'包 '+j.input.packageDigest,
      j.changedFields.length?'计划已变更 '+j.changedFields.join(','):''].filter(Boolean).join(' · ')),
    ...data.checks.map(c=>[c.protocol.command,c.planHash].join(' · ')),
    data.confirmation?'确认状态 '+data.confirmation:'',
    data.reviewCode?'核对模拟范围及计划后传 --confirm '+data.reviewCode:'',
  ].filter(Boolean).join('\n');
}
function failure(e:unknown) {
  return e instanceof Stopped?e.message:e instanceof z.ZodError || e instanceof TypeError?'INVALID_INPUT':'SIMULATION_FAILED';
}
export async function simulationCall(name:string,args:unknown) {
  try {
    const data=await execute(name.slice(8) as Operation,args);
    return {isError:false,content:[{type:'text' as const,text:describe(data)}],structuredContent:data};
  } catch(e) { return {isError:true,content:[{type:'text' as const,text:failure(e)}]}; }
}

export function simulationMode(args:string[]) {
  if (args[0]==='simulate') return args[1]==='event';
  if (args[0]!=='release' || !Object.hasOwn(descriptions,args[1]??'')) return false;
  return args[1]!=='status' || args.some(s=>/^--(job|release)(=|$)/.test(s));
}

export async function simulationCli(args:string[]) {
  try {
    const option={type:'string',multiple:true} as const;
    const {values}=parseArgs({args:args.slice(2),strict:true,allowPositionals:false,
      options:{release:option,job:option,action:option,confirm:option,fixture:option,targets:option,event:option,
        json:{type:'boolean',multiple:true}}});
    if (Object.values(values).some(v=>v.length>1) || args.includes('--')) throw new TypeError();
    const input=Object.fromEntries(Object.entries(values).filter(([k])=>k!=='json')
      .map(([k,v])=>[k==='job'?'jobId':k==='release'?'releaseId':k,k==='targets'?String(v[0]).split(','):v[0]]));
    const data=await execute(args[1] as Operation,input);
    console.log(values.json?JSON.stringify(data):describe(data));
  } catch (e) {
    const code=failure(e);
    if (args.includes('--json')) console.log(JSON.stringify({schemaVersion:1,status:'error',error:{code}}));
    else console.error(code);
    process.exitCode=2;
  }
}
