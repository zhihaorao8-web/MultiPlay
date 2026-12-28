import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { z } from 'zod';
import { platforms, type Platform } from '../contracts.js';
import { windowsHost } from '../installations.js';
import { asCode } from '../status/contracts.js';
import { snapshot } from '../status/service.js';
import { tools, stop, type Registration, type Selection, type Change, type Binding } from './contracts.js';
import { canonical, difference, hash, localDirectory, scan, type Manifest } from './files.js';

interface Project {
  id: string; name: string; directory: string; pathKey: string; entry: string;
  targets: string; createdAt: string; updatedAt: string;
}
interface Revision { version: string | null; digest: string; recordedAt: string; manifest: string }
type Link = Omit<Binding, 'confirm'> & { verifiedAt: string };

function find(db: DatabaseSync, id: string) {
  return db.prepare('SELECT * FROM projects WHERE id=?').get(id) as unknown as Project | undefined;
}
function required(db: DatabaseSync, id: string) {
  return find(db, id) ?? stop('PROJECT_NOT_FOUND');
}
function latest(db: DatabaseSync, id: string) {
  return db.prepare('SELECT * FROM revisions WHERE projectId=? ORDER BY sequence DESC LIMIT 1').get(id) as unknown as Revision;
}
function configured(revision:Revision) {
  return (JSON.parse(revision.manifest) as Manifest).some(([file])=>file==='multiplay.json');
}
function targetsOf(p: Project): Platform[] { return JSON.parse(p.targets); }

export function buildSource(db:DatabaseSync,id:string) {
  const p = required(db,id);
  const revision = latest(db,id);
  const source = scan(p.directory,p.entry,true,true);
  if (canonical(source.dir)!==p.pathKey || !configured(revision)) stop('CONFIG_INVALID');
  return {source,version:revision.version,recorded:revision.digest,targets:targetsOf(p)};
}
function conflicts(db: DatabaseSync, p: Pick<Project,'id'|'name'>) {
  return db.prepare('SELECT id FROM projects WHERE name=? AND id<>? ORDER BY id').all(p.name, p.id)
    .map(r => String(r.id));
}
function record(db: DatabaseSync, id: string, source: ReturnType<typeof scan>, version: string | null, now: string) {
  if (version && db.prepare('SELECT 1 FROM revisions WHERE projectId=? AND version=?').get(id, version)) {
    stop('VERSION_CONFLICT');
  }
  db.prepare('INSERT INTO revisions(projectId,version,digest,manifest,recordedAt) VALUES(?,?,?,?,?)')
    .run(id, version, source.digest, JSON.stringify(source.files), now);
}

function overview(db: DatabaseSync, p: Project) {
  const last = latest(db, p.id);
  let available = false;
  try { available = canonical(localDirectory(p.directory)) === p.pathKey; } catch { /* report missing */ }
  return {
    projectId: p.id, name: p.name, entry: p.entry, targets: targetsOf(p), available,
    registeredAt: p.createdAt, updatedAt: p.updatedAt, version: last.version, recordedDigest: last.digest,
    sameNameIds: conflicts(db, p),
  };
}

export function list(db: DatabaseSync) {
  const rows = db.prepare('SELECT * FROM projects ORDER BY name,id').all() as unknown as Project[];
  return rows.map(p => overview(db, p));
}

export function register(db: DatabaseSync, input: Registration, source = scan(input.path, input.entry)) {
  const key = canonical(source.dir);
  const targets = JSON.stringify(platforms.filter(p => input.targets.includes(p)));
  const existing = find(db, input.projectId);
  if (existing) {
    if (existing.pathKey !== key || existing.name !== input.name ||
        existing.entry !== source.entry || existing.targets !== targets ||
        (input.version && input.version !== latest(db, existing.id).version)) stop('PROJECT_CONFLICT');
    return { ...overview(db, existing), created: false };
  }
  if (db.prepare('SELECT 1 FROM projects WHERE pathKey=?').get(key)) stop('PROJECT_CONFLICT');
  const now = new Date().toISOString();
  db.prepare('INSERT INTO projects(id,name,directory,pathKey,entry,targets,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?)')
    .run(input.projectId, input.name, source.dir, key, source.entry, targets, now, now);
  record(db, input.projectId, source, input.version ?? null, now);
  return { ...overview(db, required(db, input.projectId)), created: true };
}

