import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { homeDir } from './registry/database.js';
import { buildSource } from './registry/projects.js';
import { canonical,localDirectory,localPath } from './registry/files.js';
import { ensure,fingerprint } from './rehearsal/model.js';
import type { Request,Target } from './delivery-protocol.js';

export function origin(t:Target,mode:Request['mode']) {
  const home=canonical(localDirectory(homeDir()));
  const file=localPath(path.join(homeDir(),'registry.sqlite'));
  if(mode==='fixture' && !existsSync(file)) return fingerprint([mode,home,'synthetic']);
  const db=new DatabaseSync(file,{readOnly:true});
  try {
    db.exec('PRAGMA trusted_schema=OFF; BEGIN');
    const {source,recorded,targets,version}=buildSource(db,t.projectId);
    ensure(source.digest===recorded && recorded===t.sourceDigest && version===t.version &&
      targets.includes(t.platform),'SOURCE_CHANGED');
    const dir=canonical(source.dir);
    if(process.env.MULTIPLAY_PROJECTS) ensure(dir===canonical(localDirectory(
      path.join(process.env.MULTIPLAY_PROJECTS,t.projectId))),'PROJECT_PATH_CHANGED');
    return fingerprint([mode,home,dir,source.entry,recorded]);
  } finally {db.close();}
}
