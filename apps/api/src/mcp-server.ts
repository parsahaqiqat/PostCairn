import type { FastifyInstance } from 'fastify';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import { activeGrant, challengeHeader, mcpEnabled, registerMcpAuth } from './mcp-auth.js';
import { approvalScopes, approvalStatus, propose, registerMcpApprovals } from './mcp-approvals.js';
import { approvalInputs, instructions, runTool, tools, type ApprovalOperation } from './mcp-tools.js';
import { ApiError, audit, deployment, pool } from './system.js';

function output(data: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data) }] };
}

function failure(error: unknown) {
  const data = error instanceof ApiError ? { code: error.code, message: error.message }
    : error instanceof z.ZodError ? { code: 'INVALID_INPUT', message: 'Check the tool arguments.' }
      : { code: 'MAILBOX_UNAVAILABLE', message: 'The mailbox operation could not be completed.' };
  return { ...output(data), isError: true };
}

export function registerMcp(app: FastifyInstance) {
  registerMcpAuth(app);
  if (!mcpEnabled) return;
  registerMcpApprovals(app);

  app.route({ method: ['POST', 'GET', 'DELETE'], url: '/mcp', config: { rateLimit: { max: 90, timeWindow: '1 minute' } },
    handler: async (request, reply) => {
      const origin = deployment().origin;
      if (request.headers.origin && request.headers.origin !== origin) return reply.code(403).send({ error: 'origin_not_allowed' });
      const identity = await activeGrant(request.headers.authorization);
      if (!identity) return reply.code(401).header('www-authenticate', challengeHeader(request.headers.authorization ? 'invalid_token' : undefined))
        .send({ error: 'unauthorized' });
      const { grant, user } = identity;
      if (request.method !== 'POST') return reply.code(405).header('allow', 'POST').send({ error: 'method_not_allowed' });
      const server = new McpServer({ name: 'postcairn-mailbox', version: '1.0.0' }, { instructions });
      server.registerPrompt('mailbox_safety', { title: 'Work safely with this mailbox', description: 'Instructions for using PostCairn tools.' },
        () => ({ messages: [{ role: 'user', content: { type: 'text', text: instructions } }] }));

      for (const [name, definition] of Object.entries(tools)) {
        if (!grant.scopes.includes(definition.scope)) continue;
        server.registerTool(name, {
          description: definition.description, inputSchema: definition.schema,
          annotations: { readOnlyHint: Boolean(definition.readOnly), destructiveHint: Boolean(definition.destructive), openWorldHint: false },
        }, async (input) => {
          try {
            if (!definition.readOnly) await audit(pool, user.accountId, 'mcp.tool.invoke', grant.id, request.id, 'attempted', { tool: name });
            return output(await runTool(app, user, definition, input));
          } catch (error) {
            return failure(error);
          }
        });
      }

      const operations = (Object.keys(approvalScopes) as ApprovalOperation[]).filter((operation) => grant.scopes.includes(approvalScopes[operation]));
      for (const operation of operations) {
        server.registerTool(operation, {
          description: operation === 'send_message'
            ? 'Request browser approval to send exactly this message. Reuse requestKey if retrying the proposal.'
            : 'Request browser approval to permanently delete a message that is already in Trash. Reuse requestKey if retrying.',
          inputSchema: approvalInputs[operation], annotations: { destructiveHint: operation === 'delete_message', openWorldHint: operation === 'send_message' },
        }, async (input: unknown) => {
          try { return output(await propose(grant, user, operation, input, request.id)); }
          catch (error) { return failure(error); }
        });
      }
      if (operations.length) server.registerTool('approval_status', {
        description: 'Read the status of a send or deletion proposal made by this connection.',
        inputSchema: { id: z.uuid() }, annotations: { readOnlyHint: true, openWorldHint: false },
      }, async ({ id }) => {
        try { return output(await approvalStatus(grant, id)); }
        catch (error) { return failure(error); }
      });

      const headers = new Headers();
      for (const name of ['accept', 'content-type', 'mcp-protocol-version', 'mcp-session-id'] as const) {
        const value = request.headers[name];
        if (typeof value === 'string') headers.set(name, value);
      }
      const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
      await server.connect(transport);
      try {
        const response = await transport.handleRequest(new Request(origin + '/mcp', { method: 'POST', headers }), { parsedBody: request.body });
        if (response.headers.has('content-type')) reply.type(response.headers.get('content-type')!);
        return reply.code(response.status).send(response.body ? Buffer.from(await response.arrayBuffer()) : undefined);
      } finally {
        await server.close();
      }
    },
  });
}
