import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import type { PoolClient } from 'pg';
import * as oidc from 'openid-client';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { accountPassword, finishTemporaryPassword, passwordRequirement } from './passwords.js';
import { MailError, mailClient } from '../../../packages/jmap/client.mjs';
import { ApiError, audit, deployment, equal, hmac, mailBase, pool, randomToken, seal, secret, sha, transaction, unseal } from './system.js';
import { log } from './log.js';

import { providerClient, ssoCallback } from './sso-oidc.js';
import { providerSecret, publicSsoProviders, ssoId, type Provider } from './sso-providers.js';

const path = '/api/v1/auth';
const sessionName = 'session';
const ssoPendingName = 'sso-link';
const appearance = z.enum(['system', 'light', 'dark', 'contrast']).optional();
const stateToken = z.string().regex(/^[\w-]{43}$/);
const invalidSession = () => new ApiError(401, 'SIGN_IN_REQUIRED', 'Sign in to continue.');
const authUnavailable = () => new ApiError(503, 'AUTH_UNAVAILABLE', 'Sign-in is temporarily unavailable. Try again in a moment.');
const tokenShape = z.object({ access_token: z.string().min(1), refresh_token: z.string().optional(),
  expires_in: z.number().int().positive(), token_type: z.string().transform((value) => value.toLowerCase()).pipe(z.literal('bearer')) });
type Tokens = z.infer<typeof tokenShape>;
type Grant = { sealed_tokens: string; token_expires_at: Date };
type SessionRow = { account_id: string; username: string; sealed_tokens: string | null; token_expires_at: Date; sso_link_id: string | null };
type Link = Grant & { id: string; account_id: string; username: string };
type Pending = { provider_id: string; revision: number; subject_hash: string };
type SsoFlow = { revision: number; nonce: string; verifier: string; theme: string | null };

function cookieScope() {
  const settings = deployment();
  const origin = new URL(settings.origin);
  // WebKit versions can reject Secure cookies over HTTP. Local mode binds to the loopback interface.
  if (settings.mode === 'local' && origin.protocol === 'http:' && origin.hostname === '127.0.0.1') {
    return { prefix: 'pc-local-' + (origin.port || '80') + '-', secure: '' };
  }
  return { prefix: '__Host-pc-', secure: 'Secure; ' };
}

const flowName = (state: string, kind = 'flow') => kind + '-' + state.slice(0, 16);

function cookie(request: FastifyRequest, name: string) {
  const key = cookieScope().prefix + name + '=';
  const item = request.headers.cookie?.split(';').map((part) => part.trim()).find((part) => part.startsWith(key));
  const value = item?.slice(key.length);
  return value && /^[\w-]{43}$/.test(value) ? value : undefined;
}

function cookieHeader(name: string, value: string, age: number) {
  const { prefix, secure } = cookieScope();
  return `${prefix}${name}=${value}; Path=/; ${secure}HttpOnly; SameSite=Lax; Max-Age=${age}`;
}

async function exchange(input: Record<string, string>) {
  const response = await fetch(new URL('/auth/token', mailBase()), {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({ client_id: deployment().clientId, ...input }),
  }).catch(() => { throw authUnavailable(); });
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}));
    if ((response.status === 400 || response.status === 401) && ['invalid_grant', 'expired_token'].includes(problem?.error)) {
      throw invalidSession();
    }
    throw authUnavailable();
  }
  const tokens = tokenShape.safeParse(await response.json().catch(() => undefined));
  if (!tokens.success) throw authUnavailable();
  return tokens.data;
}


async function liveTokens(grant: Grant, context: string, refresh: boolean, save: (next: Tokens) => Promise<unknown>) {
  const tokens = unseal<Tokens>(grant.sealed_tokens, context);
  if (!refresh || grant.token_expires_at.getTime() >= Date.now() + 30000) return tokens;
  if (!tokens.refresh_token) throw invalidSession();
  const refreshed = await exchange({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token });
  const next = { ...refreshed, refresh_token: refreshed.refresh_token ?? tokens.refresh_token };
  await save(next);
  return next;
}

