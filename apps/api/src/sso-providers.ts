import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ServerMetadata } from 'openid-client';
import { z } from 'zod';
import type { Session } from './auth.js';
import { discoverProvider, ssoCallback, type AuthMethod } from './sso-oidc.js';
import { ApiError, audit, pool, seal, transaction, unseal } from './system.js';

export const ssoId = z.string().regex(/^[a-z0-9][a-z0-9-]{1,47}$/);
const label = z.string().trim().min(1).max(60);
const secret = z.string().min(1).max(2048);
const logo = z.string().max(87_384).regex(/^[A-Za-z0-9+/]+={0,2}$/).nullable();
const path = '/api/v1/admin/sso';
const authMethod = z.enum(['none', 'client_secret_basic', 'client_secret_post']);
const createProvider = z.object({ id: ssoId, label, issuer: z.url().max(2048), clientId: z.string().trim().min(1).max(512),
  authMethod, clientSecret: secret.optional(), logo: logo.optional(), enabled: z.boolean() }).strict();
const updateProvider = z.object({ label, clientSecret: secret.optional(), logo: logo.optional(),
  enabled: z.boolean(), revision: z.number().int().positive() }).strict();

export type Provider = {
  id: string; label: string; issuer: string; client_id: string; auth_method: AuthMethod; sealed_secret: string | null;
  metadata: ServerMetadata; enabled: boolean; revision: number;
};
type DisplayProvider = Pick<Provider, 'id' | 'label'> & { has_logo: boolean };
type ListedProvider = Pick<Provider, 'id' | 'label' | 'issuer' | 'client_id' | 'auth_method' | 'enabled' | 'revision'> & { has_logo: boolean };

export async function publicSsoProviders() {
  const { rows } = await pool.query<DisplayProvider>('SELECT id,label,logo IS NOT NULL AS has_logo FROM sso_providers WHERE enabled ORDER BY lower(label),id');
  return rows.map((provider) => ({ id: provider.id, label: provider.label, hasLogo: provider.has_logo }));
}

export const providerSecret = (provider: Provider) =>
  provider.sealed_secret ? unseal<string>(provider.sealed_secret, 'sso-provider:' + provider.id) : '';

function serialize(provider: ListedProvider) {
  return { id: provider.id, label: provider.label, issuer: provider.issuer, clientId: provider.client_id,
    authMethod: provider.auth_method, enabled: provider.enabled, hasLogo: provider.has_logo, revision: provider.revision,
    callback: ssoCallback(provider.id).href };
}

function validateLogo(value: string | null | undefined) {
  if (!value) return null;
  const file = Buffer.from(value, 'base64');
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (file.length < 33 || file.length > 64 * 1024 || !file.subarray(0, 8).equals(signature)
    || file.readUInt32BE(8) !== 13 || file.toString('ascii', 12, 16) !== 'IHDR'
    || [file.readUInt32BE(16), file.readUInt32BE(20)].some((size) => size < 1 || size > 256)) {
    throw new ApiError(422, 'SSO_LOGO_INVALID', 'Choose a PNG up to 256 × 256 pixels and 64 KiB.');
  }
  return file;
}

async function metadataFor(issuer: string, id: string, method: AuthMethod) {
  try {
    return await discoverProvider(issuer, id, method);
  } catch {
    throw new ApiError(422, 'SSO_DISCOVERY_FAILED', 'Check the issuer URL, its OpenID discovery document, and the selected client authentication method.');
  }
}