export function update(db: DatabaseSync, input: Change, checked?: ReturnType<typeof scan>) {
  const p = required(db, input.projectId);
  const previous = latest(db, p.id);
  const source = checked ?? scan(input.path ?? p.directory, input.entry ?? (configured(previous) ? undefined : p.entry), configured(previous));
  const version = input.version ?? (previous.digest === source.digest ? previous.version : null);
  if (!input.expectedDigest) return {
    ...overview(db, p), state: 'review' as const, nextName: input.name ?? p.name, nextVersion: version,
    sourceDigest: source.digest, moved: canonical(source.dir) !== p.pathKey,
    diff: difference(JSON.parse(previous.manifest) as Manifest, source.files),
  };
  if (input.expectedDigest !== source.digest) stop('SOURCE_CHANGED');
  const key = canonical(source.dir);
  if (db.prepare('SELECT 1 FROM projects WHERE pathKey=? AND id<>?').get(key, p.id)) stop('PROJECT_CONFLICT');
  const now = new Date().toISOString();
  if (previous.digest !== source.digest || previous.version !== version) record(db, p.id, source, version, now);
  db.prepare('UPDATE projects SET name=?,directory=?,pathKey=?,entry=?,updatedAt=? WHERE id=?')
    .run(input.name ?? p.name, source.dir, key, source.entry, now, p.id);
  return { ...overview(db, required(db, p.id)), state: 'updated' as const };
}

type Request =
  | {operation:'project_register'; input:z.infer<typeof tools.project_register.schema>}
  | {operation:'project_update'; input:z.infer<typeof tools.project_update.schema>};

// The MCP caller selects an ID, never a filesystem path. Recompute inside the write transaction.
export function reviewProject(db:DatabaseSync, request:Request) {
  const root = process.env.MULTIPLAY_PROJECTS;
  if (!root || !path.isAbsolute(root)) stop('WORKSPACE_REQUIRED');
  const {projectId,confirm,version} = request.input;
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(projectId)) stop('INVALID_PATH');
  const workspace = localDirectory(root);
  const directory = localDirectory(path.join(workspace,projectId));
  if (canonical(directory) !== canonical(path.join(workspace,projectId))) stop('INVALID_PATH');
  const current = find(db,projectId);
  if (request.operation === 'project_register' && current) stop('PROJECT_CONFLICT');
  if (request.operation === 'project_update' && !current) stop('PROJECT_NOT_FOUND');
  if (current && current.pathKey !== canonical(directory)) stop('PROJECT_CONFLICT');
  if (db.prepare('SELECT 1 FROM projects WHERE pathKey=? AND id<>?').get(canonical(directory),projectId))
    stop('PROJECT_CONFLICT');
  const source = scan(directory,undefined,true);
  const previous = current ? latest(db,projectId) : null;
  const name = request.input.name ?? current!.name;
  const targets = request.operation === 'project_register' ?
    platforms.filter(p=>request.input.targets.includes(p)) : targetsOf(current!);
  const sameNameIds = conflicts(db,{name,id:projectId});
  const nextVersion = version ?? (previous?.digest === source.digest ? previous.version : null);
  if (version && (previous?.digest !== source.digest || previous.version !== version) &&
      db.prepare('SELECT 1 FROM revisions WHERE projectId=? AND version=?').get(projectId,version)) stop('VERSION_CONFLICT');
  const preview = {
    projectId,name,targets,sameNameIds,entry:source.entry,config:source.config,
    version:nextVersion,sourceDigest:source.digest,recordedDigest:previous?.digest ?? null,
    previousName:current?.name ?? null,previousVersion:previous?.version ?? null,
    diff:difference(previous ? JSON.parse(previous.manifest) as Manifest : [],source.files),
  };
  const bindings = db.prepare('SELECT * FROM bindings WHERE projectId=? ORDER BY rowid').all(projectId);
  const reviewCode = hash(JSON.stringify([request.operation,canonical(directory),current,bindings,preview]));
  if (!confirm) return {...preview,state:'review' as const,reviewCode};
  if (confirm !== reviewCode) stop('REVIEW_CHANGED');
  if (request.operation === 'project_register')
    return register(db,{projectId,name,targets,path:directory,version,entry:source.entry},source);
  return update(db,{projectId,name,version,expectedDigest:source.digest},source);
}

export function bind(db: DatabaseSync, input: Binding) {
  const { confirm, ...link } = input;
  const { projectId, platform, environment, accountRef, bindingRef, remoteRef, volume } = link;
  const p = required(db, projectId);
  if (!targetsOf(p).includes(platform) || (platform === 'douyin' && environment === 'beta')) stop('TARGET_INVALID');
  const found = db.prepare(`SELECT * FROM bindings WHERE platform=? AND environment=? AND accountRef=?
    AND (bindingRef=? OR remoteRef=? OR (projectId=? AND volume=?))`)
    .all(platform, environment, accountRef, bindingRef, remoteRef, projectId, volume);
  if (found.length) {
    if (found.length !== 1 || !Object.entries(link).every(([k,v]) => found[0]![k] === v)) stop('BINDING_CONFLICT');
    return { state: 'bound' as const, name: p.name, ...link, verifiedAt: found[0]!.verifiedAt };
  }

  const reviewCode = hash(JSON.stringify([link, p.name, p.pathKey, p.updatedAt, latest(db, p.id).digest]));
  if (!confirm) return { state: 'review' as const, name: p.name, ...link, reviewCode };
  if (confirm !== reviewCode) stop('REVIEW_CHANGED');
  const verifiedAt = new Date().toISOString();
  db.prepare('INSERT INTO bindings(projectId,platform,environment,accountRef,bindingRef,remoteRef,volume,verifiedAt) VALUES(?,?,?,?,?,?,?,?)')
    .run(projectId, platform, environment, accountRef, bindingRef, remoteRef, volume, verifiedAt);
  return { state: 'bound' as const, name: p.name, ...link, verifiedAt };
}

