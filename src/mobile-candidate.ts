import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { selectPacket,type Target } from './delivery-protocol.js';
import { regularFile } from './installations.js';
import { digest,ensure,fingerprint } from './rehearsal/model.js';
import { homeDir } from './registry/database.js';
import { hash } from './registry/files.js';

function bytes(dir:string,name:string,limit=4*1024*1024) {
  const f=regularFile(dir,name);
  ensure(f && f.info.nlink===1 && f.info.size<=limit,'INVALID_CANDIDATE');
  return readFileSync(f.full);
}

// Follow project_build's per-platform selection. Never run a build or a platform tool here.
export function mobileCandidate(t:Target) {
  try {
    const root=path.join(homeDir(),'artifacts',t.projectId);
    const marker=()=>bytes(root,'current-'+t.platform+'.json',512);
    const raw=marker();
    const {runId}=z.strictObject({runId:z.string().regex(/^[0-9a-f]{32}$/)}).parse(JSON.parse(raw.toString()));
    const dy=t.platform==='douyin';
    const name=dy?'official.zip':'package.zip';
    const original=path.join(root,'runs',t.runId,t.platform);
    ensure(hash(bytes(original,name,128*1024*1024))===t.packageDigest,'ORIGINAL_CHANGED');
    const prefix='artifacts/'+t.projectId+'/runs/'+runId+'/'+t.platform+'/';
    const dir=path.join(root,'runs',runId,t.platform);
    const body=bytes(dir,'report.json');
    ensure(hash(body)===bytes(dir,'report.sha256',64).toString(),'REPORT_CHANGED');
    const report=JSON.parse(body.toString());
    const sourceDigest=digest.parse(report.sourceDigest);
    ensure(runId!==t.runId || sourceDigest===t.sourceDigest,'SOURCE_CHANGED');
    const zip=bytes(dir,'package.zip',64*1024*1024);
    ensure(report.bytes===zip.length && report.artifactDigest===hash(zip),'INPUT_CHANGED');
    if(dy) {
      const {files,...official}=JSON.parse(bytes(dir,'official.json').toString());
      ensure(report.kind==='pre-conversion-offline' && z.record(z.string(),digest).safeParse(files).success && Object.keys(files).length &&
        isDeepStrictEqual(official,report.official) && official.evidenceRef===prefix+'official.json' &&
        hash(bytes(dir,name,128*1024*1024))===t.packageDigest,'OFFICIAL_CHANGED');
    }
    selectPacket({...t,runId,sourceDigest},{...report,packageRef:prefix+'package.zip'});
    ensure(marker().equals(raw),'BATCH_CHANGED');
    return {runId,selection:fingerprint([runId,hash(body)])};
  } catch {return null;}
}
