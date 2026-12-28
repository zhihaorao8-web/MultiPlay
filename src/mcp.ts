#!/usr/bin/env node
import { onboardingInput, onboarding, describeOnboarding } from './onboarding.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { pageCall,pageTool } from './page.js';
import { trackingCall,trackingTool } from './tracking.js';
import { deliveryCall,deliveryTool } from './delivery.js';
import { mobileCall,mobileTool } from './mobile.js';
import { recoverCall,recoverTool } from './recover.js';
import { archiveCall,archiveTool } from './archive.js';
import { inspectInput, invalidInput } from './contracts.js';
import { inspect, summarize } from './inspect.js';
import { statusInput } from './status/contracts.js';
import { describeStatus, platformStatus } from './status/service.js';
import { registryTools, registryCall } from './registry/mcp.js';
import { simulationCall,simulationTools } from './rehearsal/api.js';
import { requirementsInput, requirements, describeRequirements } from './requirements.js';
import { artifacts, artifactTools, type Action } from './artifacts.js';

const server = new Server({ name: 'multiplay', version: '0.2.0' }, { capabilities: { tools: {} } });
const name = 'platform_inspect';
const inputSchema = z.toJSONSchema(inspectInput, { target: 'draft-7' });
server.setRequestHandler(ListToolsRequestSchema, () => ({
  tools: [{
    name, inputSchema: { ...inputSchema, type: 'object' as const },
    description: '静态检查本机抖音小站与小红书小工具安装及能力缺口。不会登录、联网、更新或执行平台命令。',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, {
    name: 'platform_onboarding',
    inputSchema: { ...z.toJSONSchema(onboardingInput, { target: 'draft-7' }), type:'object' as const },
    description: '离线查看首次接入、安装、历史与下一步。只在本人明确说明进度时传 reported，按单平台、环境和固定别名记录未核验自述，不传身份资料。',
    annotations: {readOnlyHint:false, destructiveHint:false, idempotentHint:false, openWorldHint:false},
  }, {
    name: 'platform_status',
    inputSchema: { ...z.toJSONSchema(statusInput, { target: 'draft-7' }), type: 'object' as const },
    description: '只读查询平台状态。默认 local 查安装，demo 为模拟，snapshot 为历史快照。只有用户明确要求并已有本机专项授权时才用 live。实时与快照要求 accountRef，bound/history 另需 bindingRef。',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  }, {
    name: 'dev_requirements', inputSchema: { ...z.toJSONSchema(requirementsInput,{target:'draft-7'}), type: 'object' as const },
    description: '按平台、scope 和 needs 检查兼容性。默认 h5，阅读样本用 reader。先识别业务自由文本并在 needs 声明 free_text。抖音禁止自由录入，点选替代须用户确认。小红书独立评估。不会联网或更新官方工具。',
    annotations: { readOnlyHint:true, destructiveHint:false, idempotentHint:true, openWorldHint:false },
  }, ...registryTools.filter(t=>t.name!=='release_status'), ...artifactTools, archiveTool, pageTool, trackingTool, deliveryTool, mobileTool, recoverTool, ...simulationTools],
}));

function error(message: string) {
  return { isError: true, content: [{ type: 'text' as const, text: message }] };
}

server.setRequestHandler(CallToolRequestSchema, async ({ params }, extra) => {
  if (params.name===trackingTool.name) return trackingCall(params.arguments??{},extra.signal);
  if (params.name===archiveTool.name) return archiveCall(params.arguments??{});
  if (params.name===deliveryTool.name) return deliveryCall(params.arguments??{});
  if (params.name===mobileTool.name) return mobileCall(params.arguments??{});
  if (params.name===recoverTool.name) return recoverCall(params.arguments??{});
  if (params.name===pageTool.name) return pageCall(params.arguments??{},extra.signal);
  if (simulationTools.some(t=>t.name===params.name) &&
      !(params.name==='release_status' && params.arguments?.taskId!==undefined)) {
    return simulationCall(params.name,params.arguments??{});
  }
  if (artifactTools.some(t=>t.name===params.name)) {
    try { return await artifacts(params.name.slice(8) as Action,params.arguments ?? {},extra.signal); }
    catch (e) { return error(e instanceof z.ZodError?'INVALID_INPUT':'LOCAL_RUNNER_ERROR'); }
  }
  if (registryTools.some(t => t.name === params.name)) {
    return registryCall(server, params.name, params.arguments ?? {}, extra.signal);
  }
  if (params.name === 'platform_onboarding') {
    try {
      const data = onboarding(params.arguments ?? {});
      return {isError:false, content:[{type:'text' as const,text:describeOnboarding(data)}], structuredContent:data};
    } catch (e) { return error(e instanceof z.ZodError ? 'INVALID_INPUT' : 'LOCAL_RECORD_ERROR'); }
  }
  if (params.name === 'platform_status') {
    const input = statusInput.safeParse(params.arguments ?? {});
    if (!input.success) return error('INVALID_INPUT 请核对平台、环境、来源、范围和所需别名。');
    const report = await platformStatus(input.data, extra.signal);
    return {
      isError: report.status === 'error',
      content: [{ type: 'text' as const, text: describeStatus(report) }],
      structuredContent: { ...report },
    };
  }
  if (params.name !== name && params.name !== 'dev_requirements') return error('UNKNOWN_TOOL');
  const parsed = (params.name === 'dev_requirements' ? requirementsInput : inspectInput).safeParse(params.arguments ?? {});
  if (!parsed.success) return error('INVALID_INPUT ' + invalidInput);
  if (params.name === 'dev_requirements') {
    const result = requirements(parsed.data);
    return { isError:false, content:[{type:'text' as const,text:describeRequirements(result)}], structuredContent:result };
  }
  try {
    const report = inspect(parsed.data);
    return {
      isError: report.status === 'error',
      content: [{ type: 'text' as const, text: summarize(report) }],
      structuredContent: { ...report },
    };
  } catch {
    return error('INSPECTION_FAILED');
  }
});

try {
  await server.connect(new StdioServerTransport());
} catch {
  console.error('MCP stdio 启动失败。');
  process.exitCode = 2;
}
