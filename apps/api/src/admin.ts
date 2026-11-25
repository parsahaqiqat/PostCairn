import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { changed, MailError } from '../../../packages/jmap/client.mjs';
import { session, type Session } from './auth.js';
import { issue, keyPolicy } from './jobs.js';
import { accountPassword, resetMailboxPassword, type PasswordPhase } from './passwords.js';
import { canVerify, challengeHost, domainVerification, inspectDns } from './dns.js';
import { domainName, installationScope, policyHistory, policyInput, policyProblem } from './policy.js';
import { transportChecks } from './transport.js';
import { listTemplates, templateContext, templateInput } from './templates.js';
import { ApiError, audit, deployment, managementCall, pool, randomToken, seal, serviceAddress, sha, transaction } from './system.js';

const prefix = '/api/v1/admin';
const identifier = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const mailboxName = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$/);
const roleGrant = z.discriminatedUnion('role', [
  z.object({ role: z.enum(['security_admin', 'compliance_reviewer']), domain: z.literal('') }).strict(),
  z.object({ role: z.enum(['domain_admin', 'mail_operator']), domain: domainName }).strict(),
]);
const queueQuery = z.object({
  q: z.string().trim().max(254).optional(), position: z.coerce.number().int().min(0).max(1000000).default(0),
  sort: z.enum(['oldest', 'newest']).default('oldest'), domain: domainName.optional(),
});
const storageLimit = z.number().int().min(0).max(10 * 1024 ** 4).nullable();
const queueFields = ['id', 'createdAt', 'nextRetry', 'nextNotify', 'envId', 'returnPath', 'recipients', 'priority', 'size'];
type QueueItem = { id: string; returnPath: string; recipients: Record<string, { retryDue?: string; status?: { '@type'?: string } }>; [key: string]: unknown };
type Domain = { id: string; name: string; description?: string; aliases?: Record<string, boolean>; dnsZoneFile?: string | null };
type Alias = { name: string; domainId: string; enable: boolean; description?: string };
type Account = { '@type'?: string; roles?: { '@type'?: string }; quotas?: { maxDiskQuota?: number }; usedDiskQuota?: number; id: string; name: string; domainId: string; description?: string; aliases?: Record<string, Alias>; permissions?: { '@type': string; disabledPermissions?: Record<string, boolean>; enabledPermissions?: Record<string, boolean> } };

const owns = (user: Session) => user.roles.some(({ role, domain }) => role === 'owner' && domain === '');
const security = (user: Session) => owns(user) || user.roles.some(({ role, domain }) => role === 'security_admin' && domain === '');
const permits = (user: Session, domain: string, role: string) => security(user) ||
  user.roles.some((grant) => grant.role === role && grant.domain === domain);

function forbidden(): never { throw new ApiError(403, 'FORBIDDEN', 'Your role does not permit this action.'); }
async function requireAdmin(request: FastifyRequest, mutate = false) {
  const user = await session(request, mutate);
  if (!user.roles.length) forbidden();
  return user;
}
async function requireOwner(request: FastifyRequest, mutate = false) {
  const user = await requireAdmin(request, mutate);
  if (!owns(user)) forbidden();
  return user;
}
async function policyScope(request: FastifyRequest, mutate = false) {
  const actor = await requireAdmin(request, mutate);
  const { scope } = z.object({ scope: z.union([z.literal(installationScope), domainName]) }).parse(request.params);
  if (scope === installationScope ? !security(actor) : !permits(actor, scope, 'domain_admin')) forbidden();
  if (scope !== installationScope && !(await domainList()).some(({ name }) => name === scope)) {
    throw new ApiError(404, 'DOMAIN_NOT_FOUND', 'This domain is unavailable.');
  }
  return { actor, scope };
}
function domainOf(address: string) {
  return address.toLowerCase().split('@').at(-1) ?? '';
}

async function domainList() {
  const query = await managementCall<{ ids: string[] }>('Domain/query', { limit: 200 });
  return query.ids.length ? (await managementCall<{ list: Domain[] }>('Domain/get', {
    ids: query.ids, properties: ['id', 'name', 'description', 'aliases'],
  })).list : [];
}

