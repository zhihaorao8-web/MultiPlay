import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { defaults,simulationPlatforms,type SimulationPlatform } from './adapters.js';
import { transaction } from '../registry/database.js';
import { ensure, fingerprint, now, record, type Job,type Selection } from './model.js';
import { fixture } from './platform.js';

export function create(db:DatabaseSync,remote:DatabaseSync,name:string,targets:readonly SimulationPlatform[]=defaults) {
  ensure(new Set(targets).size===targets.length,'INVALID_TARGETS');
  const inputs=transaction(remote,()=>simulationPlatforms.filter(p=>targets.includes(p)).map(p=>fixture(remote,name,p,true).current));
  const plan=fingerprint(inputs);
  const existing=db.prepare('SELECT id FROM batches WHERE plan=?').get(plan);
  if (existing) return String(existing.id);
  const releaseId=randomUUID();
  db.prepare('INSERT INTO batches VALUES(?,?,?)').run(releaseId,plan,now());
  for (const input of inputs) {
    const planId=fingerprint(input);
    const found=db.prepare('SELECT id FROM jobs WHERE plan=?').get(planId);
    const jobId=found?String(found.id):randomUUID();
    if (!found) {
      const job:Job={jobId,planId,input,intent:null,receipts:{},control:'active',
        scanned:false,feedback:'pending',review:'none',webPosted:false,history:[]};
      record(job,'planned');
      db.prepare('INSERT INTO jobs VALUES(?,?,?)').run(jobId,planId,JSON.stringify(job));
    }
    db.prepare('INSERT INTO members VALUES(?,?)').run(releaseId,jobId);
  }
  return releaseId;
}

export function read(db:DatabaseSync,id:string):Job {
  const row=db.prepare('SELECT plan,data FROM jobs WHERE id=?').get(id);
  ensure(row,'JOB_NOT_FOUND');
  const j:Job=JSON.parse(String(row.data));
  ensure(j.jobId===id && row.plan===j.planId && fingerprint(j.input)===j.planId,'INVALID_PLAN');
  return j;
}
export function select(db:DatabaseSync,s:Selection) {
  if (s.jobId) return [read(db,s.jobId)];
  const rows=db.prepare('SELECT job FROM members WHERE batch=? ORDER BY rowid').all(s.releaseId!);
  ensure(rows.length,'RELEASE_NOT_FOUND');
  return rows.map(row=>read(db,String(row.job)));
}
export function save(db:DatabaseSync,j:Job) {
  db.prepare('UPDATE jobs SET data=? WHERE id=?').run(JSON.stringify(j),j.jobId);
}
export function scope(j:Job) {
  const {platform,environment,account,target}=j.input;
  return fingerprint([platform,environment,account,target]);
}
export function owner(db:DatabaseSync,j:Job) {
  return db.prepare('SELECT job FROM locks WHERE scope=?').get(scope(j))?.job;
}
