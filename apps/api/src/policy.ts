import type { PoolClient } from 'pg';
import { z } from 'zod';
import { ApiError, pool } from './system.js';

export const domainName = z.string().trim().toLowerCase().regex(/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/);
export const installationScope = 'installation';
export const policyInput = z.object({ maxRecipients: z.number().int().min(1).max(50),
  blockedDomains: z.array(domainName).max(32) }).strict();
type Policy = z.infer<typeof policyInput>;
export type PolicyRevision = Policy & { version: number; createdAt: string | null };
const baseline: PolicyRevision = { version: 0, maxRecipients: 50, blockedDomains: [], createdAt: null };
const domainOf = (email: string) => email.split('@').at(-1)?.toLowerCase() ?? '';

export async function policyHistory(scope: string, db: Pick<PoolClient, 'query'> = pool) {
  const { rows } = await db.query<PolicyRevision>(`SELECT version,max_recipients AS "maxRecipients",blocked_domains AS "blockedDomains",created_at AS "createdAt"
    FROM outbound_policy_revisions WHERE scope=$1 ORDER BY version DESC LIMIT 30`, [scope]);
  return [...rows, baseline];
}

export function policyProblem(policies: Policy[], recipients: { email: string }[]) {
  const max = Math.min(baseline.maxRecipients, ...policies.map(({ maxRecipients }) => maxRecipients));
  if (recipients.length > max) return { code: 'OUTBOUND_RECIPIENT_LIMIT', message: `Sending policy permits up to ${max} recipients per message.` };
  const domains = new Set(policies.flatMap(({ blockedDomains }) => blockedDomains));
  if (recipients.some(({ email }) => domains.has(domainOf(email)))) {
    return { code: 'OUTBOUND_DOMAIN_BLOCKED', message: 'Sending policy blocks at least one recipient domain.' };
  }
  return null;
}

export async function enforceOutgoing(sender: string, recipients: { email: string }[], db: Pick<PoolClient, 'query'> = pool) {
  const { rows } = await db.query<Policy>(`SELECT DISTINCT ON (scope) max_recipients AS "maxRecipients",blocked_domains AS "blockedDomains"
    FROM outbound_policy_revisions WHERE scope IN ($1,$2) ORDER BY scope,version DESC`, [installationScope, domainOf(sender)]);
  const problem = policyProblem(rows, recipients);
  if (problem) throw new ApiError(422, problem.code, problem.message);
}
