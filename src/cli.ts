#!/usr/bin/env node
import { onboarding, describeOnboarding } from './onboarding.js';
import { parseArgs } from 'node:util';
import { ZodError } from 'zod';
import { pageCli } from './page.js';
import { trackingCli } from './tracking.js';
import { deliveryCli } from './delivery.js';
import { mobileCli } from './mobile.js';
import { recoverCli } from './recover.js';
import { archiveCli } from './archive.js';
import { invalidInput } from './contracts.js';
import { inspect, summarize } from './inspect.js';
import { describeStatus, platformStatus } from './status/service.js';
import { registryCli } from './registry/cli.js';
import { requirements, describeRequirements } from './requirements.js';
import { artifactCli } from './artifacts.js';
import { simulationMode,simulationCli } from './rehearsal/api.js';

const usage = [
  'multiplay archive --project <id> --run <runId> [--confirm <digest>] [--json] 仅固定本地抖音 ZIP，不上传',
  'multiplay platform delivery --mode fixture|live --job <uuid> --action upload|preview|status|reconcile [--confirm <digest>] [--json]',
  'multiplay platform mobile <request-json>',
  'multiplay platform recover <request-json>',
  'multiplay platform onboarding [--platform all|douyin|xhs] [--environment prod|beta] [--account-ref <alias>] [--json]',
  '  [--reported signed_out|unavailable|pending|logged_in_no_access|notified|expired|restricted|unknown] 仅记录单端本人自述',
  'multiplay doctor [--targets douyin,xhs] [--json]',
  'multiplay requirements [--scope h5|canvas2d|creation|threejs|reader] [--needs cross_save,native_plugin,export,webgl,network,free_text] [--targets douyin,xhs] [--json]',
  '  自定义名称、备注或自由作答用 --needs free_text。抖音禁止业务自由文本，点选替代须用户确认。小红书独立评估。',
  'multiplay build --project <id> [--targets douyin,xhs] [--source-digest <sha256>] [--json]',
  'multiplay check|preview --project <id> [--targets douyin,xhs] [--run <runId>] [--json]',
  'multiplay platform status [--platform all|douyin|xhs] [--environment prod|beta]',
  '  [--source local|demo|live|snapshot] [--scope account|list|bound|history]',
  '  [--account-ref <alias>] [--binding-ref <alias>] [--json]',
  'multiplay project register|update|list|status|bind [--project <id>] [--json]',
  'multiplay release plan --project <id> [--targets douyin,xhs] [--json]',
  'multiplay release status --task <id> [--json]',
  'multiplay release track <JSON>',
  'multiplay release page --mode fixture|live --job <uuid> --project <id> --platform douyin|xhs --version x.y.z [--confirm <digest> | --status | --witness opened|submitted] [--json]',
  '正式发布只打开官方页面，用户本人点击。需要当前会话一次性授权。',
  '本机模拟（仅虚构数据，submit 只模拟打开页面，sandbox 为测试插件）',
  'multiplay release simulate --fixture <alias> [--targets douyin,xhs] [--json]',
  'multiplay release upload|preview|submit --release <id>|--job <id> [--confirm <digest>] [--json]',
  'multiplay release status|resume --release <id>|--job <id> [--json]',
  'multiplay release control --job <id> --action pause|skip|cancel|reconcile [--json]',
  'multiplay simulate event --job <id> --event <event> [--json]',
  'multiplay registry backup|restore [--backup <id>] [--json]',
].join('\n');
const args = process.argv.slice(2);
const onboardingMode = args[0] === 'platform' && args[1] === 'onboarding';
const statusMode = args[0] === 'platform' && args[1] === 'status';

function parseStatus() {
  if (args.includes('--')) throw new Error();
  const option = { type: 'string', multiple: true } as const;
  const { values } = parseArgs({
    args: args.slice(2), allowPositionals: false, strict: true,
    options: {
      platform: option, environment: option, reported:option, source:option, scope:option, 'binding-ref':option,
      'account-ref': option, json: { type: 'boolean', multiple: true },
    },
  });
  if (Object.values(values).some(v => v.length > 1)) throw new Error();
  if (onboardingMode ? values.source || values.scope || values['binding-ref'] : values.reported) throw new Error();
  return {
    platform: values.platform?.[0], environment: values.environment?.[0],
    ...(onboardingMode ? {reported:values.reported?.[0]} : {
      source: values.source?.[0], scope: values.scope?.[0], bindingRef: values['binding-ref']?.[0],
    }),
    accountRef: values['account-ref']?.[0],
  };
}

