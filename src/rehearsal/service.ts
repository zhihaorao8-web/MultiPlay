import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { transaction } from '../registry/database.js';
import { connect,ensure,fingerprint,preflight,previous,record,schemas,writes,
  type Job,type Operation,type Receipt,type Selection,type Write } from './model.js';
import { counts,fixture,inject,lookup } from './platform.js';
import { create,owner,read,save,scope,select } from './store.js';
import { run } from './runner.js';

function inspectJob(db:DatabaseSync,remote:DatabaseSync,j:Job) {
  const i=j.input;
  const current=fixture(remote,i.fixture,i.platform).current;
  const changedFields=(Object.keys(i) as (keyof typeof i)[]).filter(k=>current[k]!==i[k]);
  const {upload,preview,submit}=j.receipts;
  const blocker=owner(db,j);
  const status=()=>{
    if (j.intent && j.intent.outcome!=='failed')
      return [j.intent.outcome==='running'?'running':'needs_reconciliation','reconcile'];
    if (j.control!=='active') return [j.control,j.control==='paused'?'resume':'none'];
    if (current.revoked) return ['blocked','permission_revoked'];
    if (changedFields.length) return ['blocked','replan'];
    if (blocker && blocker!==j.jobId) return ['blocked','reconcile_other_job'];
    if (j.intent) return ['failed','resume'];
    if (j.review==='rejected') return ['failed','revise'];
    if (submit) {
      if (submit.result==='web-handoff' && submit.digest!==i.packageDigest) return ['blocked','handoff_mismatch'];
      if (submit.result==='web-handoff' && !j.webPosted) return ['waiting_user','web-posted'];
      return ['completed',j.review==='live'?'none':'track_review'];
    }
    if (!upload) return ['ready','upload'];
    if (upload.digest!==i.packageDigest) return ['blocked',upload.digest?'upload_mismatch':'upload_unproven'];
    if (!preview) return ['ready','preview'];
    if (preview.digest!==upload.digest) return ['blocked',preview.digest?'preview_mismatch':'preview_unproven'];
    if (!j.scanned) return ['waiting_user','scan'];
    if (j.feedback==='pending') return ['waiting_user','feedback'];
    if (j.feedback==='declined') return ['blocked','revise'];
    return ['ready','submit'];
  };
  const [state,next]=status();
  const releaseIds=db.prepare('SELECT batch FROM members WHERE job=? ORDER BY rowid').all(j.jobId).map(r=>String(r.batch));
  return {...j,state,next,releaseIds,changedFields,blockedBy:blocker && blocker!==j.jobId?String(blocker):null,
    sourceDigest:i.sourceDigest,uploadedDigest:upload?.digest??null,previewDigest:preview?.digest??null,
    received:counts(remote,j.jobId)};
}

function check(j:Job,action:Write) {
  return {jobId:j.jobId,planId:j.planId,action,...preflight(j.input,action,previous(j,action))};
}

function reserve(db:DatabaseSync,j:Job,action:Write) {
  const attempt=randomUUID();
  db.prepare('INSERT INTO locks VALUES(?,?,?)').run(scope(j),j.jobId,attempt);
  j.intent={attempt,action,planHash:check(j,action).planHash,outcome:'running'};
  record(j,'reserved');
  save(db,j);
}

// An interrupted client cannot release the lock by time or by cancelling the job.
function finish(db:DatabaseSync,j:Job,result:Receipt|'refused'|'prompt'|null,reconciled=false) {
  const intent=j.intent!;
  const {attempt,action,planHash}=intent;
  const expected=action==='upload'?'uploaded':action==='preview'?'qr-created':
    'web-handoff';
  if (result==='prompt') {
    record(j,'interaction_required_before_accept');
    j.intent=null;
    if (j.control==='active') j.control='paused';
  } else if (result==='refused') {
    intent.outcome='failed';
    record(j,'refused_before_accept');
  } else if (result && result.attempt===attempt && result.jobId===j.jobId && result.action===action &&
      result.planHash===planHash && result.result===expected) {
    record(j,reconciled?'reconciled':'acknowledged');
    j.receipts[action]=result;
    j.intent=null;
  } else {
    if (intent.outcome!=='unknown') record(j,'unknown');
    intent.outcome='unknown';
    return;
  }
  ensure(db.prepare('DELETE FROM locks WHERE job=? AND attempt=?').run(j.jobId,attempt).changes===1,'LOCK_MISSING');
}

