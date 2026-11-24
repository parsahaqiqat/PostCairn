import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { accountPassword, finishTemporaryPassword, passwordRequirement } from './passwords.js';
import { mailClient } from '../../../packages/jmap/client.mjs';
import { ApiError, audit, deployment, equal, hmac, mailBase, pool, randomToken, seal, secret, sha, transaction, unseal } from './system.js';

const path = '/api/v1/auth';
const sessionName = '__Host-pc-session';
const flowName = '__Host-pc-flow';
const appearance = z.enum(['system', 'light', 'dark', 'contrast']).optional();
const invalidSession = () => new ApiError(401, 'SIGN_IN_REQUIRED', 'Sign in to continue.');
const tokenShape = z.object({ access_token: z.string().min(1), refresh_token: z.string().optional(),
  expires_in: z.number().int().positive(), token_type: z.string().transform((value) => value.toLowerCase()).pipe(z.literal('bearer')) });
type Tokens = z.infer<typeof tokenShape>;
type SessionRow = { account_id: string; username: string; sealed_tokens: string; token_expires_at: Date };

function cookie(request: FastifyRequest, name: string) {
  const item = request.headers.cookie?.split(';').map((part) => part.trim()).find((part) => part.startsWith(name + '='));
  const value = item?.slice(name.length + 1);
  return value && /^[\w-]{43}$/.test(value) ? value : undefined;
}

function cookieHeader(name: string, value: string, age: number) {
  return `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${age}`;
}

async function exchange(input: Record<string, string>) {
  const response = await fetch(new URL('/auth/token', mailBase()), {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({ client_id: deployment().clientId, ...input }),
  });
  if (!response.ok) { await response.body?.cancel(); throw invalidSession(); }
  return tokenShape.parse(await response.json());
}

export async function session(request: FastifyRequest, mutate = false, allowPasswordChange = false) {
  const browser = cookie(request, sessionName);
  if (!browser) throw invalidSession();
  const id = sha(browser);
  const csrf = hmac(secret('app/session'), browser);
  if (mutate && (request.headers.origin !== deployment().origin
    || typeof request.headers['x-postcairn-csrf'] !== 'string'
    || !equal(request.headers['x-postcairn-csrf'], csrf))) {
    throw new ApiError(403, 'CSRF_REJECTED', 'This request does not match your current session.');
  }
  const row = await transaction(async (client) => {
    const { rows } = await client.query<SessionRow>(
      'SELECT account_id,username,sealed_tokens,token_expires_at FROM oauth_sessions WHERE id_hash=$1 AND absolute_expires_at>now() AND idle_expires_at>now() FOR UPDATE',
      [id],
    );
    const current = rows[0];
    if (!current) throw invalidSession();
    const required = await passwordRequirement(client, current.account_id);
    if (required && !allowPasswordChange) {
      throw new ApiError(403, 'PASSWORD_CHANGE_REQUIRED', 'Change the temporary password before opening your mailbox.');
    }
    let tokens = unseal<Tokens>(current.sealed_tokens, id);
    if (!required && current.token_expires_at.getTime() < Date.now() + 30000) {
      if (!tokens.refresh_token) throw invalidSession();
      const refreshed = await exchange({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token });
      tokens = { ...refreshed, refresh_token: refreshed.refresh_token ?? tokens.refresh_token };
      await client.query('UPDATE oauth_sessions SET sealed_tokens=$2,token_expires_at=$3 WHERE id_hash=$1',
        [id, seal(tokens, id), new Date(Date.now() + tokens.expires_in * 1000)]);
    }
    await client.query("UPDATE oauth_sessions SET idle_expires_at=now()+interval '30 minutes' WHERE id_hash=$1", [id]);
    const roles = (await client.query<{ role: string; domain: string }>(
      'SELECT role,domain FROM app_roles WHERE account_id=$1', [current.account_id])).rows;
    return { accountId: current.account_id, username: current.username, roles, tokens, passwordChange: required?.phase ?? null };
  });
  return { ...row, id, csrf, mail: mailClient(mailBase(), `Bearer ${row.tokens.access_token}`) };
}

export type Session = Awaited<ReturnType<typeof session>>;

