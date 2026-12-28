import { tools, commands, type Command } from './contracts.js';
import { homeDir, openDatabase, restoreDatabase, saveDatabase, transaction } from './database.js';
import { reviewProject, bind, details, list, register, update } from './projects.js';
import { plan, recall } from './plans.js';

export async function manage(operation: Command, input: unknown, client: 'cli'|'mcp' = 'cli') {
  // Validate before touching storage. No client can choose the database file.
  const request = client === 'mcp' && operation === 'project_register'
    ? {operation,input:tools.project_register.schema.parse(input)} as const
    : client === 'mcp' && operation === 'project_update'
      ? {operation,input:tools.project_update.schema.parse(input)} as const : null;
  if (!request) commands[operation].parse(input);
  const home = homeDir();
  const db = await openDatabase(home);
  try {
    if (request) return transaction(db,()=>reviewProject(db,request));
    switch (operation) {
      case 'registry_backup': return await saveDatabase(home);
      case 'registry_restore': {
        const { backupId, confirm } = commands.registry_restore.parse(input);
        return await restoreDatabase(db, home, backupId, confirm);
      }
      case 'project_register': return transaction(db, () => register(db, commands.project_register.parse(input)));
      case 'project_update': return transaction(db, () => update(db, commands.project_update.parse(input)));
      case 'project_bind': return transaction(db, () => bind(db, commands.project_bind.parse(input)));
      case 'release_plan': return transaction(db, () => plan(db, home, commands.release_plan.parse(input)));
      default: {
        db.exec('BEGIN');
        try {
          switch (operation) {
            case 'project_list': return { projects: list(db) };
            case 'project_status': return details(db, commands.project_status.parse(input));
            case 'release_status': return recall(db, home, commands.release_status.parse(input).taskId);
          }
        } finally { db.exec('ROLLBACK'); }
      }
    }
  } finally { db.close(); }
}

type Data = Awaited<ReturnType<typeof manage>> | ReturnType<typeof list>[number];
const isDetails = (data: Data): data is ReturnType<typeof details> => 'platforms' in data;

const messages: Record<string, string> = {
  MISSING_BINDING: '未绑定，需确认新建或已有作品', ACCOUNT_CHANGED: '账号与登记不符',
  ENVIRONMENT_CHANGED: '环境与登记不符', DUPLICATE_TITLE: '同名作品，请按 ID 核对',
  ACCOUNT_SELECTION_REQUIRED: '存在多个账号，请指定账号', UNSUPPORTED_ENVIRONMENT: '不支持该环境',
  SOURCE_CHANGED: '源码有改动', PROJECT_MISSING_OR_UNREADABLE: '工程或入口已移动或无法读取',
  SNAPSHOT_MISSING: '没有远端快照', SNAPSHOT_INVALID: '快照无效', BINDING_MISMATCH: '远端引用不符',
  VERSION_REQUIRED: '待登记版本', BUILD_REQUIRED: '待构建', COVER_REQUIRED: '缺封面',
  FIRST_SCREEN_PENDING: '待核对同版首屏', ICON_REQUIRED: '缺图标', METADATA_REQUIRED: '缺发布资料',
  VERSION_UNVERIFIED: '远端版本待核', VERSION_ALREADY_USED: '同版本已存在', REMOTE_NEWER: '远端版本较新',
};
const issues = (codes: string[]) => codes.map(c => messages[c] ?? c).join('、');
const platformName = (id: string) => id === 'douyin' ? '抖音小站' : '小红书小工具';
const versionText = { same: '版本号相同', local_newer: '本地较新', remote_newer: '快照较新', unknown: '暂不能比较' };

export function describe(data: Data): string {
  if ('projects' in data) {
    return data.projects.map(p => describe(p)).join('\n') || '本机尚未登记作品。';
  }
  if ('backupId' in data) {
    if (!('state' in data)) return '已验证本机备份 ' + data.backupId;
    return data.state === 'review' ? '恢复预览 ' + data.backupId + ' · ' + JSON.stringify(data.counts)
      : '已恢复台账。回退备份 ' + data.rollbackId;
  }
  const lines = [data.name + ' · ' + data.projectId];
  if ('bindingRef' in data) {
    lines.push([platformName(data.platform), data.environment, data.accountRef, data.bindingRef, data.volume, data.remoteRef].join(' · '));
    lines.push(data.state === 'review' ? '尚未绑定，人工核对码 ' + data.reviewCode : '已写入本地绑定');
    return lines.join('\n');
  }
  if ('reviewCode' in data) {
    lines.push('仅预检，未登记。目标 ' + data.targets.join('、') + ' · 入口 ' + data.entry +
      ' · 版本 ' + (data.previousVersion ?? '无') + ' → ' + (data.version ?? '未指定'),
      '核对副本和同名 ID 后原参数加 confirm ' + data.reviewCode);
  } else if ('recordedDigest' in data) {
    lines.push('登记版本 ' + (data.version ?? '未知') + ' · ' + data.recordedDigest.slice(0, 12));
  }
  if ('sameNameIds' in data && data.sameNameIds.length) lines.push('同名 ID ' + data.sameNameIds.join('、'));
  if ('available' in data && !data.available) lines.push('工程目录已移动或不可访问');
  if ('sourceDigest' in data) lines.push(('taskId' in data ? '计划源码 ' : '当前源码 ') + (data.sourceDigest ?? '无法读取'));
  if ('diff' in data && data.diff) {
    lines.push(`相对登记版本 新增 ${data.diff.added} · 变更 ${data.diff.changed} · 删除 ${data.diff.removed}`);
  }
  if ('nextName' in data) {
    lines.push('仅预览，尚未修改登记。新名称 ' + data.nextName + ' · 新版本 ' +
      (data.nextVersion ?? '未指定') + (data.moved ? ' · 工程路径将更改' : ''));
  }
  if ('issues' in data && data.issues.length) lines.push(issues(data.issues));
  if ('taskId' in data || isDetails(data)) {
    if ('taskId' in data) {
      lines.unshift('本地计划 ' + data.taskId + (data.stale ? ' · 已过期，以下为历史清单，请重新规划' : ' · 未执行发布'));
    }
    for (const t of isDetails(data) ? data.platforms : data.targets) {
      lines.push(platformName(t.platform) + ' · ' + data.environment);
      const gaps = 'gaps' in t ? t.gaps : t.issues;
      if (gaps.length) lines.push('  ' + issues(gaps));
      for (const b of t.bindings) lines.push('  ' + [b.accountRef, b.volume, b.bindingRef,
        '快照 ' + (b.remote.asOf ?? '无'), b.remote.item?.version ?? '版本未知',
        versionText[b.remote.comparison as keyof typeof versionText]].join(' · '));
      if ('approvals' in t) {
        lines.push('  计划步骤  ' + t.actions.join(' → '));
        lines.push('  确认步骤  ' + t.approvals.join(' → '));
      }
    }
    if (isDetails(data) && data.tasks.length) lines.push('最近计划 ' + data.tasks[0]!.taskId);
  }
  return lines.join('\n');
}

export function report(operation: Command, data: Data) {
  const partial = ('taskId' in data && (data.state === 'blocked' || data.stale)) ||
    (isDetails(data) && (data.issues.length > 0 || data.platforms.some(p => p.issues.length)));
  return { schemaVersion: 1, operation, status: partial ? 'partial' : 'ok', data };
}
