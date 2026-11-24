import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Pool, type PoolClient } from 'pg';
import { z } from 'zod';
import { basic, mailClient, management } from '../../../packages/jmap/client.mjs';
import { log } from './log.js';

export const secret = (path: string) => {
  const value = readFileSync(`/run/secrets/postcairn/${path}`, 'utf8').trim();
  if (!/^[\w-]{43}$/.test(value)) throw new Error('Invalid deployment credential');
  return value;
};

export const pool = new Pool({
  host: process.env.POSTGRES_HOST ?? 'db',
  database: 'postcairn',
  user: 'postcairn',
  password: secret('postgres/password'),
  max: 12,
  connectionTimeoutMillis: 3500,
  statement_timeout: 10000,
});
pool.on('error', () => log('error', 'db.connection_interrupted'));

export async function transaction<T>(run: (client: PoolClient) => Promise<T>) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

export const randomToken = () => randomBytes(32).toString('base64url');
export const sha = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
export const equal = (left: string, right: string) =>
  timingSafeEqual(Buffer.from(sha(left), 'hex'), Buffer.from(sha(right), 'hex'));

export const hmac = (key: string, value: string) =>
  createHmac('sha256', Buffer.from(key, 'base64url')).update(value).digest('hex');

let encryptionKey: Buffer | undefined;
const keyForStorage = () => encryptionKey ??= Buffer.from(secret('app/encryption'), 'base64url');

export function seal(value: unknown, context: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyForStorage(), nonce);
  cipher.setAAD(Buffer.from(context));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString('base64url');
}

export function unseal<T>(sealed: string, context: string): T {
  const buffer = Buffer.from(sealed, 'base64url');
  const cipher = createDecipheriv('aes-256-gcm', keyForStorage(), buffer.subarray(0, 12));
  cipher.setAAD(Buffer.from(context));
  cipher.setAuthTag(buffer.subarray(12, 28));
  return JSON.parse(Buffer.concat([cipher.update(buffer.subarray(28)), cipher.final()]).toString('utf8'));
}

export const deployment = () => z.object({
  mode: z.enum(['local', 'production']),
  domain: z.string(),
  domainId: z.string(),
  ownerId: z.string(),
  clientId: z.string(),
  origin: z.url(),
  mailOrigin: z.url(),
}).parse(JSON.parse(readFileSync('/etc/stalwart/postcairn.json', 'utf8')));

export const mailBase = () => process.env.STALWART_INTERNAL_URL ?? 'http://stalwart:8080';
export const serviceAddress = () => `notifications@${deployment().domain}`;

export function managementCall<T = Record<string, unknown>>(method: string, args: Record<string, unknown>) {
  const client = mailClient(mailBase(), basic(`postcairn-manager@${deployment().domain}`, secret('app/manager')));
  return client.call<T>(`x:${method}`, args, [management]);
}

export async function audit(client: Pick<PoolClient, 'query'>, actor: string, action: string, target: string,
  requestId: string, outcome = 'success', metadata = {}) {
  await client.query(
    'INSERT INTO audit_events(actor,action,target,request_id,outcome,metadata) VALUES ($1,$2,$3,$4,$5,$6)',
    [actor, action, target, requestId, outcome, JSON.stringify(metadata)],
  );
}
