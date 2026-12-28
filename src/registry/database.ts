import { DatabaseSync, backup } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdirSync, lstatSync } from 'node:fs';
import path from 'node:path';
import { localPath } from './files.js';
import { RegistryError, stop } from './contracts.js';

const appId = 0x4d504c59;
const tables = ['projects', 'revisions', 'bindings', 'plans'] as const;
const initial = `
  CREATE TABLE projects (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, directory TEXT NOT NULL, pathKey TEXT NOT NULL UNIQUE,
    entry TEXT NOT NULL, targets TEXT NOT NULL, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
  ) STRICT;
  CREATE TABLE revisions (
    sequence INTEGER PRIMARY KEY, projectId TEXT NOT NULL REFERENCES projects(id),
    version TEXT, digest TEXT NOT NULL, manifest TEXT NOT NULL, recordedAt TEXT NOT NULL,
    UNIQUE(projectId, version)
  ) STRICT;
  CREATE INDEX revisions_by_project ON revisions(projectId, sequence);
  PRAGMA application_id = ${appId};
  PRAGMA user_version = 1;
`;
const second = `
  CREATE TABLE bindings (
    projectId TEXT NOT NULL REFERENCES projects(id), platform TEXT NOT NULL, environment TEXT NOT NULL,
    accountRef TEXT NOT NULL, bindingRef TEXT NOT NULL, remoteRef TEXT NOT NULL,
    volume TEXT NOT NULL, verifiedAt TEXT NOT NULL,
    PRIMARY KEY(platform,environment,accountRef,bindingRef),
    UNIQUE(platform,environment,accountRef,remoteRef),
    UNIQUE(projectId,platform,environment,accountRef,volume)
  ) STRICT;
  CREATE TABLE plans (
    taskId TEXT PRIMARY KEY, projectId TEXT NOT NULL REFERENCES projects(id),
    fingerprint TEXT NOT NULL UNIQUE, payload TEXT NOT NULL, createdAt TEXT NOT NULL
  ) STRICT;
  CREATE INDEX plans_by_project ON plans(projectId,createdAt);
  PRAGMA user_version = 2;
`;

function version(db: DatabaseSync) {
  return Number(db.prepare('PRAGMA user_version').get()!.user_version);
}

function validate(db: DatabaseSync) {
  if (db.prepare('PRAGMA application_id').get()!.application_id !== appId ||
      ![1, 2].includes(version(db)) || db.prepare('PRAGMA quick_check').get()!.quick_check !== 'ok' ||
      db.prepare('PRAGMA foreign_key_check').get()) stop('DB_INVALID');
  const names = db.prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all();
  const expected = version(db) === 1 ? ['projects','revisions'] : [...tables].sort();
  if (names.map(row => row.name).join() !== expected.join()) stop('DB_INVALID');
}

export function transaction<T>(db: DatabaseSync, action: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = action();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function connect(file: string, readOnly = false) {
  const db = new DatabaseSync(localPath(file), { readOnly });
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON; PRAGMA trusted_schema = OFF');
  return db;
}

export function homeDir() {
  // Keep isolated ledgers separate from the installed platform tools.
  const base = process.env.MULTIPLAY_REGISTRY_BASE ?? process.env.LOCALAPPDATA;
  if (!base || !path.isAbsolute(base)) stop('INVALID_PATH');
  return localPath(path.join(base, 'MultiPlay'));
}

const dbFile = (home: string) => path.join(home, 'registry.sqlite');
const savedFile = (home: string, id: string) => localPath(path.join(home, 'backups', id + '.sqlite'));

async function copy(source: string, destination: string) {
  const db = connect(source, true);
  try {
    validate(db);
    await backup(db, destination);
  } finally { db.close(); }
  const check = connect(destination, true);
  try { validate(check); } finally { check.close(); }
}

export async function saveDatabase(home: string) {
  const backupId = randomUUID();
  const destination = savedFile(home, backupId);
  mkdirSync(path.dirname(destination), { recursive: true });
  await copy(dbFile(home), destination);
  return { backupId };
}

// Rehearse on a separate, recoverable copy. Never migrate the original backup.
async function rehearse(home: string, backupId: string) {
  const source = savedFile(home, backupId);
  if (!lstatSync(source, { throwIfNoEntry: false })?.isFile()) stop('BACKUP_INVALID');
  const trial = savedFile(home, 'verified-' + randomUUID());
  try {
    await copy(source, trial);
    const db = connect(trial);
    try {
      if (version(db) === 1) transaction(db, () => db.exec(second));
      validate(db);
    } finally { db.close(); }
    return trial;
  } catch { return stop('BACKUP_INVALID'); }
}

export async function openDatabase(home: string) {
  mkdirSync(localPath(home), { recursive: true });
  const db = connect(dbFile(home));
  try {
    if (version(db) === 0) transaction(db, () => {
      if (version(db) !== 0) return;
      if (db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get()) stop('DB_INVALID');
      db.exec(initial + second);
    });
    if (version(db) === 1) {
      db.exec('BEGIN IMMEDIATE');
      try {
        if (version(db) === 1) {
          const { backupId } = await saveDatabase(home);
          await rehearse(home, backupId);
          db.exec(second);
          validate(db);
        }
        db.exec('COMMIT');
      } catch (err) { db.exec('ROLLBACK'); throw err; }
    }
    if (version(db) !== 2 || db.prepare('PRAGMA application_id').get()!.application_id !== appId) stop('DB_INVALID');
    db.exec('PRAGMA journal_mode = WAL');
    return db;
  } catch (err) {
    db.close();
    throw err;
  }
}

export async function restoreDatabase(db: DatabaseSync, home: string, backupId: string, confirm?: string) {
  if (confirm && confirm !== backupId) stop('REVIEW_CHANGED');
  const trial = await rehearse(home, backupId);
  db.prepare('ATTACH DATABASE ? AS trial').run(trial);
  try {
    const counts = Object.fromEntries(tables.map(table => [table,
      db.prepare(`SELECT count(*) n FROM trial.${table}`).get()!.n]));
    if (!confirm) return { state: 'review', backupId, counts };
    db.exec('BEGIN IMMEDIATE');
    try {
      const prior = await saveDatabase(home);
      for (const table of [...tables].reverse()) db.exec(`DELETE FROM main.${table}`);
      for (const table of tables) db.exec(`INSERT INTO main.${table} SELECT * FROM trial.${table}`);
      validate(db);
      db.exec('COMMIT');
      return { state: 'restored', backupId, counts, rollbackId: prior.backupId };
    } catch (err) {
      db.exec('ROLLBACK');
      if (err instanceof RegistryError) throw err;
      return stop('BACKUP_INVALID');
    }
  } finally { db.exec('DETACH DATABASE trial'); }
}