const expires = (tokens: Tokens) => new Date(Date.now() + tokens.expires_in * 1000);
const sessionLookup = 'SELECT account_id,username,sealed_tokens,token_expires_at,sso_link_id FROM oauth_sessions '
  + 'WHERE id_hash=$1 AND absolute_expires_at>now() AND idle_expires_at>now()';
const linkContext = (id: string) => 'sso-mail-grant:' + id;
const linkedTokens = (db: PoolClient, link: Link, refresh = true) => liveTokens(link, linkContext(link.id), refresh,
  (next) => db.query('UPDATE sso_links SET sealed_tokens=$2,token_expires_at=$3 WHERE id=$1',
    [link.id, seal(next, linkContext(link.id)), expires(next)]));

async function createSession(db: PoolClient, request: FastifyRequest, account: { id: string; username: string },
  tokens: Tokens, ssoLinkId?: string) {
  const opaque = randomToken();
  const id = sha(opaque);
  const previous = cookie(request, sessionName);
  if (previous) await db.query('DELETE FROM oauth_sessions WHERE id_hash=$1', [sha(previous)]);
  await db.query('DELETE FROM oauth_sessions WHERE absolute_expires_at<=now() OR idle_expires_at<=now()');
  await db.query("INSERT INTO oauth_sessions(id_hash,account_id,username,sealed_tokens,token_expires_at,absolute_expires_at,idle_expires_at,sso_link_id) "
    + "VALUES ($1,$2,$3,$4,$5,now()+interval '12 hours',now()+interval '30 minutes',$6)",
  [id, account.id, account.username, ssoLinkId ? null : seal(tokens, id), expires(tokens), ssoLinkId ?? null]);
  await audit(db, account.id, 'signin', account.id, request.id, 'success', ssoLinkId ? { method: 'sso' } : {});
  return cookieHeader(sessionName, opaque, 43200);
}

const destination = (theme?: string | null) => theme ? '/#appearance=' + encodeURIComponent(theme) : '/';
const linkConflict = () => new ApiError(409, 'SSO_LINK_CONFLICT', 'This sign-in is already linked to a different mailbox or identity.');
const pendingFromBrowser = (request: FastifyRequest) => {
  const browser = cookie(request, ssoPendingName);
  return browser ? sha(browser) : null;
};

