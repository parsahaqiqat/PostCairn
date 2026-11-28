import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { session, type Session } from './auth.js';
import { mcpApi, type Grant } from './mcp-auth.js';
import { approvalCall, approvalInputs, runMailbox, type ApprovalOperation, type Permission } from './mcp-tools.js';
import { ApiError, audit, pool, seal, transaction, unseal } from './system.js';

export const approvalScopes: Record<ApprovalOperation, Permission> = {
  send_message: 'messages.send', delete_message: 'messages.delete',
};
const context = (id: string) => 'mcp-approval:' + id;
type Pending = { id: string; operation: ApprovalOperation; sealed_arguments: string; label: string; scopes: Permission[] };
const live = 'g.expires_at>now() AND s.idle_expires_at>now() AND s.absolute_expires_at>now()';
const joins = ' FROM mcp_approvals p JOIN mcp_grants g ON p.grant_id=g.id JOIN oauth_sessions s ON g.session_id=s.id_hash'
  + ' JOIN mcp_clients c ON g.client_id=c.id';

export async function propose(grant: Grant, user: Session, operation: ApprovalOperation, argument: unknown, requestId: string) {
  const input = approvalInputs[operation].parse(argument);
  const id = randomUUID();
  const preview = operation === 'delete_message'
    ? (await user.mail.call<{ list: { subject: string }[] }>('Email/get', {
      accountId: user.accountId, ids: [approvalInputs.delete_message.parse(input).id], properties: ['subject'],
    })).list[0]
    : undefined;
  if (operation === 'delete_message' && !preview) throw new ApiError(404, 'MESSAGE_NOT_FOUND', 'This message is unavailable.');
  return transaction(async (db) => {
    // Serialize proposals for one grant and bound the number of pending reviews.
    const { rows: [current] } = await db.query<Grant>('SELECT id,scopes FROM mcp_grants WHERE id=$1 AND expires_at>now() FOR UPDATE', [grant.id]);
    if (!current?.scopes.includes(approvalScopes[operation])) throw new ApiError(403, 'MCP_SCOPE_REQUIRED', 'Permission is unavailable.');
    const { rows: [previous] } = await db.query<{ id: string; status: string }>(
      "SELECT id,CASE WHEN expires_at<=now() AND status='pending' THEN 'expired' ELSE status END AS status FROM mcp_approvals WHERE grant_id=$1 AND request_key=$2",
      [grant.id, input.requestKey]);
    if (previous) return previous;
    const { rows: [pending] } = await db.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM mcp_approvals WHERE grant_id=$1', [grant.id]);
    if (pending.count >= 100) throw new ApiError(429, 'MCP_APPROVAL_LIMIT', 'This connection has reached its approval request limit.');
    await db.query(`INSERT INTO mcp_approvals (id,grant_id,operation,sealed_arguments,expires_at,request_key)
      VALUES ($1,$2,$3,$4,now()+interval '15 minutes',$5)`, [id, grant.id, operation, seal({ input, preview }, context(id)), input.requestKey]);
    await audit(db, user.accountId, 'mcp.approval.request', id, requestId, 'success', { operation, grant: grant.id });
    return { id, status: 'pending', review: '/settings?mcp=approvals' };
  });
}

export async function approvalStatus(grant: Grant, id: string) {
  const { rows: [approval] } = await pool.query<{ operation: ApprovalOperation }>(`SELECT id,operation,report,
    CASE WHEN expires_at<=now() AND status='pending' THEN 'expired' ELSE status END AS status
    FROM mcp_approvals WHERE grant_id=$1 AND id=$2`, [grant.id, id]);
  if (!approval || !grant.scopes.includes(approvalScopes[approval.operation])) throw new ApiError(404, 'MCP_APPROVAL_NOT_FOUND', 'This approval request is unavailable.');
  return approval;
}

export function registerMcpApprovals(app: FastifyInstance) {
  app.get(mcpApi + '/approvals', async (request) => {
    const user = await session(request);
    const { rows } = await pool.query<Pending>(`SELECT p.id,p.operation,p.sealed_arguments,c.label,g.scopes ${joins}
      WHERE s.account_id=$1 AND ${live} AND p.status='pending' AND p.expires_at>now() ORDER BY p.expires_at LIMIT 100`, [user.accountId]);
    return { data: rows.filter((row) => row.scopes.includes(approvalScopes[row.operation])).map(({ id, operation, label, sealed_arguments }) =>
      ({ id, operation, label, ...unseal<{ input: unknown; preview?: { subject: string } }>(sealed_arguments, context(id)) })) };
  });

  app.post(mcpApi + '/approvals/:id', { config: { rateLimit: { max: 12, timeWindow: '1 minute' } } }, async (request) => {
    const user = await session(request, true);
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const { approve } = z.strictObject({ approve: z.boolean() }).parse(request.body);
    const current = await transaction(async (db) => {
      const { rows: [pending] } = await db.query<Pending>(`SELECT p.id,p.operation,p.sealed_arguments,g.scopes ${joins}
        WHERE p.id=$1 AND s.account_id=$2 AND ${live} AND p.status='pending' AND p.expires_at>now() FOR UPDATE OF p`, [id, user.accountId]);
      if (!pending || !pending.scopes.includes(approvalScopes[pending.operation])) {
        throw new ApiError(404, 'MCP_APPROVAL_NOT_FOUND', 'This approval request is unavailable.');
      }
      await db.query('UPDATE mcp_approvals SET status=$2,sealed_arguments=NULL WHERE id=$1', [id, approve ? 'processing' : 'rejected']);
      await audit(db, user.accountId, approve ? 'mcp.approval.approve' : 'mcp.approval.reject', id, request.id, 'success', { operation: pending.operation });
      return pending;
    });
    if (!approve) return { data: { status: 'rejected' } };
    let report: { status?: string; code?: string };
    let status = 'completed';
    try {
      const { input } = unseal<{ input: unknown }>(current.sealed_arguments, context(id));
      report = await runMailbox(app, user, approvalCall(current.operation, input, id));
    } catch (error) {
      status = 'failed';
      report = { code: error instanceof ApiError ? error.code : 'MAILBOX_ACTION_UNCONFIRMED' };
    }
    await transaction(async (db) => {
      await db.query('UPDATE mcp_approvals SET status=$2,report=$3 WHERE id=$1', [id, status, JSON.stringify(report)]);
      await audit(db, user.accountId, 'mcp.approval.result', id, request.id, status, { operation: current.operation, report });
    });
    return { data: { status, report } };
  });
}
