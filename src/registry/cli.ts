import { parseArgs } from 'node:util';
import { commands, failure, stop, type Command } from './contracts.js';
import { describe, manage, report } from './service.js';

const options: Record<string, string> = {
  project: 'projectId', name: 'name', path: 'path', entry: 'entry', version: 'version',
  targets: 'targets', platform: 'platform', environment: 'environment', volume: 'volume',
  'account-ref': 'accountRef', 'binding-ref': 'bindingRef', 'remote-ref': 'remoteRef',
  'source-digest': 'sourceDigest', 'expected-digest': 'expectedDigest', task: 'taskId',
  backup: 'backupId', confirm: 'confirm',
};
const help = [
  'project register --project <id> --name <name> --path <dir> [--entry index.html] [--version x.y.z] [--targets douyin,xhs]',
  'project list',
  'project status --project <id> [--environment prod|beta] [--account-ref <alias>]',
  'project update --project <id> [--name <name>] [--path <dir>] [--entry <file>] [--version x.y.z] [--expected-digest <sha256>]',
  'project bind --project <id> --platform douyin|xhs --account-ref <alias> --binding-ref <alias> --remote-ref <ref> [--environment prod|beta] [--volume <alias>] [--confirm <reviewCode>]',
  'release plan --project <id> [--targets douyin,xhs] [--environment prod|beta] [--account-ref <alias>] [--source-digest <sha256>]',
  'release status --task <taskId>',
  'registry backup',
  'registry restore --backup <backupId> [--confirm <backupId>]',
];

function parse(args: string[]) {
  if (args.includes('--')) stop('INVALID_INPUT');
  const operation = args.slice(0, 2).join('_') as Command;
  if (!Object.hasOwn(commands, operation)) stop('INVALID_INPUT');
  const input: Record<string, unknown> = {};
  try {
    const { values } = parseArgs({
      args: args.slice(2), strict: true, allowPositionals: false,
      options: {
        ...Object.fromEntries(Object.keys(options).map(key => [key, { type: 'string', multiple: true }])),
        json: { type: 'boolean', multiple: true },
      },
    });
    for (const [key, list] of Object.entries(values)) {
      if (!Array.isArray(list) || list.length !== 1) stop('INVALID_INPUT');
      if (key === 'json') continue;
      const value = String(list[0]);
      input[options[key]!] = key === 'targets' ? value.split(',') : value;
    }
  } catch { stop('INVALID_INPUT'); }
  return { operation, input };
}

export async function registryCli(args: string[]) {
  if (args.at(-1) === '--help') {
    console.log(help.filter(line => line.startsWith(args[0]! + ' ')).join('\n'));
    return;
  }
  const json = args.includes('--json');
  try {
    const { operation, input } = parse(args);
    const data = await manage(operation, input);
    const reply = report(operation, data);
    console.log(json ? JSON.stringify(reply) : describe(data));
    process.exitCode = reply.status === 'ok' ? 0 : 1;
  } catch (err) {
    const response = failure(err);
    if (json) console.log(JSON.stringify(response));
    else console.error(response.error.code + ' · ' + response.error.message);
    process.exitCode = 2;
  }
}
