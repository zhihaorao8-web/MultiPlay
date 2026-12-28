import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { stop, type Selection } from './contracts.js';
import { candidate, hash } from './files.js';
import { details } from './projects.js';
import { readerCandidate } from './reader.js';

function compose(db: DatabaseSync, home: string, input: Selection) {
  const project = details(db, input);
  const { projectId, sourceDigest, recordedDigest, version, name, issues, diff, environment, accountRef } = project;
  const targets = project.platforms.map(({ platform, bindings, issues: bindingIssues }) => {
    const directory = sourceDigest && path.join(home, 'candidates', projectId, sourceDigest, platform);
    const read = (name: string) => directory ? candidate(directory, name) : null;
    const douyin = platform === 'douyin';
    const checked = readerCandidate(projectId,sourceDigest,platform);
    const materials = {
      package: checked===undefined ? read('package.zip') : checked?.artifactDigest ?? null,
      ...(checked ? {candidate:checked} : {}),
      cover: read('cover.png') ?? read('cover.jpg'),
      ...(douyin ? { firstScreen: read('first-screen.png') } : { icon: read('icon.png') }),
      metadata: read('metadata.json'),
    };
    const gaps = [...bindingIssues];
    if (!version || sourceDigest !== recordedDigest) gaps.push('VERSION_REQUIRED');
    if (!materials.package) gaps.push('BUILD_REQUIRED');
    if (!materials.cover) gaps.push('COVER_REQUIRED');
    if (!('firstScreen' in materials ? materials.firstScreen : materials.icon)) {
      gaps.push(douyin ? 'FIRST_SCREEN_PENDING' : 'ICON_REQUIRED');
    }
    if (!materials.metadata) gaps.push('METADATA_REQUIRED');
    if (bindings.some(b => b.remote.comparison === 'remote_newer')) gaps.push('REMOTE_NEWER');
    if (bindings.some(b => b.remote.comparison === 'same')) gaps.push('VERSION_ALREADY_USED');
    if (bindings.some(b => b.remote.comparison === 'unknown')) gaps.push('VERSION_UNVERIFIED');
    return {
      platform, bindings, gaps, materials,
      build: checked ? 'checked' : materials.package ? 'candidate_unverified' : 'pending',
      actions: [
        '核对目标账号、绑定及版本', checked ? '复核已校验包摘要' : materials.package ? '校验候选包' : '构建并校验独立产物',
        '本地预览', douyin ? '核对上传时重新转换的产物和样式审核' : '核对图标、类目及权限',
      ],
      approvals: douyin
        ? ['审核本地效果与具体版本', '单独授权上传与可能的样式审核', '核对同版手机预览和首屏审核', '经授权仅打开官方发布页，用户本人确认投稿']
        : ['审核本地效果与具体版本', '单独授权上传和预览', '确认同版手机预览通过', '经授权仅打开官方发布页，用户本人确认送审'],
    };
  });
  return {
    projectId, name, source: 'local', sourceDigest, recordedDigest, version, diff, issues, environment, accountRef,
    targets, state: issues.length || targets.some(t => t.gaps.length) ? 'blocked' : 'awaiting_review',
    allowedActions: ['plan'], next: '复核本机清单，不执行任何平台动作',
  };
}
type Plan = ReturnType<typeof compose>;
interface Row { taskId: string; fingerprint: string; payload: string; createdAt: string }

export function plan(db: DatabaseSync, home: string, input: Selection) {
  const content = compose(db, home, input);
  const payload = JSON.stringify(content);
  const fingerprint = hash(payload);
  const existing = db.prepare('SELECT taskId,createdAt FROM plans WHERE fingerprint=?').get(fingerprint);
  const taskId = existing ? String(existing.taskId) : randomUUID();
  const createdAt = existing ? String(existing.createdAt) : new Date().toISOString();
  if (!existing) db.prepare('INSERT INTO plans(taskId,projectId,fingerprint,payload,createdAt) VALUES(?,?,?,?,?)')
    .run(taskId, input.projectId, fingerprint, payload, createdAt);
  return { taskId, createdAt, ...content, stale: false };
}

export function recall(db: DatabaseSync, home: string, taskId: string) {
  const row = db.prepare('SELECT * FROM plans WHERE taskId=?').get(taskId) as unknown as Row | undefined;
  if (!row) stop('TASK_NOT_FOUND');
  if (hash(row.payload) !== row.fingerprint) stop('DB_INVALID');
  const saved: Plan = JSON.parse(row.payload);
  const current = compose(db, home, {
    projectId: saved.projectId, targets: saved.targets.map(t => t.platform),
    environment: saved.environment, accountRef: saved.accountRef ?? undefined,
  });
  const changes: string[] = [];
  if (current.sourceDigest !== saved.sourceDigest) changes.push('SOURCE_CHANGED');
  if (current.version !== saved.version) changes.push('VERSION_CHANGED');
  if (JSON.stringify(current.targets.map(t => t.materials)) !== JSON.stringify(saved.targets.map(t => t.materials))) {
    changes.push('MATERIALS_CHANGED');
  }
  if (JSON.stringify(current.targets.map(t => t.bindings)) !== JSON.stringify(saved.targets.map(t => t.bindings))) {
    changes.push('BINDING_OR_SNAPSHOT_CHANGED');
  }
  const stale = hash(JSON.stringify(current)) !== row.fingerprint;
  if (stale && !changes.length) changes.push('PLAN_CHANGED');
  return { taskId, createdAt: row.createdAt, ...saved, stale, changes };
}