async function mailboxForAdmin(actor: Session, id: string, action: 'access' | 'quota' | 'aliases', db: Pick<PoolClient, 'query'> = pool) {
  const result = await managementCall<{ list: Account[] }>('Account/get', {
    ids: [id], properties: ['id', '@type', 'name', 'domainId', 'roles', 'permissions', ...(action === 'aliases' ? ['aliases'] : [])],
  });
  const account = result.list[0];
  const domain = (await domainList()).find((item) => item.id === account?.domainId);
  if (!account || account['@type'] !== 'User' || !domain || !permits(actor, domain.name, 'domain_admin')) forbidden();
  const service = domain.name === deployment().domain && ['postcairn-manager', 'notifications'].includes(account.name);
  const system = domain.name === deployment().domain && account.name === 'owner';
  const privileged = (account.roles?.['@type'] && account.roles['@type'] !== 'User')
    || (await db.query('SELECT 1 FROM app_roles WHERE account_id=$1', [id])).rowCount;
  if (service || ((system || privileged) && (action !== 'quota' || !owns(actor)))) forbidden();
  return account;
}

async function delegationTarget(id: string) {
  const { list } = await managementCall<{ list: Account[] }>('Account/get', {
    ids: [id], properties: ['id', '@type', 'name', 'domainId', 'roles'],
  });
  const account = list[0];
  const installation = deployment();
  if (!account || account['@type'] !== 'User') throw new ApiError(404, 'ACCOUNT_NOT_FOUND', 'This mailbox is unavailable.');
  if (account.roles?.['@type'] !== 'User' || id === installation.ownerId
    || (account.domainId === installation.domainId && ['postcairn-manager', 'notifications'].includes(account.name))) forbidden();
}

async function changeRole(request: FastifyRequest, grant: boolean) {
  const actor = await requireOwner(request, true);
  const { id } = z.object({ id: identifier }).parse(request.params);
  const { role, domain } = roleGrant.parse(request.body);
  await delegationTarget(id);
  if (grant && domain && !(await domainList()).some(({ name }) => name === domain)) {
    throw new ApiError(404, 'DOMAIN_NOT_FOUND', 'Choose a domain managed by this installation.');
  }
  await transaction(async (db) => {
    const result = await db.query(grant
      ? 'INSERT INTO app_roles(account_id,role,domain) VALUES($1,$2,$3) ON CONFLICT DO NOTHING'
      : 'DELETE FROM app_roles WHERE account_id=$1 AND role=$2 AND domain=$3', [id, role, domain]);
    if (result.rowCount) {
      if (!grant) await db.query('DELETE FROM oauth_sessions WHERE account_id=$1', [id]);
      await audit(db, actor.accountId, grant ? 'role.grant' : 'role.revoke', id, request.id, 'success', { role, domain });
    }
  });
  return { data: { id, role, domain, granted: grant } };
}

async function queue(id: string) {
  const result = await managementCall<{ list: QueueItem[] }>('QueuedMessage/get', { ids: [id], properties: queueFields });
  if (!result.list[0]) throw new ApiError(404, 'QUEUE_ITEM_NOT_FOUND', 'The queue entry is no longer available.');
  return result.list[0];
}

const etag = (value: QueueItem) => `"${sha(JSON.stringify(value, (_key, item) =>
  item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]]))
    : item))}"`;