function reconcile(db:DatabaseSync,remote:DatabaseSync,j:Job) {
  if (j.intent && j.intent.outcome!=='failed') finish(db,j,lookup(remote,j.intent),true);
}

export async function execute(op:Operation,raw:unknown) {
  const args=schemas[op].parse(raw);
  const db=connect('jobs');
  try {
    const remote=connect('platform');
    try {
      let selection:Selection={};
      const pending:Job[]=[];
      let reviewCode:string|null=null;
      let confirmation:'required'|'invalid'|'matched'|'blocked'|'reused'|null=null;
      const checks:ReturnType<typeof check>[]=[];
      transaction(db,()=>{
        if ('fixture' in args) {
          selection={releaseId:create(db,remote,args.fixture,args.targets)};
          return;
        }
        selection=args.jobId?{jobId:args.jobId}:{releaseId:('releaseId' in args?args.releaseId:undefined)!};
        const jobs=select(db,selection);
        if ('event' in args || 'action' in args) {
          const j=jobs[0]!;
          if ('event' in args) {
            transaction(remote,()=>inject(remote,j,args.event));
            record(j,'simulation:'+args.event);
          } else if (args.action==='reconcile') reconcile(db,remote,j);
          else {
            ensure(['active','paused'].includes(j.control) && !j.receipts.submit,'CONTROL_BLOCKED');
            j.control=args.action==='pause'?'paused':args.action==='skip'?'skipped':'cancelled';
            record(j,j.control);
          }
          save(db,j);
          return;
        }
        if (op==='resume') {
          for (const j of jobs) {
            if (j.intent && j.intent.outcome!=='failed') reconcile(db,remote,j);
            else if (j.control==='paused' && selection.jobId) {
              j.control='active';
              record(j,'resumed');
            } else if (j.intent && inspectJob(db,remote,j).next==='resume' && j.control==='active') {
              const {action,planHash}=j.intent;
              ensure(planHash===check(j,action).planHash,'PLAN_CHANGED');
              reserve(db,j,action);
              pending.push(j);
            }
            save(db,j);
          }
          return;
        }
        if (op==='status') return;
        const action=op as Write;
        ensure(writes.includes(action),'INVALID_ACTION');
        const eligible:Job[]=[];
        const views=jobs.map(j=>inspectJob(db,remote,j));
        const idle=views.every(j=>j.receipts[action] && !j.changedFields.length)?'reused':'blocked';
        for (const [index,j] of jobs.entries()) {
          const view=views[index]!;
          checks.push(check(j,action));
          if (view.next===action) eligible.push(j);
        }
        // The scope includes each selected child, even if its receipt was just saved by another agent.
        const code=fingerprint({selection,checks,conditions:views.map(j=>({
          control:j.control,blockedBy:j.blockedBy,changed:j.changedFields,
          pauses:j.history.filter(h=>h.event==='resumed').length,
          feedback:action==='submit'?j.feedback:null,
        }))});
        if (!('confirm' in args) || !args.confirm) {
          confirmation=eligible.length?'required':idle;
          if (eligible.length) reviewCode=code;
          return;
        }
        if (args.confirm!==code) { confirmation='invalid'; return; }
        confirmation=eligible.length?'matched':idle;
        for (const j of eligible) {
          reserve(db,j,action);
          pending.push(j);
        }
      });
      await Promise.all(pending.map(async j=>{
        const response=await run(j).catch(()=>null);
        transaction(db,()=>{
          const fresh=read(db,j.jobId);
          if (fresh.intent?.attempt!==j.intent!.attempt) return;
          finish(db,fresh,response);
          save(db,fresh);
        });
      }));
      return transaction(db,()=>{
        const jobs=select(db,selection).map(j=>inspectJob(db,remote,j));
        return {schemaVersion:1,mode:'simulation',releaseId:selection.releaseId??null,
          jobId:selection.jobId??null,confirmation,reviewCode,checks,jobs};
      });
    } finally { remote.close(); }
  } finally { db.close(); }
}
