import { lstatSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { IssueCode, Tool, ToolId } from './contracts.js';

// This module only receives local process configuration, never tool arguments.
export interface Host {
  local: string | undefined;
  roaming: string | undefined;
  profile: string | undefined;
  path: string;
}

export function windowsHost(): Host {
  return {
    local: process.env.LOCALAPPDATA,
    roaming: process.env.APPDATA,
    profile: process.env.USERPROFILE,
    path: process.env.PATH ?? '',
  };
}

export interface Finding {
  tool: Tool;
  gaps: IssueCode[];
}

function safeRoot(value: string) {
  if (!path.isAbsolute(value) || /^[\\/]{2}/.test(value) ||
      (process.platform === 'win32' && !/^[a-z]:[\\/]/i.test(value))) {
    throw new Error('Invalid root');
  }
}

// Walk each component before reading, including parent junctions. Relative
// segments here are fixed constants; never follow bin paths supplied by a package.
export function regularFile(root: string, ...parts: string[]) {
  safeRoot(root);
  const full = path.join(root, ...parts);
  let current = path.parse(full).root;
  for (const part of full.slice(current.length).split(path.sep)) {
    current = path.join(current, part);
    const info = lstatSync(current, { throwIfNoEntry: false });
    if (!info) return undefined;
    if (info.isSymbolicLink()) throw new Error('Linked path');
    if (current === full) {
      if (!info.isFile() || !info.size) throw new Error('Invalid file');
      return { full, info };
    }
    if (!info.isDirectory()) throw new Error('Invalid parent');
  }
  return undefined;
}

function location(host: Host, dir: string): Tool['location'] {
  const key = (s: string) => path.resolve(s).toLowerCase();
  const onPath = host.path.split(path.delimiter).some((value) => {
    const entry = value.trim().replace(/^"(.*)"$/, '$1');
    return path.isAbsolute(entry) && key(entry) === key(dir);
  });
  return onPath ? 'path' : 'configured';
}

function absent(id: ToolId, invalid = false): Finding {
  return {
    tool: { id, location: invalid ? 'unknown' : 'missing', version: null, evidence: 'none' },
    gaps: [invalid ? 'INSTALL_INVALID' : 'TOOL_MISSING'],
  };
}

function douyin(host: Host): Finding {
  const id = 'douyin-interact-bridge-cli';
  if (!host.local) return absent(id);
  const exe = regularFile(host.local, 'Programs', id, id + '.exe');
  if (!exe) return absent(id);
  const tool: Tool = {
    id, location: location(host, path.dirname(exe.full)), version: null, evidence: 'file',
  };
  const gaps: IssueCode[] = ['VERSION_UNKNOWN'];
  if (host.profile) {
    try {
      const record = regularFile(host.profile, '.agents', 'skills', 'douyin-interact-bridge-skill', 'VERSION');
      if (record) {
        const value = record.info.size <= 64 && readFileSync(record.full, 'utf8').trim();
        if (value && /^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(value)) {
          tool.skillVersion = value;
          if (record.info.mtimeMs < exe.info.mtimeMs) gaps.push('STALE_RECORD');
          if (value !== '1.3.1') gaps.push('VERSION_INCOMPATIBLE');
        } else gaps.push('INSTALL_INVALID');
      }
    } catch {
      gaps.push('INSTALL_INVALID');
    }
  }
  return { tool, gaps };
}

const packages = {
  redminitool: { name: '@skillbuilder/minitool-cli', entry: 'bin/redminitool.js', version: '0.2.2' },
  redapp: { name: 'redskillhub-upload', entry: 'cli/redapp/index.mjs', version: '1.0.7' },
};

function xhs(host: Host, id: keyof typeof packages): Finding {
  const root = id === 'redapp' ? host.local : host.roaming;
  if (!root) return absent(id);
  const prefix = id === 'redapp' ? 'redapp-cli/npm' : 'npm';
  const spec = packages[id];
  const base = [prefix, 'node_modules', spec.name];
  const shim = regularFile(root, prefix, id + '.cmd');
  const manifest = regularFile(root, ...base, 'package.json');
  if (!shim && !manifest) return absent(id);
  if (!shim || !manifest || manifest.info.size > 128 * 1024 ||
      !regularFile(root, ...base, spec.entry)) return absent(id, true);

  const data = JSON.parse(readFileSync(manifest.full, 'utf8'));
  if (data?.name !== spec.name || typeof data.version !== 'string' ||
      !/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(data.version) ||
      ![spec.entry, './' + spec.entry].includes(data.bin?.[id])) return absent(id, true);

  return {
    tool: { id, location: location(host, path.dirname(shim.full)), version: data.version, evidence: 'manifest' },
    gaps: data.version === spec.version ? [] : ['VERSION_INCOMPATIBLE'],
  };
}

export function findTool(host: Host, id: ToolId): Finding {
  try {
    return id === 'douyin-interact-bridge-cli' ? douyin(host) : xhs(host, id);
  } catch {
    return absent(id, true);
  }
}