async function linkAccount(db: PoolClient, pendingHash: string, account: { id: string; username: string }, tokens: Tokens, requestId: string) {
  const { rows: [pending] } = await db.query<Pending>(
    'DELETE FROM sso_pending WHERE token_hash=$1 AND expires_at>now() RETURNING provider_id,revision,subject_hash', [pendingHash]);
  if (!pending || !tokens.refresh_token || await passwordRequirement(db, account.id)) throw linkConflict();
  const provider = await db.query('SELECT 1 FROM sso_providers WHERE id=$1 AND revision=$2 AND enabled FOR SHARE',
    [pending.provider_id, pending.revision]);
  if (!provider.rowCount) throw linkConflict();

  // Serialize binding one mailbox and one identity, including the first insert.
  await db.query('SELECT pg_advisory_xact_lock(37569,hashtext($1))', [pending.provider_id]);
  const { rows: links } = await db.query<Link & { subject_hash: string }>(
    'SELECT * FROM sso_links WHERE provider_id=$1 AND (account_id=$2 OR subject_hash=$3) FOR UPDATE',
    [pending.provider_id, account.id, pending.subject_hash]);
  const existing = links[0];
  if (existing && (links.length !== 1 || existing.account_id !== account.id || existing.subject_hash !== pending.subject_hash)) throw linkConflict();
  const linkId = existing?.id ?? randomUUID();
  const sealed = seal(tokens, linkContext(linkId));
  if (existing) {
    await db.query('UPDATE sso_links SET username=$2,sealed_tokens=$3,token_expires_at=$4 WHERE id=$1',
      [linkId, account.username, sealed, expires(tokens)]);
  } else {
    await db.query('INSERT INTO sso_links(id,provider_id,subject_hash,account_id,username,sealed_tokens,token_expires_at) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [linkId, pending.provider_id, pending.subject_hash, account.id, account.username, sealed, expires(tokens)]);
  }
  await audit(db, account.id, 'sso.mailbox.link', pending.provider_id, requestId);
  return linkId;
}

async function revokeNativeToken(token?: string) {
  if (!token) return;
  const response = await fetch(new URL('/auth/revoke', mailBase()), {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(3000),
    body: new URLSearchParams({ client_id: deployment().clientId, token }),
  }).catch(() => undefined);
  await response?.body?.cancel();
}

const delegatedIdentity = Symbol('delegated mailbox identity');

export function mailboxRequest(user: Session) {
  // The injectable request carries a process-local symbol that HTTP clients cannot set.
  const delegated = { ...user, roles: [] };
  return class extends Readable {
    get [delegatedIdentity]() { return delegated; }
  };
}

export async function session(request: FastifyRequest, mutate = false, allowPasswordChange = false) {
  const delegated = (request.raw as { [delegatedIdentity]?: Session })[delegatedIdentity];
  if (delegated) return delegated;
  const browser = cookie(request, sessionName);
  if (!browser) throw invalidSession();
  const id = sha(browser);
  const csrf = hmac(secret('app/session'), browser);
  if (mutate && (request.headers.origin !== deployment().origin
    || typeof request.headers['x-postcairn-csrf'] !== 'string'
    || !equal(request.headers['x-postcairn-csrf'], csrf))) {
    throw new ApiError(403, 'CSRF_REJECTED', 'This request does not match your current session.');
  }
  return loadSession(id, csrf, allowPasswordChange);
}

export async function loadSession(id: string, csrf = '', allowPasswordChange = false) {
  const row = await transaction(async (client) => {
    const { rows: [current] } = await client.query<SessionRow>(sessionLookup, [id]);
    if (!current) throw invalidSession();
    const required = await passwordRequirement(client, current.account_id);
    if (required && !allowPasswordChange) {
      throw new ApiError(403, 'PASSWORD_CHANGE_REQUIRED', 'Change the temporary password before opening your mailbox.');
    }
    let tokens: Tokens;
    if (current.sso_link_id) {
      const { rows: [link] } = await client.query<Link>(
        'SELECT l.* FROM sso_links l JOIN sso_providers p ON p.id=l.provider_id AND p.enabled WHERE l.id=$1 AND l.account_id=$2 FOR UPDATE OF l',
        [current.sso_link_id, current.account_id]);
      if (!link) throw invalidSession();
      tokens = await linkedTokens(client, link, !required);
    } else {
      // Native refresh tokens rotate. Read the latest grant under lock only when it needs renewal.
      const native = !required && current.token_expires_at.getTime() < Date.now() + 30000
        ? (await client.query<SessionRow>(sessionLookup + ' FOR UPDATE', [id])).rows[0]
        : current;
      if (!native?.sealed_tokens) throw invalidSession();
      tokens = await liveTokens({ ...native, sealed_tokens: native.sealed_tokens }, id, !required, (next) =>
        client.query('UPDATE oauth_sessions SET sealed_tokens=$2,token_expires_at=$3 WHERE id_hash=$1',
          [id, seal(next, id), expires(next)]));
    }
    const active = await client.query("UPDATE oauth_sessions SET idle_expires_at=now()+interval '30 minutes' "
      + 'WHERE id_hash=$1 AND absolute_expires_at>now() AND idle_expires_at>now()', [id]);
    if (!active.rowCount) throw invalidSession();
    const roles = (await client.query<{ role: string; domain: string }>(
      'SELECT role,domain FROM app_roles WHERE account_id=$1', [current.account_id])).rows;
    return { accountId: current.account_id, username: current.username, roles, tokens, ssoLinkId: current.sso_link_id, passwordChange: required?.phase ?? null };
  });
  return { ...row, id, csrf, mail: mailClient(mailBase(), `Bearer ${row.tokens.access_token}`) };
}

export type Session = Awaited<ReturnType<typeof loadSession>>;

export function registerAuth(app: FastifyInstance) {
  app.get(path + '/ui', async () => {
    const { origin, clientId, mailOrigin } = deployment();
    return { data: { origin, clientId, mailOrigin, sso: await publicSsoProviders() } };
  });

  app.get(path + '/login', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request, reply) => {
    const settings = deployment();
    const state = randomToken();
    const browser = randomToken();
    const verifier = randomToken();
    await pool.query("DELETE FROM oauth_flows WHERE expires_at<=now()");
    const query = z.object({ theme: appearance, sso: z.literal('link').optional(), mcp: stateToken.optional() }).catch({}).parse(request.query);
    const pendingHash = query.sso === 'link' ? pendingFromBrowser(request) : null;
    if (query.sso === 'link' && (!pendingHash || !(await pool.query(
      'SELECT 1 FROM sso_pending WHERE token_hash=$1 AND expires_at>now()', [pendingHash])).rowCount)) {
      return reply.redirect('/?sso=problem', 303);
    }
    await pool.query("INSERT INTO oauth_flows(state_hash,browser_hash,verifier,expires_at,sso_pending_hash,mcp_flow) "
      + "VALUES ($1,$2,$3,now()+interval '8 minutes',$4,$5)", [sha(state), sha(browser), verifier, pendingHash, query.mcp ?? null]);
    const url = new URL('/login', settings.mailOrigin);
    url.search = new URLSearchParams({
      response_type: 'code', client_id: settings.clientId, redirect_uri: settings.origin + path + '/callback',
      scope: 'urn:ietf:params:oauth:scope:mail urn:stalwart:oauth:scope:security', state, code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    }).toString();
    if (pendingHash) url.hash = (query.theme ?? 'system') + '/link';
    else if (query.theme) url.hash = query.theme;
    return reply.header('set-cookie', cookieHeader(flowName(state), browser, 480)).redirect(url.href, 303);
  });

  app.get(path + '/callback', { config: { rateLimit: { max: 45, timeWindow: '1 minute' } } }, async (request, reply) => {
    const parsed = z.object({
      state: stateToken, code: z.string().min(1).max(4096), iss: z.string().max(2048).optional(),
      theme: appearance.catch(undefined),
    }).safeParse(request.query);
    const html = request.headers.accept?.includes('text/html');
    const retry = (reason: 'invalid_callback' | 'issuer_mismatch' | 'missing_cookie' | 'expired_flow' | 'expired_grant' | 'mail_unavailable', clear?: string) => {
      log(reason === 'mail_unavailable' ? 'warn' : 'info', 'auth.native.retry', { requestId: request.id, reason });
      if (html) {
        if (clear) reply.header('set-cookie', cookieHeader(clear, '', 0));
        const status = reason === 'mail_unavailable' ? 'unavailable' : reason === 'missing_cookie' ? 'cookies' : 'retry';
        return reply.redirect('/?sign-in=' + status, 303);
      }
      throw reason === 'mail_unavailable' ? authUnavailable() : invalidSession();
    };
    if (!parsed.success) {
      if (html) return retry('invalid_callback');
      throw parsed.error;
    }
    const { state, code, iss, theme } = parsed.data;
    const settings = deployment();
    if (iss !== undefined && iss.replace(/\/$/, '') !== settings.mailOrigin) return retry('issuer_mismatch');
    const name = flowName(state);
    const browser = cookie(request, name);
    if (!browser) return retry('missing_cookie');
    const { rows } = await pool.query<{ verifier: string; sso_pending_hash: string | null; mcp_flow: string | null }>(
      'DELETE FROM oauth_flows WHERE state_hash=$1 AND browser_hash=$2 AND expires_at>now() RETURNING verifier,sso_pending_hash,mcp_flow', [sha(state), sha(browser)]);
    if (!rows[0]) return retry('expired_flow', name);
    let tokens: Tokens;
    let account: { id: string; username: string };
    try {
      tokens = await exchange({
        grant_type: 'authorization_code', code, code_verifier: rows[0].verifier, redirect_uri: settings.origin + path + '/callback',
      });
      account = await mailClient(mailBase(), `Bearer ${tokens.access_token}`).account();
    } catch (error) {
      if (error instanceof ApiError || error instanceof MailError) {
        return retry(error.status === 401 ? 'expired_grant' : 'mail_unavailable', name);
      }
      throw error;
    }
    const pendingHash = rows[0].sso_pending_hash;
    try {
      if (pendingHash && pendingHash !== pendingFromBrowser(request)) throw linkConflict();
      const newSession = await transaction(async (db) => {
        const linkId = pendingHash ? await linkAccount(db, pendingHash, account, tokens, request.id) : undefined;
        return createSession(db, request, account, tokens, linkId);
      });
      const headers = [cookieHeader(name, '', 0), newSession];
      if (pendingHash) headers.push(cookieHeader(ssoPendingName, '', 0));
      const resume = rows[0].mcp_flow;
      const next = resume && !pendingHash ? '/settings?mcp=' + encodeURIComponent(resume) : destination(theme);
      return reply.header('set-cookie', headers).redirect(next, 303);
    } catch (error) {
      if (pendingHash) await revokeNativeToken(tokens.refresh_token ?? tokens.access_token);
      if (pendingHash && error instanceof ApiError && error.code === 'SSO_LINK_CONFLICT') {
        return reply.header('set-cookie', [cookieHeader(name, '', 0), cookieHeader(ssoPendingName, '', 0)]).redirect('/?sso=problem', 303);
      }
      throw error;
    }
  });

  registerSsoAuth(app);

  app.post(path + '/logout', async (request, reply) => {
    const user = await session(request, true, true);
    await pool.query('DELETE FROM oauth_sessions WHERE id_hash=$1', [user.id]);
    if (!user.ssoLinkId) await revokeNativeToken(user.tokens.refresh_token ?? user.tokens.access_token);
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

function registerSsoAuth(app: FastifyInstance) {
  const base = path + '/sso';
  const limit = { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } } as const;

  app.get(base + '/pending', async (request) => {
    const hash = pendingFromBrowser(request);
    const { rows } = await pool.query<{ label: string }>(
      'SELECT p.label FROM sso_pending s JOIN sso_providers p ON p.id=s.provider_id AND p.revision=s.revision AND p.enabled '
      + 'WHERE s.token_hash=$1 AND s.expires_at>now()', [hash]);
    return { data: rows[0] ?? null };
  });

  app.get(base + '/start/:id', limit, async (request, reply) => {
    const { id } = z.object({ id: ssoId }).parse(request.params);
    const { theme } = z.object({ theme: appearance }).catch({}).parse(request.query);
    const { rows: [provider] } = await pool.query<Provider>('SELECT * FROM sso_providers WHERE id=$1 AND enabled', [id]);
    if (!provider) return reply.redirect('/?sso=problem', 303);
    const state = randomToken();
    const nonce = randomToken();
    const verifier = randomToken();
    const browser = randomToken();
    const config = providerClient(provider.metadata, provider.issuer, provider.client_id, provider.auth_method, providerSecret(provider));
    const url = oidc.buildAuthorizationUrl(config, {
      redirect_uri: ssoCallback(id).href, scope: 'openid', state, nonce,
      code_challenge_method: 'S256', code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
    });
    await pool.query('DELETE FROM sso_flows WHERE expires_at<=now()');
    await pool.query('DELETE FROM sso_pending WHERE expires_at<=now()');
    await pool.query("INSERT INTO sso_flows VALUES ($1,$2,$3,$4,$5,$6,$7,now()+interval '8 minutes')",
      [sha(state), sha(browser), id, provider.revision, nonce, verifier, theme ?? null]);
    return reply.header('set-cookie', [cookieHeader(flowName(state, 'sso-flow'), browser, 480), cookieHeader(ssoPendingName, '', 0)])
      .redirect(url.href, 303);
  });

  app.get(base + '/callback/:id', limit, async (request, reply) => {
    const { id } = z.object({ id: ssoId }).parse(request.params);
    const state = z.object({ state: stateToken }).safeParse(request.query);
    if (!state.success) return reply.redirect('/?sso=problem', 303);
    const name = flowName(state.data.state, 'sso-flow');
    const browser = cookie(request, name);
    const clearFlow = cookieHeader(name, '', 0);
    const failed = () => reply.header('set-cookie', clearFlow).redirect('/?sso=problem', 303);
    if (!browser) return failed();
    const { rows: [flow] } = await pool.query<SsoFlow>(
      'DELETE FROM sso_flows WHERE state_hash=$1 AND browser_hash=$2 AND provider_id=$3 AND expires_at>now() '
      + 'RETURNING nonce,verifier,theme,revision', [sha(state.data.state), sha(browser), id]);
    if (!flow) return failed();
    const { rows: [provider] } = await pool.query<Provider>('SELECT * FROM sso_providers WHERE id=$1 AND enabled AND revision=$2', [id, flow.revision]);
    if (!provider) return failed();

    let subjectHash: string;
    try {
      const config = providerClient(provider.metadata, provider.issuer, provider.client_id, provider.auth_method, providerSecret(provider));
      const url = ssoCallback(id);
      url.search = request.url.split('?').slice(1).join('?');
      const tokens = await oidc.authorizationCodeGrant(config, url, {
        pkceCodeVerifier: flow.verifier, expectedState: state.data.state, expectedNonce: flow.nonce, idTokenExpected: true,
      });
      const subject = tokens.claims()?.sub;
      if (typeof subject !== 'string' || subject.length < 1 || subject.length > 255) return failed();
      subjectHash = sha(subject);
    } catch {
      await audit(pool, 'anonymous', 'sso.signin', id, request.id, 'denied');
      return failed();
    }

    const result = await transaction(async (db) => {
      const enabled = await db.query('SELECT 1 FROM sso_providers WHERE id=$1 AND enabled AND revision=$2 FOR SHARE', [id, flow.revision]);
      if (!enabled.rowCount) return null;
      const { rows: [link] } = await db.query<Link>('SELECT * FROM sso_links WHERE provider_id=$1 AND subject_hash=$2 FOR UPDATE', [id, subjectHash]);
      if (link && !await passwordRequirement(db, link.account_id)) {
        try {
          const tokens = await linkedTokens(db, link);
          const account = await mailClient(mailBase(), 'Bearer ' + tokens.access_token).account();
          if (account.id !== link.account_id) return null;
          return { location: destination(flow.theme), header: await createSession(db, request, account, tokens, link.id) };
        } catch (error) {
          const expired = (error instanceof ApiError || error instanceof MailError) && error.status === 401;
          if (!expired) throw error;
        }
      }
      const proof = randomToken();
      await db.query("INSERT INTO sso_pending VALUES($1,$2,$3,$4,now()+interval '8 minutes')", [sha(proof), id, flow.revision, subjectHash]);
      const location = '/?sso=link' + (flow.theme ? '#appearance=' + encodeURIComponent(flow.theme) : '');
      return { location, header: cookieHeader(ssoPendingName, proof, 480) };
    });
    if (!result) return failed();
    return reply.header('set-cookie', [clearFlow, result.header]).redirect(result.location, 303);
  });

  app.get(base + '/links', async (request) => {
    const user = await session(request);
    const { rows } = await pool.query<{ id: string; label: string; enabled: boolean }>(
      'SELECT p.id,p.label,p.enabled FROM sso_links l JOIN sso_providers p ON p.id=l.provider_id WHERE l.account_id=$1 ORDER BY lower(p.label)', [user.accountId]);
    return { data: rows };
  });

  app.delete(base + '/links/:id', async (request, reply) => {
    const user = await session(request, true);
    const { id } = z.object({ id: ssoId }).parse(request.params);
    const token = await transaction(async (db) => {
      const { rows: [link] } = await db.query<Link>('DELETE FROM sso_links WHERE provider_id=$1 AND account_id=$2 RETURNING *', [id, user.accountId]);
      if (!link) throw new ApiError(404, 'SSO_LINK_NOT_FOUND', 'This sign-in is already disconnected.');
      await audit(db, user.accountId, 'sso.mailbox.unlink', id, request.id);
      const tokens = unseal<Tokens>(link.sealed_tokens, linkContext(link.id));
      return tokens.refresh_token ?? tokens.access_token;
    });
    await revokeNativeToken(token);
    return reply.code(204).send();
  });
}