export function registerAuth(app: FastifyInstance) {
  app.get(path + '/ui', async () => {
    const { origin, clientId, mailOrigin } = deployment();
    return { data: { origin, clientId, mailOrigin } };
  });

  app.get(path + '/login', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request, reply) => {
    const settings = deployment();
    const state = randomToken();
    const browser = randomToken();
    const verifier = randomToken();
    await pool.query("DELETE FROM oauth_flows WHERE expires_at<=now()");
    await pool.query("INSERT INTO oauth_flows VALUES ($1,$2,$3,now()+interval '8 minutes')", [sha(state), sha(browser), verifier]);
    const url = new URL('/login', settings.mailOrigin);
    url.search = new URLSearchParams({
      response_type: 'code', client_id: settings.clientId, redirect_uri: settings.origin + path + '/callback',
      scope: 'urn:ietf:params:oauth:scope:mail', state, code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    }).toString();
    const { theme } = z.object({ theme: appearance }).catch({}).parse(request.query);
    if (theme) url.hash = theme;
    reply.header('set-cookie', cookieHeader(flowName, browser, 480)).redirect(url.href, 303);
  });

  app.get(path + '/callback', { config: { rateLimit: { max: 45, timeWindow: '1 minute' } } }, async (request, reply) => {
    const parsed = z.object({
      state: z.string().regex(/^[\w-]{43}$/), code: z.string().min(1).max(4096), iss: z.string().max(2048).optional(),
      theme: appearance.catch(undefined),
    }).safeParse(request.query);
    const retry = () => {
      if (request.headers.accept?.includes('text/html')) return reply.redirect('/?sign-in=retry', 303);
      throw invalidSession();
    };
    if (!parsed.success) {
      if (request.headers.accept?.includes('text/html')) return retry();
      throw parsed.error;
    }
    const { state, code, iss, theme } = parsed.data;
    const settings = deployment();
    const browser = cookie(request, flowName);
    if (!browser || (iss !== undefined && iss.replace(/\/$/, '') !== settings.mailOrigin)) return retry();
    const { rows } = await pool.query<{ verifier: string }>(
      'DELETE FROM oauth_flows WHERE state_hash=$1 AND browser_hash=$2 AND expires_at>now() RETURNING verifier', [sha(state), sha(browser)]);
    if (!rows[0]) return retry();
    const tokens = await exchange({
      grant_type: 'authorization_code', code, code_verifier: rows[0].verifier, redirect_uri: settings.origin + path + '/callback',
    }).catch((error) => {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    });
    if (!tokens) return retry();
    const account = await mailClient(mailBase(), `Bearer ${tokens.access_token}`).account();
    const opaque = randomToken();
    const id = sha(opaque);
    await transaction(async (client) => {
      const previous = cookie(request, sessionName);
      if (previous) await client.query('DELETE FROM oauth_sessions WHERE id_hash=$1', [sha(previous)]);
      await client.query("DELETE FROM oauth_sessions WHERE absolute_expires_at<=now() OR idle_expires_at<=now()");
      await client.query(
        "INSERT INTO oauth_sessions VALUES ($1,$2,$3,$4,$5,now()+interval '12 hours',now()+interval '30 minutes')",
        [id, account.id, account.username, seal(tokens, id), new Date(Date.now() + tokens.expires_in * 1000)],
      );
      await audit(client, account.id, 'signin', account.id, request.id);
    });
    reply.header('set-cookie', [cookieHeader(flowName, '', 0), cookieHeader(sessionName, opaque, 43200)]).redirect(theme ? `/#appearance=${theme}` : '/', 303);
  });

  app.post(path + '/logout', async (request, reply) => {
    const user = await session(request, true, true);
    await pool.query('DELETE FROM oauth_sessions WHERE id_hash=$1', [user.id]);
    const response = await fetch(new URL('/auth/revoke', mailBase()), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(3000),
      body: new URLSearchParams({ client_id: deployment().clientId, token: user.tokens.refresh_token ?? user.tokens.access_token }),
    }).catch(() => undefined);
    await response?.body?.cancel();
    reply.header('set-cookie', cookieHeader(sessionName, '', 0)).code(204).send();
  });

  app.get('/api/v1/session', async (request) => {
    const user = await session(request, false, true);
    const setupAvailable = user.username === `owner@${deployment().domain}`
      && !(await pool.query('SELECT 1 FROM enrollment')).rowCount;
    return { data: { accountId: user.accountId, username: user.username, csrf: user.csrf, roles: user.passwordChange ? [] : user.roles, setupAvailable, passwordChange: user.passwordChange } };
  });

  app.post(path + '/password', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request, reply) => {
    const user = await session(request, true, true);
    const { temporaryPassword, password } = z.object({ temporaryPassword: accountPassword, password: accountPassword }).strict().parse(request.body);
    await finishTemporaryPassword(user.accountId, temporaryPassword, password, request.id);
    return reply.header('set-cookie', cookieHeader(sessionName, '', 0)).code(204).send();
  });

  app.post('/api/v1/setup', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await session(request, true);
    const { token } = z.object({ token: z.string().length(43) }).parse(request.body);
    if (user.username !== `owner@${deployment().domain}` || !equal(token, secret('app/enrollment'))) {
      throw new ApiError(403, 'ENROLLMENT_DENIED', 'The owner credentials and enrollment code must match this installation.');
    }
    await transaction(async (client) => {
      const result = await client.query('INSERT INTO enrollment DEFAULT VALUES ON CONFLICT DO NOTHING');
      if (!result.rowCount) throw new ApiError(409, 'OWNER_ENROLLED', 'The owner is already enrolled.');
      await client.query("INSERT INTO app_roles(account_id,role) VALUES($1,'owner')", [user.accountId]);
      await audit(client, user.accountId, 'owner.enroll', user.accountId, request.id);
    });
    return reply.code(204).send();
  });
}
