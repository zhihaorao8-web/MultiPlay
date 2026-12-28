import { z } from 'zod';
import { platforms } from '../contracts.js';

const alias = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/);
const title = z.string().trim().min(1).max(80).regex(/^[\p{L}\p{N} _·《》【】（）()，。！？：、—.-]+$/u);
const targets = z.array(z.enum(platforms)).min(1).max(2);
const version = z.string().regex(/^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/);
const account = alias.refine(s => s !== 'current');
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const common = {
  projectId: alias,
  environment: z.enum(['prod', 'beta']).default('prod'),
  accountRef: account.optional(),
};
const projectInput = z.strictObject({
  projectId: alias, name: title, path: z.string().min(1).max(1024),
  entry: z.string().min(1).max(240).optional(),
  targets: targets.default(['douyin', 'xhs']), version: version.optional(),
});
const changeInput = z.strictObject({
  projectId: alias, name: title.optional(), path: projectInput.shape.path.optional(),
  entry: z.string().min(1).max(240).optional(), version: version.optional(), expectedDigest: hash.optional(),
});
const bindInput = z.strictObject({
  ...common, accountRef: account, platform: z.enum(platforms), bindingRef: alias,
  remoteRef: z.string().regex(/^[a-f0-9]{24}$/),
  volume: alias.default('main'),
});
const planInput = z.strictObject({ ...common, targets: targets.optional(), sourceDigest: hash.optional() });

export const tools = {
  project_register: {
    schema: projectInput.omit({path:true,entry:true}).extend({confirm:hash.optional()}),
    description: '按 projectId 在本机 MULTIPLAY_PROJECTS 专用副本目录预检配置工程。核对同名、版本和摘要后原参数加 confirm=reviewCode 登记，不执行工程。',
  },
  project_update: {
    schema: changeInput.omit({path:true,entry:true,expectedDigest:true}).extend({confirm:hash.optional()}),
    description: '按原 ID 预检同一副本，核对差异后原参数加 confirm=reviewCode 追加版本，保留原绑定。不迁移路径。',
  },
  project_list: { schema: z.strictObject({}), description: '查本机作品 ID、名称、登记版本、目录状态和同名冲突。' },
  project_status: { schema: z.strictObject(common), description: '按作品 ID 比较源码、登记版本和本地平台快照，查看已核对的绑定与历史任务。' },
  project_bind: { schema: bindInput, description: '请求人工核对本地绑定，确认后只写本机台账。不支持交互时只返回预览。' },
  release_plan: { schema: planInput, description: '只在本机记录可恢复的发布计划，列出双端版本、缺包、材料与审批步骤。发布须本人确认，计划不会调用平台。' },
  release_status: { schema: z.strictObject({ taskId: z.uuid() }), description: '按本地规划任务 ID 重读冻结清单，核对是否已过期。不会续传或执行发布。' },
} as const;
export type ToolName = keyof typeof tools;
export const commands = {
  project_register: projectInput, project_update: changeInput,
  project_list: tools.project_list.schema,
  project_status: tools.project_status.schema,
  project_bind: bindInput.extend({ confirm: hash.optional() }),
  release_plan: planInput,
  release_status: tools.release_status.schema,
  registry_backup: z.strictObject({}),
  registry_restore: z.strictObject({ backupId: z.uuid(), confirm: z.uuid().optional() }),
};
export type Command = keyof typeof commands;
export type Registration = z.infer<typeof projectInput>;
export type Change = z.infer<typeof changeInput>;
export type Binding = z.infer<typeof commands.project_bind>;
export type Selection = z.infer<typeof planInput>;

export const errors = {
  INVALID_INPUT: '请核对作品 ID、别名、目标和参数。账号别名不能用 current。',
  WORKSPACE_REQUIRED: '请在 MCP 启动环境设置 MULTIPLAY_PROJECTS 为仅存独立副本的本机绝对目录。',
  CONFIG_INVALID: '请核对 multiplay.json、入口和不重叠的相对目录，移除未知字段或工程命令。',
  INVALID_PATH: '只接受本机工程目录及其内部的普通文件，不能包含联接、符号链接或越界路径。',
  PROJECT_MISSING: '原工程、入口已移动或不可访问。请用项目 ID 核对新位置。',
  PROJECT_NOT_FOUND: '未登记该作品 ID，请先查看 project list。',
  PROJECT_CONFLICT: '目录或作品 ID 已登记，未覆盖现有记录。',
  SOURCE_CHANGED: '源码摘要已变化，请重新检查版本差异。',
  VERSION_CONFLICT: '同一版本已指向其他源码，请指定新的版本号。',
  TARGET_INVALID: '未登记该目标，或该平台不支持所选环境。',
  BINDING_CONFLICT: '该分册、别名或远端引用已关联其他记录，未改动绑定。',
  REVIEW_CHANGED: '预检信息已变化，请重新核对。',
  TASK_NOT_FOUND: '未找到本地计划任务。',
  DB_BUSY: '台账正由其他任务写入，请稍后重试。',
  DB_INVALID: '数据库版本、结构或完整性异常，未继续写入。',
  BACKUP_INVALID: '备份缺失或校验失败，未恢复。',
  LOCAL_FAILURE: '本机操作失败，请检查目录、权限和可用空间。',
} as const;
export class RegistryError extends Error {
  constructor(readonly code: keyof typeof errors) { super(errors[code]); }
}
export function stop(code: keyof typeof errors): never { throw new RegistryError(code); }
export function failure(err: unknown) {
  const code = err instanceof RegistryError ? err.code : err instanceof z.ZodError ? 'INVALID_INPUT'
    : (err as { errcode?: number })?.errcode === 5 ? 'DB_BUSY' : 'LOCAL_FAILURE';
  return { schemaVersion: 1, status: 'error', error: { code, message: errors[code] } };
}