async function changeQueue(request: FastifyRequest, action: 'retry' | 'reschedule' | 'cancel', recipientAction = false) {
  const actor = await requireAdmin(request, true);
  const { id, recipient } = z.object({ id: identifier, recipient: z.email().max(254).optional() }).parse(request.params);
  const body = z.object({ reason: z.string().trim().min(3).max(500), at: z.iso.datetime({ offset: true }).optional() }).parse(request.body);
  if (action === 'cancel' && !security(actor)) forbidden();
  const at = action === 'reschedule' ? body.at : new Date().toISOString();
  if (action === 'reschedule' && (!at || Date.parse(at) <= Date.now())) throw new ApiError(422, 'INVALID_RETRY_TIME', 'Choose a future retry time.');

  return transaction(async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [id]);
    const item = await queue(id);
    if (!permits(actor, domainOf(item.returnPath), 'mail_operator')) {
      throw new ApiError(404, 'QUEUE_ITEM_NOT_FOUND', 'The queue entry is unavailable.');
    }
    if (request.headers['if-match'] !== etag(item)) {
      throw new ApiError(409, 'QUEUE_CHANGED', 'Refresh the queue entry before making changes.');
    }
    if (recipientAction && (!recipient || !Object.hasOwn(item.recipients, recipient))) {
      throw new ApiError(404, 'RECIPIENT_NOT_FOUND', 'The recipient is no longer in this queue entry.');
    }
    if (recipient && ['PermanentFailure', 'Completed'].includes(item.recipients[recipient]?.status?.['@type'] ?? '')) {
      throw new ApiError(409, 'RECIPIENT_FINALIZED', 'Only pending or temporarily deferred recipients can be changed.');
    }
    let operation: Record<string, unknown>;
    if (recipient) {
      const property = 'recipients/' + recipient.replaceAll('~', '~0').replaceAll('/', '~1');
      operation = { update: { [id]: action === 'cancel' ? { [property]: null } : { [property + '/retryDue']: at } } };
    } else {
      operation = action === 'cancel' ? { destroy: [id] } : { update: { [id]: { nextRetry: at } } };
    }
    const result = await managementCall('QueuedMessage/set', operation);
    try {
      changed(result, action === 'cancel' && !recipient ? 'destroyed' : 'updated', id);
    } catch (error) {
      if (error instanceof MailError && error.status === 404) throw new ApiError(409, 'QUEUE_CHANGED', 'The queue entry changed upstream.');
      throw error;
    }
    await audit(db, actor.accountId, 'queue.' + action, id, request.id, 'success', { reason: body.reason, recipient, at });
    return { data: { id, status: 'confirmed' } };
  });
}