export function registerSsoProviders(app: FastifyInstance, requireOwner: (request: FastifyRequest, mutate?: boolean) => Promise<Session>) {
  app.get(path, async (request) => {
    await requireOwner(request);
    const { rows } = await pool.query<ListedProvider>('SELECT id,label,issuer,client_id,auth_method,enabled,revision,logo IS NOT NULL AS has_logo FROM sso_providers ORDER BY lower(label),id');
    return { data: rows.map(serialize) };
  });

  app.post(path, { config: { rateLimit: { max: 15, timeWindow: '1 minute' } } }, async (request, reply) => {
    const actor = await requireOwner(request, true);
    const input = createProvider.parse(request.body);
    if ((input.authMethod === 'none') === Boolean(input.clientSecret)) {
      throw new ApiError(422, 'SSO_CLIENT_SECRET', 'Choose a client authentication method that matches the supplied secret.');
    }
    const artwork = validateLogo(input.logo);
    const metadata = await metadataFor(input.issuer, input.clientId, input.authMethod);
    const provider = await transaction(async (db) => {
      await db.query('SELECT pg_advisory_xact_lock(37568,1)');
      const count = await db.query<{ count: number }>('SELECT count(*)::int AS count FROM sso_providers');
      if (count.rows[0].count >= 12) throw new ApiError(409, 'SSO_PROVIDER_LIMIT', 'This installation can configure up to 12 providers.');
      const { rows: [stored] } = await db.query<ListedProvider>(
        'INSERT INTO sso_providers(id,label,issuer,client_id,auth_method,sealed_secret,metadata,enabled,logo) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) '
        + 'ON CONFLICT DO NOTHING RETURNING id,label,issuer,client_id,auth_method,enabled,revision,logo IS NOT NULL AS has_logo',
        [input.id, input.label, input.issuer, input.clientId, input.authMethod,
          input.clientSecret ? seal(input.clientSecret, 'sso-provider:' + input.id) : null, JSON.stringify(metadata), input.enabled, artwork]);
      if (!stored) throw new ApiError(409, 'SSO_PROVIDER_EXISTS', 'This provider ID or issuer and client combination is already configured.');
      await audit(db, actor.accountId, 'sso.provider.create', input.id, request.id, 'success', { enabled: input.enabled });
      return serialize(stored);
    });
    return reply.code(201).send({ data: provider });
  });

  app.put(path + '/:id', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (request) => {
    const actor = await requireOwner(request, true);
    const { id } = z.object({ id: ssoId }).parse(request.params);
    const input = updateProvider.parse(request.body);
    const artwork = validateLogo(input.logo);
    const { rows: [current] } = await pool.query<Provider>('SELECT * FROM sso_providers WHERE id=$1', [id]);
    if (!current || current.revision !== input.revision) throw new ApiError(409, 'SSO_PROVIDER_CHANGED', 'Reload the provider before saving.');
    if (input.clientSecret && current.auth_method === 'none') throw new ApiError(422, 'SSO_CLIENT_SECRET', 'This public client has no secret.');
    const securityChanged = current.enabled !== input.enabled || Boolean(input.clientSecret);
    const metadata = input.enabled && securityChanged ? await metadataFor(current.issuer, current.client_id, current.auth_method) : current.metadata;
    return transaction(async (db) => {
      const { rows: [provider] } = await db.query<ListedProvider>(
        'UPDATE sso_providers SET label=$3,enabled=$4,metadata=$5,sealed_secret=COALESCE($6,sealed_secret),'
        + 'logo=CASE WHEN $7::boolean THEN $8 ELSE logo END,revision=revision+1 WHERE id=$1 AND revision=$2 '
        + 'RETURNING id,label,issuer,client_id,auth_method,enabled,revision,logo IS NOT NULL AS has_logo',
        [id, input.revision, input.label, input.enabled, JSON.stringify(metadata),
          input.clientSecret ? seal(input.clientSecret, 'sso-provider:' + id) : null, input.logo !== undefined, artwork]);
      if (!provider) throw new ApiError(409, 'SSO_PROVIDER_CHANGED', 'Reload the provider before saving.');
      if (securityChanged) await db.query('DELETE FROM oauth_sessions WHERE sso_link_id IN (SELECT id FROM sso_links WHERE provider_id=$1)', [id]);
      await audit(db, actor.accountId, 'sso.provider.update', id, request.id, 'success', { enabled: input.enabled, secretRotated: Boolean(input.clientSecret) });
      return { data: serialize(provider) };
    });
  });

  app.delete(path + '/:id', async (request, reply) => {
    const actor = await requireOwner(request, true);
    const { id } = z.object({ id: ssoId }).parse(request.params);
    const { revision } = z.object({ revision: z.number().int().positive() }).strict().parse(request.body);
    await transaction(async (db) => {
      const deleted = await db.query('DELETE FROM sso_providers WHERE id=$1 AND revision=$2', [id, revision]);
      if (!deleted.rowCount) throw new ApiError(409, 'SSO_PROVIDER_CHANGED', 'Reload the provider before removing it.');
      await audit(db, actor.accountId, 'sso.provider.remove', id, request.id);
    });
    return reply.code(204).send();
  });

  app.get('/api/v1/auth/sso/logo/:id', async (request, reply) => {
    const { id } = z.object({ id: ssoId }).parse(request.params);
    const { rows: [provider] } = await pool.query<{ logo: Buffer }>('SELECT logo FROM sso_providers WHERE id=$1 AND enabled AND logo IS NOT NULL', [id]);
    if (!provider) return reply.code(404).send();
    return reply.type('image/png').send(provider.logo);
  });
}
