import type { PoolClient } from 'pg';
import { changed } from '../../../packages/jmap/client.mjs';
import type { Session } from './auth.js';
import { ApiError, deployment, managementCall, pool } from './system.js';

type AdminActor = Pick<Session, 'roles'>;
export type Domain = { id: string; name: string; description?: string; aliases?: Record<string, boolean>; dnsZoneFile?: string | null };
export type Alias = { name: string; domainId: string; enable: boolean; description?: string };
export type Account = { '@type'?: string; roles?: { '@type'?: string }; quotas?: { maxDiskQuota?: number }; usedDiskQuota?: number; id: string; name: string; domainId: string; description?: string; aliases?: Record<string, Alias>; permissions?: { '@type': string; disabledPermissions?: Record<string, boolean>; enabledPermissions?: Record<string, boolean> } };

export const owns = (user: AdminActor) => user.roles.some(({ role, domain }) => role === 'owner' && domain === '');
export const security = (user: AdminActor) => owns(user) || user.roles.some(({ role, domain }) => role === 'security_admin' && domain === '');
export const permits = (user: AdminActor, domain: string, role: string) => security(user) ||
  user.roles.some((grant) => grant.role === role && grant.domain === domain);

export function forbidden(): never { throw new ApiError(403, 'FORBIDDEN', 'Your role does not permit this action.'); }

export async function domainList() {
  const query = await managementCall<{ ids: string[] }>('Domain/query', { limit: 200 });
  return query.ids.length ? (await managementCall<{ list: Domain[] }>('Domain/get', {
    ids: query.ids, properties: ['id', 'name', 'description', 'aliases'],
  })).list : [];
}

export async function mailboxForAdmin(actor: AdminActor, id: string, action: 'access' | 'quota' | 'aliases', db: Pick<PoolClient, 'query'> = pool) {
  const result = await managementCall<{ list: Account[] }>('Account/get', {
    ids: [id], properties: ['id', '@type', 'name', 'domainId', 'roles', 'permissions', 'quotas', 'usedDiskQuota', ...(action === 'aliases' ? ['aliases'] : [])],
  });
  const account = result.list[0];
  const domain = (await domainList()).find((item) => item.id === account?.domainId);
  if (!account || account['@type'] !== 'User' || !domain || !permits(actor, domain.name, 'domain_admin')) forbidden();
  const service = domain.name === deployment().domain && ['postcairn-manager', 'notifications'].includes(account.name);
  const system = domain.name === deployment().domain && account.name === 'owner';
  const privileged = (account.roles?.['@type'] && account.roles['@type'] !== 'User')
    || (await db.query('SELECT 1 FROM app_roles WHERE account_id=$1', [id])).rowCount;
  if (service || ((system || privileged) && (action !== 'quota' || !owns(actor)))) forbidden();
  return { ...account, domain: domain.name };
}

export const mailboxQuota = (account: Account) => account.quotas?.maxDiskQuota || null;
export const mailboxSuspended = (account: Account) => account.permissions?.disabledPermissions?.authenticate === true;

export async function lockMailbox(db: PoolClient, id: string) {
  await db.query('SELECT pg_advisory_xact_lock(37566,hashtext($1))', [id]);
}

export async function setMailboxQuota(id: string, quotaBytes: number | null) {
  const result = await managementCall('Account/set', { update: { [id]: { 'quotas/maxDiskQuota': quotaBytes || null } } });
  changed(result, 'updated', id);
}

export function mailboxAccessPolicy(account: Account) {
  const settings = account.permissions ?? { '@type': 'Inherit' };
  if (settings['@type'] === 'Replace') {
    throw new ApiError(409, 'CUSTOM_ACCOUNT_POLICY', 'This account uses a custom upstream permission policy.');
  }
  return settings;
}

export async function setMailboxAccess(db: PoolClient, account: Account, suspend: boolean) {
  const settings = mailboxAccessPolicy(account);
  if (suspend !== mailboxSuspended(account)) {
    const disabled = { ...settings.disabledPermissions };
    if (suspend) disabled.authenticate = true;
    else delete disabled.authenticate;
    const result = await managementCall('Account/set', { update: { [account.id]: { permissions: {
      '@type': 'Merge', enabledPermissions: settings.enabledPermissions ?? {}, disabledPermissions: disabled,
    } } } });
    changed(result, 'updated', account.id);
  }
  if (suspend) await db.query('DELETE FROM oauth_sessions WHERE account_id=$1', [account.id]);
}
