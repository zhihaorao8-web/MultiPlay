import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { adapters } from './adapters.js';
import { homeDir } from '../registry/database.js';
import { previous,receiptSchema,type Job,type Receipt } from './model.js';

export function run(job:Job):Promise<Receipt|'refused'|'prompt'|null> {
  const {fixture,platform}=job.input;
  const {action,attempt,planHash}=job.intent!;
  const request={fixture,platform,action,attempt,planHash,jobId:job.jobId,previous:previous(job,action)};
  const worker=fileURLToPath(new URL('./worker.js',import.meta.url));
  return new Promise(resolve=>{
    const child=execFile(process.execPath,[
      '--permission','--allow-fs-read=*','--allow-fs-write='+path.join(homeDir(),'simulation'),worker,
    ],{windowsHide:true,timeout:8000,maxBuffer:8192,encoding:'utf8',
      env:{LOCALAPPDATA:process.env.LOCALAPPDATA,SystemRoot:process.env.SystemRoot}},
    (err,stdout,stderr)=>{
      if (err?.code===4 && stderr.trim()==='PROMPT' && !stdout) return resolve('prompt');
      if (err?.code===3 && stdout.trim()==='REFUSED_BEFORE_ACCEPT') return resolve('refused');
      const handoff=action==='submit';
      if ((err?.code??0)!==(handoff?7:0)) return resolve(null);
      const lines=stdout.trim().split(/\r?\n/);
      const {progress,prefix}=adapters[platform];
      if (stderr.trim()!==(handoff?'':progress)) return resolve(null);
      if (lines.length!==1 || !lines[0]!.startsWith(prefix)) return resolve(null);
      try { resolve(receiptSchema.parse(JSON.parse(lines[0]!.slice(prefix.length)))); }
      catch { resolve(null); }
    });
    child.stdin?.on('error',()=>{}).end(JSON.stringify(request));
  });
}