function compare(local: string | null, remote: string | null) {
  if (!local || !remote || !/^\d+\.\d+\.\d+$/.test(remote)) return 'unknown';
  const parts = remote.split('.').map(Number);
  for (const [index, value] of local.split('.').entries()) {
    const delta = Number(value) - parts[index]!;
    if (delta) return delta > 0 ? 'local_newer' : 'remote_newer';
  }
  return 'same';
}

function evidence(link: Link, version: string | null) {
  const unknown = { source: 'snapshot', asOf: null, item: null, comparison: 'unknown' };
  try {
    // Deliberately call only the offline decoder. No live fallback, even with a grant.
    const data = snapshot({
      platform: link.platform, scope: 'bound', environment: link.environment,
      accountRef: link.accountRef, bindingRef: link.bindingRef, source: 'snapshot',
    }, windowsHost());
    const item = data.items[0];
    if (!item || item.ref !== link.remoteRef || data.state !== 'ok') return { ...unknown, issue: 'BINDING_MISMATCH' };
    return { source: 'snapshot', asOf: data.asOf, item, comparison: compare(version, item.version), issue: null };
  } catch (err) { return { ...unknown, issue: asCode(err) }; }
}

export function details(db: DatabaseSync, input: Selection) {
  const p = required(db, input.projectId);
  const meta = overview(db, p);
  const last = latest(db, p.id);
  const requested = input.targets ?? meta.targets;
  if (requested.some(t => !meta.targets.includes(t))) stop('TARGET_INVALID');
  const targets = platforms.filter(t => requested.includes(t));
  const issues: string[] = [];
  let sourceDigest: string | null = null;
  let diff = null;
  let config:ReturnType<typeof scan>['config'] = null;
  try {
    const current = scan(p.directory, p.entry, configured(last));
    config = current.config;
    sourceDigest = current.digest;
    diff = difference(JSON.parse(last.manifest) as Manifest, current.files);
    if (sourceDigest !== last.digest) issues.push('SOURCE_CHANGED');
  } catch { issues.push('PROJECT_MISSING_OR_UNREADABLE'); }
  if (input.sourceDigest && input.sourceDigest !== sourceDigest) stop('SOURCE_CHANGED');
  if (meta.sameNameIds.length) issues.push('DUPLICATE_TITLE');
  const versions = db.prepare('SELECT version,digest,recordedAt FROM revisions WHERE projectId=? ORDER BY sequence DESC').all(p.id);
  const rows = db.prepare('SELECT * FROM bindings WHERE projectId=? ORDER BY platform,environment,accountRef,volume')
    .all(p.id) as unknown as Link[];
  const selected = targets.map(platform => {
    const all = rows.filter(b => b.platform === platform);
    const environment = all.filter(b => b.environment === input.environment);
    const matching = environment.filter(b => !input.accountRef || b.accountRef === input.accountRef);
    const problems: string[] = [];
    if (platform === 'douyin' && input.environment === 'beta') problems.push('UNSUPPORTED_ENVIRONMENT');
    if (!matching.length) problems.push(environment.length ? 'ACCOUNT_CHANGED' :
      all.length ? 'ENVIRONMENT_CHANGED' : 'MISSING_BINDING');
    if (new Set(matching.map(b => b.accountRef)).size > 1) problems.push('ACCOUNT_SELECTION_REQUIRED');
    const bindings = matching.map(b => ({ ...b, remote: evidence(b, sourceDigest === last.digest ? last.version : null) }));
    for (const b of bindings) if (b.remote.issue) problems.push(b.remote.issue);
    return { platform, bindings, issues: [...new Set(problems)] };
  });
  const tasks = db.prepare('SELECT taskId,createdAt FROM plans WHERE projectId=? ORDER BY createdAt DESC, rowid DESC LIMIT 20').all(p.id);
  return {
    ...meta, config, source: 'local', sourceDigest, diff, issues, versions, tasks,
    environment: input.environment, accountRef: input.accountRef ?? null, platforms: selected,
  };
}
