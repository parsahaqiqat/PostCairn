import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { loadSession, session } from './auth.js';
import { permission, permissions, type Permission } from './mcp-tools.js';
import { ApiError, audit, deployment, pool, randomToken, sha, transaction } from './system.js';

export const mcpApi = '/api/v1/mcp';
export const protectedMetadata = '/.well-known/oauth-protected-resource/mcp';
const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const scope = 'mailbox';
const limited = { config: { rateLimit: { max: 24, timeWindow: '1 minute' } } };
export const mcpEnabled = process.env.POSTCAIRN_MCP_ENABLED !== 'false';
const resource = () => deployment().origin + '/mcp';
const flowMissing = () => new ApiError(404, 'MCP_REQUEST_EXPIRED', 'This connection request expired. Start again in your MCP client.');
const verifier = z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/);

const redirectUri = z.string().max(2048).refine((value) => {
  if (/[\u0000-\u0020\u007f\\]/u.test(value) || value.includes('#')) return false;
  try {
    const url = new URL(value);
    return !url.username && !url.password && (url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
      && !['code', 'state', 'error', 'iss'].some((key) => url.searchParams.has(key));
  } catch { return false; }
});

type Flow = { client_id: string; label: string; redirect_uri: string; challenge: string; state: string };
export type Grant = { id: string; session_id: string; scopes: Permission[] };

export function challengeHeader(error?: string) {
  return 'Bearer resource_metadata="' + deployment().origin + protectedMetadata + '", scope="' + scope + '"' +
    (error ? ', error="' + error + '"' : '');
}

export async function activeGrant(authorization: string | undefined) {
  const match = authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/i);
  if (!match) return;
  const { rows: [grant] } = await pool.query<Grant>(
    'SELECT id,session_id,scopes FROM mcp_grants WHERE token_hash=$1 AND expires_at>now()', [sha(match[1])]);
  if (!grant) return;
  try {
    const user = await loadSession(grant.session_id);
    // Validate upstream authorization even for local-only tools such as contacts.
    const account = await user.mail.account();
    if (account.id !== user.accountId) return;
    return { grant, user };
  } catch (error) {
    if (error instanceof Error && 'status' in error && [401, 403].includes(Number(error.status))) return;
    throw error;
  }
}

const flowQuery = ' FROM mcp_flows f JOIN mcp_clients c ON c.id=f.client_id WHERE f.id_hash=$1 AND f.expires_at>now()';

