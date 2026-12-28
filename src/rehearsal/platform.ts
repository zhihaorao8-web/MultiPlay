import type { DatabaseSync } from 'node:sqlite';
import type { SimulationPlatform } from './adapters.js';
import { changes,ensure,faults,fingerprint,receiptSchema,writes,
  type Event,type Fixture,type Job,type Inputs,type Fault,type Intent } from './model.js';

export function fixture(db:DatabaseSync,name:string,platform:SimulationPlatform,create=false):Fixture {
  const id = name+'/'+platform;
  if (create) {
    const part = (kind:string)=>fingerprint([name,platform,kind,1]);
    const current:Inputs = {
      fixture:name,platform,environment:'sim',account:'sim-owner',target:'sim-'+name,version:'1.0.0',
      sourceDigest:fingerprint([name,'source',1]),packageDigest:part('package'),coverDigest:part('cover'),
      assetDigest:part('asset'),metadataDigest:part('metadata'),permissionsDigest:part('permissions'),
      revoked:false,revision:1,
    };
    db.prepare('INSERT OR IGNORE INTO fixtures VALUES(?,?)').run(id,JSON.stringify({current,fault:null}));
  }
  const row = db.prepare('SELECT value FROM fixtures WHERE id=?').get(id);
  ensure(row,'FIXTURE_NOT_FOUND');
  return JSON.parse(String(row.value));
}

export function saveFixture(db:DatabaseSync,data:Fixture) {
  db.prepare('UPDATE fixtures SET value=? WHERE id=?').run(JSON.stringify(data),
    data.current.fixture+'/'+data.current.platform);
}

export function counts(db:DatabaseSync,jobId:string) {
  const q = db.prepare('SELECT count(*) AS n FROM received WHERE job=? AND action=?');
  return Object.fromEntries(writes.map(action=>[action,Number(q.get(jobId,action)!.n)]));
}

export function lookup(db:DatabaseSync,intent:Intent) {
  const row = db.prepare('SELECT payload FROM received WHERE visible=1 AND attempt=?').get(intent.attempt);
  if (!row) return null;
  try { return receiptSchema.parse(JSON.parse(String(row.payload))); } catch { return null; }
}

export function inject(db:DatabaseSync,job:Job,event:Event) {
  if (event==='reveal') {
    db.prepare('UPDATE received SET visible=1 WHERE job=?').run(job.jobId);
    return;
  }
  const data = fixture(db,job.input.fixture,job.input.platform);
  const i = data.current;
  if (faults.includes(event as Fault) || changes.some(k=>k===event)) {
    ensure(fingerprint(i)===job.planId,'STALE_PLAN');
    switch(event) {
      case 'account': case 'target': case 'environment': case 'version':
        i[event]+='-'+(++i.revision);
        break;
      case 'revoke': i.revoked=true; i.revision++; break;
      case 'permissions': case 'package': case 'asset': case 'cover': case 'metadata': case 'source':
        i[`${event}Digest`]=fingerprint([job.planId,event,++i.revision]);
        break;
      default: data.fault=event as Fault;
    }
    saveFixture(db,data);
    return;
  }
  ensure(job.control==='active' && !job.intent,'EVENT_BLOCKED');
  ensure(fingerprint(i)===job.planId && !i.revoked,'STALE_PLAN');
  switch(event) {
    case 'scan': ensure(job.receipts.preview && !job.scanned,'SCAN_REQUIRED'); job.scanned=true; break;
    case 'pass': case 'decline':
      ensure(job.scanned && job.feedback==='pending','FEEDBACK_BLOCKED');
      job.feedback=event==='pass'?'passed':'declined'; break;
    case 'web-posted':
      ensure(job.receipts.submit?.result==='web-handoff' && job.receipts.submit.digest===i.packageDigest && !job.webPosted,'NO_HANDOFF');
      job.webPosted=true; job.review='submitted'; break;
    case 'reviewing': ensure(job.review==='submitted','NOT_SUBMITTED'); job.review='reviewing'; break;
    case 'approve': case 'reject':
      ensure(['submitted','reviewing'].includes(job.review),'NOT_IN_REVIEW');
      job.review=event==='approve'?'approved':'rejected'; break;
    case 'live': ensure(job.review==='approved','NOT_APPROVED'); job.review='live'; break;
    default: ensure(false,'INVALID_EVENT');
  }
}
