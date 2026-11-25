import { createServer } from 'node:http';
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';

const { FIXTURE_ORIGIN: issuer, FIXTURE_CALLBACK: callback, FIXTURE_SECRET: secret, FIXTURE_MAIL_DOMAIN: domain } = process.env;
const clientId = 'postcairn-oidc-fixture';
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'fixture', alg: 'RS256', use: 'sig' };
const codes = new Map();
const json = (response, body, status = 200) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const challengeFor = (input) => createHash('sha256').update(input).digest('base64url');

function idToken({ nonce }) {
  const now = Math.floor(Date.now() / 1000);
  const header = encode({ alg: 'RS256', typ: 'JWT', kid: jwk.kid });
  // Intentionally claim the owner's email to prove PostCairn does not map by email.
  const payload = encode({ iss: issuer, aud: clientId, sub: 'fixture-subject', nonce,
    iat: now, exp: now + 90, email: 'owner@' + domain, email_verified: true });
  const body = header + '.' + payload;
  return body + '.' + sign('sha256', Buffer.from(body), privateKey).toString('base64url');
}

createServer(async (request, response) => {
  const { pathname, searchParams: query } = new URL(request.url, issuer);
  if (pathname === '/.well-known/openid-configuration') return json(response, {
    issuer, authorization_endpoint: issuer + '/authorize', token_endpoint: issuer + '/token', jwks_uri: issuer + '/jwks',
    response_types_supported: ['code'], subject_types_supported: ['public'], id_token_signing_alg_values_supported: ['RS256'],
    token_endpoint_auth_methods_supported: ['client_secret_post'], code_challenge_methods_supported: ['S256'],
  });
  if (pathname === '/jwks') return json(response, { keys: [jwk] });
  if (pathname === '/authorize') {
    if (query.get('client_id') !== clientId || query.get('redirect_uri') !== callback || query.get('response_type') !== 'code'
      || query.get('scope') !== 'openid' || !query.get('nonce') || !query.get('state')
      || query.get('code_challenge_method') !== 'S256' || !query.get('code_challenge')) return json(response, { error: 'invalid_request' }, 400);
    const code = randomUUID();
    codes.set(code, { nonce: query.get('nonce'), challenge: query.get('code_challenge') });
    const target = new URL(callback);
    target.search = new URLSearchParams({ code, state: query.get('state'), iss: issuer }).toString();
    return response.writeHead(302, { location: target.href }).end();
  }
  if (pathname === '/token' && request.method === 'POST') {
    let body = '';
    for await (const chunk of request) body += chunk.toString();
    const form = new URLSearchParams(body);
    const proof = codes.get(form.get('code'));
    if (!proof || form.get('client_secret') !== secret || form.get('client_id') !== clientId || form.get('redirect_uri') !== callback
      || form.get('grant_type') !== 'authorization_code' || challengeFor(form.get('code_verifier') ?? '') !== proof.challenge) {
      return json(response, { error: 'invalid_grant' }, 400);
    }
    codes.delete(form.get('code'));
    return json(response, { access_token: randomUUID(), token_type: 'Bearer', expires_in: 90, id_token: idToken(proof) });
  }
  return json(response, { error: 'not_found' }, 404);
}).listen(Number(new URL(issuer).port), '0.0.0.0');
