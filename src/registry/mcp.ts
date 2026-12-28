import type { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { z } from 'zod';
import { tools, failure, type ToolName } from './contracts.js';
import { manage, describe, report } from './service.js';

export const registryTools = Object.entries(tools).map(([name, spec]) => ({
  name, description: spec.description,
  inputSchema: { ...z.toJSONSchema(spec.schema, { target: 'draft-7' }), type: 'object' as const },
  annotations: {
    readOnlyHint: !['project_register','project_update','project_bind', 'release_plan'].includes(name),
    destructiveHint: false, openWorldHint: false, idempotentHint: !['project_register','project_update'].includes(name),
  },
}));

export async function registryCall(server: Server, name: string, input: unknown, signal: AbortSignal) {
  try {
    const operation = name as ToolName;
    const args = tools[operation].schema.parse(input);
    let data = await manage(operation, args, 'mcp');
    if (operation === 'project_bind' && 'reviewCode' in data && data.state === 'review' &&
        server.getClientCapabilities()?.elicitation?.form) {
      const review = await server.elicitInput({
        mode: 'form',
        message: describe(data) + '\n请核对作品、平台、账号别名、分册和远端引用。只保存本机关联。',
        requestedSchema: {
          type: 'object', required: ['approved'],
          properties: { approved: { type: 'boolean', title: '我已核对上述对象，同意写入本机台账' } },
        },
      }, { signal });
      if (review.action === 'accept' && review.content?.approved === true && !signal.aborted) {
        data = await manage(operation, { ...args, confirm: data.reviewCode });
      }
    }
    return { isError: false, content: [{ type: 'text' as const, text: describe(data) }],
      structuredContent: report(operation, data) };
  } catch (err) {
    const result = failure(err);
    return { isError: true, content: [{ type: 'text' as const, text: result.error.code + ' · ' + result.error.message }] };
  }
}
