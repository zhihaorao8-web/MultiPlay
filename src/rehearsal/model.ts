import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { protocolFor, simulationPlatforms, type SimulationPlatform } from './adapters.js';
import { homeDir } from '../registry/database.js';
import { hash, localPath } from '../registry/files.js';

export const writes = ['upload','preview','submit'] as const;
export type Write = typeof writes[number];
export const faults = ['refused','lost','invalid','timeout','opaque','delay','prompt','unknown-digest','wrong-digest'] as const;
export type Fault = typeof faults[number];
export const changes = ['package','cover','asset','metadata','account','target','environment','version','permissions','source','revoke'] as const;
export const events = [...faults,...changes,'scan','pass','decline','web-posted','reviewing','reject','approve','live','reveal'] as const;
export type Event = typeof events[number];
export const controls = ['pause','skip','cancel','reconcile'] as const;
export const alias = z.string().regex(/^[a-z][a-z0-9-]{0,30}$/);
export const digest = z.string().regex(/^[0-9a-f]{64}$/);
export const uuid = z.uuid();
const selection = z.strictObject({releaseId:uuid.optional(),jobId:uuid.optional()})
  .refine(v=>Boolean(v.releaseId)!==Boolean(v.jobId));
const write = selection.safeExtend({confirm:digest.optional()});
export const schemas = {
  simulate:z.strictObject({fixture:alias,targets:z.array(z.enum(simulationPlatforms)).min(1).max(simulationPlatforms.length).optional()}),
  upload:write,preview:write,submit:write,status:selection,resume:selection,
  control:z.strictObject({jobId:uuid,action:z.enum(controls)}),
  event:z.strictObject({jobId:uuid,event:z.enum(events)}),
};
export type Operation = keyof typeof schemas;
export type Selection = z.infer<typeof selection>;
export const now = () => new Date().toISOString();
export const fingerprint = (data:unknown) => hash(JSON.stringify(data));
export class Stopped extends Error {}
export function ensure(ok:unknown,code:string): asserts ok {
  if (!ok) throw new Stopped(code);
}

export function connect(name:'jobs'|'platform') {
  const folder = localPath(path.join(homeDir(),'simulation'));
  mkdirSync(folder,{recursive:true});
  const db = new DatabaseSync(localPath(path.join(folder,name+'.sqlite')));
  db.exec('PRAGMA busy_timeout=10000; PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF');
  if (name==='platform') {
    db.exec(`CREATE TABLE IF NOT EXISTS fixtures (id TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS received (
        attempt TEXT PRIMARY KEY, job TEXT NOT NULL, action TEXT NOT NULL, payload TEXT NOT NULL, visible INTEGER NOT NULL
      ) STRICT;`);
  } else {
    db.exec(`CREATE TABLE IF NOT EXISTS batches (id TEXT PRIMARY KEY, plan TEXT UNIQUE, created TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, plan TEXT UNIQUE, data TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS members (batch TEXT REFERENCES batches(id), job TEXT REFERENCES jobs(id),
        PRIMARY KEY(batch,job)) STRICT;
      CREATE TABLE IF NOT EXISTS locks (scope TEXT PRIMARY KEY, job TEXT UNIQUE, attempt TEXT UNIQUE) STRICT;`);
  }
  return db;
}

export interface Inputs {
  fixture:string; platform:SimulationPlatform; environment:string; account:string; target:string; version:string;
  sourceDigest:string; packageDigest:string; coverDigest:string; assetDigest:string;
  metadataDigest:string; permissionsDigest:string; revoked:boolean; revision:number;
}
export interface Fixture { current:Inputs; fault:Fault|null }
export const receiptSchema = z.strictObject({
  attempt:uuid,jobId:uuid,action:z.enum(writes),planHash:digest,
  ref:z.string().regex(/^sim-[0-9a-f]{20}$/),digest:digest.nullable(),at:z.iso.datetime(),
  result:z.enum(['uploaded','qr-created','web-handoff','submitted']),
});
export type Receipt = z.infer<typeof receiptSchema>;
export interface Intent { action:Write; planHash:string; attempt:string; outcome:'running'|'unknown'|'failed' }
export interface Job {
  jobId:string; planId:string; input:Inputs; intent:Intent|null;
  receipts:Partial<Record<Write,Receipt>>;
  control:'active'|'paused'|'skipped'|'cancelled';
  scanned:boolean; feedback:'pending'|'passed'|'declined'; webPosted:boolean;
  review:'none'|'submitted'|'reviewing'|'rejected'|'approved'|'live';
  history:{at:string;event:string;action?:Write;attempt?:string}[];
}
export function record(job:Job,event:string) {
  const extra = job.intent ? {action:job.intent.action,attempt:job.intent.attempt} : {};
  job.history.push({at:now(),event,...extra});
}
export function preflight(input:Inputs,action:Write,previous:string|null) {
  const protocol=protocolFor(input.platform,action);
  return {protocol,planHash:fingerprint({input,action,previous,protocol})};
}
export function previous(job:Job,action:Write) {
  if (action==='upload') return null;
  return job.receipts[action==='preview'?'upload':'preview']?.ref ?? null;
}
