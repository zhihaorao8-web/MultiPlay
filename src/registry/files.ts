import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { z } from 'zod';
import path from 'node:path';
import { stop } from './contracts.js';

export const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
export const canonical = (value: string) => process.platform === 'win32' ? value.toLowerCase() : value;

export function localPath(value: string) {
  if (/^[\\/]{2}/.test(value) || value.includes('\0') || /^[a-z]:(?![\\/])/i.test(value)) stop('INVALID_PATH');
  const absolute = path.resolve(value);
  const { root } = path.parse(absolute);
  if (absolute === root || /^[\\/]{2}/.test(root)) stop('INVALID_PATH');
  let p = root;
  for (const part of absolute.slice(root.length).split(path.sep)) {
    if (/[:*?"<>|]|[. ]$/.test(part)) stop('INVALID_PATH');
    p = path.join(p, part);
    if (lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink()) stop('INVALID_PATH');
  }
  return absolute;
}

export function localDirectory(value: string) {
  const dir = localPath(value);
  if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) stop('PROJECT_MISSING');
  return realpathSync.native(dir);
}

export type Manifest = [string, string][];
const skip = new Set(['node_modules', 'build', 'dist', 'artifacts', 'coverage', 'logs']);
const extension = /\.(?:html?|[cm]?[jt]sx?|css|scss|json|svg|txt|png|jpe?g|gif|webp|avif|woff2?|ttf|otf|mp3|ogg|wav|mp4|webm|wasm|glb|gltf|atlas|bin|xml)$/i;
const privateFile = /(?:^|[._-])(?:secrets?|credentials?|token|cookies?|access|snapshot|local|password|private)(?:[._-]|$)/i;

const mappings = z.strictObject({
  shared:z.string(), douyin:z.string(), xhs:z.string(), assets:z.string(), tests:z.string(),
}).partial();
const configSchema = z.strictObject({
  schemaVersion:z.literal(1), entry:z.string().default('index.html'),
  directories:mappings.default({}),
});
const defaults = {shared:'src/shared',douyin:'src/douyin',xhs:'src/xhs',assets:'assets',tests:'tests'};
const excluded = new Set([...skip,'tmp','temp','evidence','receipts','output','cache','backups']);
const reserved = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i;
function safePart(part:string) {
  return !!part && !part.startsWith('.') && !reserved.test(part) && !excluded.has(part.toLowerCase()) &&
    !privateFile.test(part) && !/[~\\:*?"<>|\x00-\x1f]|[. ]$/.test(part);
}
function configuration(dir:string) {
  const file = localPath(path.join(dir,'multiplay.json'));
  const stat = lstatSync(file,{throwIfNoEntry:false});
  if (!stat) return null;
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 16384) stop('CONFIG_INVALID');
  const raw = readFileSync(file);
  let config;
  try { config = configSchema.parse(JSON.parse(raw.toString('utf8'))); }
  catch { return stop('CONFIG_INVALID'); }
  const directories = Object.assign({},defaults,config.directories);
  const seen:string[] = [];
  for (const [key,value] of Object.entries(directories)) {
    if (value.length > 240 || !value.split('/').every(safePart)) stop('CONFIG_INVALID');
    const prefix = value.toLowerCase() + '/';
    if (seen.some(p => p.startsWith(prefix) || prefix.startsWith(p))) stop('CONFIG_INVALID');
    seen.push(prefix);
    const target = localPath(path.join(dir,value));
    const info = lstatSync(target,{throwIfNoEntry:false});
    if (info ? !info.isDirectory() : Object.hasOwn(config.directories,key)) stop('CONFIG_INVALID');
  }
  if (config.entry.length > 240 || !config.entry.split('/').every(safePart) ||
      config.entry.includes('/') && !seen.slice(0,3).some(p=>config.entry.toLowerCase().startsWith(p))) stop('CONFIG_INVALID');
  return {entry:config.entry,directories,checksum:hash(raw)};
}

export function scan(directory: string, requested?: string, requireConfig = false, build = false) {
  const dir = localDirectory(directory);
  const config = configuration(dir);
  if ((requireConfig && !config) || (config && requested && requested !== config.entry)) stop('CONFIG_INVALID');
  const entry = requested ?? config?.entry ?? 'index.html';
  if (path.isAbsolute(entry) || entry.split(/[\\/]/).some(p => !p || p === '.' || p === '..') ||
      !/\.(?:html?|[cm]?[jt]s)$/i.test(entry)) stop('INVALID_PATH');
  const start = localPath(path.join(dir, entry));
  if (!lstatSync(start, { throwIfNoEntry:false })?.isFile()) stop('PROJECT_MISSING');
  const files: Manifest = [];
  let bytes = 0;
  function include(file:string) {
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 128 * 1024 ** 2 || files.length >= 10000 ||
        (bytes += stat.size) > 512 * 1024 ** 2) stop('INVALID_PATH');
    files.push([path.relative(dir,file).split(path.sep).join('/'),hash(readFileSync(file))]);
  }
  function visit(parent: string) {
    for (const f of readdirSync(parent, { withFileTypes: true })) {
      if (build && (!safePart(f.name) || (!f.isDirectory() && !extension.test(f.name)))) stop('INVALID_PATH');
      if ((f.name.startsWith('.') && f.name !== '.dy') || skip.has(f.name.toLowerCase())) continue;
      if (config && !safePart(f.name)) continue;
      if (f.isSymbolicLink()) stop('INVALID_PATH');
      const file = path.join(parent, f.name);
      if (f.isDirectory()) { visit(file); continue; }
      if (!f.isFile() || !extension.test(f.name) || privateFile.test(f.name)) continue;
      include(file);
    }
  }
  if (config) {
    files.push(['multiplay.json',config.checksum]);
    if (!entry.includes('/')) include(start);
    for (const name of Object.values(config.directories)) {
      const target = path.join(dir,name);
      if (lstatSync(target,{throwIfNoEntry:false})) visit(target);
    }
  } else visit(dir);
  files.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  const relative = path.relative(dir, start).split(path.sep).join('/');
  if (!files.some(([p]) => canonical(p) === canonical(relative))) stop('INVALID_PATH');
  return { dir, config, entry: relative, files, digest: hash(JSON.stringify([relative, files])) };
}

export function difference(before: Manifest, after: Manifest) {
  const old = new Map(before);
  let added = 0, changed = 0;
  for (const [name, sum] of after) {
    if (!old.has(name)) added++;
    else if (old.get(name) !== sum) changed++;
    old.delete(name);
  }
  return { added, changed, removed: old.size };
}

export function candidate(dir: string, name: string) {
  const file = localPath(path.join(dir, name));
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile() || !stat.size) return null;
  if (stat.size > 128 * 1024 ** 2) stop('INVALID_PATH');
  return hash(readFileSync(file));
}