export function registerAdmin(app: FastifyInstance) {
  app.get(prefix + '/overview', async (request) => {
    const actor = await requireOwner(request);
    const counts = await pool.query('SELECT status,count(*)::int AS total FROM send_jobs GROUP BY status');
    const delivery = await managementCall<{ total?: number }>('QueuedMessage/query', { limit: 1, calculateTotal: true });
    const settings = deployment();
    const verification = await domainVerification(settings.domainId);
    return { data: { user: actor.username, readiness: settings.mode === 'local' ? 'locally_operational'
      : verification?.verified_at ? 'transport_action_required' : 'dns_action_required',
      submissions: counts.rows, delivery: delivery.total ?? null } };
  });

  app.get(prefix + '/domains', async (request) => {
    const actor = await requireAdmin(request);
    return { data: (await domainList()).filter(({ name }) => permits(actor, name, 'domain_admin')) };
  });

  app.post(prefix + '/domains', async (request, reply) => {
    const actor = await requireOwner(request, true);
    const { name } = z.object({ name: domainName }).parse(request.body);
    const result = await managementCall('Domain/set', { create: { new: {
      name, certificateManagement: { '@type': 'Manual' }, dkimManagement: { '@type': 'Automatic' },
      dnsManagement: { '@type': 'Manual' }, subAddressing: { '@type': 'Enabled' },
    } } });
    const created = changed<{ id: string }>(result, 'created', 'new');
    await audit(pool, actor.accountId, 'domain.create', created.id, request.id, 'success', { name });
    return reply.code(201).send({ data: created });
  });

  app.get(prefix + '/domains/:id/dns', async (request) => {
    const actor = await requireAdmin(request);
    const { id } = z.object({ id: identifier }).parse(request.params);
    const domain = (await domainList()).find((item) => item.id === id && permits(actor, item.name, 'domain_admin'));
    if (!domain) throw new ApiError(404, 'DOMAIN_NOT_FOUND', 'This domain is unavailable.');
    const [zone, verification] = await Promise.all([
      managementCall<{ list: Domain[] }>('Domain/get', { ids: [id], properties: ['id', 'dnsZoneFile'] }),
      domainVerification(id),
    ]);
    return { data: await inspectDns(domain.name, zone.list[0]?.dnsZoneFile ?? null, verification) };
  });

  app.get(prefix + '/domains/:id/transport', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request) => {
    const actor = await requireAdmin(request);
    const { id } = z.object({ id: identifier }).parse(request.params);
    if (!(await domainList()).some((item) => item.id === id && permits(actor, item.name, 'domain_admin'))) {
      throw new ApiError(404, 'DOMAIN_NOT_FOUND', 'This domain is unavailable.');
    }
    return { data: await transportChecks() };
  });

  app.post(prefix + '/domains/:id/verification/start', async (request) => {
    const actor = await requireAdmin(request, true);
    const { id } = z.object({ id: identifier }).parse(request.params);
    const domain = (await domainList()).find((item) => item.id === id && permits(actor, item.name, 'domain_admin'));
    if (!domain) throw new ApiError(404, 'DOMAIN_NOT_FOUND', 'This domain is unavailable.');
    if (deployment().mode === 'local') throw new ApiError(409, 'LOCAL_DOMAIN', 'Local domains do not need DNS verification.');
    const challenge = await transaction(async (db) => {
      const record = await db.query(
        'INSERT INTO domain_verifications(domain_id,domain_name,challenge) VALUES($1,$2,$3) ON CONFLICT(domain_id) DO UPDATE SET domain_name=excluded.domain_name RETURNING challenge',
        [id, domain.name, 'postcairn-verification=' + randomToken()]);
      await audit(db, actor.accountId, 'domain.verification.start', id, request.id);
      return record.rows[0].challenge as string;
    });
    return { data: { record: challengeHost(domain.name), value: challenge } };
  });

  app.post(prefix + '/domains/:id/verification/check', async (request) => {
    const actor = await requireAdmin(request, true);
    const { id } = z.object({ id: identifier }).parse(request.params);
    const domain = (await domainList()).find((item) => item.id === id && permits(actor, item.name, 'domain_admin'));
    if (!domain) throw new ApiError(404, 'DOMAIN_NOT_FOUND', 'This domain is unavailable.');
    const proof = await domainVerification(id);
    if (!proof || !await canVerify(domain.name, proof.challenge)) {
      throw new ApiError(409, 'DNS_PROOF_MISSING', 'The required verification TXT record has not been observed.');
    }
    await transaction(async (db) => {
      await db.query('UPDATE domain_verifications SET verified_at=now() WHERE domain_id=$1 AND challenge=$2', [id, proof.challenge]);
      await audit(db, actor.accountId, 'domain.verify', id, request.id);
    });
    return { data: { verified: true } };
  });

  app.get(prefix + '/users', async (request) => {
    const actor = await requireAdmin(request);
    const domains = new Map((await domainList()).filter(({ name }) => permits(actor, name, 'domain_admin')).map(({ id, name }) => [id, name]));
    const query = await managementCall<{ ids: string[] }>('Account/query', { limit: 200 });
    if (!query.ids.length) return { data: [] };
    const result = await managementCall<{ list: Account[] }>('Account/get', {
      ids: query.ids, properties: ['id', '@type', 'name', 'domainId', 'description', 'permissions', 'roles', 'quotas', 'usedDiskQuota'],
    });
    const requirements = new Map((await pool.query<{ account_id: string; phase: PasswordPhase }>(
      'SELECT account_id,phase FROM password_change_requirements WHERE account_id=ANY($1)', [query.ids],
    )).rows.map(({ account_id, phase }) => [account_id, phase]));
    return { data: result.list.flatMap((account) => {
      const domain = domains.get(account.domainId);
      if (!domain || account['@type'] !== 'User') return [];
      const systemAccount = domain === deployment().domain && ['owner', 'notifications', 'postcairn-manager'].includes(account.name);
      return [{ ...account, domain, systemAccount, passwordChange: requirements.get(account.id) ?? null }];
    }) };
  });

  app.post(prefix + '/users', async (request, reply) => {
    const actor = await requireAdmin(request, true);
    const input = z.object({
      domainId: identifier, name: mailboxName,
      displayName: z.string().trim().min(1).max(120), password: accountPassword,
      temporary: z.boolean().default(true), quotaBytes: storageLimit.default(null),
    }).parse(request.body);
    const domain = (await domainList()).find(({ id }) => id === input.domainId);
    if (!domain || !permits(actor, domain.name, 'domain_admin')) forbidden();
    if (deployment().mode === 'production' && !(await domainVerification(input.domainId))?.verified_at) throw new ApiError(409, 'DOMAIN_VERIFICATION_REQUIRED', 'Verify the domain before provisioning a mailbox.');
    const result = await managementCall('Account/set', { create: { user: {
      '@type': 'User', name: input.name, domainId: input.domainId, description: input.displayName,
      quotas: input.quotaBytes ? { maxDiskQuota: input.quotaBytes } : {}, roles: { '@type': 'User' },
      permissions: { '@type': 'Inherit' }, encryptionAtRest: { '@type': 'Disabled' },
    } } });
    const created = changed<{ id: string }>(result, 'created', 'user');
    await audit(pool, actor.accountId, 'account.create', created.id, request.id, 'success', { domain: domain.name });
    await resetMailboxPassword(created.id, input.password, input.temporary, actor.accountId, request.id);
    return reply.code(201).send({ data: created });
  });

  app.patch(prefix + '/users/:id', async (request) => {
    const actor = await requireAdmin(request, true);
    const { id } = z.object({ id: identifier }).parse(request.params);
    const { suspend, reason } = z.object({ suspend: z.boolean(), reason: z.string().trim().min(3).max(500).optional() }).parse(request.body);
    const account = await mailboxForAdmin(actor, id, 'access');
    const settings = account.permissions ?? { '@type': 'Inherit' };
    if (settings['@type'] === 'Replace') throw new ApiError(409, 'CUSTOM_ACCOUNT_POLICY', 'This account uses a custom upstream permission policy.');
    const disabled = { ...settings.disabledPermissions };
    if (suspend) disabled.authenticate = true;
    else delete disabled.authenticate;
    const result = await managementCall('Account/set', { update: { [id]: { permissions: {
      '@type': 'Merge', enabledPermissions: settings.enabledPermissions ?? {}, disabledPermissions: disabled,
    } } } });
    changed(result, 'updated', id);
    await transaction(async (db) => {
      if (suspend) await db.query('DELETE FROM oauth_sessions WHERE account_id=$1', [id]);
      await audit(db, actor.accountId, suspend ? 'account.suspend' : 'account.restore', id, request.id, 'success', reason ? { reason } : {});
    });
    return { data: { id, suspended: suspend } };
  });

  app.patch(prefix + '/users/:id/quota', async (request) => {
    const actor = await requireAdmin(request, true);
    const { id } = z.object({ id: identifier }).parse(request.params);
    const { quotaBytes } = z.object({ quotaBytes: storageLimit }).strict().parse(request.body);
    await mailboxForAdmin(actor, id, 'quota');
    const result = await managementCall('Account/set', { update: { [id]: { 'quotas/maxDiskQuota': quotaBytes || null } } });
    changed(result, 'updated', id);
    await audit(pool, actor.accountId, 'account.quota', id, request.id, 'success', { quotaBytes });
    return { data: { id, quotaBytes } };
  });

  app.post(prefix + '/users/:id/password', async (request, reply) => {
    const actor = await requireAdmin(request, true);
    const { id } = z.object({ id: identifier }).parse(request.params);
    const { password, temporary } = z.object({ password: accountPassword, temporary: z.boolean().default(true) }).strict().parse(request.body);
    await mailboxForAdmin(actor, id, 'access');
    await resetMailboxPassword(id, password, temporary, actor.accountId, request.id);
    return reply.code(204).send();
  });

  app.get(prefix + '/users/:id/aliases', async (request) => {
    const actor = await requireAdmin(request);
    const { id } = z.object({ id: identifier }).parse(request.params);
    const account = await mailboxForAdmin(actor, id, 'aliases');
    return { data: Object.values(account.aliases ?? {}).filter((alias) => alias.domainId === account.domainId).map(({ name, enable }) => ({ name, enable })) };
  });

  app.put(prefix + '/users/:id/aliases', async (request) => {
    const actor = await requireAdmin(request, true);
    const { id } = z.object({ id: identifier }).parse(request.params);
    const { names } = z.object({ names: z.array(mailboxName.toLowerCase()).max(32) }).strict().parse(request.body);
    return transaction(async (db) => {
      await db.query('SELECT pg_advisory_xact_lock(37562,hashtext($1))', [id]);
      const account = await mailboxForAdmin(actor, id, 'aliases', db);
      if (names.includes(account.name.toLowerCase()) || new Set(names).size !== names.length) {
        throw new ApiError(422, 'INVALID_ALIAS', 'Choose unique alternate addresses different from the mailbox address.');
      }
      const stored = Object.entries(account.aliases ?? {});
      const local = stored.filter(([, alias]) => alias.domainId === account.domainId);
      let index = Math.max(-1, ...stored.map(([key]) => Number(key))) + 1;
      const patch = Object.fromEntries<string | Alias | null>([
        ...local.filter(([, alias]) => !names.includes(alias.name)).map(([key]) => [`aliases/${key}`, null] as const),
        ...names.filter((name) => !local.some(([, alias]) => alias.name === name))
          .map((name) => [`aliases/${index++}`, { name, enable: true, domainId: account.domainId }] as const),
      ]);
      if (Object.keys(patch).length) {
        const result = await managementCall('Account/set', { update: { [id]: patch } });
        changed(result, 'updated', id);
        await audit(db, actor.accountId, 'account.aliases', id, request.id, 'success', { count: names.length });
      }
      return { data: { id, names } };
    });
  });

  app.get(prefix + '/users/:id/roles', async (request) => {
    await requireOwner(request);
    const { id } = z.object({ id: identifier }).parse(request.params);
    await delegationTarget(id);
    return { data: (await pool.query('SELECT role,domain FROM app_roles WHERE account_id=$1 ORDER BY role,domain', [id])).rows };
  });
  app.post(prefix + '/users/:id/roles', (request) => changeRole(request, true));
  app.delete(prefix + '/users/:id/roles', (request) => changeRole(request, false));

  app.get(prefix + '/api-keys', async (request) => {
    await requireOwner(request);
    return { data: (await pool.query(`SELECT id,label,sender,minute_quota,day_quota,created_at,expires_at,revoked_at,rotated_at,last_used_at,
      array_to_string(allowed_networks, ', ') AS allowed_networks,array_to_string(recipient_domains, ', ') AS recipient_domains
      FROM api_keys ORDER BY created_at DESC LIMIT 200`)).rows };
  });

  app.post(prefix + '/api-keys', async (request, reply) => {
    const actor = await requireOwner(request, true);
    const input = z.object({ label: z.string().trim().min(1).max(100), minutes: z.number().int().min(1).max(60).default(12),
      daily: z.number().int().min(1).max(1000).default(100), days: z.number().int().min(1).max(365).default(90), ...keyPolicy }).strict().parse(request.body);
    const id = randomUUID();
    const { plaintext, verifier } = issue(id);
    await transaction(async (db) => {
      await db.query(`INSERT INTO api_keys(id,label,verifier,sender,minute_quota,day_quota,expires_at,allowed_networks,recipient_domains)
        VALUES($1,$2,$3,$4,$5,$6,now()+($7 * interval '1 day'),$8,$9)`,
      [id, input.label, verifier, serviceAddress(), input.minutes, input.daily, input.days, input.allowedNetworks, input.recipientDomains]);
      await audit(db, actor.accountId, 'key.issue', id, request.id);
    });
    return reply.code(201).send({ data: { id, secret: plaintext, sender: serviceAddress() } });
  });

  app.post(prefix + '/api-keys/:id/rotate', async (request) => {
    const actor = await requireOwner(request, true);
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const { reason } = z.object({ reason: z.string().trim().min(3).max(500).optional() }).parse(request.body ?? {});
    const { plaintext, verifier } = issue(id);
    const sender = await transaction(async (db) => {
      const result = await db.query<{ sender: string }>(`UPDATE api_keys SET verifier=$2,rotated_at=now(),last_used_at=NULL
        WHERE id=$1 AND revoked_at IS NULL AND expires_at>now() RETURNING sender`, [id, verifier]);
      if (!result.rows[0]) throw new ApiError(404, 'KEY_NOT_FOUND', 'This key is unavailable or has expired.');
      await audit(db, actor.accountId, 'key.rotate', id, request.id, 'success', { reason });
      return result.rows[0].sender;
    });
    return { data: { id, sender, secret: plaintext } };
  });

  app.post(prefix + '/api-keys/:id/revoke', async (request) => {
    const actor = await requireAdmin(request, true);
    if (!security(actor)) forbidden();
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    await transaction(async (db) => {
      const result = await db.query('UPDATE api_keys SET revoked_at=coalesce(revoked_at,now()) WHERE id=$1 RETURNING id', [id]);
      if (!result.rowCount) throw new ApiError(404, 'KEY_NOT_FOUND', 'This key is unavailable.');
      await db.query("UPDATE send_jobs SET status='cancelled',sealed_payload=NULL,updated_at=now() WHERE key_id=$1 AND status='accepted'", [id]);
      await audit(db, actor.accountId, 'key.revoke', id, request.id);
    });
    return { data: { id, revoked: true } };
  });

  app.get(prefix + '/send-jobs', async (request) => {
    await requireOwner(request);
    const { position } = z.object({ position: z.coerce.number().int().min(0).max(100000).default(0) }).parse(request.query);
    return { data: (await pool.query('SELECT id,key_id,status,recipient_count,failure_code,created_at,updated_at,upstream_submission_id FROM send_jobs ORDER BY created_at DESC LIMIT 50 OFFSET $1', [position])).rows };
  });

  app.get(prefix + '/policies/:scope', async (request, reply) => {
    const { scope } = await policyScope(request);
    const [current, ...history] = await policyHistory(scope);
    return reply.header('etag', `"${current.version}"`).send({ data: { scope, current, history } });
  });

  app.put(prefix + '/policies/:scope', async (request, reply) => {
    const { actor, scope } = await policyScope(request, true);
    const { reason, maxRecipients, blockedDomains } = policyInput.extend({ reason: z.string().trim().min(3).max(500) }).parse(request.body);
    const saved = await transaction(async (db) => {
      await db.query('SELECT pg_advisory_xact_lock(37564,hashtext($1))', [scope]);
      const [current] = await policyHistory(scope, db);
      if (request.headers['if-match'] !== `"${current.version}"`) {
        throw new ApiError(409, 'POLICY_CHANGED', 'Reload the current revision before saving.');
      }
      const version = current.version + 1;
      await db.query(`INSERT INTO outbound_policy_revisions(scope,version,max_recipients,blocked_domains)
        VALUES ($1,$2,$3,$4)`, [scope, version, maxRecipients, [...new Set(blockedDomains)].sort()]);
      await audit(db, actor.accountId, 'policy.outbound.update', scope, request.id, 'success', { from: current.version, to: version, reason });
      return { version };
    });
    return reply.header('etag', `"${saved.version}"`).send({ data: saved });
  });

  app.post(prefix + '/policies/:scope/preview', async (request) => {
    const { scope } = await policyScope(request, true);
    const { recipients, ...policy } = policyInput.extend({ recipients: z.array(z.email().max(254)).min(1).max(100) }).parse(request.body);
    const templates = scope === installationScope ? [policy] : [policy, (await policyHistory(installationScope))[0]];
    const problem = policyProblem(templates, recipients.map((email) => ({ email })));
    return { data: { allowed: !problem, problem } };
  });

  app.get(prefix + '/templates/:scope', async (request) => {
    const { scope } = await policyScope(request);
    return { data: await listTemplates([scope]) };
  });

  app.post(prefix + '/templates/:scope', async (request, reply) => {
    const { actor, scope } = await policyScope(request, true);
    const template = templateInput.parse(request.body);
    const id = randomUUID();
    await transaction(async (db) => {
      await db.query('SELECT pg_advisory_xact_lock(37565,hashtext($1))', [scope]);
      const count = await db.query<{ count: number }>('SELECT count(*)::int count FROM message_templates WHERE scope=$1', [scope]);
      if (count.rows[0].count >= 50) throw new ApiError(409, 'TEMPLATE_LIMIT', 'This scope already has 50 templates.');
      await db.query('INSERT INTO message_templates(id,scope,sealed_template) VALUES($1,$2,$3)',
        [id, scope, seal(template, templateContext(id, scope))]);
      await audit(db, actor.accountId, 'template.create', id, request.id, 'success', { scope, revision: 1 });
    });
    return reply.code(201).send({ data: { id, scope, revision: 1, ...template } });
  });

  for (const method of ['PUT', 'DELETE'] as const) app.route({ method, url: prefix + '/templates/:scope/:id', handler: async (request, reply) => {
    const { actor, scope } = await policyScope(request, true);
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const version = /^"([1-9]\d{0,8})"$/.exec(request.headers['if-match'] ?? '');
    if (!version) throw new ApiError(409, 'TEMPLATE_CHANGED', 'Reload this template before making changes.');
    const revision = Number(version[1]);
    const template = method === 'PUT' ? templateInput.parse(request.body) : null;
    await transaction(async (db) => {
      const result = template ? await db.query(`UPDATE message_templates SET sealed_template=$4,revision=revision+1,updated_at=now()
        WHERE id=$1 AND scope=$2 AND revision=$3`, [id, scope, revision, seal(template, templateContext(id, scope))])
        : await db.query('DELETE FROM message_templates WHERE id=$1 AND scope=$2 AND revision=$3', [id, scope, revision]);
      if (!result.rowCount) throw new ApiError(409, 'TEMPLATE_CHANGED', 'This template changed or has been removed.');
      await audit(db, actor.accountId, template ? 'template.update' : 'template.remove', id, request.id, 'success', { scope, revision });
    });
    return template ? { data: { id, scope, revision: revision + 1, ...template } } : reply.code(204).send();
  } });

  app.get(prefix + '/mail-queue', async (request) => {
    const actor = await requireAdmin(request);
    const input = queueQuery.parse(request.query);
    if (!security(actor) && (!input.domain || !permits(actor, input.domain, 'mail_operator'))) forbidden();
    const filter = input.q ? { text: input.q } : input.domain ? { from: '@' + input.domain } : undefined;
    const query = await managementCall<{ ids: string[]; total?: number }>('QueuedMessage/query', {
      filter, sort: [{ property: 'due', isAscending: input.sort === 'oldest' }],
      position: input.position, limit: 50, calculateTotal: security(actor),
    });
    if (!query.ids.length) return { data: { messages: [], total: query.total ?? null } };
    const result = await managementCall<{ list: QueueItem[] }>('QueuedMessage/get', { ids: query.ids, properties: queueFields });
    return { data: { messages: result.list.filter((item) => permits(actor, domainOf(item.returnPath), 'mail_operator')), total: query.total ?? null } };
  });

  app.get(prefix + '/mail-queue/:id', async (request, reply) => {
    const actor = await requireAdmin(request);
    const { id } = z.object({ id: identifier }).parse(request.params);
    const item = await queue(id);
    if (!permits(actor, domainOf(item.returnPath), 'mail_operator')) {
      throw new ApiError(404, 'QUEUE_ITEM_NOT_FOUND', 'The queue entry is unavailable.');
    }
    return reply.header('etag', etag(item)).send({ data: item });
  });

  app.post(prefix + '/mail-queue/:id/retry', (request) => changeQueue(request, 'retry'));
  app.post(prefix + '/mail-queue/:id/reschedule', (request) => changeQueue(request, 'reschedule'));
  app.post(prefix + '/mail-queue/:id/cancel', (request) => changeQueue(request, 'cancel'));
  app.post(prefix + '/mail-queue/:id/recipients/:recipient/retry', (request) => changeQueue(request, 'retry', true));
  app.post(prefix + '/mail-queue/:id/recipients/:recipient/cancel', (request) => changeQueue(request, 'cancel', true));

  for (const operation of ['pause', 'resume'] as const) {
    app.post(prefix + '/mail-queue/' + operation, async (request) => {
      const actor = await requireAdmin(request, true);
      if (!security(actor)) forbidden();
      const { reason } = z.object({ reason: z.string().trim().min(3).max(500) }).parse(request.body);
      const result = await managementCall('Action/set', {
        create: { operation: { '@type': operation === 'pause' ? 'PauseMtaQueue' : 'ResumeMtaQueue' } },
      });
      changed(result, 'created', 'operation');
      await audit(pool, actor.accountId, 'queue.' + operation, 'mta', request.id, 'success', { reason });
      return { data: { status: 'confirmed' } };
    });
  }

  app.get(prefix + '/audit', async (request) => {
    const actor = await requireAdmin(request);
    if (!security(actor) && !actor.roles.some(({ role, domain }) => role === 'compliance_reviewer' && domain === '')) forbidden();
    return { data: (await pool.query('SELECT id,time,actor,action,target,request_id,outcome,metadata FROM audit_events ORDER BY id DESC LIMIT 200')).rows };
  });
}
