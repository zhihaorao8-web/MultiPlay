import { z } from 'zod';
import path from 'node:path';
import { existsSync, mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { homeDir } from './registry/database.js';
import { localPath } from './registry/files.js';
import { inspect } from './inspect.js';
import { asCode, queryKey, statusInput, type Target } from './status/contracts.js';
import { snapshot } from './status/service.js';
import { windowsHost } from './installations.js';

const steps = {
  signed_out: '本人按官方流程登录后再核验。',
  unavailable: '尚无资格。抖音遇邀请码提示由本人申请，小红书按本人后台提示核对准入。',
  pending: '等待平台通知，不重复申请。收到通知后再核验。',
  logged_in_no_access: '已登录但未开通，按对应官方入口核对资格。',
  notified: '收到开通通知，需获准后重新核验本人账号和具体权限。',
  expired: '旧授权已过期，由本人重新授权后复查。',
  restricted: '资格受限，核对官方限制或联系平台支持。',
  unknown: '状态不明，先核对官方提示，不重复申请。',
};
const note = z.enum(Object.keys(steps) as [keyof typeof steps, ...(keyof typeof steps)[]]);
export const onboardingInput = z.strictObject({
  platform: statusInput.shape.platform,
  environment: statusInput.shape.environment,
  accountRef: statusInput.shape.accountRef,
  reported: note.optional(),
}).refine(q => q.accountRef !== 'current' && (!q.reported || (q.platform !== 'all' && !!q.accountRef &&
  !(q.platform === 'douyin' && q.environment === 'beta'))));

// Self-reports must never become verified bindings or access grants.
function progress(q: Target, reported: z.infer<typeof note> | undefined) {
  if (!q.accountRef) return null;
  const home = homeDir();
  const file = localPath(path.join(home, 'onboarding.sqlite'));
  if (!reported && !existsSync(file)) return null;
  if (reported) mkdirSync(home, {recursive:true});
  const db = new DatabaseSync(file, {readOnly:!reported});
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=5000');
    const key = queryKey(q);
    if (reported) {
      db.exec('CREATE TABLE IF NOT EXISTS progress (id TEXT PRIMARY KEY, state TEXT NOT NULL, asOf TEXT NOT NULL) STRICT');
      db.prepare('INSERT OR REPLACE INTO progress VALUES (?,?,?)').run(key, reported, new Date().toISOString());
    }
    const row = db.prepare('SELECT state, asOf FROM progress WHERE id=?').get(key);
    if (!row) return null;
    const data = z.object({state:note, asOf:z.iso.datetime()}).parse(row);
    if (Date.parse(data.asOf) > Date.now()) throw Error('INVALID_TIME');
    return {...data, source:'self_report', verified:false};
  } finally { db.close(); }
}

export function onboarding(input: unknown) {
  const request = onboardingInput.parse(input);
  const host = windowsHost();
  const local = inspect(request.platform === 'all' ? {} : {targets:[request.platform]}, host);
  const results = local.results.map(row => {
    const {platform} = row;
    const scope = platform === 'douyin' ? 'account' : 'list';
    const q: Target = {platform, environment:request.environment, accountRef:request.accountRef, scope, source:'snapshot'};
    const unsupported = platform === 'douyin' && q.environment === 'beta';
    const report = unsupported ? null : progress(q, request.reported);
    const history = () => {
      if (!q.accountRef || unsupported) return null;
      try {
        const past = snapshot(q, host);
        return {source:'snapshot', asOf:past.asOf, scope, state:past.state};
      } catch (err) { return {source:'snapshot', issue:asCode(err)}; }
    };
    const tool = row.tools.find(t => t.id !== 'redminitool')!;
    const installed = tool.location === 'missing' ? 'missing' : tool.location === 'unknown' ? 'unknown' : 'installed';
    const next = unsupported ? '抖音不支持此环境，请核对目标。'
      : report ? steps[report.state]
      : installed === 'missing' && platform === 'douyin' ? '首次安装会打开授权页。先确认两项许可，若仅准安装且无法分开就暂停。扫码授权由本人完成。'
      : installed === 'missing' ? '按首次接入指南核对官方入口和安装条件，安装须另获授权。'
      : installed === 'unknown' ? '安装异常，先核对官方来源和版本。'
      : '登录与权限尚未核验。确认本人账号和环境，获准后按官方流程核验。';
    return {
      platform, environment:q.environment, accountRef:q.accountRef ?? null,
      installation:{source:'local', asOf:local.checkedAt, state:installed, tools:row.tools, issues:row.issues},
      report, history:history(), login:'unchecked', eligibility:'unchecked',
      permissions:{list:'unchecked', upload:'unchecked', preview:'unchecked'},
      authorized:false, next, guide:row.guide,
    };
  });
  return {schemaVersion:1, operation:'platform_onboarding', checkedAt:local.checkedAt, results,
    continuation:'可继续共享本地原型，另一端按自身进度独立推进。历史和自述不授予操作权限。'};
}

export function describeOnboarding(data: ReturnType<typeof onboarding>) {
  return [...data.results.map(r => [
    r.platform, r.environment, r.installation.state, r.next, r.guide,
    r.report && '本人自述，未核验 ' + r.report.asOf,
    r.history?.asOf && '历史快照，需复查 ' + r.history.asOf,
    r.history?.issue,
  ].filter(Boolean).join(' · ')), data.continuation].join('\n');
}
