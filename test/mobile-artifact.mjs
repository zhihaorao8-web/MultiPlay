import { mkdirSync,writeFileSync } from 'node:fs';
import path from 'node:path';
import { hash } from '../dist/registry/files.js';

// Same marker/report layout as scripts/project_build.py, with synthetic bytes only.
export function selectBuild(home,t,bytes) {
  const {platform:target,runId,projectId,version,sourceDigest}=t;
  const root=path.join(home,'artifacts',projectId);
  const prefix='artifacts/'+projectId+'/runs/'+runId+'/'+target+'/';
  const dir=path.join(home,prefix);
  mkdirSync(dir,{recursive:true});
  const put=(file,data)=>writeFileSync(path.join(dir,file),data);
  const dy=target==='douyin';
  const input=dy?'conversion':bytes;
  const common={projectId,version,sourceDigest,runId};
  const report={...common,target,status:'ok',kind:dy?'pre-conversion-offline':'h5-offline',
    artifactDigest:hash(input),bytes:Buffer.byteLength(input)};
  put('package.zip',input);
  if(dy) {
    report.official={...common,kind:'official-local',check:'check-pack',cli:'1.3.1',
      packageRef:prefix+'official.zip',evidenceRef:prefix+'official.json',inputDigest:hash(input),
      artifactDigest:hash(bytes),bytes:Buffer.byteLength(bytes)};
    put('official.zip',bytes);
    put('official.json',JSON.stringify({...report.official,files:{'game.js':hash('game')}}));
  }
  const body=JSON.stringify(report);
  put('report.json',body);put('report.sha256',hash(body));
  const marker=path.join(root,'current-'+target+'.json');
  writeFileSync(marker,JSON.stringify({runId}));
  return {marker,put};
}