export function registerMcpAuth(app: FastifyInstance) {
  app.get(mcpApi + '/status', async (request) => {
    await session(request);
    return { data: { enabled: mcpEnabled, permissions } };
  });
  if (!mcpEnabled) return;

  app.get(protectedMetadata, async () =>
    ({ resource: resource(), authorization_servers: [deployment().origin], scopes_supported: [scope], bearer_methods_supported: ['header'] }));
  app.get('/.well-known/oauth-authorization-server', async () => {
    const origin = deployment().origin;
    return { issuer: origin, authorization_endpoint: origin + mcpApi + '/authorize', token_endpoint: origin + mcpApi + '/token',
      registration_endpoint: origin + mcpApi + '/register', scopes_supported: [scope], response_types_supported: ['code'],
      grant_types_supported: ['authorization_code'], code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'], authorization_response_iss_parameter_supported: true };
  });

  app.post(mcpApi + '/register', limited, async (request, reply) => {
    const parsed = z.object({ client_name: z.string().trim().min(1).max(120)
      .refine((value) => !/[\p{Cc}\p{Cf}]/u.test(value)).default('MCP client'), redirect_uris: z.array(redirectUri).min(1).max(5),
      token_endpoint_auth_method: z.literal('none').default('none'),
      response_types: z.tuple([z.literal('code')]).default(['code']),
      grant_types: z.array(z.enum(['authorization_code', 'refresh_token'])).min(1).max(2).optional(),
    }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_client_metadata' });
    const values = parsed.data;
    const id = randomUUID();
    const saved = await transaction(async (db) => {
      await db.query('SELECT pg_advisory_xact_lock(20493)');
      return db.query('INSERT INTO mcp_clients (id,label,redirects) SELECT $1,$2,$3 WHERE (SELECT count(*) FROM mcp_clients)<10000',
        [id, values.client_name, values.redirect_uris]);
    });
    if (!saved.rowCount) return reply.code(429).send({ error: 'temporarily_unavailable' });
    return reply.code(201).send({ client_id: id, client_name: values.client_name, redirect_uris: values.redirect_uris,
      token_endpoint_auth_method: 'none', response_types: ['code'], grant_types: ['authorization_code'] });
  });

  app.get(mcpApi + '/authorize', limited, async (request, reply) => {
    const input = z.object({ client_id: z.uuid(), redirect_uri: redirectUri, response_type: z.literal('code'),
      code_challenge: token, code_challenge_method: z.literal('S256'), state: z.string().min(1).max(1024),
      scope: z.literal(scope).optional(), resource: z.literal(resource()).optional(),
    }).parse(request.query);
    const registered = await pool.query('SELECT 1 FROM mcp_clients WHERE id=$1 AND $2=ANY(redirects)', [input.client_id, input.redirect_uri]);
    if (!registered.rowCount) throw new ApiError(400, 'INVALID_MCP_CLIENT', 'The client and redirect address must match its registration.');
    const flow = randomToken();
    await transaction(async (db) => {
      await db.query('DELETE FROM mcp_flows WHERE expires_at<=now()');
      await db.query(`INSERT INTO mcp_flows (id_hash,client_id,redirect_uri,challenge,state,expires_at)
        VALUES ($1,$2,$3,$4,$5,now()+interval '15 minutes')`, [sha(flow), input.client_id, input.redirect_uri, input.code_challenge, input.state]);
    });
    return reply.redirect('/settings?mcp=' + flow, 303);
  });

  app.get(mcpApi + '/consent/:flow', async (request) => {
    const user = await session(request);
    const { flow } = z.object({ flow: token }).parse(request.params);
    const { rows: [record] } = await pool.query<Flow>('SELECT c.label,f.redirect_uri' + flowQuery, [sha(flow)]);
    if (!record) throw flowMissing();
    return { data: { name: record.label, redirect: record.redirect_uri, username: user.username } };
  });

  app.post(mcpApi + '/consent/:flow', limited, async (request) => {
    const user = await session(request, true);
    const { flow } = z.object({ flow: token }).parse(request.params);
    const decision = z.discriminatedUnion('allow', [z.strictObject({ allow: z.literal(false) }),
      z.strictObject({ allow: z.literal(true), scopes: z.array(permission).min(1).max(Object.keys(permissions).length),
        minutes: z.union([z.literal(30), z.literal(120), z.literal(720)]) })]).parse(request.body);
    return transaction(async (db) => {
      const { rows: [record] } = await db.query<Flow>(
        'SELECT f.client_id,c.label,f.redirect_uri,f.challenge,f.state' + flowQuery + ' FOR UPDATE OF f', [sha(flow)]);
      if (!record) throw flowMissing();
      await db.query('DELETE FROM mcp_flows WHERE id_hash=$1', [sha(flow)]);
      const destination = new URL(record.redirect_uri);
      destination.searchParams.set('state', record.state);
      destination.searchParams.set('iss', deployment().origin);
      if (!decision.allow) {
        destination.searchParams.set('error', 'access_denied');
      } else {
        const id = randomUUID();
        const code = randomToken();
        await db.query(`INSERT INTO mcp_grants (id,session_id,client_id,scopes,code_hash,code_expires_at,redirect_uri,challenge,expires_at)
          SELECT $1,id_hash,$3,$4,$5,now()+interval '3 minutes',$6,$7,LEAST(absolute_expires_at,now()+make_interval(mins => $8))
          FROM oauth_sessions WHERE id_hash=$2`, [id, user.id, record.client_id, [...new Set(decision.scopes)], sha(code),
          record.redirect_uri, record.challenge, decision.minutes]);
        await audit(db, user.accountId, 'mcp.grant.create', id, request.id, 'success', { scopes: decision.scopes });
        destination.searchParams.set('code', code);
      }
      return { data: { redirect: destination.href } };
    });
  });

  app.post(mcpApi + '/token', { ...limited, bodyLimit: 8192 }, async (request, reply) => {
    const input = z.object({ grant_type: z.literal('authorization_code'), code: token,
      client_id: z.uuid(), redirect_uri: redirectUri, code_verifier: verifier,
      resource: z.literal(resource()).optional(),
    }).safeParse(request.body);
    if (!input.success) return reply.code(400).send({ error: 'invalid_request' });
    const values = input.data;
    const access = randomToken();
    const pkce = Buffer.from(sha(values.code_verifier), 'hex').toString('base64url');
    const { rows: [grant] } = await pool.query<{ seconds: number }>(`UPDATE mcp_grants g SET code_hash=NULL,token_hash=$5
      FROM oauth_sessions s WHERE g.session_id=s.id_hash AND g.code_hash=$1 AND g.client_id=$2 AND g.redirect_uri=$3
      AND g.challenge=$4 AND g.code_expires_at>now() AND g.expires_at>now() AND s.idle_expires_at>now()
      RETURNING floor(extract(epoch FROM (g.expires_at-now())))::int AS seconds`,
    [sha(values.code), values.client_id, values.redirect_uri, pkce, sha(access)]);
    if (!grant) return reply.code(400).send({ error: 'invalid_grant' });
    return { access_token: access, token_type: 'Bearer', expires_in: grant.seconds, scope };
  });

  app.get(mcpApi + '/grants', async (request) => {
    const { accountId } = await session(request);
    const { rows } = await pool.query(`SELECT g.id,c.label,g.scopes,g.expires_at AS "expiresAt"
      FROM mcp_grants g JOIN mcp_clients c ON c.id=g.client_id JOIN oauth_sessions s ON s.id_hash=g.session_id
      WHERE s.account_id=$1 AND g.expires_at>now() AND s.idle_expires_at>now() ORDER BY g.created_at DESC LIMIT 100`, [accountId]);
    return { data: rows };
  });

  app.route({ method: ['PATCH', 'DELETE'], url: mcpApi + '/grants/:id', handler: async (request, reply) => {
    const user = await session(request, true);
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const revoke = request.method === 'DELETE';
    const input = revoke ? null : z.strictObject({ scopes: z.array(permission).min(1).max(Object.keys(permissions).length) }).parse(request.body);
    await transaction(async (db) => {
      const condition = 'g.id=$1 AND EXISTS (SELECT 1 FROM oauth_sessions s WHERE g.session_id=s.id_hash AND s.account_id=$2)';
      const result = revoke ? await db.query('DELETE FROM mcp_grants g WHERE ' + condition, [id, user.accountId])
        : await db.query('UPDATE mcp_grants g SET scopes=$3 WHERE ' + condition, [id, user.accountId, [...new Set(input!.scopes)]]);
      if (!result.rowCount) throw new ApiError(404, 'MCP_GRANT_NOT_FOUND', 'This connection is unavailable.');
      await audit(db, user.accountId, revoke ? 'mcp.grant.revoke' : 'mcp.grant.update', id, request.id, 'success', input ?? {});
    });
    return reply.code(204).send();
  } });
}
