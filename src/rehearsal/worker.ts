// Separate process and transaction. Only the synthetic platform knows which attempts arrived.
import { z } from 'zod';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { adapters,simulationPlatforms } from './adapters.js';
import { transaction } from '../registry/database.js';
import { connect,alias,digest,fingerprint,now,preflight,uuid,writes,receiptSchema,type Receipt } from './model.js';
import { fixture,saveFixture } from './platform.js';

const request = z.strictObject({
  fixture:alias,platform:z.enum(simulationPlatforms),action:z.enum(writes),attempt:uuid,jobId:uuid,
  previous:z.string().nullable(),planHash:digest,
});

function receive() {
  const input=request.parse(JSON.parse(readFileSync(0,'utf8')));
  const {fixture:name,platform,action,attempt,jobId,planHash,previous}=input;
  const db=connect('platform');
  try {
    return transaction(db,()=>{
      const data=fixture(db,name,platform);
      const {current,fault}=data;
      if (current.revoked || planHash!==preflight(current,action,previous).planHash) return null;
      if (action!=='upload') {
        const prior=action==='preview'?'upload':'preview';
        const row=db.prepare('SELECT payload FROM received WHERE job=? AND action=? AND visible=1').get(jobId,prior);
        if (!row) return null;
        const proof=receiptSchema.parse(JSON.parse(String(row.payload)));
        if (previous!==proof.ref || proof.digest!==current.packageDigest) return null;
      }
      data.fault=null;
      saveFixture(db,data);
      if (fault==='refused') return null;
      if (fault==='prompt') return 'prompt' as const;
      const receipt:Receipt={
        jobId,attempt,planHash,action,ref:'sim-'+randomBytes(10).toString('hex'),at:now(),
        digest:fault==='unknown-digest'?null:fault==='wrong-digest'?fingerprint([attempt]):current.packageDigest,
        result:action==='upload'?'uploaded':action==='preview'?'qr-created':'web-handoff',
      };
      db.prepare('INSERT INTO received VALUES(?,?,?,?,?)')
        .run(attempt,jobId,action,JSON.stringify(receipt),fault==='opaque'?0:1);
      return {receipt,fault,platform};
    });
  } finally { db.close(); }
}

try {
  const accepted=receive();
  if (!accepted) {
    console.log('REFUSED_BEFORE_ACCEPT');
    process.exitCode=3;
  } else if (accepted==='prompt') {
    console.error('PROMPT');
    process.exitCode=4;
  } else {
    const {platform,fault,receipt}=accepted;
    const adapter=adapters[platform];
    if (adapter.progress && receipt.action!=='submit') console.error(adapter.progress);
    if (fault==='delay' || fault==='timeout') {
      await new Promise(resolve=>setTimeout(resolve,fault==='delay'?3000:15000));
    }
    if (fault==='invalid') console.log('RESULT_JSON {}');
    else if (fault!=='lost' && fault!=='opaque') {
      console.log(adapter.prefix+JSON.stringify(receipt));
      if (receipt.result==='web-handoff') process.exitCode=7;
    }
  }
} catch { process.exitCode=2; }
