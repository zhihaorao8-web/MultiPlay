import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Job } from './delivery.js';
import { regularFile } from './installations.js';
import { hash } from './registry/files.js';
import { digest,ensure,fingerprint,uuid } from './rehearsal/model.js';
import { z } from 'zod';

export function attemptSeal(j:Job) {
  const {attempt,plan,md5,at}=j.pending!;
  return fingerprint([j.mode,j.jobId,j.origin,j.consent,attempt,plan,md5,at]);
}

export function bytes(root:string,name:string,limit=4194304) {
  const f=regularFile(root,name);
  ensure(f && f.info.nlink===1 && f.info.size<=limit,'MISSING_EVIDENCE');
  return readFileSync(f.full);
}

export function verifyProof(root:string,j:Job,index:number) {
  const h=j.history[index],p=j.proofs?.[index],v=index?j.preview:j.upload;
  ensure(p && h && v && h.action===(index?'preview':'upload') && h.receipt===v.receipt &&
    v.digest===j.target.packageDigest && z.iso.datetime().safeParse(h.at).success &&
    fingerprint([j.mode,j.jobId,j.origin,j.target,h,v,p.folder])===p.seal,'UNPROVEN');
  const dir=path.join(root,uuid.parse(h.attempt),uuid.parse(p.folder));
  ensure(fingerprint(JSON.parse(bytes(dir,'reply.json').toString()))===digest.parse(v.receipt),'RECEIPT_CHANGED');
  if(index) ensure(hash(bytes(dir,'preview.png',16777216))===j.preview!.qrDigest,'QR_CHANGED');
  else ensure(hash(bytes(dir,'archive.zip',134217728))===v.digest,'ARCHIVE_CHANGED');
  return v.receipt;
}
