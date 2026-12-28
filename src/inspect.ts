import { randomUUID } from 'node:crypto';
import { inspectInput, issues, platforms, type IssueCode, type Platform, type Report, type Result, type ToolId } from './contracts.js';
import { findTool, windowsHost, type Host } from './installations.js';

const dy = 'douyin-interact-bridge-cli';
const tools = { douyin: [dy], xhs: ['redminitool', 'redapp'] } as const;
const advisory = new Set<IssueCode>(['AUTH_NOT_CHECKED', 'AUTO_UPDATE_RISK', 'TELEMETRY_RISK']);

function inspectPlatform(platform: Platform, host: Host): Result {
  const guide = platform === 'douyin' ? 'https://creator.douyin.com/doubridge/portal/guide'
    : 'https://miniapp-sandbox.xiaohongshu.com/minitool/doc';
  const result: Result = { platform, guide, tools: [], capabilities: [], issues: [] };
  function issue(code: IssueCode, tool?: ToolId) {
    result.issues.push({ code, next: issues[code], ...(tool && { tool }) });
  }

  for (const id of tools[platform]) {
    const { tool, gaps } = findTool(host, id);
    result.tools.push(tool);
    for (const gap of gaps) issue(gap, id);
    const known = id === dy
      ? tool.skillVersion === '1.3.1' && gaps.every(code => code === 'VERSION_UNKNOWN')
      : gaps.length === 0;
    const capability = (
      action: Result['capabilities'][number]['action'],
      scope: Result['capabilities'][number]['scope'],
      supported = true,
    ) => result.capabilities.push({
      action, tool: id, scope,
      support: !known ? 'unknown' : supported ? 'documented' : 'unsupported',
      execution: 'blocked', coverage: action === 'list' && supported ? 'unknown' : 'not_applicable',
    });
    if (id === 'redminitool') {
      capability('requirements', 'docs');
      capability('list', 'account', false);
    } else {
      if (tool.evidence !== 'none') issue(id === dy ? 'AUTO_UPDATE_RISK' : 'TELEMETRY_RISK', id);
      capability('list', id === dy ? 'uploaded' : 'account');
      capability('check', 'project', id === dy);
      for (const action of ['preview', 'upload', 'submit'] as const) capability(action, 'project');
    }
  }
  issue('AUTH_NOT_CHECKED');
  return result;
}

export function inspect(input: unknown, host = windowsHost()): Report {
  const { targets } = inspectInput.parse(input);
  const selected = platforms.filter(p => !targets || targets.includes(p));
  const results = selected.map(p => inspectPlatform(p, host));
  const partial = results.some(r => r.issues.some(i => !advisory.has(i.code)));
  const failed = results.every(r => r.tools.every(t => t.location === 'unknown'));
  return {
    schemaVersion: 1, operation: 'platform_inspect', requestId: randomUUID(),
    checkedAt: new Date().toISOString(), status: failed ? 'error' : partial ? 'partial' : 'ok',
    results,
  };
}

export function summarize(report: Report) {
  const names = { douyin: '抖音小站', xhs: '小红书小工具' };
  const locations = { path: '安装目录在 PATH', configured: '独立安装，目录不在 PATH', missing: '未找到', unknown: '安装异常' };
  const actions = { list: '列表', requirements: '文档', check: '校验', preview: '预览', upload: '上传', submit: '投稿或送审' };
  const lines = ['MultiPlay 本机静态检查 · ' + report.status];
  for (const result of report.results) {
    lines.push(names[result.platform] + ' · ' + result.guide);
    for (const tool of result.tools) {
      const version = tool.version ?? (tool.skillVersion ? 'CLI 版本未知，Skill ' + tool.skillVersion : '');
      lines.push('  ' + [tool.id, version, locations[tool.location]].filter(Boolean).join(' · '));
    }
    const supported = result.capabilities.filter(c => c.support === 'documented')
      .map(c => c.scope === 'uploaded' ? '已上传内容列表' : actions[c.action]);
    if (supported.length) lines.push('  文档列出（未执行） ' + supported.join(' / '));
    for (const item of result.issues) {
      if (item.code === 'AUTH_NOT_CHECKED') continue;
      const label = result.tools.length > 1 && item.tool ? item.tool + ' · ' : '';
      lines.push('  ' + label + item.next);
    }
  }
  lines.push(issues.AUTH_NOT_CHECKED);
  return lines.join('\n');
}
