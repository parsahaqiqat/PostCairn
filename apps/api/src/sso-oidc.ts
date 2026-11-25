import { lookup } from 'node:dns';
import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';
import * as oidc from 'openid-client';
import { Agent, fetch as networkFetch } from 'undici';
import { deployment } from './system.js';

export type AuthMethod = 'none' | 'client_secret_basic' | 'client_secret_post';

const explicitlyPrivate = new Set((process.env.POSTCAIRN_SSO_PRIVATE_ORIGINS ?? '').split(',').map((part) => part.trim()).filter(Boolean));
const localOrigin = process.env.POSTCAIRN_SSO_LOCAL_ORIGIN;
const localDeployment = process.env.POSTCAIRN_MODE === 'local';
const isLocal = (url: URL) => localDeployment && url.origin === localOrigin
  && (url.hostname === 'localhost' || url.hostname.endsWith('.localhost') || url.hostname === '127.0.0.1');

export function providerUrl(value: string) {
  const url = new URL(value);
  if (url.username || url.password || url.hash || (url.protocol !== 'https:' && !isLocal(url))) {
    throw new Error('SSO endpoint must use HTTPS');
  }
  if (!isLocal(url) && !explicitlyPrivate.has(url.origin) &&
    (isIP(url.hostname.replace(/^\[|\]$/g, '')) || !url.hostname.includes('.') || /(?:^|\.)(local|localhost|internal|test)\.?$/i.test(url.hostname))) {
    throw new Error('SSO endpoint must use a public hostname');
  }
  return url;
}

const responseLimit = 512 * 1024;
const limits = { maxOrigins: 48, connections: 2, maxResponseSize: responseLimit, headersTimeout: 8000, bodyTimeout: 8000 };
const privateAgent = new Agent(limits);
const publicAgent = new Agent({
  ...limits,
  connect: { lookup(hostname, options, callback) {
    lookup(hostname, { ...options, all: true }, (error, addresses) => {
      const safe = addresses?.filter(({ address }) => ipaddr.process(address).range() === 'unicast') ?? [];
      if (error || !safe.length) {
        callback(error ?? Object.assign(new Error('SSO hostname has no public address'), { code: 'ENOTFOUND' }), '', 0);
      } else if (options.all) {
        callback(null, safe);
      } else {
        callback(null, safe[0].address, safe[0].family);
      }
    });
  } },
});

const protectedFetch: oidc.CustomFetch = async (input, init) => {
  const url = providerUrl(input);
  const dispatcher = isLocal(url) || explicitlyPrivate.has(url.origin) ? privateAgent : publicAgent;
  const body = init.body instanceof Uint8Array ? Uint8Array.from(init.body) : init.body;
  // Use fetch and its dispatcher from the same Undici version.
  const response = await networkFetch(url, { ...init, body, redirect: 'error', dispatcher });
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (response.body) for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > responseLimit) throw new Error('SSO response is too large');
    chunks.push(chunk);
  }
  return new Response(response.body ? Uint8Array.from(Buffer.concat(chunks, size)) : null, {
    status: response.status, statusText: response.statusText, headers: Object.fromEntries(response.headers),
  });
};

function clientAuth(method: AuthMethod, secret: string) {
  if (method === 'none') return oidc.None();
  return method === 'client_secret_basic' ? oidc.ClientSecretBasic(secret) : oidc.ClientSecretPost(secret);
}

function checkMetadata(metadata: oidc.ServerMetadata, expected: string) {
  if (metadata.issuer !== expected) throw new Error('SSO issuer does not match discovery');
  for (const endpoint of [metadata.authorization_endpoint, metadata.token_endpoint, metadata.jwks_uri]) {
    if (!endpoint) throw new Error('SSO provider is missing an endpoint');
    providerUrl(endpoint);
  }
  if (metadata.code_challenge_methods_supported && !metadata.code_challenge_methods_supported.includes('S256')) {
    throw new Error('SSO provider must support S256');
  }
}

export async function discoverProvider(issuer: string, clientId: string, method: AuthMethod) {
  const url = providerUrl(issuer);
  if (url.search || url.pathname.includes('/.well-known/')) throw new Error('Use the provider issuer rather than a discovery endpoint');
  const config = await oidc.discovery(url, clientId, undefined, undefined, {
    [oidc.customFetch]: protectedFetch, timeout: 8, execute: isLocal(url) ? [oidc.allowInsecureRequests] : undefined,
  });
  const metadata = config.serverMetadata();
  checkMetadata(metadata, issuer);
  if (metadata.token_endpoint_auth_methods_supported && !metadata.token_endpoint_auth_methods_supported.includes(method)) {
    throw new Error('SSO client authentication method is unsupported');
  }
  return metadata;
}

export function providerClient(metadata: oidc.ServerMetadata, issuer: string, clientId: string, method: AuthMethod, secret: string) {
  checkMetadata(metadata, issuer);
  const config = new oidc.Configuration(metadata, clientId, undefined, clientAuth(method, secret));
  config[oidc.customFetch] = protectedFetch;
  config.timeout = 8;
  if (isLocal(providerUrl(issuer))) oidc.allowInsecureRequests(config);
  oidc.enableNonRepudiationChecks(config);
  return config;
}

export const ssoCallback = (id: string) => new URL('/api/v1/auth/sso/callback/' + id, deployment().origin);
