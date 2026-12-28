import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { candidate, hash, localPath, scan } from './files.js';

const workspace = fileURLToPath(new URL('../../',import.meta.url));
const read = (dir:string,name:string) => JSON.parse(readFileSync(localPath(path.join(dir,name)),'utf8'));

// undefined: no managed build; null: a managed attempt exists but cannot be used.
// Checking the manifest locally keeps release plan free of tools and platform requests.
export function readerCandidate(id:string,digest:string|null,target:string,base=workspace) {
  if (id!=='reader-demo') return undefined;
  const home = path.join(base,'.local/phase5');
  const marker = 'current-'+target+'.json';
  if (!existsSync(path.join(home,marker))) return undefined;
  try {
    const {runId} = read(home,marker);
    if (typeof runId!=='string' || !/^[a-f0-9]{32}$/.test(runId)) return null;
    const dir = path.join(home,'runs',runId);
    const report = read(dir,target+'/report.json');
    if (report.status!=='ok' || report.runId!==runId || report.target!==target) return null;
    const manifest = read(dir,'manifest.json');
    if (manifest.sourceDigest!==report.sourceDigest ||
        hash(JSON.stringify(manifest.files))!==manifest.sourceDigest) return null;
    const original = path.join(base,'.local/phase4/original/games/reader-demo');
    if (scan(original,'index.html').digest!==digest) return null;
    const roots: Record<string,string> = {
      original,shared:path.join(base,'.local/phase4/shared'),reader:path.join(base,'samples/reader'),tools:base,
    };
    for (const [key,value] of Object.entries(manifest.files)) {
      const [folder,...parts] = key.split('/');
      if (!Object.hasOwn(roots,folder!) || !parts.length || parts.some(p=>!p || p==='..' || /[:\\]/.test(p))) return null;
      const name = parts.join('/');
      if (candidate(roots[folder!]!,name)!==value) return null;
      if (folder==='shared' && candidate(original,name)!==value) return null;
    }
    const zip = candidate(path.join(dir,target),'package.zip');
    if (!zip || zip!==report.artifactDigest || read(home,marker).runId!==runId) return null;
    return {runId,artifactDigest:zip,sourceDigest:manifest.sourceDigest as string};
  } catch { return null; }
}