function parse() {
  if (!['doctor','requirements'].includes(args[0] ?? '') || args.includes('--')) throw new Error();
  const { values } = parseArgs({
    args: args.slice(1), allowPositionals: false, strict: true,
    options: {
      scope: { type: 'string', multiple: true },
      needs: { type: 'string', multiple: true },
      targets: { type: 'string', multiple: true },
      json: { type: 'boolean', multiple: true },
    },
  });
  if ((values.targets?.length ?? 0) > 1 || (values.json?.length ?? 0) > 1) throw new Error();
  if ((values.scope?.length ?? 0)>1 || (values.needs?.length ?? 0)>1 ||
      args[0] !== 'requirements' && (values.scope || values.needs)) throw new Error();
  return { targets: values.targets?.[0]?.split(','), ...(args[0] === 'requirements'
    ? {scope:values.scope?.[0],needs:values.needs?.[0]?.split(',')} : {}) };
}

async function main() {
  if(args[0]==='release' && args[1]==='track') return trackingCli(args.slice(2));
  if(args[0]==='archive' && args[1]!=='--help') return archiveCli(args.slice(1));
  if(args[0]==='platform' && args[1]==='delivery') return deliveryCli(args.slice(2));
  if(args[0]==='platform' && args[1]==='mobile') return mobileCli(args.slice(2));
  if(args[0]==='platform' && args[1]==='recover') return recoverCli(args.slice(2));
  if (args[0]==='release' && args[1]==='page') {
    if (args[2]==='--help') { console.log(usage); return; }
    return pageCli(args.slice(2));
  }
  if (simulationMode(args)) {
    if (args[2]==='--help') { console.log(usage); return; }
    return simulationCli(args);
  }
  if (['build','check','preview'].includes(args[0] ?? '')) {
    if (args[1]==='--help') { console.log(usage); return; }
    try { await artifactCli(args); }
    catch (e) {
      const code = e instanceof ZodError || e instanceof TypeError ? 'INVALID_INPUT':'LOCAL_RUNNER_ERROR';
      const message = '请核对参数、Python 3.12 环境和独立样本副本。';
      if (args.includes('--json')) console.log(JSON.stringify({schemaVersion:1,status:'error',error:{code,message}}));
      else console.error(code+' · '+message);
      process.exitCode = 2;
    }
    return;
  }
  if (['project', 'release', 'registry'].includes(args[0] ?? '')) {
    await registryCli(args);
    return;
  }
  if ((args.length === 1 && ['-h', '--help'].includes(args[0]!)) ||
      ((statusMode || onboardingMode) && args.length === 3 && args[2] === '--help') ||
      (args.length === 2 && ['doctor','requirements','archive'].includes(args[0]!) && args[1] === '--help')) {
    console.log(usage);
    return;
  }
  const json = args.includes('--json');
  let input;
  try {
    if (onboardingMode) {
      input = parseStatus();
      const data = onboarding(input);
      console.log(json ? JSON.stringify(data) : describeOnboarding(data));
      return;
    }
    if (statusMode) {
      input = parseStatus();
      const controller = new AbortController();
      const cancel = () => controller.abort();
      process.once('SIGINT', cancel);
      try {
        const report = await platformStatus(input, controller.signal);
        console.log(json ? JSON.stringify(report) : describeStatus(report));
        process.exitCode = { ok: 0, partial: 1, error: 2 }[report.status];
      } finally {
        process.removeListener('SIGINT', cancel);
      }
      return;
    }
    input = parse();
    if (args[0] === 'requirements') {
      const data = requirements(input);
      console.log(json ? JSON.stringify(data) : describeRequirements(data));
      return;
    }
    const report = inspect(input);
    console.log(json ? JSON.stringify(report) : summarize(report));
    process.exitCode = { ok: 0, partial: 1, error: 2 }[report.status];
  } catch (err) {
    const invalid = !input || err instanceof ZodError;
    const code = invalid ? 'INVALID_INPUT' : 'INSPECTION_FAILED';
    const message = invalid ? usage + '\n' + (statusMode
      ? '实时或快照需要账号别名，单项和历史需要绑定别名。' : invalidInput) : '无法完成检查。';
    if (json) console.log(JSON.stringify({ schemaVersion: 1, status: 'error', error: { code, message } }));
    else console.error(message);
    process.exitCode = 2;
  }
}

await main();
